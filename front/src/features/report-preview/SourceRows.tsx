/** 明细视图与右侧抽屉。分位数标记排序位置，保留完整有效样本供核查。 */
import { Editing } from './editing';
import { useContext, useState } from 'react';
import { useColumnWidths, statName, compareValues } from './reportTableControls';
import {createPortal} from 'react-dom';
import {useEffect,useRef} from 'react';
import { X, CircleMinus, Undo2 } from 'lucide-react';
import { numeric, type Dataset, type RecordRow } from './metricDatasets';
import { numberText, quantiles, title, metricTitle, type Selection } from './analysis';
import { fmt } from './previewData';

type Source = { schema:Dataset; field:string; ratio?:Dataset['ratio'] };
export function SourceRows({schema,field,ratio,rows,method,metrics=[]}:Source & {rows:RecordRow[];method?:string;metrics?:string[]}) {
  const values=ratio ? [ratio.numerator,ratio.denominator] : metrics.filter(key=>key!==schema.rowCount);
  const startup=schema.measures.includes('SpendTime');
  const deviceSummary=method && schema.method==='设备汇总';
  const context=deviceSummary ? ['sn'] : startup ? ['SN','Loop','Case','StartType','Activity','Scene'] : schema.context ?? schema.dims;
  const tail=startup ? ['Trace'] : schema.tail ?? [];
  const readings=values;
  const columns=[...new Set([...context,...readings,...tail])];
  const edit=useContext(Editing);
  const editable=edit && rows.some(r=>r._id);
  const widths=useColumnWidths(editable?[...columns,'操作']:columns);
  const [cell,setCell]=useState<{id:string;field:string}>();
  const [order,setOrder]=useState({key:ratio?.numerator ?? (field===schema.rowCount?context[0]:field),ascending:field===schema.rowCount || !values.length});
  const sortKey=columns.includes(order.key)?order.key:columns[0];
  const alignment=(key:string)=>readings.includes(key)||key.toLowerCase()==='loop'?'numeric-cell':undefined;
  const caption=(key:string)=>values.includes(key)?metricTitle(key):title(key);
  const sorted = ratio ? rows : [...rows].sort((a,b)=>(numeric(b[field]) ?? -Infinity)-(numeric(a[field]) ?? -Infinity));
  // 从大到小展示，先求升序插值下标，再映射到当前顺序。
  const q = quantiles[method ?? ''] ?? null;
  const last = sorted.length-1;
  const pos = q===null ? -1 : last*q;
  const first = last-Math.ceil(pos), second = last-Math.floor(pos);
  const extreme = method==='最大值' || method==='最小值';
  const target = (i:number) => extreme
    ? numeric(sorted[i][field])===numeric(sorted[method==='最大值'?0:last][field])
    : i===first || i===second;
  const [focus,setFocus] = useState(extreme);
  if (!rows.length) return <p className="empty">没有符合条件的记录。</p>;
  const list = sorted.map((row,i)=>({row,i})).filter(({i})=>!focus || target(i));
  // 只调整显示顺序，分位数与极值仍使用原指标排序后的定位下标。
  list.sort(({row:a},{row:b})=>{
    const key=sortKey;
    return readings.includes(key)||key.toLowerCase()==='loop'
      ? compareValues(numeric(a[key]),numeric(b[key]),order.ascending)
      : (a[key]??'').localeCompare(b[key]??'','zh-CN',{numeric:true})*(order.ascending?1:-1);
  });
  return <>
    {extreme && <div className="quantile">{statName(method!)} · {focus?'已定位全部并列样本':'全部有效记录'}
      <button className="text-link" onClick={()=>setFocus(!focus)}>{focus?'显示全部有效记录':'只看定位样本'}</button></div>}
    {q!==null && <div className="quantile">{statName(method!)} {first===second ? '取排序位置的读数' : '由相邻读数线性插值'} · {numberText(sorted[first][field])}
      {first!==second && ' 和 '+numberText(sorted[second][field])}
      <button className="text-link" onClick={()=>setFocus(!focus)}>{focus?'显示全部有效记录':'只看定位样本'}</button></div>}
    <div className="scroll-table source-list"><table style={widths.style}>{widths.cols}<thead><tr>

      {columns.map(c=><th key={c} className={alignment(c)} aria-sort={sortKey===c?(order.ascending?'ascending':'descending'):undefined}>
        <button title={c} onClick={()=>setOrder({key:c,ascending:sortKey===c && !order.ascending})}>
          {caption(c)}{sortKey===c?(order.ascending?' ↑':' ↓'):''}</button>
        {widths.grip(c)}</th>)}{editable && <th className="edit-cell" aria-label="操作"/>}</tr></thead>
    <tbody>{list.map(({row,i})=><tr key={row._id ?? i} data-excluded={!!edit?.excluded.has(row._id)} className={target(i)?'located':''}>
      {columns.map(c=>{
        const id=row._id;
        const original=edit?.original[id]?.[c];
        const canEdit=edit && id && !edit.busy && !edit.excluded.has(id) && readings.includes(c) && Number.isFinite(Number(row[c]));
        const text=readings.includes(c)?numberText(row[c]):row[c]??'—';
        return <td key={c} className={alignment(c)} data-editable={!!canEdit} data-modified={original!==undefined}
          title={canEdit?(original===undefined?'':'采集值 '+numberText(original)+' · ')+'双击编辑':text}
          onDoubleClick={()=>{if(canEdit)setCell({id,field:c})}}>
          {edit && cell && cell.id===id && cell.field===c?<input type="number" min="0" step="any" required
            autoFocus aria-label={'编辑'+caption(c)} defaultValue={row[c]} onFocus={e=>e.target.select()}
            onKeyDown={e=>{
              if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setCell(undefined)}
              if(e.key==='Enter' && e.currentTarget.reportValidity())e.currentTarget.blur();
            }}
            onBlur={e=>{
              const value=e.currentTarget.valueAsNumber;
              if(!e.currentTarget.validity.valid){e.currentTarget.reportValidity();e.currentTarget.focus();return}
              setCell(undefined);
              if(value!==Number(row[c]))edit.change(id,c,value);
            }}/>:text}
        </td>;
      })}
      {editable && <td className="edit-cell"><button disabled={edit.busy} className="text-link"
        aria-label={edit.excluded.has(row._id)?'恢复':'排除'} title={edit.excluded.has(row._id)?'恢复':'排除'}
        onClick={()=>edit.toggle(row._id)}>{edit.excluded.has(row._id)?<Undo2 size={15}/>:<CircleMinus size={15}/>}</button></td>}
      </tr>)}</tbody></table></div>
  </>;
}

export function Drilldown({selection,close,comparing,format,metrics,...source}:Source & {
  metrics?:string[]; selection:Selection; close:()=>void; comparing:boolean; format:(n:number|null)=>string;
}) {

  const [side,setSide] = useState(selection.side);
  const result = selection[side];
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const panel=dialog.current!;
    panel.showModal();
    return ()=>panel.close();
  },[]);
  return createPortal(<dialog ref={dialog} className="workbook detail-drawer" aria-label="统计值明细"
    onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <section className="report-data explore"><h2>{selection.name}</h2>
    <div className="drill-info">
      {comparing && <div className="view-choices">{(['本次','基线'] as const).map(s=>
        <button key={s} aria-pressed={side===s} onClick={()=>setSide(s)}>{s} {format(selection[s].value)}</button>)}</div>}
      <span>{selection.method==='整组'?(source.schema.method==='设备汇总'?'设备起止读数':'分组明细'):metricTitle(source.field,selection.method)}{selection.method!=='整组' && selection.method!=='样本数' && <> · {statName(selection.method)} <b>{format(result.value)}</b></>}</span>
      {selection.name.includes(' · ') && <span>{selection.name.split(' · ').at(-1)}</span>}
      <span>{result.valid.length} {selection.method==='整组'?'条记录':'条有效记录'}</span>
      {source.ratio && result.total>0 && <span>慢读 {fmt(result.slow)} / 总读 {fmt(result.total)}</span>}
      <button className="text-link close-inline" onClick={close}><X size={14}/>收起明细</button>
    </div>
    <SourceRows key={side} {...source} metrics={metrics} method={selection.method} rows={result.valid}/>
  </section></dialog>,document.body);
}
