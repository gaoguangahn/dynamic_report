/** 统一加载、空数据与错误反馈，提供当前失败路径的重试入口。 */
import type { ReactNode } from 'react';
import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react';
import { ApiError } from '../api/client';

export function Loading({ label = '正在加载报告…' }: { label?: string }) {
  return <div className="feedback" role="status"><LoaderCircle className="spin" size={22} /><span>{label}</span></div>;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="feedback empty"><div className="empty-icon"><Inbox size={26} /></div><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}
export function ErrorState({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const changed = error instanceof ApiError && ['REVISION_CHANGED', 'CURSOR_QUERY_MISMATCH'].includes(error.code);
  return <div className="error-state" role="alert"><AlertCircle size={19} /><div><strong>{changed ? '报告数据已更新' : '加载遇到了问题'}</strong>
    <p>{changed ? '请刷新报告，使用同一数据版本重新查看。' : error.message}</p>
    {error instanceof ApiError && error.requestId && <small>问题编号：{error.requestId}</small>}</div>
    <button className="button secondary" onClick={onRetry}>{changed ? '刷新报告' : '重试'}</button></div>;
}
