-- 历史六表设计原型；当前运行库结构见 ../src/report_platform/infrastructure/migrations/002_dynamic_model.sql。
-- 报告平台六表 DDL 原型，用于在本地验证关系、JSON 形状与唯一约束。
-- 不代表生产数据库选型或正式迁移；执行示例见 backend/tools/validate_design.py。
PRAGMA foreign_keys = ON;
CREATE TABLE products (
 id TEXT PRIMARY KEY NOT NULL, code TEXT NOT NULL UNIQUE,
 display_name TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE device_models (
 id TEXT PRIMARY KEY NOT NULL,
 product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
 code TEXT NOT NULL, display_name TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(product_id, code)
);
CREATE TABLE software_versions (
 id TEXT PRIMARY KEY NOT NULL,
 model_id TEXT NOT NULL REFERENCES device_models(id) ON DELETE RESTRICT,
 code TEXT NOT NULL, display_name TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(model_id, code)
);
CREATE TABLE test_runs (
 run_id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, note TEXT,
 status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled','partial')),
 started_at TEXT NOT NULL, finished_at TEXT,
 metadata TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata) AND json_type(metadata)='object'),
 data_revision INTEGER NOT NULL DEFAULT 1 CHECK(data_revision>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_runs_started ON test_runs(started_at DESC,run_id DESC);
CREATE TABLE device_tasks (
 task_id TEXT PRIMARY KEY NOT NULL,
 run_id TEXT NOT NULL REFERENCES test_runs(run_id) ON DELETE RESTRICT,
 version_id TEXT NOT NULL REFERENCES software_versions(id) ON DELETE RESTRICT,
 serial TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled','partial')),
 started_at TEXT NOT NULL, finished_at TEXT,
 environment TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(environment) AND json_type(environment)='object'),
 data_revision INTEGER NOT NULL DEFAULT 1 CHECK(data_revision>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_tasks_version_run ON device_tasks(version_id,run_id);
CREATE INDEX ix_tasks_run ON device_tasks(run_id,task_id);
CREATE TABLE case_results (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 record_id TEXT NOT NULL UNIQUE,
 task_id TEXT NOT NULL REFERENCES device_tasks(task_id) ON DELETE RESTRICT,
 scope TEXT NOT NULL CHECK(scope IN ('case','step','round')),
 round INTEGER NOT NULL CHECK(round>=1),
 case_id TEXT, case_execution_id TEXT, case_name TEXT, nodeid TEXT, step_id TEXT,
 execution TEXT NOT NULL CHECK(json_valid(execution) AND json_type(execution)='object'),
 action_stats TEXT CHECK(action_stats IS NULL OR (json_valid(action_stats) AND json_type(action_stats)='object')),
 log_result TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(log_result) AND json_type(log_result)='array'),
 trace_result TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(trace_result) AND json_type(trace_result)='array'),
 schema_version TEXT NOT NULL,
 record_revision INTEGER NOT NULL DEFAULT 1 CHECK(record_revision>=1),
 content_hash TEXT NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK (
  (scope='round' AND case_id IS NULL AND case_execution_id IS NULL AND step_id IS NULL AND action_stats IS NULL)
  OR (scope='case' AND case_id IS NOT NULL AND case_execution_id IS NOT NULL AND step_id IS NULL)
  OR (scope='step' AND case_id IS NOT NULL AND case_execution_id IS NOT NULL AND step_id IS NOT NULL AND action_stats IS NULL)
 )
);
CREATE INDEX ix_results_task_round_id ON case_results(task_id,round,id);
CREATE INDEX ix_results_task_id ON case_results(task_id,id);
-- 按记录范围分别去重，避免可空 step_id 使唯一约束遗漏用例或整轮记录。
CREATE UNIQUE INDEX ux_case_execution ON case_results(task_id,case_execution_id) WHERE scope='case';
CREATE UNIQUE INDEX ux_step_execution ON case_results(task_id,case_execution_id,step_id) WHERE scope='step';
CREATE UNIQUE INDEX ux_round_record ON case_results(task_id,round) WHERE scope='round';
