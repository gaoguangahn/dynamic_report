/** 呈现 Excel「0.结果汇总」的五列表格和合并场景列，使用当前报告的固定设备范围。 */
import type { Aggregate, ReportPage, RunDetail, Task } from '../../shared/api/contracts';
import { summarySheetGroups } from './summaryRows';
import './summarySheet.css';

function duration(run: RunDetail) {
  if (!run.finished_at) return '—';
  const seconds = Math.floor((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

export function SummarySheet({ run, tasks, matchedCount, overview, byType }: {
  run: RunDetail; tasks: Task[]; matchedCount: number; overview: ReportPage<Aggregate>; byType: Aggregate[];
}) {
  const groups = summarySheetGroups(overview.items, byType);
  const incomplete = overview.quality_warnings.filter(warning => warning.code === 'ARTIFACT_PARSE_INCOMPLETE').length;
  const noResults = overview.quality_warnings.some(warning => warning.code === 'NO_UPLOADED_RESULTS');
  return <section className="panel summary-sheet" aria-labelledby="summary-sheet-title">
    <header className="sheet-heading">
      <h2 id="summary-sheet-title">0. 结果汇总</h2>
      <span>{tasks.length === matchedCount ? '当前版本' : `当前版本 · 已纳入 ${tasks.length} / ${matchedCount} 台设备`}</span>
    </header>
    <div className="sheet-environment">
      <div className="sheet-metadata">
        <span>设备数 <strong>{tasks.length}</strong></span>
        <span>总测试时间 <strong>{duration(run)}</strong></span>
        <span>用例总数 <strong>—</strong></span>
        <span>通过率 <strong>—</strong></span>
      </div>
      <ul aria-label="设备环境">{tasks.map(task => {
        const env = task.environment;
        const model = [env.brand, env.model].filter(Boolean).join(' ');
        const capacity = [env.mem_total ?? env.memory, env.storage_size ?? env.storage].filter(Boolean).join(' + ');
        return <li key={task.task_id}><strong>{task.serial}</strong><span>{model || '—'}</span>
          <span>{env.system_version || '—'}</span><span>{capacity || '—'}</span></li>;
      })}</ul>
    </div>
    {(incomplete > 0 || noResults || overview.completeness !== 'complete') && <p className="sheet-notice" role="status">
      {noResults ? '这个批次还没有上传结果。'
        : incomplete > 0 ? `有 ${incomplete} 份 Trace 解析不完整。汇总使用已入库的有效样本。`
          : '数据完整性尚未确认。汇总使用已入库的有效样本。'}
    </p>}
    <div className="table-scroll"><table>
      <thead><tr>{['测试场景', '测试指标', '标准(S/A/B)', '指标值', '指标数值'].map((label, index) =>
        <th key={label} scope="col" className={index > 1 ? 'numeric' : undefined}>{label}</th>)}</tr></thead>
      {groups.map(group => <tbody key={group.label} className={group.pending ? 'sheet-pending' : undefined}>
        {group.rows.map((row, index) => <tr key={row.label}>
          {index === 0 && <th scope="rowgroup" rowSpan={group.rows.length} className="sheet-scene">
            {group.label}{group.pending && <span>待接入</span>}
          </th>}
          <td>{row.label}</td><td className="numeric sheet-standard">{row.standard ?? '—'}</td>
          <td className="numeric sheet-value">{row.value ?? '—'}</td><td className="numeric">{row.raw ?? '—'}</td>
        </tr>)}
      </tbody>)}
    </table></div>
    <p className="sheet-footnote">标准沿用 Excel 原值。全量统计包含未知启动类型，标准差采用样本标准差。冷 / 温 / 热比例以这三类的有效耗时样本为分母。</p>
  </section>;
}
