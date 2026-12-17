/** 生成报告设计样本，按动态模型 Excel 的字段组织可交互的明细与汇总。 */
import type { Aggregate } from '../../shared/api/contracts';
import { summarySheetGroups } from '../reports/summaryRows';

export const devices = ['BVL-01', 'BVL-02'];
export const reports = [
  { id: '1210', model: 'BVL-AN00', name: '日常场景性能回归', date: '2026-12-10 09:24', version: '10.0.0.168', elapsed: '00:18:42' },
  { id: '1209', model: 'BVL-AN00', name: '日常场景性能基线', date: '2026-12-09 09:21', version: '10.0.0.162', elapsed: '00:19:06' },
  { id: '1208', model: 'BVL-AN16', name: '常用应用启动摸底', date: '2026-12-08 10:10', version: '10.0.0.162', elapsed: '00:18:51' },
];
export type PreviewReport = typeof reports[number];
export const apps = [
  { name: '浏览器', package: 'com.demo.browser', activity: '.BrowserActivity', scene: '桌面启动' },
  { name: '相机', package: 'com.demo.camera', activity: '.CameraActivity', scene: '桌面启动' },
  { name: '图库', package: 'com.demo.gallery', activity: '.GalleryActivity', scene: '最近任务' },
  { name: '消息', package: 'com.demo.messages', activity: '.MainActivity', scene: '桌面启动' },
];
export const threadKeys = ['running', 'runnable', 'uninterruptible_sleep', 'interruptible_sleep',
  'uninterruptible_io_sleep', 'uninterruptible_non_io_sleep'];
export const types = ['cold', 'warm', 'hot'] as const;
export const typeLabel = { cold: '冷启动', warm: '温启动', hot: '热启动' };
export function sampleRows(report: PreviewReport) {
  return devices.flatMap((serial, device) => types.flatMap((type, round) => apps.map((app, index) => {
    const adjustment = report.id === '1210' ? 0 : 11;
    const response = [121, 82, 53][round] + index * 13 + device * 7 + adjustment;
    const duration = [815, 496, 290][round] + index * 45 + device * 27 + adjustment * 2;
    return { ...app, id: [serial, round, index].join('-'), serial, round: round + 1, type, response, duration,
      click: 61 + index * 13 + device * 6 + round * 8 + adjustment,
      trace: `${app.name}_AppLaunch_${round + 1}.pftrace`,
      frames: [8.33, 8.33, 16.67, 8.33, 33.33 + index * 8.34, 16.67],
      counts: [52 + round, 3 + device, index % 3, 0],
      memory: 5692 - index * 63 - device * 45 - round * 79,
      sectors: 120 + index * 45 + round * 35 + adjustment,
      slowReads: index + round,
    };
  })));
}
export type PreviewSample = ReturnType<typeof sampleRows>[number];

export function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const count = values.length;
  const avg = count ? values.reduce((sum, value) => sum + value, 0) / count : 0;
  const percentile = (q: number) => {
    const position = (count - 1) * q;
    const lower = Math.floor(position);
    return count ? sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower) : 0;
  };
  const stddev = count > 1 ? Math.sqrt(values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (count - 1)) : 0;
  return { count, avg, stddev, p25: percentile(.25), p50: percentile(.5), p75: percentile(.75), p95: percentile(.95),
    min: sorted[0] ?? null, max: sorted.at(-1) ?? null, invalid_count: 0, excluded_count: 0 };
}
export const fmt = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);

function aggregate(metric: string, values: number[], ranges: number[] = [], type?: string): Aggregate {
  return { dimensions: type ? { startup_type: type } : {}, metric, unit: 'ms', statistics: stats(values),
    distribution: ranges.map((lower, index) => {
      const upper = ranges[index + 1] ?? null;
      const numerator = values.filter(value => value >= lower && (upper === null || value < upper)).length;
      return { lower, upper, numerator, denominator: values.length, value: 100 * numerator / values.length };
    }) };
}

export function overviewRows(samples: PreviewSample[]) {
  const { avg: memory } = stats(samples.map(row => row.memory));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const sectors = sum(samples.map(row => row.sectors));
  const clicks = stats(samples.map(row => row.click));
  const startup = [aggregate('response_time', samples.map(row => row.response), [155, 245, 390]),
    aggregate('spend_time', samples.map(row => row.duration), [1000, 2000, 3000]),
    ...threadKeys.map((key, index) => aggregate('thread_states.' + key, samples.map(row => row.duration * (.18 / (index + 1)))))];
  const byType = types.flatMap(type => {
    const rows = samples.filter(row => row.type === type);
    return [aggregate('response_time', rows.map(row => row.response), [], type),
      aggregate('spend_time', rows.map(row => row.duration), [], type)];
  });
  const groups = summarySheetGroups(startup, byType);
  const set = (group: number, row: number, value: string, raw = value) => {
    Object.assign(groups[group].rows[row], { value, raw });
  };
  set(2, 0, fmt(clicks.count));
  set(2, 1, fmt(clicks.avg));
  const byClickType = types.map(type => stats(samples.filter(row => row.type === type).map(row => row.click)));
  set(2, 2, byClickType.map(item => fmt(item.count / clicks.count)).join(' / '), byClickType.map(item => item.count).join(' / '));
  set(2, 3, byClickType.map(item => fmt(item.avg)).join(' / '));
  set(2, 4, byClickType.map(item => fmt(item.stddev)).join(' / '));
  for (const [index, low, high] of [[5, 155, 245], [6, 245, 390], [7, 390, Infinity]]) {
    const count = samples.filter(row => row.click >= low && row.click < high).length;
    set(2, index, fmt(100 * count / samples.length), `${count} / ${samples.length}`);
  }
  const radarTotals = [1, 2, 3].map(index => sum(samples.map(row => row.counts[index])));
  set(3, 0, fmt(sum(samples.map(row => sum(row.counts)))));
  const animations = samples.length * 2;
  set(3, 5, fmt(100 * sum(radarTotals) / animations), `${sum(radarTotals)} / ${animations}`);
  set(4, 0, fmt(sum(samples.map(row => sum(row.counts)))));
  threadKeys.forEach((_, index) => {
    const result = stats(samples.map(row => row.click * (.38 / (index + 1))));
    set(6, index, fmt(result.avg) + ' / ' + fmt(result.stddev));
  });
  [1, 2, 3].forEach((factor, index) => {
    const numerator = sum(samples.map(row => row.slowReads * factor));
    const denominator = samples.length * 130 * factor;
    set(7, index, fmt(100 * numerator / denominator) + '%', `${numerator} / ${denominator}`);
  });
  set(7, 3, fmt(sectors)); set(7, 4, fmt(sectors * 2)); set(7, 5, '0');
  [1, .24, .55, .24, .28, .15, .07].forEach((factor, index) => set(8, index, fmt(memory * factor) + ' MB'));
  return groups;
}
