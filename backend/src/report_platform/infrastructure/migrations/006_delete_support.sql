-- 删除后不能把旧上传地址或报告链接指向新记录。重建两张对外暴露数字 ID 的表，保留原 ID。
-- 由启动入口在独立事务中执行，提交前检查全部外键。
CREATE TABLE devices_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

INSERT INTO devices_new SELECT * FROM devices;
DROP TABLE devices;
ALTER TABLE devices_new RENAME TO devices;

CREATE TABLE reports_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
INSERT INTO reports_new SELECT * FROM reports;
DROP TABLE reports;
ALTER TABLE reports_new RENAME TO reports;
CREATE UNIQUE INDEX reports_original ON reports(task_id) WHERE parent_id IS NULL;
CREATE INDEX reports_list ON reports(task_id, created_at DESC, id DESC);


-- 版本包含完整修改集。删除中间版本时仅调整直接子版本的来源，不改其内容或修订号。
CREATE TRIGGER reports_reparent AFTER DELETE ON reports
WHEN OLD.parent_id IS NOT NULL
BEGIN
    UPDATE reports SET parent_id=OLD.parent_id WHERE task_id=OLD.task_id AND parent_id=OLD.id;
END;

CREATE TRIGGER reports_update_guard BEFORE UPDATE ON reports
WHEN OLD.parent_id IS NULL OR NEW.task_id <> OLD.task_id OR NEW.id <> OLD.id
    OR NEW.rules_version <> OLD.rules_version
    OR CASE WHEN NEW.parent_id IS OLD.parent_id THEN NEW.revision <> OLD.revision + 1
            ELSE EXISTS (SELECT 1 FROM reports WHERE id=OLD.parent_id)
                OR NEW.revision <> OLD.revision OR NEW.name <> OLD.name
                OR NEW.edits <> OLD.edits OR NEW.excluded <> OLD.excluded
                OR NEW.created_at <> OLD.created_at OR NEW.updated_at <> OLD.updated_at END
BEGIN
    SELECT RAISE(ABORT, '不能修改原始报告、报告来源或跳过修订检查');
END;
