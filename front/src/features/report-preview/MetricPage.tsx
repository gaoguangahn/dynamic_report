/** 实现各指标页的展示和本地筛选，保留明细、统计及来源文件之间的入口。 */
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { apps, devices, fmt, stats, threadKeys, typeLabel, types, type PreviewSample } from './previewData';

export const tabs = ['0. 结果汇总', '启动响应 / 耗时', '启动退出动效', '应用内点击响应', '性能雷达 BD', '内存', 'IO', '自启动'] as const;
type Tab = typeof tabs[number];
type Row = (string | number)[];
interface Sheet { columns: string[]; rows: Row[] }

function ancillarySheet(tab: Tab, mode: string, rows: PreviewSample[], device: string): Sheet {
  switch (tab) {
    case '启动退出动效':
      return { columns: ['设备', '轮次', '应用', '动效类型', '参考帧率 (Hz)', '总帧数', '≥34 ms 帧数', '最大帧耗时 (ms)', 'Trace'],
        rows: rows.flatMap(row => ['启动', '退出'].map(type => {
          const frames = mode === '动效引擎' ? row.frames.slice(1) : row.frames;
          return [row.serial, row.round, row.name, type, 120, frames.length, frames.filter(value => value >= 34).length, Math.max(...frames),
            row.trace.replace('AppLaunch', type === '启动' ? 'AppLaunch' : 'AppExit')];
        })) };
    case '性能雷达 BD':
      return { columns: ['设备', '轮次', 'Activity', '类型', '总次数', '第一桶', '第二桶', '第三桶', '第四桶', '日志文件'],
        rows: rows.map(row => [row.serial, row.round, row.activity, mode, row.counts.reduce((a, b) => a + b, 0), ...row.counts, 'actionstats.txt']) };
    case '内存':
      return mode === '整轮内存日志'
        ? { columns: ['设备', '轮次', 'Free RAM (MB)', 'GPU Private (MB)', 'ZRAM Swap (MB)', 'LMKD 次数', '日志文件'],
          rows: devices.filter(value => !device || value === device).flatMap((serial, index) => [1, 2, 3].map(round =>
            [serial, round, 5400 - round * 22 - index * 31, 20, 118 + 2 * round, round === 2 ? 1 : 0, 'DumpsysMeminfo.txt / JankRaw.log'])) }
        : { columns: ['设备', '轮次', '用例', '采集阶段', 'MemAvailable (MB)', 'MemFree (MB)', 'Slab (MB)', '日志文件'],
          rows: rows.map(row => [row.serial, row.round, row.name, '用例结束', row.memory, Math.round(row.memory * .24), Math.round(row.memory * .07), 'proc_memory.txt']) };
    case 'IO':
      if (mode === '延迟分层') return {
        columns: ['设备', '轮次', '用例', '层级', '读次数', '写次数', '读 >16 ms', '慢读比例', '日志文件'],
        rows: rows.flatMap(row => ['fs', 'blk', 'scsi'].map((layer, index) => {
          const factor = 3 - index;
          return [row.serial, row.round, row.name, layer, 130 * factor, 44 * factor, row.slowReads * factor,
            fmt(100 * row.slowReads / 130) + '%', 'io_measure.txt'];
        })) };
      if (mode === '前后快照') return {
        columns: ['设备', '轮次', '用例', '采集阶段', '读扇区', '写扇区', 'Discard 扇区', '日志文件'],
        rows: rows.flatMap(row => ['start', 'end'].map(stage => {
          const start = 82000 + row.round * 173;
          const delta = stage === 'end' ? row.sectors : 0;
          return [row.serial, row.round, row.name, stage, start + delta, start * 2 + delta * 2, 0, `io_stat_${stage}.txt`];
        })) };
      return { columns: ['设备', '轮次', '用例', '块设备', '读扇区增量', '写扇区增量', 'Discard 扇区增量'],
        rows: rows.map(row => [row.serial, row.round, row.name, 'sda', row.sectors, row.sectors * 2, 0]) };
    default: {
      const events = devices.filter(value => !device || value === device).flatMap(serial =>
        [1, 2, 3].flatMap(round => ['进程启动', '进程查杀', 'iAware'].map((type, index) => ({
          serial, round, type, app: apps[(round + index) % apps.length].package,
        }))));
      if (mode === '按进程统计') {
        return { columns: ['进程', '启动次数', '查杀次数', 'iAware 次数'],
          rows: apps.map(app => [app.package, ...['进程启动', '进程查杀', 'iAware'].map(type =>
            events.filter(event => event.app === app.package && event.type === type).length)]) };
      }
      return { columns: ['设备', '轮次', '类型', '进程', '时间', '来源日志'],
        rows: events.map(event => [event.serial, event.round, event.type, event.app, '—', 'AdbLog.txt']) };
    }
  }
}

const modeChoices: Partial<Record<Tab, string[]>> = {
  '启动退出动效': ['Launcher', '动效引擎'],
  '性能雷达 BD': ['动画卡顿', '滑动流畅性', 'Fling'],
  '内存': ['用例内存快照', '整轮内存日志'],
  'IO': ['读写增量', '前后快照', '延迟分层'],
  '自启动': ['事件明细', '按进程统计'],
};

function Picker({ label, value, choices, change, all }: { label: string; value: string; choices: readonly string[];
  change: (value: string) => void; all?: string }) {
  return <label>{label}<select value={value} onChange={event => change(event.target.value)}>
    {all && <option value="">{all}</option>}{choices.map(item => <option key={item}>{item}</option>)}
  </select></label>;
}

export function MetricPage({ tab, samples }: { tab: Tab; samples: PreviewSample[] }) {
  const [device, setDevice] = useState('');
  const [pkg, setPackage] = useState('');
  const [activity, setActivity] = useState('');
  const [type, setType] = useState('');
  const [view, setView] = useState('明细');
  const [metric, setMetric] = useState('响应和耗时');
  const [group, setGroup] = useState('包名');
  const [mode, setMode] = useState(modeChoices[tab]?.[0] ?? '');
  const [selected, setSelected] = useState<PreviewSample | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (selected) dialog.current?.showModal(); }, [selected]);
  const startup = tab === tabs[1];
  const click = tab === tabs[3];
  const timing = startup || click;
  const packageRelevant = timing || tab === tabs[2] || tab === tabs[4];
  const filtered = samples.filter(row =>
    (!device || row.serial === device) && (!packageRelevant || ((!pkg || row.package === pkg) && (!activity || row.activity === activity)))
    && (!startup || !type || typeLabel[row.type] === type));
  const measures = click ? [{ title: '点击耗时', get: (row: PreviewSample) => row.click }] : [
    ...(metric !== '仅耗时' ? [{ title: '响应', get: (row: PreviewSample) => row.response }] : []),
    ...(metric !== '仅响应' ? [{ title: '耗时', get: (row: PreviewSample) => row.duration }] : []),
  ];
  let sheet: Sheet;
  if (!timing) sheet = ancillarySheet(tab, mode, filtered, device);
  else if (view === '明细') sheet = {
    columns: ['设备', '轮次', '包名', 'Activity', ...(startup ? ['启动类型'] : []), '场景', ...measures.map(item => item.title + ' (ms)'), 'Trace'],
    rows: filtered.map(s => [s.serial, s.round, s.package, s.activity, ...(startup ? [typeLabel[s.type]] : []), s.scene,
      ...measures.map(item => item.get(s)), startup ? s.trace : s.trace.replace('AppLaunch', 'AppClick')]),
  };
  else {
    const groups = new Map<string, PreviewSample[]>();
    for (const sample of filtered) {
      const key = [sample.package, ...(group.includes('Activity') ? [sample.activity] : []),
        ...(startup && group.includes('启动类型') ? [typeLabel[sample.type]] : [])].join(' / ');
      const rows = groups.get(key) ?? [];
      rows.push(sample);
      groups.set(key, rows);
    }
    sheet = { columns: [group, '指标', '样本数', '均值 (ms)', '标准差 (ms)', 'P50 (ms)', 'P95 (ms)', '最大值 (ms)'],
      rows: Array.from(groups).flatMap(([key, records]) => measures.map(item => {
        const results = stats(records.map(item.get));
        return [key, item.title, results.count, results.avg, results.stddev, results.p50, results.p95, results.max ?? '—'];
      })) };
  }
  return <section className="sheet metric-page" aria-label={tab}>
    <div className="sheet-title"><h2>{tab}</h2><span className="muted">{sheet.rows.length} 条记录</span></div>
    {timing && <div className="view-choices" role="group" aria-label="数据视图">{['明细', '汇总'].map(item =>
      <button key={item} aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}</div>}
    <div className="filters">
      {modeChoices[tab] && <Picker label="数据视图" choices={modeChoices[tab]} value={mode} change={setMode} />}
      {startup && <Picker label="指标" choices={['响应和耗时', '仅响应', '仅耗时']} value={metric} change={setMetric} />}
      {timing && view === '汇总' && <Picker label="汇总维度" choices={startup ? ['包名', '包名 + Activity', '包名 + 启动类型', '包名 + Activity + 启动类型'] : ['包名', '包名 + Activity']} value={group} change={setGroup} />}
      <Picker label="设备" choices={devices} value={device} change={setDevice} all="全部设备" />
      {packageRelevant && <Picker label="包名" choices={apps.map(app => app.package)} value={pkg} change={value => { setPackage(value); setActivity(''); }} all="全部包名" />}
      {packageRelevant && <Picker label="Activity" choices={apps.filter(app => !pkg || app.package === pkg).map(app => app.activity)} value={activity} change={setActivity} all="全部 Activity" />}
      {startup && <Picker label="启动类型" choices={types.map(item => typeLabel[item])} value={type} change={setType} all="全部类型" />}
    </div>
    {tab === '性能雷达 BD' && <p className="basis">示例桶边界（ms） 17 / 33 / 50</p>}
    <div className="scroll-table" tabIndex={0} role="region" aria-label={tab + '数据'}>
      <table><thead><tr>{sheet.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{sheet.rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
          <td key={column} className={typeof cell === 'number' ? 'num' : undefined}>
            {timing && view === '明细' && column === row.length - 1
              ? <button className="text-link" onClick={() => setSelected(filtered[index])}>{cell}<ArrowUpRight size={13} /></button>
              : typeof cell === 'number' ? fmt(cell) : cell}
          </td>)}</tr>)}
        {!sheet.rows.length && <tr><td className="empty" colSpan={sheet.columns.length}>没有符合筛选条件的记录</td></tr>}</tbody>
      </table>
    </div>
    {selected && <dialog ref={dialog} className="sample-dialog" onClose={() => setSelected(null)}>
      <header><h2>Trace 样本</h2><button className="icon" aria-label="关闭样本" onClick={() => dialog.current?.close()}><X size={17} /></button></header>
      <p>{startup ? selected.trace : selected.trace.replace('AppLaunch', 'AppClick')}</p>
      <dl><dt>设备</dt><dd>{selected.serial}</dd><dt>轮次</dt><dd>第 {selected.round} 轮</dd>
        <dt>Activity</dt><dd>{selected.activity}</dd><dt>场景</dt><dd>{selected.scene}</dd>
        {threadKeys.map((key, index) => <div className="thread-row" key={key}><dt>{key}</dt>
          <dd>{fmt((startup ? selected.duration * .18 : selected.click * .38) / (index + 1))} ms</dd></div>)}
      </dl>
    </dialog>}
  </section>;
}
