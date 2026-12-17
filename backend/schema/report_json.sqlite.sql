-- 五表报告方案的独立 SQLite 建库稿，仅在空库验证，不向旧运行库执行。
-- 每个连接均需启用外键。输入所属任务在事务内检查状态，结束后拒绝修改。
PRAGMA foreign_keys = ON;

CREATE TABLE tasks (
    id TEXT PRIMARY KEY CHECK (length(trim(id)) > 0),
    model_code TEXT NOT NULL CHECK (length(trim(model_code)) > 0),
    task_name TEXT NOT NULL CHECK (length(trim(task_name)) > 0),
    status TEXT NOT NULL CHECK (status IN ('running','completed','partial','failed','cancelled')),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    CHECK ((status='running') = (finished_at IS NULL))
) STRICT;
CREATE INDEX tasks_catalog ON tasks(model_code, started_at DESC, id DESC);

CREATE TABLE devices (
    id INTEGER PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    serial TEXT NOT NULL CHECK (length(trim(serial)) > 0),
    version_code TEXT,
    status TEXT NOT NULL CHECK (status IN ('running','completed','partial','failed','cancelled')),
    environment TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(environment) AND json_type(environment)='object'),
    duration_seconds REAL CHECK (duration_seconds >= 0),
    case_total INTEGER CHECK (case_total >= 0),
    case_passed INTEGER CHECK (case_passed >= 0 AND case_passed <= case_total),
    CHECK ((case_total IS NULL) = (case_passed IS NULL)),
    UNIQUE (task_id, serial)
) STRICT;

CREATE TABLE case_results (
    id INTEGER PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    case_name TEXT NOT NULL CHECK (length(trim(case_name)) > 0 AND case_name <> '__round_logs__'),
    status TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    action_stats TEXT CHECK (json_valid(action_stats) AND json_type(action_stats)='object' OR action_stats IS NULL),
    trace_results TEXT NOT NULL CHECK (json_valid(trace_results) AND json_type(trace_results)='array'),
    log_results TEXT NOT NULL CHECK (json_valid(log_results) AND json_type(log_results)='array'),
    UNIQUE (device_id, round, case_name)
) STRICT;

CREATE TABLE round_results (
    id INTEGER PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    log_results TEXT NOT NULL CHECK (json_valid(log_results) AND json_type(log_results)='array'),
    UNIQUE (device_id, round)
) STRICT;

CREATE TABLE reports (
    id INTEGER PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    parent_id INTEGER,
    excluded TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(excluded) AND json_type(excluded)='array'),
    edits TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(edits) AND json_type(edits)='object'),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    rules_version TEXT NOT NULL CHECK (length(trim(rules_version)) > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (task_id, id),
    FOREIGN KEY (task_id, parent_id) REFERENCES reports(task_id, id),
    CHECK (parent_id IS NULL OR parent_id <> id),
    CHECK (parent_id IS NOT NULL OR (revision=1 AND json(excluded)='[]' AND json(edits)='{}'))
) STRICT;
CREATE UNIQUE INDEX reports_original ON reports(task_id) WHERE parent_id IS NULL;
CREATE INDEX reports_list ON reports(task_id, created_at DESC, id DESC);

-- 编辑只能覆盖派生报告的修改集，来源任务、父报告和统计规则始终固定。
CREATE TRIGGER reports_update_guard BEFORE UPDATE ON reports
WHEN OLD.parent_id IS NULL OR NEW.parent_id IS NOT OLD.parent_id
    OR NEW.task_id <> OLD.task_id OR NEW.id <> OLD.id OR NEW.rules_version <> OLD.rules_version
    OR NEW.revision <> OLD.revision + 1
BEGIN
    SELECT RAISE(ABORT, '不能修改原始报告、报告来源或跳过修订检查');
END;
