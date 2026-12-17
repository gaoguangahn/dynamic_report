/** 封装版本批次与设备上下文查询，不在页面中访问数据库或原始上传路径。 */
import { request } from '../../shared/api/client';
import type { Page, RunDetail, RunSummary } from '../../shared/api/contracts';

export function loadRuns(versionId: string, cursor: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ version_id: versionId, limit: '20' });
  if (cursor) params.set('cursor', cursor);
  return request<Page<RunSummary> & { total_count: number }>('/runs?' + params, { signal });
}
export function loadRun(runId: string, signal: AbortSignal) {
  return request<RunDetail>('/runs/' + encodeURIComponent(runId), { signal });
}
