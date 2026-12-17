"""校验合成契约样例的身份关联、单位转换和五表 DDL 的关键约束。

从仓库根目录运行：python backend/tools/validate_design.py
仅使用 SQLite 内存库，不修改业务数据库；本工具不代替真实数据和 HTTP 黑盒验收。
"""
import hashlib
import json
from pathlib import Path
import sqlite3

BACKEND_ROOT = Path(__file__).resolve().parents[1]
ROOT = BACKEND_ROOT.parent


def main():
    fixture = json.loads((ROOT / 'docs/examples/report_contract_example.json').read_text(encoding='utf-8'))
    run, task, result = (fixture[key] for key in ('run', 'task', 'result'))
    assert task['run_id'] == run['run_id']
    assert result['task_id'] == task['task_id']
    seen = set()
    for artifact in result['log_result'] + result['trace_result']:
        assert artifact['artifact_id'] not in seen
        seen.add(artifact['artifact_id'])
        for metric in artifact['metrics']:
            keys = [sample['sample_key'] for sample in metric['samples']]
            assert len(keys) == len(set(keys))
    raw = result['trace_result'][0]['metrics'][0]['samples'][0]['values']
    displayed = fixture['detail_response']['items'][0]['values']
    # 原始线程状态为纳秒，展示为毫秒；用非整数毫秒样例防止重复转换或截断精度。
    assert raw['thread_states']['running_dur_ns'] / 1_000_000 == displayed['thread_states']['running']
    assert fixture['detail_response']['matched_sample_count'] == len(fixture['detail_response']['items'])

    # 在隔离内存库中验证约束，失败样例不会触碰已有测试记录。
    db = sqlite3.connect(':memory:')
    db.execute('PRAGMA foreign_keys=ON')
    ddl = BACKEND_ROOT / 'src/report_platform/infrastructure/migrations/002_dynamic_model.sql'
    db.executescript(ddl.read_text(encoding='utf-8'))
    def insert(table, row):
        columns = ','.join(row)
        marks = ','.join('?' for _ in row)
        db.execute(f'INSERT INTO {table} ({columns}) VALUES ({marks})', list(row.values()))
    def rejects(label, operation):
        try:
            operation()
        except sqlite3.IntegrityError:
            return
        raise AssertionError(f'Constraint failed to reject: {label}')

    dates = {'created_at': run['started_at'], 'updated_at': run['started_at']}
    insert('device_models', {'model_code': task['model_code'], **dates})
    version = {'id': 'v', 'model_code': task['model_code'], 'version_code': task['version_code'], **dates}
    insert('software_versions', version)
    rejects('duplicate model version', lambda: insert('software_versions', {**version, 'id': 'v2'}))
    insert('test_runs', {**run, 'registration': json.dumps(run), 'data_revision': 1, **dates})
    task_row = {key: task[key] for key in ('task_id', 'run_id', 'serial', 'status', 'started_at')}
    task_row.update(version_id='v', environment=json.dumps(task['environment']),
                    registration=json.dumps(task), data_revision=1, **dates)
    insert('device_tasks', task_row)
    row = {key: result[key] for key in ('task_id', 'round', 'case_name')}
    row.update({key: json.dumps(result[key]) for key in ('execution', 'action_stats', 'log_result', 'trace_result')})
    row.update(content_hash=hashlib.sha256(json.dumps(result, sort_keys=True).encode()).hexdigest(),
               updated_at=dates['updated_at'])
    insert('case_results', row)
    rejects('duplicate result', lambda: insert('case_results', row))
    rejects('orphan task', lambda: insert('case_results', {**row, 'task_id': 'missing'}))
    rejects('round actions', lambda: insert('case_results', {**row, 'case_name': '__round_logs__'}))
    rejects('invalid JSON', lambda: insert('case_results', {**row, 'round': 2, 'trace_result': '{'}))
    rejects('wrong JSON shape', lambda: insert('case_results', {**row, 'round': 2, 'trace_result': '{}'}))
    rejects('deleting referenced run', lambda: db.execute('DELETE FROM test_runs'))
    assert not db.execute('PRAGMA foreign_key_check').fetchall()
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
    assert len(tables) == 5
    print('PASS: contract identity, sample conversion, five-table DDL, and 7 rejection checks')
    db.close()


if __name__ == '__main__':
    main()
