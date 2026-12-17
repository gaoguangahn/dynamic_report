/** 组内按统计方式分行，指标为列，按列独立剔除无效读数，差值与变化率从两侧未舍入结果计算。 */
import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useColumnWidths, statName } from './reportTableControls';
import { Drilldown } from './SourceRows';
import { display, metricTitle, summarize, title, type Selection } from './analysis';
import { type Dataset, type RecordRow } from './metricDatasets';
import { fmt } from './previewData';

type Props = {
  name:string; rows:RecordRow[]; base:RecordRow[]; comparing:boolean;
   ratio?:Dataset['ratio']; open:(s:Selection)=>void;
};

function Readout({item, comparing, open, counts}:{counts?:number[];item:Selection; comparing:boolean; open:Props['open']}) {
  const {field,method,本次:now,基线:ref} = item;
  const diff = now.value===null || ref.value===null ? null : now.value-ref.value;
  const change = diff===null || !ref.value ? null : 100*diff/ref.value;
  function reading(side:Selection['side']) {
    const text = display(item[side].value,field,method);
    const count = item[side].valid.length;
    const missing = counts && count!==counts[side==='本次'?0:1];
    return <button disabled={!item[side].valid.length} aria-label={[metricTitle(field,method),method,side,text].join(' ')}
      onClick={e=>{e.stopPropagation();open({...item,side});}}>{text}{missing && <small title="该指标有效样本数">n={count}</small>}</button>;
  }
  return <td>{reading('本次')}{comparing && <>
    {reading('基线')}
    <span>{display(diff,field,method,true)}</span>
    <span>{change===null?'—':(change>0?'+':'')+fmt(change)+'%'}</span>
  </>}</td>;
}

type TableProps = {
  groups:{key:string;name:string}[]; current:Map<string,RecordRow[]>; reference:Map<string,RecordRow[]>;
  schema:Dataset; fields:string[]; methods:string[]; dims:string[]; comparing:boolean; ratio?:Dataset['ratio'];
  ascending:boolean; sort:string; sortField:string; onSort:(field:string,method:string)=>void;
};

export function StatisticsMatrix({groups,current,reference,ascending,sort,sortField,onSort,...props}:TableProps) {
  const {fields,methods,comparing,dims}=props;
  const multi=methods.length>1;
  const widths=useColumnWidths(['group',...(multi?['method']:[]),...(comparing?['compare']:[]),...fields]);
  function header(field:string,method:string) {
    const active=field===sortField && method===sort;
    const text=metricTitle(field,method);
    return <th key={JSON.stringify([field,method])} scope="col" aria-sort={active?(ascending?'ascending':'descending'):'none'}
      className="metric-start">
      <button title={field+' · '+statName(method)} aria-label={text+' '+statName(method)}
        onClick={()=>onSort(field,method)}>{text}{active?(ascending?' ↑':' ↓'):''}</button>{widths.grip(field)}
    </th>;
  }
  return <>
    <div className="summary-scroll"><table className="summary-rows" style={widths.style}>{widths.cols}
      <thead><tr><th scope="col">{dims.map(title).join(' / ') || '范围'}{widths.grip('group')}</th>
        {multi && <th scope="col">统计方式{widths.grip('method')}</th>}
        {comparing && <th title="差值为本次减基线，变化率为差值除以基线。基线为零时变化率留空。">对比{widths.grip('compare')}</th>}
        {fields.map(field=>header(field,sort))}
      </tr></thead>
      {groups.map(g=><tbody key={g.key}>
        <SummaryRow {...props} parts={JSON.parse(g.key)} name={g.name}
          rows={current.get(g.key)??[]} base={reference.get(g.key)??[]}/>
      </tbody>)}
    </table></div>
  </>;
}

// 组名旁显示全部来源行数，统计单元格只关联该列参与计算的有效读数。
function allRows(valid:RecordRow[]) {
  return {valid,value:valid.length,total:0,slow:0};
}

function SummaryRow({parts,name,rows,base,methods,fields,comparing,ratio,schema}:
  Omit<Props,'open'> & {parts:string[];dims:string[]; methods:string[]; fields:string[]; schema:Dataset;}) {
  const [selected,setSelected] = useState<Selection>();
  const side=!comparing || rows.length?'本次':'基线';
  const open = (next:Selection)=>setSelected(selected?.field===next.field && selected.name===next.name &&
    selected.method===next.method && selected.side===next.side &&
    selected[next.side].value===next[next.side].value ? undefined : next);
  const close = ()=>setSelected(undefined);
  const group:Selection={name,field:fields[0],side,method:'整组',本次:allRows(rows),基线:allRows(base)};
  const counts=[rows.length,base.length];
  const span=methods.length;
  // 各指标只汇总一次，组内多行共享样本。
  const columns=fields.map(field=>({field,now:summarize(rows,field,ratio),ref:summarize(base,field,ratio)}));
  return <Fragment>
    {methods.map((method,i)=><tr key={method} className="summary-line" data-open={!!selected}
      onClick={()=>selected?close():open(group)}>
      {i===0 && <th scope="rowgroup" rowSpan={span}><button aria-expanded={!!selected} aria-label={name}>
        {selected?<ChevronDown size={15}/>:<ChevronRight size={15}/>}<span className="group-parts" title={name}>{parts.length?parts.map((v,i)=><span key={i}>{v}</span>):name}</span>
        {['均值','内存均值'].includes(schema.method) && <span className="sample-size" title="筛选后的记录数，单项缺失时另标有效样本数">
          {comparing ? `本次 ${rows.length} · 基线 ${base.length}` : `${rows.length} 条`}
        </span>}
      </button></th>}
      {span>1 && <td className="method-label">{statName(method)}</td>}
      {comparing && <td className="compare-label">本次<br/>基线<br/>差值<br/>变化率</td>}
      {columns.map(({field,now,ref})=>
        <Readout key={field} comparing={comparing} open={open} counts={i===0?counts:undefined}
          item={{name,field,method,本次:now(method),基线:ref(method),side}}/>)}
    </tr>)}
    {selected && <Drilldown schema={schema} field={selected.field} ratio={ratio}
      selection={selected.method==='整组'?group:{...selected,本次:summarize(rows,selected.field,ratio)(selected.method)}}
      comparing={comparing} metrics={schema.method==='设备汇总' ? fields.flatMap(f=>[f+'-start',f+'-end']) : ratio ? [] : fields}
      format={n=>display(n,selected.field,selected.method)} close={close}/>} 
  </Fragment>;
}
