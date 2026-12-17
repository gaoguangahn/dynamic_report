/** 展示所选版本的报告列表和总数，打开单份报告时保留版本归属。 */
import { ArrowUpRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Page, RunSummary } from '../../shared/api/contracts';
import { dateTime, statuses } from '../../shared/format';

export function RunList({ page, open, href, index, previous, next }: {
  page: Page<RunSummary> & { total_count: number };
  open: (id: string) => void; href: (id: string) => string;
  index: number; previous: () => void; next: (cursor: string) => void;
}) {
  return <section className="panel report-index" aria-label="报告列表">
    <div className="list-toolbar"><h2>报告列表</h2><span className="count-label">{page.total_count} 份报告</span></div>
    <div className="table-scroll"><table>
      <thead><tr><th>报告名称</th><th>执行状态</th><th>匹配设备</th><th>开始时间</th><th>操作</th></tr></thead>
      <tbody>{page.items.map(run => <tr key={run.run_id}>
        <td><strong>{run.name}</strong><div className="row-id mono">{run.run_id}</div></td>
        <td><span className={`status-badge ${run.status}`}><i />{statuses[run.status]}</span></td>
        <td className="tabular">{run.matched_device_count} / {run.total_device_count}</td>
        <td className="tabular">{dateTime(run.started_at)}</td>
        <td><a className="report-link" href={href(run.run_id)} aria-label={`查看报告 ${run.name}`} onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          open(run.run_id);
        }}>查看报告<ArrowUpRight size={13} /></a></td>
      </tr>)}</tbody>
    </table></div>
    <div className="table-pagination"><span>共 {page.total_count} 份报告</span><div>
      <button className="page-button" disabled={!index} onClick={previous}><ChevronLeft size={14} />上一页</button>
      <span>第 {index + 1} 页</span>
      <button className="page-button" disabled={!page.has_more} onClick={() => page.next_cursor && next(page.next_cursor)}>下一页<ChevronRight size={14} /></button>
    </div></div>
  </section>;
}
