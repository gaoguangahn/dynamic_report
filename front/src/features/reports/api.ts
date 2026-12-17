/** 查询启动报告并按同一修订读取全部聚合页；分页明细仍逐页请求。 */
import { ApiError, request } from '../../shared/api/client';
import type { Aggregate, ReportPage, ReportRequest, Sample } from '../../shared/api/contracts';

export function loadDetails(body: ReportRequest, signal: AbortSignal) {
  return request<ReportPage<Sample>>('/reports/query', { body, signal });
}
export async function loadAggregates(body: ReportRequest, signal: AbortSignal): Promise<ReportPage<Aggregate>> {
  const items: Aggregate[] = [];
  const visited = new Set<string>();
  let cursor: string | null = null;
  while (true) {
    const page: ReportPage<Aggregate> = await request<ReportPage<Aggregate>>('/reports/query', { body: { ...body, limit: 1000, cursor }, signal });
    items.push(...page.items);
    if (!page.has_more) return { ...page, items, next_cursor: null, has_more: false };
    if (!page.next_cursor || visited.has(page.next_cursor)) throw new ApiError('服务端分页无法继续，请刷新报告。', 'INVALID_PAGINATION');
    visited.add(page.next_cursor);
    cursor = page.next_cursor;
  }
}
