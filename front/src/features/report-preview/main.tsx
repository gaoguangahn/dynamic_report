/** 挂载报告设计预览，串联型号目录、任务列表、Excel 式概览和双任务对比。 */
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, GitCompareArrows, Smartphone, X } from 'lucide-react';
import { devices, overviewRows, reports, sampleRows, type PreviewReport } from './previewData';
import { MetricPage, tabs } from './MetricPage';
import './preview.css';

const summaryNames = ['启动响应', '启动耗时', '应用内点击', '启退动效（BD）', '应用内滑动（BD）',
  '启动微观指标', '点击微观指标', 'IO 微观指标', '内存微观指标'];
const labels = ['测试场景', '测试指标', '标准 (S/A/B)', '指标值', '指标数值'];

function Overview({ report, baseline }: { report: PreviewReport; baseline: PreviewReport | undefined }) {
  const rows = overviewRows(sampleRows(report));
  const reference = baseline ? overviewRows(sampleRows(baseline)) : null;
  return <div className="overview">
    <dl className="facts">
      <div><dt>测试设备</dt><dd>{devices.length}<small> 台</small></dd></div>
      <div><dt>总测试时间</dt><dd>{report.elapsed}</dd></div>
      <div><dt>执行用例</dt><dd>{sampleRows(report).length}<small> 次</small></dd></div>
      <div><dt>用例通过率</dt><dd>100<small>%</small></dd></div>
    </dl>
    <details className="device-context"><summary><Smartphone size={15} />设备与环境<ChevronDown size={14} /></summary>
      <table><thead><tr><th>设备</th><th>型号</th><th>系统版本</th><th>内存 / 存储</th></tr></thead>
        <tbody>{devices.map(serial => <tr key={serial}><td>{serial}</td><td>{report.model}</td><td>{report.version}</td><td>12 GB / 256 GB</td></tr>)}</tbody></table>
    </details>
    <div className="summary-layout">
      <section className="sheet" aria-label="结果汇总表">
        <div className="sheet-title"><h2>{baseline ? '结果对比' : '汇总明细'}</h2>
          {baseline && <span className="compare-key">A · 当前任务　 B · {baseline.name}</span>}
        </div>
        <div className="scroll-table" tabIndex={0} role="region" aria-label="结果汇总数据">
          <table className="summary-grid"><thead><tr>
            {(baseline ? [...labels.slice(0, 3), 'A · 指标值', 'B · 指标值'] : labels).map((label, index) =>
              <th className={index > 1 ? 'num' : undefined} key={label} scope="col">{label}</th>)}
          </tr></thead>
            {rows.map((group, index) => <tbody id={`summary-${index}`} key={group.label}>
              {group.rows.map((row, rowIndex) => <tr key={row.label}>
                {rowIndex === 0 && <th className="scenario" rowSpan={group.rows.length} scope="rowgroup">{group.label.replace('-Trace', '')}
                  {group.label.endsWith('-Trace') && <span>Trace</span>}
                </th>}
                <th className="metric-label" scope="row">{row.label}</th>
                <td className="num muted">{row.standard ?? '—'}</td>
                <td className="num measured">{row.value ?? '—'}</td>
                <td className="num muted">{reference ? reference[index].rows[rowIndex].value ?? '—' : row.raw ?? '—'}</td>
              </tr>)}
            </tbody>)}
          </table>
        </div>
      </section>
      <aside className="sheet-index" aria-label="汇总目录"><h2>本页指标</h2>
        {summaryNames.map((label, index) => <a key={label} href={`#summary-${index}`}>{label}</a>)}
      </aside>
    </div>
  </div>;
}

function ReportPreview() {
  const [model, setModel] = useState(reports[0].model);
  const [selected, setSelected] = useState<PreviewReport | null>(reports[0]);
  const [tab, setTab] = useState<typeof tabs[number]>(tabs[0]);
  const [compare, setCompare] = useState(false);
  const [baselineId, setBaselineId] = useState(reports[1].id);
  const available = reports.filter(report => report.model === model);
  const candidates = available.filter(report => report.id !== selected?.id);
  const baseline = compare ? candidates.find(report => report.id === baselineId) ?? candidates[0] : undefined;
  const samples = useMemo(() => selected ? sampleRows(selected) : [], [selected]);
  const open = (report: PreviewReport | null) => {
    setSelected(report);
    setTab(tabs[0]);
    setCompare(false);
    window.scrollTo(0, 0);
  };
  return <div className="preview">
    <a className="skip" href="#report-content">跳到报告内容</a>
    <header className="top"><a className="product" href="./report-preview.html"><Activity size={18} />动态模型报告</a>
      <span className="preview-mark">设计预览 · 模拟数据</span>
    </header>
    <div className="workspace">
      <aside className="directory" aria-label="设备型号">
        <h2>设备型号</h2>
        {Array.from(new Set(reports.map(report => report.model))).map(code =>
          <button key={code} aria-current={model === code ? 'true' : undefined} onClick={() => { setModel(code); open(null); }}>
            <Smartphone size={16} /><strong>{code}</strong><span>{reports.filter(report => report.model === code).length}</span>
          </button>
        )}
      </aside>
      <main id="report-content">
        <nav className="crumb" aria-label="当前位置">
          <button onClick={() => open(null)}><ArrowLeft size={14} />任务列表</button>
          <ChevronRight size={12} /><span>{model}</span>
          {selected && <><ChevronRight size={12} /><span>报告详情</span></>}
        </nav>
        {selected ? <>
          <header className="report-title">
            <div><h1>{selected.name}</h1><p><span>{selected.model}</span><span>{selected.version}</span><time dateTime={selected.date.replace(' ', 'T')}>{selected.date}</time></p></div>
            {candidates.length > 0 && <button className="control" aria-pressed={compare && tab === tabs[0]} onClick={() => {
              if (tab !== tabs[0]) { setTab(tabs[0]); setCompare(true); } else setCompare(value => !value);
            }}><GitCompareArrows size={15} />对比报告</button>}
          </header>
          <nav className="tabs" aria-label="报告模块">{tabs.map(item =>
            <button key={item} aria-current={item === tab ? 'page' : undefined} onClick={() => setTab(item)}>{item}</button>)}
          </nav>
          {tab === tabs[0] ? <>
            {baseline && <div className="compare-bar"><strong>A · {selected.name}</strong>
              <label>B · 基线任务<select value={baseline.id} onChange={event => setBaselineId(event.target.value)}>
                {candidates.map(report => <option key={report.id} value={report.id}>{report.name} · {report.date}</option>)}
              </select></label>
              <button className="icon" aria-label="关闭报告对比" onClick={() => setCompare(false)}><X size={16} /></button>
            </div>}
            <Overview report={selected} baseline={baseline} />
          </> : <MetricPage key={tab} tab={tab} samples={samples} />}
        </> : <>
          <header className="report-title list-title"><div><h1>{model}</h1><p>共 {available.length} 份测试报告</p></div></header>
          <section className="sheet" aria-label="任务列表"><div className="scroll-table" tabIndex={0} role="region" aria-label="测试报告">
            <table className="task-grid"><thead><tr><th>任务名称</th><th>系统版本</th><th>测试时间</th><th>设备数</th><th><span className="visually-hidden">查看</span></th></tr></thead>
              <tbody>{available.map(report => <tr key={report.id}><td><button className="text-link" onClick={() => open(report)}>{report.name}</button></td>
                <td>{report.version}</td><td>{report.date}</td><td>{devices.length} 台</td>
                <td><button className="icon" aria-label={`查看${report.name}`} onClick={() => open(report)}><ArrowRight size={16} /></button></td>
              </tr>)}</tbody></table>
          </div></section>
        </>}
      </main>
    </div>
  </div>;
}

createRoot(document.getElementById('root')!).render(<ReportPreview />);
