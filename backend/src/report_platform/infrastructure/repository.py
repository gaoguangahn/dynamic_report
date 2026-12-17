"""实现五表查询与写入，集中处理 JSON 序列化；业务决策由应用层负责。"""

import json
import sqlite3

from report_platform.domain.errors import ReportError

CATALOG = {'models': ('device_models', 'model_code', 'model_code'),
           'versions': ('software_versions', 'id', 'version_code')}
JSON_COLUMNS = {'registration', 'environment', 'execution', 'action_stats', 'log_result', 'trace_result'}


class SqliteRepository:
    def __init__(self, connection: sqlite3.Connection):
        self.connection = connection

    def _one(self, sql, args=()):
        row = self.connection.execute(sql, args).fetchone()
        return self._decode(row) if row else None

    def _many(self, sql, args=()):
        return [self._decode(row) for row in self.connection.execute(sql, args).fetchall()]

    @staticmethod
    def _decode(row):
        return {key: json.loads(value) if key in JSON_COLUMNS and value is not None else value
                for key, value in dict(row).items()}

    @staticmethod
    def _encode(row):
        return {key: json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)
                if key in JSON_COLUMNS and value is not None else value for key, value in row.items()}

    def _insert(self, table, row):
        # 表名与列名只来自本模块/服务内部固定结构；HTTP 值始终通过参数传入。
        row = self._encode(row)
        try:
            return self.connection.execute(f'INSERT INTO {table} ({",".join(row)}) VALUES ({",".join("?" for _ in row)})', tuple(row.values())).lastrowid
        except sqlite3.IntegrityError as exc:
            raise ReportError('IDENTITY_CONFLICT', '该身份或唯一业务键已存在', 409) from exc

    def _update(self, table, identity_name, identity, changes):
        changes = self._encode(changes)
        try:
            self.connection.execute(f'UPDATE {table} SET {",".join(key + "=?" for key in changes)} WHERE {identity_name}=?',
                                    (*changes.values(), identity))
        except sqlite3.IntegrityError as exc:
            raise ReportError('IDENTITY_CONFLICT', '更新与已有业务身份冲突', 409) from exc

    def get_catalog(self, kind, identity):
        table, key, _ = CATALOG[kind]
        return self._one(f'SELECT * FROM {table} WHERE {key}=?', (identity,))

    def list_catalog(self, kind, parent):
        table, _, code = CATALOG[kind]
        condition = ' WHERE model_code=?' if kind == 'versions' else ''
        return self._many(f'SELECT * FROM {table}{condition} ORDER BY {code}', (parent,) if condition else ())

    def add_catalog(self, kind, identity, data, now):
        table, key, _ = CATALOG[kind]
        self._insert(table, {key: identity, **data, 'created_at': now, 'updated_at': now})
        return self.get_catalog(kind, identity)

    def find_version(self, model, version):
        return self._one('SELECT * FROM software_versions WHERE model_code=? AND version_code=?', (model, version))

    def get_run(self, run_id):
        return self._one('SELECT * FROM test_runs WHERE run_id=?', (run_id,))

    def add_run(self, data):
        self._insert('test_runs', data)

    def update_run(self, run_id, changes):
        self._update('test_runs', 'run_id', run_id, changes)

    def list_runs(self, version_id):
        condition = ' WHERE EXISTS (SELECT 1 FROM device_tasks t WHERE t.run_id=r.run_id AND t.version_id=?)' if version_id else ''
        # 目录与批次列表均不读取 case_results 中的解析 JSON。
        return self._many(f'SELECT r.* FROM test_runs r{condition} ORDER BY r.started_at DESC,r.run_id DESC',
                          (version_id,) if version_id else ())

    def get_task(self, task_id):
        return self._one('SELECT * FROM device_tasks WHERE task_id=?', (task_id,))

    def add_task(self, data):
        self._insert('device_tasks', data)

    def update_task(self, task_id, changes):
        self._update('device_tasks', 'task_id', task_id, changes)

    def tasks_for_run(self, run_id):
        return self._many('SELECT * FROM device_tasks WHERE run_id=? ORDER BY task_id', (run_id,))

    def get_result(self, task_id, round_number, case_name):
        return self._one('SELECT * FROM case_results WHERE task_id=? AND round=? AND case_name=?',
                         (task_id, round_number, case_name))

    def save_result(self, data, existing_id=None):
        if existing_id is not None:
            changes = {key: value for key, value in data.items() if key not in ('task_id', 'round', 'case_name')}
            self._update('case_results', 'id', existing_id, changes)
            return existing_id
        return self._insert('case_results', data)

    def results_for_tasks(self, task_ids):
        marks = ','.join('?' for _ in task_ids)
        return self._many(f'SELECT * FROM case_results WHERE task_id IN ({marks}) ORDER BY task_id,id', task_ids)
