-- 动态模型的五张业务表。以完整设备型号为目录入口，按设备任务、轮次和用例去重。
CREATE TABLE device_models (
 model_code TEXT PRIMARY KEY NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE software_versions (
 id TEXT PRIMARY KEY NOT NULL, model_code TEXT NOT NULL REFERENCES device_models(model_code) ON DELETE RESTRICT,
 version_code TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(model_code,version_code)
);
CREATE TABLE test_runs (
 run_id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, note TEXT,
 status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled','partial')),
 started_at TEXT NOT NULL, finished_at TEXT,
 registration TEXT NOT NULL CHECK(json_valid(registration) AND json_type(registration)='object'),
 data_revision INTEGER NOT NULL CHECK(data_revision>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_runs_started ON test_runs(started_at DESC,run_id DESC);
CREATE TABLE device_tasks (
 task_id TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL REFERENCES test_runs(run_id) ON DELETE RESTRICT,
 version_id TEXT NOT NULL REFERENCES software_versions(id) ON DELETE RESTRICT,
 serial TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled','partial')),
 started_at TEXT NOT NULL, finished_at TEXT,
 environment TEXT NOT NULL CHECK(json_valid(environment) AND json_type(environment)='object'),
 registration TEXT NOT NULL CHECK(json_valid(registration) AND json_type(registration)='object'),
 data_revision INTEGER NOT NULL CHECK(data_revision>=1),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_tasks_version_run ON device_tasks(version_id,run_id);
CREATE INDEX ix_tasks_run ON device_tasks(run_id,task_id);
CREATE TABLE case_results (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 task_id TEXT NOT NULL REFERENCES device_tasks(task_id) ON DELETE RESTRICT,
 round INTEGER NOT NULL CHECK(round>=1), case_name TEXT NOT NULL CHECK(length(case_name)>0),
 execution TEXT NOT NULL CHECK(json_valid(execution) AND json_type(execution)='object'),
 action_stats TEXT CHECK(action_stats IS NULL OR (json_valid(action_stats) AND json_type(action_stats)='object')),
 log_result TEXT NOT NULL CHECK(json_valid(log_result) AND json_type(log_result)='array'),
 trace_result TEXT NOT NULL CHECK(json_valid(trace_result) AND json_type(trace_result)='array'),
 content_hash TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(task_id,round,case_name),
 CHECK(case_name<>'__round_logs__' OR action_stats IS NULL)
);
CREATE INDEX ix_results_task_id ON case_results(task_id,id);
