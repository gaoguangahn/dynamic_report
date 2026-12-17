/** 各指标页保留原表字段名，列宽按字段记录，拖动时不触发表头排序。 */
import { useRef, useState } from 'react';

const labels:Record<string,string> = {均值:'Avg',标准差:'Std',最小值:'Min',最大值:'Max',P25:'25%',P50:'50%',P75:'75%'};
export const sheetMethods = Object.keys(labels);
export const statName = (method:string)=>labels[method] ?? method;

// 空读数在两个排序方向都置底。
export function compareValues(a:number|null,b:number|null,ascending:boolean) {
  if (a===null || b===null) return Number(a===null)-Number(b===null);
  return ascending ? a-b : b-a;
}

const defaults:Record<string,number> = {操作:40,group:238,method:88,compare:74,SN:158,Loop:64,
  sn:158,loop:64,case:164,Package:186,Name:210,Type:142,log_name:148,进程名:240,被拉起进程名:240,
  Case:164,StartType:92,Activity:216,Scene:126,Trace:240,stage:92,拉起方:186,自启原因:180,清理原因:200,拉起方式:126};

// 以显示标题估算宽度。长字段允许换行，避免内部路径和微观指标挤占横向空间。
function columnWidth(key:string) {
  const label=key.includes(' · ') && !/ · (start|end)$/.test(key) ? key.split(' · ').at(-1)! : key;
  return defaults[key] ?? Math.min(172,Math.max(94,label.replace(/[^\x00-\x7f]/g,'xx').length*7+38));
}

export function useColumnWidths(keys:string[]) {
  const [sizes,resize]=useState<Record<string,number>>({});
  const drag=useRef({x:0,width:0});
  const width=(key:string)=>sizes[key] ?? columnWidth(key);
  const set=(key:string,n:number)=>resize(prev=>({...prev,[key]:Math.max(60,Math.round(n))}));
  const grip=(key:string)=> <span className="resize-grip" role="separator" tabIndex={0}
    aria-label={'调整列宽 '+key} aria-orientation="vertical" aria-valuenow={width(key)}
    title="拖动调整列宽，双击恢复默认"
    onPointerDown={e=>{
      e.preventDefault();
      drag.current={x:e.clientX,width:width(key)};
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e=>{
      if(e.currentTarget.hasPointerCapture(e.pointerId)) set(key,drag.current.width+e.clientX-drag.current.x);
    }}
    onDoubleClick={()=>resize(prev=>{const next={...prev};delete next[key];return next;})}
    onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
        e.preventDefault();
        set(key,width(key)+(e.key==='ArrowLeft'?-12:12));
      }
    }}/>;
  return {
    grip,
    style:{width:keys.reduce((sum,k)=>sum+width(k),0)},
    cols: <colgroup>{keys.map(k=><col key={k} style={{width:width(k)}}/>)}</colgroup>,
  };
}
