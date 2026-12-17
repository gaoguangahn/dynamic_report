/** 按型号和任务导航，报告列表独立于指标详情。 */
import {useEffect,useState} from 'react';
import {Activity,Download,ChevronRight,Ellipsis,Trash2} from 'lucide-react';
import {DeleteDialog} from './DeleteDialog';
import {catalog,reports,excel,detailUrl,listUrl,localTime,type Run,type Version} from './reportApi';
import './preview.css';
import './workbook.css';
import './versions.css';

export function Directory(){
  const [runs,setRuns]=useState<Run[]>([]);
  const [items,setItems]=useState<Version[]>();
  const [error,setError]=useState('');
  const [filter,setFilter]=useState('');
  const [menu,setMenu]=useState(false);
  const [deleting,setDeleting]=useState<Version>();
  const original=items?.find(v=>v.parent_id===null);
  const params=new URLSearchParams(location.search);
  const current=runs.find(r=>r.run_id===params.get('run') && (!params.get('model')||r.model_code===params.get('model')))??runs[0];
  useEffect(()=>{catalog().then(data=>{
    setRuns(data);
    if(!data.length)setError('暂无已注册的测试任务');
  }).catch(e=>setError(e.message))},[]);
  useEffect(()=>{
    if(current)reports(current.run_id).then(setItems).catch(e=>setError(e.message));
  },[current]);
  const visible=runs.filter(r=>(r.model_code+' '+r.name+' '+r.run_id).toLowerCase().includes(filter.toLowerCase()));
  return <div className="workbook"><header className="top"><strong className="product"><Activity size={19}/>动态模型报告</strong>
    <a href="./report-preview.html" className="text-link">本地 Excel 预览</a></header>
    <div className="report-directory">
      <aside><h2>任务目录</h2><input type="search" placeholder="搜索型号或任务" aria-label="搜索型号或任务" value={filter} onChange={e=>setFilter(e.target.value)}/>
        {[...new Set(visible.map(r=>r.model_code))].map(model=><details open key={model+filter}><summary>{model}</summary>
          {visible.filter(r=>r.model_code===model).map(r=><a key={r.run_id} href={listUrl(r.run_id,model)}
            aria-current={r===current?'page':undefined} title={r.run_id}>{r.name}
            {runs.some(x=>x!==r && x.name===r.name && x.model_code===model) && <small>{localTime(r.started_at)}</small>}</a>)}
        </details>)}
        {filter && !visible.length && <p>无匹配任务</p>}
      </aside>
      <main>{current && <div className="report-title"><div><p>{current.model_code} · {localTime(current.started_at)}</p>
        <h1>{current.name}</h1></div>
        {original && <div className="task-menu" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setMenu(false)}}
          onKeyDown={e=>{if(e.key==='Escape')setMenu(false)}}>
          <button className="control" title="任务操作" aria-label="任务操作" aria-expanded={menu}
            onClick={()=>setMenu(!menu)}><Ellipsis size={18}/></button>
          {menu && <button className="delete-task" onClick={()=>{setMenu(false);setDeleting(original)}}>
            <Trash2 size={15}/>删除测试任务</button>}
        </div>}</div>}
        {error?<p role="alert">{error}</p>:!items?<p>正在读取报告…</p>:<section className="sheet">
          <div className="sheet-title"><h2>报告列表</h2>{items[0]?.task_status==='running' && <span className="muted">可查看已上传数据</span>}<span className="muted">{items.length} 份报告</span></div>
          <div className="scroll-table"><table><thead><tr>{['报告名称','创建时间','已排除记录','修改值','操作'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{items.map(v=><tr key={v.id}><td><a className="text-link" href={detailUrl(v.id,current.model_code)}>{v.name} <ChevronRight size={13}/></a></td>
            <td>{localTime(v.created_at)}</td><td>{v.excluded_count}</td><td>{v.edited_count}</td>
            <td><div className="report-actions"><a className="text-link" href={excel(v.id,v.revision)}><Download size={14}/> 生成报告</a>
              {v.parent_id!==null && <button className="delete-version" title="删除报告" aria-label={'删除报告 '+v.name}
                onClick={()=>setDeleting(v)}><Trash2 size={15}/></button>}</div></td></tr>)}</tbody></table></div>
        </section>}
        {deleting && current && items && <DeleteDialog task={current} report={deleting} count={items.length}
          cancel={()=>setDeleting(undefined)} done={()=>{
            if(deleting.parent_id!==null){
              setItems(items.filter(v=>v.id!==deleting.id));
              setDeleting(undefined);
              return;
            }
            const remaining=runs.filter(r=>r.run_id!==current.run_id);
            const next=remaining.find(r=>r.model_code===current.model_code)??remaining[0];
            location.replace(next?listUrl(next.run_id,next.model_code):'./');
          }}/>}
      </main>
    </div></div>;
}
