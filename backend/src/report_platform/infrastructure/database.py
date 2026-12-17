"""提供 SQLite 连接、版本迁移和事务；写事务串行检查上传身份。"""

from contextlib import contextmanager
from pathlib import Path
import json
import sqlite3

from report_platform.application.pagination import fingerprint
from .repository import SqliteRepository


def create_schema(connection, filename='002_dynamic_model.sql'):
    sql = Path(__file__).with_name('migrations').joinpath(filename).read_text(encoding='utf-8')
    statement = ''
    for line in sql.splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            connection.execute(statement)
            statement = ''


def migrate_v1(connection):
    # 旧库若存在本版无法表达的记录，整个迁移回滚，避免合并或丢失业务数据。
    incompatible = connection.execute("""SELECT 1 FROM case_results
        WHERE scope='step' OR (scope='case' AND (case_name IS NULL OR case_name='__round_logs__'))
        LIMIT 1""").fetchone()
    if incompatible:
        raise RuntimeError('旧库含步骤级记录或无效用例名，请先处理后再迁移')
    for index in ('ix_runs_started', 'ix_tasks_version_run', 'ix_tasks_run', 'ix_results_task_id'):
        connection.execute(f'DROP INDEX {index}')
    tables = ('case_results', 'device_tasks', 'test_runs', 'software_versions', 'device_models', 'products')
    for table in tables:
        connection.execute(f'ALTER TABLE {table} RENAME TO old_{table}')
    create_schema(connection)
    connection.execute("""INSERT INTO device_models
        SELECT code,min(created_at),max(updated_at) FROM old_device_models GROUP BY code""")
    connection.execute("""INSERT INTO software_versions
        SELECT v.id,m.code,v.code,v.created_at,v.updated_at FROM old_software_versions v
        JOIN old_device_models m ON m.id=v.model_id""")
    connection.execute("""INSERT INTO test_runs SELECT run_id,name,note,status,started_at,finished_at,
        json_remove(registration,'$.metadata'),data_revision,created_at,updated_at FROM old_test_runs""")
    connection.execute("""INSERT INTO device_tasks SELECT task_id,run_id,version_id,serial,status,
        started_at,finished_at,environment,json_remove(registration,'$.product_code'),
        data_revision,created_at,updated_at FROM old_device_tasks""")
    repo = SqliteRepository(connection)
    rows = connection.execute('SELECT * FROM old_case_results ORDER BY id')
    for row in rows:
        data = {key: row[key] for key in ('task_id', 'round', 'case_name')}
        if row['scope'] == 'round':
            data['case_name'] = '__round_logs__'
        data.update({key: json.loads(row[key]) if row[key] is not None else None
                     for key in ('execution', 'action_stats', 'log_result', 'trace_result')})
        repo.save_result({**data, 'id': row['id'], 'content_hash': fingerprint(data),
                          'updated_at': row['updated_at']})
    for table in tables:
        connection.execute(f'DROP TABLE old_{table}')


class SqliteStore:
    def __init__(self, path: Path):
        self.path = path

    def connect(self):
        connection = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        connection.row_factory = sqlite3.Row
        connection.execute('PRAGMA foreign_keys=ON')
        return connection

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        connection = self.connect()
        try:
            connection.execute('PRAGMA journal_mode=WAL')
            connection.execute('BEGIN IMMEDIATE')
            version = connection.execute('PRAGMA user_version').fetchone()[0]
            if version == 0:
                if connection.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone():
                    raise RuntimeError('数据库已有未知表结构，请指定空数据库，不自动改写设计原型或旧服务库')
                create_schema(connection)
            elif version == 1:
                migrate_v1(connection)
            elif version != 2:
                raise RuntimeError(f'不支持的数据库版本：{version}')
            if version < 2:
                connection.execute('PRAGMA user_version=2')
            create_schema(connection, '003_versions.sql')
            connection.commit()
        finally:
            connection.close()

    @contextmanager
    def transaction(self, write=False):
        connection = self.connect()
        try:
            # 读事务固定目录、修订与 JSON 的同一快照；写事务防止检查后被并发插入。
            connection.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
            yield SqliteRepository(connection)
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()
