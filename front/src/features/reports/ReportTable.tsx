/** 展示启动明细或后端分组统计；汇总只重排列，明细沿用服务端修订绑定游标。 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { GroupDimension, ReportRequest, Sample } from '../../shared/api/contracts';
import { useCursorPage, useResource } from '../../shared/hooks/useResource';
import { number, startupTypes } from '../../shared/format';
import { Empty, ErrorState, Loading } from '../../shared/ui/Feedback';
import { loadAggregates, loadDetails } from './api';
import { arrangeGroups, startupGroups, startupMetrics, type MetricView, type StartupGroup } from './model';

function Pagination({ index, hasNext, previous, next, label }: { index: number; hasNext: boolean; previous: () => void; next: () => void; label: string }) {
  return <div className="table-pagination"><span>{label}</span><div><button className="page-button" disabled={index === 0} onClick={previous} aria-label="上一页"><ChevronLeft size={15} />上一页</button><span>第 {index + 1} 页</span><button className="page-button" disabled={!hasNext} onClick={next} aria-label="下一页">下一页<ChevronRight size={15} /></button></div></div>;
}

export function DetailsTable({ context, metric, onSample, onRefresh }: { context: ReportRequest; metric: MetricView; onSample: (sample: Sample) => void; onRefresh: () => void }) {
  const page = useCursorPage();
  const key = JSON.stringify([context, page.cursor]);
  const resource = useResource(key, signal => loadDetails({ ...context, view: 'detail', group_by: undefined, cursor: page.cursor, limit: 10 }, signal));
  if (resource.error) return <ErrorState error={resource.error} onRetry={onRefresh} />;
  if (!resource.data || resource.loading) return <Loading label="正在读取启动明细…" />;
  const data = resource.data;
  const metrics = startupMetrics.filter(item => metric === 'both' || item.key === metric);
  if (!data.items.length) return data.quality_warnings.some(warning => warning.code === 'NO_UPLOADED_RESULTS')
    ? <Empty title="所选设备还没有上传结果">结果上传后刷新即可查看。</Empty>
    : <Empty title="当前范围没有启动样本">试试更换设备、轮次或筛选条件。</Empty>;
  return <><div className="table-scroll"><table><thead><tr><th>应用 / Activity</th><th>启动类型</th>{metrics.map(item => <th key={item.key} className="numeric">{item.label} <small>ms</small></th>)}<th>设备</th><th>轮次</th><th>场景</th><th><span className="sr-only">查看详情</span></th></tr></thead>
    <tbody>{data.items.map(sample => <tr key={sample.sample_id}>
      <td className="app-cell"><strong title={sample.dimensions.package_name || undefined}>{sample.dimensions.package_name || '未知应用'}</strong><span title={sample.dimensions.activity || undefined}>{sample.dimensions.activity?.split('.').at(-1) || '未知 Activity'}</span></td>
      <td><span className={`type-badge ${sample.dimensions.startup_type}`}>{startupTypes[sample.dimensions.startup_type]}</span></td>
      {metrics.map(item => {
        const value = sample.values[item.key];
        return <td key={item.key} className={value != null && value >= item.threshold ? 'numeric slow-value' : 'numeric'}>{number(value)}</td>;
      })}
      <td className="mono">{sample.dimensions.serial}</td><td>第 {sample.dimensions.round} 轮</td><td className="scene-cell">{sample.dimensions.scene || '—'}</td>
      <td><button className="icon-button" aria-label={`查看样本 ${sample.dimensions.scene || sample.dimensions.package_name} 第${sample.dimensions.round}轮 ${sample.dimensions.serial}`} onClick={() => onSample(sample)}><ExternalLink size={15} /></button></td>
    </tr>)}</tbody></table></div><Pagination index={page.index} hasNext={data.has_more} previous={page.previous} next={() => data.next_cursor && page.next(data.next_cursor)} label={`共 ${number(data.matched_sample_count, 0)} 条样本 · 每页 10 条`} /></>;
}

const STAT_COLUMNS = [
  ['count', '样本数'], ['avg', '平均值'], ['stddev', '标准差'], ['min', '最小值'],
  ['max', '最大值'], ['p25', 'P25'], ['p50', 'P50'], ['p75', 'P75'],
] as const;

export function SummaryTable({ context, metric, group, onRefresh }: {
  context: ReportRequest; metric: MetricView; group: StartupGroup; onRefresh: () => void;
}) {
  const [index, setIndex] = useState(0);
  const dimensions: GroupDimension[] = startupGroups[group].dimensions;
  const showType = dimensions.includes('startup_type');
  const metrics = startupMetrics.filter(item => metric === 'both' || item.key === metric);
  const key = JSON.stringify([context, group]);
  const resource = useResource(key, signal => loadAggregates({ ...context, view: 'aggregate', group_by: dimensions }, signal));
  const groups = arrangeGroups(resource.data?.items || []);
  const showCase = group === 'case';
  return <>
    {resource.error ? <ErrorState error={resource.error} onRetry={onRefresh} /> : !resource.data || resource.loading ? <Loading label="正在汇总全部选定样本…" /> : !groups.length ? <Empty title="当前范围没有可汇总的样本">调整筛选条件后重试。</Empty> : <>
      <div className="table-scroll"><table><thead><tr>
        <th>应用包名</th>{dimensions.includes('activity') && <th>Activity</th>}{showType && <th>启动类型</th>}
        {showCase && <th>用例</th>}{metric === 'both' && <th>指标</th>}
        {STAT_COLUMNS.map(([key, label]) => <th className="numeric" key={key}>{label}</th>)}
      </tr></thead><tbody>{groups.slice(index * 10, index * 10 + 10).flatMap(group => metrics.map(item => {
        const type = String(group.dimensions.startup_type || 'unknown') as keyof typeof startupTypes;
        const stats = group.metrics[item.key]?.statistics;
        return <tr key={JSON.stringify(group.dimensions) + item.key}>
          <td className="mono">{group.dimensions.package_name || '未知应用'}</td>
          {dimensions.includes('activity') && <td title={String(group.dimensions.activity || '')}>{String(group.dimensions.activity || '—').split('.').at(-1)}</td>}
          {showType && <td><span className={'type-badge ' + type}>{startupTypes[type]}</span></td>}
          {showCase && <td className="mono">{group.dimensions.case_name}</td>}
          {metric === 'both' && <td>{item.label}</td>}
          {STAT_COLUMNS.map(([key]) => <td className={'numeric' + (key === 'avg' ? ' strong' : '')} key={key}>{number(stats?.[key], key === 'count' ? 0 : 2)}</td>)}
        </tr>;
      }))}</tbody></table></div>
      <Pagination index={index} hasNext={(index + 1) * 10 < groups.length} previous={() => setIndex(index - 1)} next={() => setIndex(index + 1)}
        label={groups.length + ' 个分组 · 共 ' + number(resource.data.matched_sample_count, 0) + ' 条样本'} />
    </>}
  </>;
}
