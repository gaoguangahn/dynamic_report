/** 按旧 Excel 第 0 页的场景和行序映射表格数据。统计取自 API，阈值保留原值。 */
import type { Aggregate } from '../../shared/api/contracts';
import { number } from '../../shared/format';
import { arrangeGroups } from './model';

interface SummaryRow {
  label: string;
  standard?: string;
  value?: string;
  raw?: string;
}

interface SummaryGroup {
  label: string;
  rows: SummaryRow[];
  pending?: boolean;
}

const threadStates = [
  ['running', 'running'], ['runnable', 'runnable'],
  ['uninterruptible_sleep', 'uninterruptible_sleep'], ['interruptible_sleep', 'interruptible_sleep'],
  ['uninterruptible_io_sleep', 'io_sleep'], ['uninterruptible_non_io_sleep', 'non_io_sleep'],
] as const;

const responseRanges = [
  { lower: 155, label: '轻微响应延迟次数（155~245 ms）', standard: undefined },
  { lower: 245, label: '明显响应延迟次数（245~390 ms）', standard: '0/0' },
  { lower: 390, label: '严重响应延迟次数（≥390 ms）', standard: '0/0' },
];

const spendRanges = [
  { lower: 1000, label: '轻微启动慢次数（1~2 s）', standard: undefined },
  { lower: 2000, label: '明显启动慢次数（2~3 s）', standard: '0/0.3' },
  { lower: 3000, label: '严重启动慢次数（≥3 s）', standard: '0/0' },
];

function scalar(label: string, value: number | null | undefined, standard?: string): SummaryRow {
  return { label, standard, value: number(value), raw: number(value) };
}

function rangeRows(ranges: typeof responseRanges, metric: Aggregate | undefined): SummaryRow[] {
  return ranges.map(({ lower, label, standard }) => {
    const bucket = metric?.distribution?.find(row => row.lower === lower);
    return {
      label: label + ' / 百次启动', standard, value: number(bucket?.value),
      raw: bucket?.denominator ? `${bucket.numerator} / ${bucket.denominator}` : '—',
    };
  });
}

function pending(label: string, rows: (string | SummaryRow)[]): SummaryGroup {
  return { label, rows: rows.map(row => typeof row === 'string' ? { label: row } : row), pending: true };
}

function threadLabel(state: string) {
  return 'mt.' + state + '_dur 均值/标准差 (ms)';
}

export function summarySheetGroups(overall: Aggregate[], byType: Aggregate[]): SummaryGroup[] {
  const response = overall.find(row => row.metric === 'response_time');
  const spend = overall.find(row => row.metric === 'spend_time');
  const types = arrangeGroups(byType);
  const known = ['cold', 'warm', 'hot'].map(type => types.find(row => row.dimensions.startup_type === type));
  const perType = (metric: 'response_time' | 'spend_time', field: 'avg' | 'stddev') =>
    known.map(row => number(row?.metrics[metric]?.statistics[field])).join(' / ');
  const spendCounts = known.map(row => row?.metrics.spend_time?.statistics.count ?? 0);
  // 对应旧表冷/温/热比例，分母只包含这三种类型的有效耗时样本。
  const knownSpend = spendCounts.reduce((total, count) => total + count, 0);
  const responseAvg = perType('response_time', 'avg');
  const spendAvg = perType('spend_time', 'avg');
  const spendStddev = perType('spend_time', 'stddev');
  return [
    { label: '应用启动响应-Trace', rows: [
      scalar('启动响应总次数', response?.statistics.count),
      scalar('启动响应平均值 (ms)', response?.statistics.avg, '85/120'),
      scalar('启动响应标准差 (ms)', response?.statistics.stddev),
      { label: '冷/温/热启动响应平均值 (ms)', value: responseAvg, raw: responseAvg },
      ...rangeRows(responseRanges, response),
    ] },
    { label: '应用启动耗时-Trace', rows: [
      scalar('应用启动次数', spend?.statistics.count),
      scalar('应用启动耗时平均值 (ms)', spend?.statistics.avg, '540/800'),
      { label: '应用冷/温/热启动比例', value: knownSpend ? spendCounts.map(count => number(count / knownSpend)).join(' / ') : '—',
        raw: knownSpend ? spendCounts.join(' / ') : '—' },
      { label: '冷/温/热启动耗时平均值 (ms)', value: spendAvg, raw: spendAvg },
      { label: '冷/温/热启动耗时标准差 (ms)', value: spendStddev, raw: spendStddev },
      ...rangeRows(spendRanges, spend),
    ] },
    pending('应用内点击响应-Trace', [
      '新窗口响应总次数', { label: '新窗口响应平均值 (ms)', standard: '85/120' },
      '新窗口响应冷/温/热比例', '新窗口响应冷/温/热平均值 (ms)', '新窗口响应冷/温/热标准差 (ms)',
      ...responseRanges.map(row => ({ label: row.label + ' / 百次点击', standard: row.standard })),
    ]),
    pending('应用启动退出动效（性能雷达）', [
      '总动效次数', { label: '总卡顿次数（>50 ms）/ 千小时', standard: '250/500' },
      '轻微卡顿次数（50~84 ms）/ 千小时', '明显卡顿次数（84~134 ms）/ 千小时',
      { label: '严重卡顿次数（>84 ms）/ 千小时', standard: '0/200' },
      '总卡顿次数（>50 ms）/ 百次启退', '轻微卡顿次数（50~84 ms）/ 百次启退',
      '明显卡顿次数（84~134 ms）/ 百次启退', '严重卡顿次数（>84 ms）/ 百次启退',
    ]),
    pending('应用内滑动（性能雷达7.0）', [
      '总次数', '轻微卡顿次数（25~58 ms）/ 千小时', '明显卡顿次数（58~133 ms）/ 千小时',
      { label: '严重卡顿次数（>133 ms）/ 千小时', standard: '0/200' },
      { label: '明显+严重卡顿次数（>58 ms）/ 千小时', standard: '500/2000' },
      '轻微卡顿次数（25~58 ms）/ 百次滑动', '明显卡顿次数（58~133 ms）/ 百次滑动',
      '严重卡顿次数（>133 ms）/ 百次滑动', '明显+严重卡顿次数（>58 ms）/ 百次滑动',
    ]),
    { label: '应用启动微观指标', rows: threadStates.map(([key, name]) => {
      const stats = overall.find(row => row.metric === 'thread_states.' + key)?.statistics;
      const value = stats?.count ? number(stats.avg) + ' / ' + number(stats.stddev) : '—';
      return { label: threadLabel(name), value, raw: value };
    }) },
    pending('应用内点击微观指标', threadStates.map(([, name]) => threadLabel(name))),
    pending('IO微观指标', ['FS层Read(>16ms)比例', 'Block层Read(>16ms)比例', 'Scsi层Read(>16ms)比例',
      'R-sectors', 'W-sectors', 'discard-sectors']),
    pending('Memory微观指标', [
      'MemAvailable 均值', 'MemFree 均值', 'Active(anon) 均值', 'Inactive(anon) 均值',
      'Active(file) 均值', 'Inactive(file) 均值', 'Slab 均值', 'workingset_refault_anon 均值',
      'workingset_refault_file 均值', 'kswapd_high_wmark_hit_quickly 累加值', 'kswapd_low_wmark_hit_quickly 累加值',
    ]),
  ];
}
