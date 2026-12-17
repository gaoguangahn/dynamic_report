/** 统一格式化展示值；缺失值显示破折号，保留真实零值，所有统计来自后端。 */
import type { RunStatus, StartupType } from './api/contracts';

export function number(value: number | null | undefined, digits = 2) {
  return value == null ? '—' : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: digits }).format(value);
}
export function dateTime(value: string | null | undefined) {
  return value ? new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—';
}
export const statuses: Record<RunStatus, string> = {
  completed: '执行完成', running: '运行中', failed: '执行失败', partial: '部分完成', cancelled: '已取消',
};
export const startupTypes: Record<StartupType, string> = { cold: '冷启动', warm: '温启动', hot: '热启动', unknown: '未知类型' };
export const threadLabels: Record<string, string> = {
  running: '运行', runnable: '等待调度', uninterruptible_sleep: '不可中断休眠',
  interruptible_sleep: '可中断休眠', uninterruptible_io_sleep: 'IO 休眠', uninterruptible_non_io_sleep: '非 IO 休眠',
};
