/** 服务端报告与本地工作簿共用场景、标准和差异筛选。 */
import {numberText} from './analysis';
import {useState} from 'react';
import {BarChart3} from 'lucide-react';
import {difference,type Workbook} from './workbook';
// 0 和 0/0 也是有效标准，只排除空值及占位符。
function hasStandard(value:string) {
  return !/^(?:[-—–－/\s]*|N\/?A|无|暂无|无标准)$/i.test(value.trim());
}

export function Overview({ book, baseline }: { book: Workbook; baseline?: Workbook }) {
  const [scene, setScene] = useState('');
  const [standardOnly,setStandardOnly] = useState(false);
  const [changed, setChanged] = useState(false);
  const [selected, setSelected] = useState('');
  const ref = new Map(baseline?.metrics.map(item => [item.key,item]));
  const keys = new Set(book.metrics.map(item => item.key));
  const all = [...book.metrics, ...(baseline?.metrics.filter(item => !keys.has(item.key)) ?? [])];
  const scenes = Array.from(new Set(all.map(item => item.scene)));
  const list = all.filter(item =>
    (!scene || item.scene === scene) &&
    (!standardOnly || hasStandard(item.standard)) &&
    (!baseline || !changed || !keys.has(item.key) || item.value !== ref.get(item.key)?.value));
  const chartable = list.filter(item => keys.has(item.key) && /^\d+(\.\d+)?$/.test(item.value) && (!baseline || /^\d+(\.\d+)?$/.test(ref.get(item.key)?.value ?? '')));
  const metric = chartable.find(item => item.key === selected) ?? chartable.find(item => item.label.includes('平均值')) ?? chartable[0];
  const bars = metric ? [{ name: '本次', value: +metric.value }, ...(baseline ? [{ name:'基线',value:Number(ref.get(metric.key)?.value) }] : [])] : [];
  const max = Math.max(1,...bars.map(item => item.value));
  return <>
    <dl className="facts">{book.info.split('|').map(chunk => { const split = chunk.search(/[:：]/); return <div key={chunk}>
      <dt>{chunk.slice(0,split).trim()}</dt><dd>{chunk.slice(split + 1).trim()}</dd></div>; })}</dl>
    {(book.devices.length > 0 || baseline) && <details className="device-context"><summary>设备与环境 ▾</summary>{book.devices.map(line => <p key={line}>{line}</p>)}
      {baseline && <p>基线 · {baseline.info}</p>}</details>}
    <section className="sheet"><div className="sheet-title"><h2>{baseline ? '指标对比' : '结果汇总'}</h2><span className="muted">{list.length} 项指标</span></div>
      <div className="filters"><label>测试场景<select value={scene} onChange={e => setScene(e.target.value)}><option value="">全部场景</option>
        {scenes.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={standardOnly} onChange={e => setStandardOnly(e.target.checked)} />仅看有标准的指标</label>
        {baseline && <label className="check"><input type="checkbox" checked={changed} onChange={e => setChanged(e.target.checked)} />仅看有变化</label>}</div>
      {baseline && metric && <div className="compare-chart"><label><BarChart3 size={16}/>指标图示<select value={metric.key} onChange={e => setSelected(e.target.value)}>
        {chartable.map(item => <option key={item.key} value={item.key}>{item.scene} · {item.label}</option>)}</select></label>
        {bars.map(bar => <div className="bar-row" key={bar.name}><span>{bar.name}</span><div><i style={{width:`${bar.value / max * 100}%`}} /></div><b>{bar.value}</b></div>)}</div>}
      <div className="scroll-table"><table className="summary-grid"><thead><tr>{['测试场景','测试指标','标准 (S/A/B)',...(baseline ? ['本次','基线','差值（本次 − 基线）'] : ['指标值','指标数值'])].map(v => <th key={v}>{v}</th>)}</tr></thead>
        {scenes.map(group => { const members = list.filter(item => item.scene === group); return <tbody key={group}>
          {members.map((item,i) => <tr key={item.key}>{i === 0 && <th scope="rowgroup" rowSpan={members.length} className="scenario">{group}</th>}
            <th scope="row" className="metric-label">{item.label}</th><td className="num muted">{item.standard}</td>
            <td className="num measured">{keys.has(item.key) ? numberText(item.value) : '—'}</td><td className="num">{baseline ? ref.get(item.key)?.value ?? '—' : numberText(item.raw)}</td>
            {baseline && <td className="num">{!keys.has(item.key) ? '仅基线有' : !ref.has(item.key) ? '仅本次有' : difference(item.value,ref.get(item.key)?.value)}</td>}</tr>)}</tbody>; })}
      </table>{!list.length && <p className="empty">当前条件下没有指标。</p>}</div>
    </section>
  </>;
}
