/** 从服务端选择测试、编辑排除清单、切换不可变版本并下载对应报告。 */
import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Activity,Download,Save,RefreshCw} from 'lucide-react';
import {Overview} from './Overview';
import {GroupedView} from './GroupedMetricPage';
import {Editing} from './editing';
import {show,type Workbook,type Metric} from './workbook';
import {Directory} from './Directory';
import {read,detailUrl,generateExcel,listUrl,type Report,type Draft} from './reportApi';
import {numberText} from './analysis';
import './preview.css';
import './workbook.css';
import './versions.css';


function overview(report:Report):Workbook{
  const metrics=report.metrics.map(m=>({...m,key:JSON.stringify([m.scene,m.label]),value:show(m.value),raw:show(m.raw)}));
  if(report.header){
    const {devices,...facts}=report.header;
    return {name:'报告',metrics,sheets:[],devices:Object.entries(devices).map(([sn,env])=>
      [sn,env.brand,env.model,env.system_version,env.mem_total,env.storage_size].filter(Boolean).join(' · ')),
      info:Object.entries(facts).map(([label,value])=>label+'：'+value).join('|')};
  }
  const n=report.tables.reduce((total,t)=>total+t.rows.length,0);
  return {name:'报告',metrics,sheets:[],devices:[],info:'保留记录：'+(n-report.excluded.length)+'|已排除：'+report.excluded.length};
}
const params=new URLSearchParams(location.search);
const model=params.get('model')??'';
const details=(report:Report)=>report.versions.find(v=>v.id===report.id)!;
const draft=(r:Report):Draft=>({excluded:r.excluded,edits:r.edits});

function ServerReport({id}:{id:number}){
  const [report,setReport]=useState<Report>();
  const [saved,setSaved]=useState<Report>();
  const [module,setModule]=useState('结果汇总');
  const [choice,setChoice]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [listing,setListing]=useState(false);
  const [name,setName]=useState('');
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState('');
  const dirty=!!report && !!saved && JSON.stringify(draft(report))!==JSON.stringify(draft(saved));
  async function perform(action:()=>Promise<void>){
    setBusy(true);setError('');setNotice('');
    try{await action()}catch(e){setError(e instanceof Error?e.message:'请求失败')}
    finally{setBusy(false)}
  }
  function apply(next:Report){
    setReport(next);setSaved(next);setSaving(false);setName('');setListing(false);
    history.replaceState(null,'',detailUrl(next.id,model));
  }
  useEffect(()=>{void perform(async()=>apply(await read(id)))},[id]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  if(!report||!saved)return <div className="workbook"><main><a href="./">任务目录</a><p>{error||'正在加载报告…'}</p></main></div>;
  const version=details(saved);
  const excluded=new Set(report.excluded);
  const edited=Object.values(report.edits).reduce((n,m)=>n+Object.keys(m).length,0);
  const tables=report.tables;
  const order=['启动响应 / 耗时','应用内点击','性能雷达 BD','内存','IO','自启与清理'];
  const modules=[...new Set(tables.map(t=>t.module))].sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  const current=tables.filter(t=>t.module===module);
  const selected=current.find(t=>t.name===choice)??current[0];
  const preview=(change:Draft)=>{
    if(!busy)void perform(async()=>setReport(await read(version.id,'preview',{...change,revision:version.revision})));
  };
  const toggle=(key:string)=>{
    const ids=new Set(excluded);
    if(ids.has(key))ids.delete(key);else ids.add(key);
    preview({edits:report.edits,excluded:[...ids]});
  };
  const change=(key:string,field:string,value:number|null)=>{
    const edits=structuredClone(report.edits);
    if(value===null || report.original[key]?.[field]===value){
      delete edits[key]?.[field];
      if(!Object.keys(edits[key]??{}).length)delete edits[key];
    }else (edits[key]??={})[field]=value;
    preview({edits,excluded:report.excluded});
  };
  const submit=(copy:boolean)=>{
    if(busy)return;
    void perform(async()=>{
      const next=await read(version.id,copy?'copy':'save',{...draft(report),revision:version.revision,...(copy?{name:name.trim()}:{})});
      apply(next);setNotice(copy?'已另存为新报告':'已保存');
    });
  };
  const refresh=()=>perform(async()=>{
    const latest=await read(version.id);
    if(dirty && details(latest).revision!==version.revision)throw Error('报告版本已更新，请先另存当前修改');
    const updated=dirty?await read(version.id,'preview',{...draft(report),revision:version.revision}):latest;
    setSaved(latest);setReport(updated);setNotice('已读取最新上传数据');
  });
  return <div className="workbook"><header className="top"><strong className="product"><Activity size={19}/>动态模型报告</strong>
    <a href={listUrl(version.run_id,model)} className="text-link">返回报告列表</a></header>
    <main>
      <div className="report-title"><div><h1>{version.name}</h1><p>{[model,version.run_id].filter(Boolean).join(' · ')}</p></div>
      <div className="actions">
        {version.task_status==='running' && <button className="control" disabled={busy} onClick={refresh}><RefreshCw size={15}/>刷新数据</button>}
        <button className="control" disabled={!dirty||busy} title={version.parent_id===null?'原始报告首次保存需命名副本':'覆盖当前报告'}
          onClick={()=>version.parent_id===null?setSaving(true):submit(false)}><Save size={14}/>保存</button>
        <button className="control" disabled={busy} onClick={()=>setSaving(true)}>另存为</button>
        <button className="control export" disabled={busy} title="按当前修改生成 Excel，不保存版本" onClick={()=>perform(()=>generateExcel(version,draft(report)))}><Download size={15}/>生成报告</button>
      </div></div>
      {error && <p role="alert">{error}</p>}
      {!!report.warnings?.length && <details className="sheet"><summary>数据提示 · {report.warnings.length} 项</summary>{report.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
      <div className="version-bar sheet">
        <button className="text-link" onClick={()=>setListing(!listing)} aria-expanded={listing}>已排除 {excluded.size} 条 · 已修改 {edited} 项 ▾</button>
        {version.task_status==='running' && <span className="muted">按已上传数据统计</span>}
        <span role="status">{busy?'处理中…':dirty?'有未保存的修改':notice||'已保存'}</span>
        {dirty && <button className="text-link" disabled={busy} onClick={()=>{apply(saved);setError('')}}>撤销本次修改</button>}
      </div>
      {saving && <form className="version-bar sheet" onSubmit={e=>{e.preventDefault();if(name.trim())submit(true)}}>
        {version.parent_id===null && <span>保留原始报告，将修改另存为新报告</span>}
        <label>报告名称 <input autoFocus required maxLength={80} value={name} placeholder="例如 排除异常启动" onChange={e=>setName(e.target.value)}/></label>
        <button className="control export" disabled={busy||!name.trim()}>确认另存</button>
        <button type="button" disabled={busy} className="text-link" onClick={()=>setSaving(false)}>取消</button></form>}
      {listing && <section className="sheet excluded-list">
        {!excluded.size && !edited && <p>没有修改记录</p>}
        {tables.map(t=>t.rows.filter(r=>excluded.has(r._id)||report.edits[r._id]).map(r=><div key={r._id}>
          <b>{t.name}</b><span>{[...t.dims,...t.tail??[]].map(k=>r[k]).join(' · ')}</span>
          {Object.entries(report.edits[r._id]??{}).map(([field,v])=><button key={field} className="text-link" disabled={busy}
            onClick={()=>change(r._id,field,null)}>{field} {numberText(report.original[r._id][field])} → {numberText(v)} · 还原</button>)}
          {excluded.has(r._id) && <button className="text-link" disabled={busy} onClick={()=>toggle(r._id)}>恢复</button>}</div>))}
      </section>}
      <nav className="tabs">{['结果汇总',...modules].map(m=><button key={m} aria-current={m===module?'page':undefined}
        onClick={()=>{setModule(m);setChoice('')}}>{m}</button>)}</nav>
      {module==='结果汇总'?<div className="overview"><Overview book={overview(report)}/></div>:
        <section className="sheet metric-page">
          {module==='自启与清理' && report.totals && <div className="event-totals"><dl>{Object.entries(report.totals).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{numberText(v)}</dd></div>)}</dl></div>}
          {current.length>1 && <nav className="dataset-pages">{current.map(t=><button key={t.name} aria-current={t===selected?'page':undefined} onClick={()=>setChoice(t.name)}>{t.name}</button>)}</nav>}
          {selected && <Editing.Provider value={{excluded,toggle,busy,change,original:report.original}}><GroupedView key={[module,selected.name].join('/')}
            current={selected} base={undefined} comparing={false}/></Editing.Provider>}
        </section>}
    </main></div>;
}
const id=Number(params.get('vid'));
createRoot(document.getElementById('root')!).render(id?<ServerReport id={id}/>:<Directory/>);
