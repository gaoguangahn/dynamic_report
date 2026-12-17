/** 展示单个样本的线程状态和来源信息；原生 dialog 管理焦点与 Escape 关闭。 */
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { Sample } from '../../shared/api/contracts';
import { dateTime, number, startupTypes, threadLabels } from '../../shared/format';
import { startupMetrics, type MetricView } from './model';

export function SampleDialog({ sample, metric, onClose }: { sample: Sample; metric: MetricView; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // 原生元素移除时会释放模态状态；不在 StrictMode 清理中触发 close 回调。
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="sample-dialog" onClose={onClose} aria-labelledby="sample-title" onClick={e => { if (e.target === e.currentTarget) ref.current?.close(); }}>
    <div className="dialog-inner"><div className="dialog-header"><div><span className="eyebrow">SAMPLE DETAILS</span><h2 id="sample-title">启动样本详情</h2></div><button className="icon-button" aria-label="关闭样本详情" onClick={() => ref.current?.close()}><X size={20} /></button></div>
      <p className="dialog-scene">{sample.dimensions.scene || '未记录场景'}</p>
      <dl className="sample-context"><div><dt>应用</dt><dd>{sample.dimensions.package_name || '—'}</dd></div><div><dt>Activity</dt><dd>{sample.dimensions.activity || '—'}</dd></div><div><dt>设备 / 轮次</dt><dd>{sample.dimensions.serial} / 第 {sample.dimensions.round} 轮</dd></div><div><dt>启动类型</dt><dd>{startupTypes[sample.dimensions.startup_type]}</dd></div><div><dt>采集时间</dt><dd>{dateTime(sample.dimensions.captured_at)}</dd></div><div><dt>应用版本</dt><dd>{sample.dimensions.app_version || '—'}</dd></div></dl>
      <div className="dialog-metrics">{startupMetrics.filter(item => metric === 'both' || metric === item.key).map(item =>
        <div key={item.key}><span>{item.label}</span><strong>{number(sample.values[item.key])}<small> ms</small></strong></div>)}</div>
      <h3>线程状态 <small>ms</small></h3><div className="thread-grid">{Object.entries(sample.values.thread_states).map(([key, value]) => <div key={key}><span>{threadLabels[key] || key}</span><strong>{number(value)}</strong></div>)}</div>
      <details className="sample-source"><summary>查看来源信息</summary><dl><dt>用例</dt><dd>{sample.dimensions.case_name}</dd><dt>Trace</dt><dd>{sample.dimensions.trace_name}</dd><dt>结果标识</dt><dd>{sample.source.result_id}</dd><dt>样本标识</dt><dd>{sample.sample_id}</dd></dl></details>
    </div></dialog>;
}
