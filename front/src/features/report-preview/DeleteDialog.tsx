/** 仅在二次确认后执行永久删除，原始报告只用于确认整次任务的身份。 */
import {useEffect,useRef,useState} from 'react';
import {localTime,removeReport,type Run,type Version} from './reportApi';

type Props={task:Run;report:Version;count:number;cancel:()=>void;done:()=>void};

export function DeleteDialog({task,report,count,cancel,done}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const whole=report.parent_id===null;
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  async function confirm(){
    if(busy)return;
    setBusy(true);
    try {
      await removeReport(report);
      done();
    } catch (reason) {
      setError(reason instanceof Error?reason.message:'删除失败，请刷新后重试');
      setBusy(false);
    }
  }
  return <dialog ref={dialog} className="delete-dialog" aria-labelledby="delete-title"
    onCancel={e=>{e.preventDefault();if(!busy)cancel()}}>
    <h2 id="delete-title">{whole?'删除测试任务':'删除报告'}</h2>
    {whole ? <>
      <dl>
        <dt>设备型号</dt><dd>{task.model_code}</dd>
        <dt>任务名称</dt><dd>{task.name}</dd>
        <dt>任务 ID</dt><dd>{task.run_id}</dd>
        <dt>开始时间</dt><dd>{localTime(task.started_at)}</dd>
        <dt>关联数据</dt><dd>{task.device_count} 台设备 · {count} 份报告</dd>
      </dl>
      {report.task_status==='running' && <p className="running-warning">任务尚未结束。请先停止上传，后续重新登记可能使任务再次出现。</p>}
      <p>将永久删除该任务的全部设备记录、用例和轮次结果，以及所有报告，无法恢复。</p>
    </> : <>
      <p>确定删除「{report.name}」吗？</p>
      <p>仅删除这份报告，无法恢复。原始数据和其他报告不受影响。</p>
    </>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button className="control" disabled={busy} onClick={cancel}>取消</button>
      <button className="control confirm-delete" disabled={busy} onClick={confirm}>
        {busy?'删除中…':whole?'确认删除任务':'确认删除报告'}</button>
    </footer>
  </dialog>;
}
