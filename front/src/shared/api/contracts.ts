/** 声明当前后端公开 DTO；这里只描述传输结构，不导入后端存储或统计实现。 */
export interface CatalogModel { model_code: string }
export interface CatalogVersion { id: string; model_code: string; version_code: string }
export interface Page<T> { items: T[]; next_cursor: string | null; has_more: boolean }
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'partial';
export interface Run {
  run_id: string; name: string; note: string | null; status: RunStatus;
  started_at: string; finished_at: string | null; data_revision: number; updated_at: string;
}
export interface RunSummary extends Run {
  matched_task_ids: string[]; total_device_count: number; matched_device_count: number;
}
export interface ApplicationInfo { package_name: string; version_name: string | null; version_code: string | null }
export interface Task {
  task_id: string; run_id: string; version_id: string; serial: string; status: RunStatus; data_revision: number;
  environment: {
    applications?: ApplicationInfo[]; model?: string; system_version?: string; synthetic?: boolean;
    brand?: string; memory?: string; storage?: string; mem_total?: string; storage_size?: string;
  };
}
export interface RunDetail extends Run { tasks: Task[] }
export interface Revisions { tasks: Record<string, number>; runs: Record<string, number> }
export type StartupType = 'cold' | 'warm' | 'hot' | 'unknown';
export interface ReportFilters {
  rounds?: number[]; case_names?: string[]; package_names?: string[]; activities?: string[]; startup_types?: StartupType[];
}
export type GroupDimension = 'package_name' | 'activity' | 'startup_type' | 'round' | 'case_name';
export interface ReportRequest {
  task_ids: string[]; module: 'startup'; view: 'detail' | 'aggregate' | 'overview'; filters?: ReportFilters;
  group_by?: GroupDimension[]; limit?: number; cursor?: string | null; expected_revisions: Revisions;
}
export interface QualityWarning { code: string; result_id?: number; artifact_id?: string }
export interface ReportPage<T> extends Page<T> {
  schema_version: string; transform_version: string; statistics_version: string;
  revisions: Revisions; completeness: 'partial' | 'unknown' | 'complete';
  quality_warnings: QualityWarning[]; matched_sample_count: number;
}
export interface Sample {
  sample_id: string;
  source: { task_id: string; result_id: number; artifact_id: string; metric: string; sample_key: string };
  dimensions: {
    package_name: string | null; activity: string | null; startup_type: StartupType;
    raw_startup_type: string | null; task_id: string; serial: string; round: number;
    case_name: string; scene: string | null; trace_name: string; captured_at: string | null;
    app_version: string | null;
  };
  values: { response_time: number | null; spend_time: number | null; thread_states: Record<string, number | null> };
  quality: { status: string; warnings: string[] };
}
export interface Statistics {
  count: number; avg: number | null; stddev: number | null; min: number | null; max: number | null;
  p25: number | null; p50: number | null; p75: number | null; invalid_count: number; excluded_count: number;
}
export interface Bucket {
  lower: number; upper: number | null; numerator: number; denominator: number; value: number | null;
}
export interface Aggregate {
  dimensions: Record<string, string | number | null>; metric: string; unit: string; statistics: Statistics;
  distribution?: Bucket[];
}
