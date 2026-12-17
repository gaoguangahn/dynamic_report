-- 原始版持有冻结数据，每个派生版本只存完整排除集合。
CREATE TABLE IF NOT EXISTS report_versions (
 id INTEGER PRIMARY KEY,
 run_id TEXT NOT NULL REFERENCES test_runs(run_id),
 version_no INTEGER NOT NULL,
 name TEXT NOT NULL,
 parent_id INTEGER REFERENCES report_versions(id),
 source_revision TEXT NOT NULL,
 rules_revision INTEGER NOT NULL DEFAULT 1,
 snapshot BLOB,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(run_id,version_no),
 CHECK ((snapshot IS NULL) = (parent_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_report_snapshot ON report_versions(run_id,source_revision) WHERE snapshot IS NOT NULL;
CREATE TABLE IF NOT EXISTS report_exclusions (
 version_id INTEGER NOT NULL REFERENCES report_versions(id),
 sample_id TEXT NOT NULL,
 PRIMARY KEY(version_id,sample_id)
);

-- 每份报告独立保存数值覆盖和写入序号，旧报告缺行时视为修订 0。
CREATE TABLE IF NOT EXISTS report_changes (
 version_id INTEGER PRIMARY KEY REFERENCES report_versions(id),
 revision INTEGER NOT NULL,
 edits TEXT NOT NULL CHECK(json_valid(edits))
);
