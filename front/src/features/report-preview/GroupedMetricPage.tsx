/** 统计和明细共享筛选范围。按所选统计量排序，点击读数查看该侧的计算来源。 */
import { Editing } from './editing';
import { useContext, useEffect, useMemo, useState } from 'react';
import { ChartBar, ListFilter, Rows3 } from 'lucide-react';
import { datasets, type Dataset } from './metricDatasets';
import { StatisticsMatrix } from './StatisticsMatrix';
import type { Workbook } from './workbook';
import { groupRows, metricTitle, summarize, title } from './analysis';
import { compareValues, sheetMethods, statName } from './reportTableControls';
import { SourceRows } from './SourceRows';
import './analysis.css';

const noGrouping:string[] = [];

type Props = { current?:Dataset; base?:Dataset; comparing:boolean };

export function GroupedView({current,base,comparing}:Props) {
  const edit=useContext(Editing);
  const schema = (current ?? base)!;
  const choices = sheetMethods;
  const device = schema.method==='设备汇总';
  const prepared = schema.method==='原表汇总';
  const memory = schema.method==='内存均值';
  const fixed = device || prepared;
  const canAnalyze = device ? !!(current?.deviceRows || base?.deviceRows)
    : prepared ? comparing : schema.method!=='明细' && (!memory || !!schema.defaultFields?.length);
  const [ascending,setAscending] = useState(false);
  const measures = [...new Set([...(current?.measures ?? []),...(base?.measures ?? [])])];
  const initial = schema.initial ?? schema.measures[0];
  const [picked,setPicked] = useState(schema.defaultFields?.length ? schema.defaultFields : measures);
  const [enabled,setEnabled] = useState(['均值']);
  const [metric,setMetric] = useState(schema.initial ?? schema.measures[0]);
  const [stat,setStat] = useState<string>(schema.method);
  const [dims,setDims] = useState(schema.defaultDims ?? schema.dims.slice(0,1));
  const [filters,setFilters] = useState<Record<string,string>>({});
  const [expanded,setExpanded] = useState(false);
  const [detail,setRaw] = useState(true);
  const raw = detail || !canAnalyze;
  const [reference,setReference] = useState(false);
  // 点击标签文字时焦点会短暂离开复选框，不能用 blur 提前关闭菜单。
  useEffect(()=>{
    const dismiss = (event:Event)=>{
      for (const menu of document.querySelectorAll<HTMLDetailsElement>('.report-data .picker[open]')) {
        if (!menu.contains(event.target as Node)) menu.open=false;
      }
    };
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('focusin',dismiss);
    return ()=>{
      document.removeEventListener('pointerdown',dismiss);
      document.removeEventListener('focusin',dismiss);
    };
  },[]);
  const options = measures.filter(f=>f!==schema.rowCount);
  const available = picked.filter(f=>measures.includes(f));
  // 时间记录只有文本列，不能把默认排序键当成数值指标。
  const fields = available.length || !measures.length ? available : [initial];
  const selectedOptions = fields.filter(f=>f!==schema.rowCount);
  const defaultOptions = options.filter(f=>schema.defaultFields?.includes(f) ?? true);
  const fixedMetrics = device || memory || !!schema.ratio;
  const summaryFields = schema.ratio ? [schema.ratio.denominator,schema.ratio.numerator,schema.ratio.field]
    : (device || memory) ? defaultOptions : fields;
  const visible = raw ? selectedOptions : summaryFields;
  const field = visible.includes(metric) ? metric : visible[0] ?? initial;
  const ratio = raw ? undefined : schema.ratio;
  const stats = schema.method==='均值' ? enabled : [schema.method];
  const method = stats.includes(stat) ? stat : stats[0];
  const source = {schema,field,ratio};
  // 明细不沿用统计分组，避免切换维度影响同值记录的原始顺序。
  const grouping = raw ? noGrouping : dims;
  const filterDims = !raw && device ? ['sn'] : schema.dims;
  const [a,b] = useMemo(()=>[current,base].map(data=>{
    // 设备汇总的时间范围由框架确定，明细筛选保留在本地，回到明细时恢复。
    if (!raw && device && data) return groupRows({...data,rows:data.deviceRows ?? []},['sn'],{sn:filters.sn});
    if (!raw && edit && data===current && data) {
      return groupRows({...data,rows:data.rows.filter(r=>!edit.excluded.has(r._id))},grouping,filters);
    }
    return groupRows(data,grouping,filters);
  }),[current,base,grouping,filters,raw,device,edit]);
  const [now,ref] = useMemo(()=>[a,b].map(map=>Array.from(map.values()).flat()),[a,b]);
  const groups = useMemo(()=>raw ? [] : [...new Set([...a.keys(),...b.keys()])].map(key=>({
    key, name:JSON.parse(key).join(' / ') || '全部记录',
    value:summarize(a.get(key),field,ratio)(method).value,
  })).sort((x,y)=>compareValues(x.value,y.value,ascending)),[raw,a,b,field,method,ratio,ascending]);
  const active = Object.entries(filters).filter(([k,v])=>v && filterDims.includes(k));
  const sides = comparing ? (['本次','基线'] as const) : (['本次'] as const);
  const details = comparing && reference ? ref : now;
  const selectFields = (list:string[])=>{
    setPicked(schema.rowCount ? [schema.rowCount,...list] : list);
    if (!list.includes(field)) setMetric(list[0]);
  };
  const toggle = (all:string[],chosen:string[],item:string) =>
    all.filter(f=>f===item ? !chosen.includes(f) : chosen.includes(f));
  return <div className="explore report-data">
    <div className="filters query">
      {canAnalyze && <div className="view-choices" role="group" aria-label="数据视图">
        <button aria-pressed={raw} onClick={()=>setRaw(true)}><Rows3 size={14}/>{prepared?"汇总":"明细"}</button>
        <button aria-pressed={!raw} onClick={()=>setRaw(false)}><ChartBar size={14}/>{prepared?'对比':device?'设备汇总':'统计'}</button>
      </div>}
      {!raw && !fixed && !!schema.dims.length && <details className="picker dimensions" name="analysis-options"

        onKeyDown={e=>{if(e.key==='Escape') e.currentTarget.open=false;}}>
        <summary className="control" title={dims.map(title).join(' + ') || '全部汇总'}>
          <span>{dims.length ? '按 '+dims.map(title).join(' + ')+' 统计' : '全部汇总'}</span> ▾
        </summary>
        <div role="group" aria-label="联合统计维度">
          <button className="text-link" onClick={()=>{setDims([]);}}>全部汇总</button>
          <button className="text-link" onClick={()=>{setDims(schema.defaultDims ?? schema.dims.slice(0,1));}}>恢复默认</button>
          {schema.dims.map(d=><label key={d}>
            <input type="checkbox" checked={dims.includes(d)}
              onChange={()=>{setDims(toggle(schema.dims,dims,d));}}/>{title(d)}
          </label>)}
        </div>
      </details>}
      {options.length>1 && (raw || !fixedMetrics) && <details className="picker" name="analysis-options" onKeyDown={e=>{if(e.key==='Escape') e.currentTarget.open=false;}}><summary className="control">指标 · {selectedOptions.length} 项 ▾</summary>
        <div>
          <button className="text-link" onClick={()=>selectFields(options)}>全选数值指标</button>
          <button className="text-link" onClick={()=>selectFields(defaultOptions.length ? defaultOptions : [options[0]])}>恢复默认</button>
          {options.map(f=><label key={f} title={f}>
            <input type="checkbox" checked={fields.includes(f)} disabled={selectedOptions.length===1 && fields.includes(f)}
              onChange={()=>selectFields(toggle(options,fields,f))}/>
            {metricTitle(f)}</label>)}
        </div></details>}

      {!!schema.dims.length && <button className="control" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        <ListFilter size={14}/>筛选{active.length?' ('+active.length+')':''}</button>}

    </div>
    {(expanded || !!active.length) && <div className="filters constraints">
      {filterDims.filter(d=>expanded || filters[d]).map(d=><label key={d}>{title(d)}
        <select value={filters[d]??''} onChange={e=>{setFilters({...filters,[d]:e.target.value});}}>
          <option value="">全部</option>{[...new Set([...(current?.rows??[]),...(base?.rows??[])].map(r=>r[d]??'—'))].sort().map(v=><option key={v}>{v}</option>)}
        </select></label>)}
      <button className="control" onClick={()=>{setFilters(!raw && device ? {...filters,sn:""} : {});}}>重置筛选</button></div>}
    {device && !canAnalyze && <p className="scope-note">报告缺少 IOStat-SN 设备汇总，仅展示原始快照。</p>}
    {raw ? <>
      <div className="sheet-title"><h2>{prepared ? schema.name+'汇总' : active.length ? "筛选明细" : "明细"} · {details.length} 条</h2>
        {comparing && <div className="view-choices">{sides.map(s=><button key={s} aria-pressed={reference===(s==='基线')} onClick={()=>setReference(s==='基线')}>{s}</button>)}</div>}</div>
      {!details.length ? <p className="empty">当前范围没有明细记录。</p> : <SourceRows key={JSON.stringify([field,filters,reference])} rows={details} metrics={visible} {...source}/>}
    </> : groups.length ? <>
      <div className="sheet-title">
        <div className="stat-options">
          {schema.method==='均值' ? <>
            <span>统计方式</span>
            {choices.map(m=><button key={m} aria-pressed={enabled.includes(m)}
              onClick={()=>{if(enabled.length>1 || !enabled.includes(m)) setEnabled(toggle(choices,enabled,m));}}>{statName(m)}</button>)}
            {enabled.length>1 && <button className="text-link" onClick={()=>setEnabled(['均值'])}>仅 Avg</button>}
          </> : <strong>{prepared?'按原表对比':method}</strong>}
        </div>
        <div className="ordering">
          {stats.length>1 && <label>排序依据<select value={method} onChange={e=>setStat(e.target.value)}>
            {stats.map(m=><option key={m}>{statName(m)}</option>)}</select></label>}
          <span>{groups.length} 组 · {device?'展开查看起止读数':prepared?'展开核对原表':'点击行查看明细'}</span>
        </div>
      </div>
      <StatisticsMatrix key={JSON.stringify([dims,filters,fields,stats,comparing])}
        groups={groups} current={a} reference={b} schema={schema}
        comparing={comparing} dims={dims} fields={summaryFields} methods={stats} ratio={ratio}
        sort={method} sortField={field} ascending={ascending}
        onSort={(f,m)=>{setAscending(f===field && !ascending);setMetric(f);setStat(m);}}/>
    </> : <p className="empty">当前筛选下没有记录。</p>}
  </div>;
}
export function MetricAnalysis({book,baseline,module}:{book:Workbook;baseline?:Workbook;module:string}) {
  const current = useMemo(()=>datasets(book,module),[book,module]);
  const base = useMemo(()=>datasets(baseline,module),[baseline,module]);
  const all = [...current,...base];
  const names = [...new Set(all.filter(d=>!d.overview).map(d=>d.name))];
  const totals = [...new Set(all.filter(d=>d.overview).map(d=>d.name))];
  const [choice,setChoice] = useState('');
  const selected = names.includes(choice) ? choice : names.find(name=>['IOStat','进程启动','用例内存快照','动效 ANIMATOR'].includes(name)) ?? names[0];
  if (!selected && !totals.length) return <p className="empty">当前报告缺少可分析的记录。</p>;
  return <section className="sheet metric-page">
    {!!totals.length && <div className="event-totals" aria-label="全报告合计">
      {totals.map(name=>{
        const a=current.find(d=>d.name===name), b=base.find(d=>d.name===name);
        const keys=[...new Set([...(a?.measures??[]),...(b?.measures??[])])];
        return <dl key={name}>{keys.map(k=><div key={k}>
          <dt>{k}</dt><dd>{a?.rows[0][k] ?? '—'}
          {baseline && <small>基线 {b?.rows[0][k] ?? '—'}</small>}</dd>
        </div>)}</dl>;
      })}
    </div>}
    {names.length>1 && <nav className="dataset-pages" aria-label={module+'分类'}>
      {names.map(name=><button key={name} aria-current={selected===name?'page':undefined}
        onClick={()=>setChoice(name)}>{name}</button>)}
    </nav>}
    {selected && <GroupedView key={selected} current={current.find(d=>d.name===selected)}
      base={base.find(d=>d.name===selected)} comparing={!!baseline}/>}
  </section>;
}
