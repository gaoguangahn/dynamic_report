/** 任务、报告清单和编辑草稿的 HTTP 边界。数值展示舍入不参与保存。 */
import {show,type Metric} from './workbook';
import type {Dataset} from './metricDatasets';

export type Run={run_id:string;name:string;model_code:string;started_at:string;device_count:number};
export type Version={task_status:string;id:number;run_id:string;name:string;created_at:string;parent_id:number|null;revision:number;edited_count:number;excluded_count:number};
export type Changes=Record<string,Record<string,number>>;
export type Draft={excluded:string[];edits:Changes};
export type Report=Draft & {id:number;versions:Version[];tables:(Dataset & {module:string})[];metrics:Metric[];original:Changes;header?:Record<string,string>&{devices:Record<string,Record<string,string>>};totals?:Record<string,number>;warnings?:string[]};
// 两个 HTML 入口同级，接口和导航都相对当前目录，保留反向代理前缀。
const root='./api/v3';
async function request<T>(path:string,body?:object,method=body?'POST':'GET'):Promise<T>{
  const res=await fetch(root+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!res.ok)throw Error((await res.json().catch(()=>null))?.error?.message ?? '报告服务不可用，请检查后端连接');
  return res.json();
}
export const catalog=()=>request<Run[]>('/tasks');
export async function removeReport(report:Version){
  // 原始报告 ID 用来校验任务身份，防止旧窗口删除重新登记的同名任务。
  const path=report.parent_id===null
    ? '/tasks/'+encodeURIComponent(report.run_id)+'?original_id='+report.id
    : '/reports/'+report.id+'?revision='+report.revision;
  const res=await fetch(root+path,{method:'DELETE'});
  if(!res.ok)throw Error((await res.json().catch(()=>null))?.error?.message ?? '删除失败，请刷新后重试');
}
export const reports=(run:string)=>request<Version[]>('/tasks/'+encodeURIComponent(run)+'/reports');
export const excel=(id:number,revision:number)=>root+'/reports/'+id+'/excel?revision='+revision;
export const listUrl=(run:string,model='')=>'./?'+new URLSearchParams({run,model});
export const detailUrl=(id:number,model:string)=>'./report-preview.html?reports&v3&vid='+id+'&model='+encodeURIComponent(model);
export const localTime=(iso:string)=>new Date(iso.includes('T')?iso:iso.replace(' ','T')+'Z').toLocaleString('zh-CN',{hour12:false});

export async function read(id:number,action:'open'|'preview'|'save'|'copy'='open',body?:Draft & {name?:string;revision?:number}){
  const path={open:'',preview:'/preview',save:'',copy:'/copies'}[action];
  const result=await request<Report>('/reports/'+id+path,body,action==='save'?'PUT':undefined);
  for(const t of result.tables){
    for(const row of [...t.rows,...t.deviceRows??[]]){
      for(const k of Object.keys(row))row[k]=show(row[k]);
    }
  }
  return result;
}


// 根据当前草稿生成一次性工作簿，不要求用户先另存为，也不改变报告修订。
export async function generateExcel(version:Version, draft:Draft){
  const res=await fetch(root+'/reports/'+version.id+'/excel',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...draft,revision:version.revision})
  });
  if(!res.ok)throw Error((await res.json().catch(()=>null))?.error?.message??'生成报告失败');
  const url=URL.createObjectURL(await res.blob());
  const link=document.createElement('a');
  link.href=url;
  link.download=version.name.replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
