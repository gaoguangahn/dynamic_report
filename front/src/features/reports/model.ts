/** 维护筛选输入及查询身份；转换汇总行仅重排字段，不在浏览器重算统计值。 */
import type { Aggregate, GroupDimension, ReportFilters, ReportRequest, RunDetail, StartupType, Task } from '../../shared/api/contracts';

export const startupGroups = {
  package: { label: '包名', dimensions: ['package_name'] },
  packageType: { label: '包名 + 启动类型', dimensions: ['package_name', 'startup_type'] },
  activity: { label: '包名 + Activity', dimensions: ['package_name', 'activity'] },
  type: { label: '包名 + Activity + 启动类型', dimensions: ['package_name', 'activity', 'startup_type'] },
  case: { label: '包名 + Activity + 用例', dimensions: ['package_name', 'activity', 'case_name'] },
} satisfies Record<string, { label: string; dimensions: GroupDimension[] }>;
export type StartupGroup = keyof typeof startupGroups;

export type MetricView = 'both' | 'response_time' | 'spend_time';
export const startupMetrics = [
  { key: 'response_time', label: '启动响应', threshold: 390 },
  { key: 'spend_time', label: '启动耗时', threshold: 3000 },
] as const;

export interface FilterDraft { packageName: string; activity: string; startupType: StartupType | ''; round: string; caseName: string }
export const EMPTY_FILTERS: FilterDraft = { packageName: '', activity: '', startupType: '', round: '', caseName: '' };
export function toFilters(draft: FilterDraft): ReportFilters {
  return {
    ...(draft.packageName ? { package_names: [draft.packageName] } : {}),
    ...(draft.activity ? { activities: [draft.activity] } : {}),
    ...(draft.startupType ? { startup_types: [draft.startupType] } : {}),
    ...(draft.round ? { rounds: [Number(draft.round)] } : {}),
    ...(draft.caseName ? { case_names: [draft.caseName] } : {}),
  };
}
export function queryContext(run: RunDetail, tasks: Task[], filters: ReportFilters): ReportRequest {
  return {
    module: 'startup', view: 'aggregate', task_ids: tasks.map(t => t.task_id).sort(), filters,
    expected_revisions: {
      tasks: Object.fromEntries(tasks.map(task => [task.task_id, task.data_revision])),
      runs: { [run.run_id]: run.data_revision },
    },
  };
}
export interface GroupRow { dimensions: Aggregate['dimensions']; metrics: Record<string, Aggregate> }
export function arrangeGroups(rows: Aggregate[]): GroupRow[] {
  const groups = new Map<string, GroupRow>();
  for (const row of rows) {
    const key = JSON.stringify(row.dimensions);
    if (!groups.has(key)) groups.set(key, { dimensions: row.dimensions, metrics: {} });
    groups.get(key)!.metrics[row.metric] = row;
  }
  return [...groups.values()];
}
export function facetValues(rows: Aggregate[], dimension: string): string[] {
  return [...new Set(rows.map(row => row.dimensions[dimension]).filter(value => value != null).map(String))].sort();
}
