"""五表库连接、实时读取和报告修订，独立于旧版数据文件。"""
from contextlib import closing, contextmanager
import json
from pathlib import Path
import sqlite3

from ..domain.errors import ReportError


def encode(value):
    try:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(',', ':'))
    except ValueError as exc:
        raise ReportError('INVALID_NUMBER', 'JSON 数值必须有限') from exc


class JsonStore:
    def __init__(self, path):
        self.path = Path(path)

    @contextmanager
    def connect(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            db.execute('PRAGMA foreign_keys=ON')
            db.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
            yield db
            db.commit()
        finally:
            db.close()

    def initialize(self):
        self.path.parent.mkdir(exist_ok=True, parents=True)
        # SQLite 重建被引用的表时需在事务前关闭外键，仅此初始化连接使用。
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('PRAGMA foreign_keys=OFF')
            db.execute('BEGIN IMMEDIATE')
            version = db.execute('PRAGMA user_version').fetchone()[0]
            if version not in (0, 4, 5) or (not version and db.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table'").fetchone()):
                raise RuntimeError('数据库结构不匹配，请指定空库或当前五表库')
            if version < 5:
                scripts = ['006_delete_support.sql']
                if not version:
                    scripts.insert(0, '005_report_json.sql')
                # executescript 会提前提交事务，按完整 SQL 语句执行以支持触发器和失败回滚。
                for name in scripts:
                    statement = ''
                    for line in (Path(__file__).with_name('migrations') / name).read_text(encoding='utf8').splitlines(True):
                        statement += line
                        if sqlite3.complete_statement(statement):
                            db.execute(statement)
                            statement = ''
                    if statement.strip():
                        raise RuntimeError(f'迁移脚本不完整：{name}')
                if db.execute('PRAGMA foreign_key_check').fetchone():
                    raise RuntimeError('报告库外键检查失败，已取消升级')
                db.execute('PRAGMA user_version=5')
            ensure_original(db)


def one(db, query, *args):
    row = db.execute(query, args).fetchone()
    if not row:
        raise ReportError('NOT_FOUND', '未找到任务、设备或报告', 404)
    return dict(row)


def conflict(message):
    raise ReportError('CONFLICT', message, 409)


def put(db, table, key, fields, writable=True):
    # 表名和列名只来自服务端固定映射。相同内容允许重试，即使会话已关闭。
    values = {**key, **fields}
    where = ' AND '.join(f'{k}=?' for k in key)
    old = db.execute(f'SELECT * FROM {table} WHERE {where}', tuple(key.values())).fetchone()
    if old:
        if table=='devices':
            # 完成时追加的排版信息不属于设备注册请求，重新登记时仍按原参数校验。
            env=json.loads(old['environment'])
            env.pop('_result_order',None)
            old=dict(old,environment=encode(env))
        if any(old[k] != v for k,v in values.items()):
            conflict('相同标识已上传不同内容')
        return {'id':old['id'], 'duplicate':True}
    if not writable:
        conflict('任务或设备已经结束')
    db.execute(f"INSERT INTO {table} ({','.join(values)}) VALUES ({','.join('?' for _ in values)})", tuple(values.values()))
    return {'id':one(db, f'SELECT id FROM {table} WHERE {where}', *key.values())['id'], 'duplicate':False}


def device(db, device_id):
    return one(db, """SELECT d.*,t.status task_status FROM devices d JOIN tasks t ON d.task_id=t.id
                      WHERE d.id=?""", device_id)


def finish_device(db, device_id, data):
    current = device(db,device_id)
    order=data.pop('result_order',None)
    env=json.loads(current['environment'])
    if order is not None:
        env['_result_order']=order
    data['environment']=encode(env)
    if current['status']!='running' or current['task_status']!='running':
        if any(current[k]!=v for k,v in data.items()):
            conflict('会话已关闭，不能替换结果')
        return {'id':device_id,'duplicate':True}
    rows = list(db.execute('SELECT round,status FROM case_results WHERE device_id=?',(device_id,)))
    rounds = {r[0] for r in db.execute('SELECT round FROM round_results WHERE device_id=?',(device_id,))}
    missing = sorted({r[0] for r in rows} - rounds)
    if data['status']=='completed' and (missing or len(rows)!=data['case_total']
            or sum(r['status']=='passed' for r in rows)!=data['case_passed']):
        conflict('设备报告未到齐或用例总数、通过数不符，请补传或标记 partial')
    db.execute("""UPDATE devices SET status=:status,environment=:environment,duration_seconds=:duration_seconds,
        case_total=:case_total,case_passed=:case_passed WHERE id=:id""",dict(data,id=device_id))
    return {'id':device_id, 'missing_rounds':missing}


def ensure_original(db, task=None):
    """原始报告只作为实时视图入口。唯一索引保证并行注册和重试共用同一条记录。"""
    db.execute("""INSERT INTO reports(task_id,name,rules_version,created_at,updated_at)
        SELECT id,'原始报告','excel-1',started_at,started_at FROM tasks t
        WHERE (? IS NULL OR t.id=?) AND NOT EXISTS (
            SELECT 1 FROM reports r WHERE r.task_id=t.id AND r.parent_id IS NULL)""", (task,task))


def finish_task(db, task, data):
    row = one(db,'SELECT * FROM tasks WHERE id=?',task)
    if row['status']!='running':
        if any(row[k]!=v for k,v in data.items()):
            conflict('任务已冻结')
        return one(db,'SELECT id report_id FROM reports WHERE task_id=? AND parent_id IS NULL',task)
    states = [r[0] for r in db.execute('SELECT status FROM devices WHERE task_id=?',(task,))]
    if not states or 'running' in states or (data['status']=='completed' and set(states)!={'completed'}):
        conflict('需要先结束设备会话，未完整的任务请标记 partial')
    end = data['finished_at']
    if end < row['started_at']:
        raise ReportError('TIME','结束时间早于开始时间')
    db.execute('UPDATE tasks SET status=?,finished_at=? WHERE id=?',(data['status'],end,task))
    return one(db,'SELECT id report_id FROM reports WHERE task_id=? AND parent_id IS NULL',task)


def catalog(db):
    return [dict(r) for r in db.execute("""SELECT id run_id,task_name name,model_code,started_at,status,
        (SELECT count(*) FROM devices WHERE task_id=tasks.id) device_count
        FROM tasks ORDER BY started_at DESC""")]


def delete_report(db, rid, revision):
    report = one(db, 'SELECT parent_id,revision FROM reports WHERE id=?', rid)
    if report['parent_id'] is None:
        conflict('原始报告不能单独删除')
    if report['revision'] != revision:
        conflict('报告已更新，请刷新后再删除')
    db.execute('DELETE FROM reports WHERE id=?', (rid,))


def delete_task(db, task, original_id):
    # 同名任务甚至重复登记的任务 ID 都不能让旧页面误删新任务。
    original = one(db, 'SELECT id FROM reports WHERE task_id=? AND parent_id IS NULL', task)
    if original['id'] != original_id:
        conflict('任务已重新登记，请刷新后再删除')
    db.execute('DELETE FROM reports WHERE task_id=?', (task,))
    db.execute('DELETE FROM case_results WHERE device_id IN (SELECT id FROM devices WHERE task_id=?)', (task,))
    db.execute('DELETE FROM round_results WHERE device_id IN (SELECT id FROM devices WHERE task_id=?)', (task,))
    db.execute('DELETE FROM devices WHERE task_id=?', (task,))
    db.execute('DELETE FROM tasks WHERE id=?', (task,))


def listing(db, task):
    return [dict(r) for r in db.execute("""SELECT id,task_id run_id,name,parent_id,revision,created_at,updated_at,
        (SELECT status FROM tasks WHERE id=reports.task_id) task_status,
        json_array_length(excluded) excluded_count,
        (SELECT count(*) FROM json_tree(edits) WHERE type IN ('integer','real')) edited_count
        FROM reports WHERE task_id=? ORDER BY id DESC""",(task,))]


def inputs(db, rid):
    report = one(db,'SELECT * FROM reports WHERE id=?',rid)
    task = report['task_id']
    devices = [dict(d) for d in db.execute('SELECT * FROM devices WHERE task_id=? ORDER BY id',(task,))]
    def records(table):
        return [dict(r) for r in db.execute(f"""SELECT c.*,d.serial FROM devices d JOIN {table} c
            ON c.device_id=d.id WHERE d.task_id=? ORDER BY d.id,c.round,c.id""",(task,))]
    return report,devices,records('case_results'),records('round_results')


def save(db, rid, revision, excluded, edits, name=None):
    current = one(db,'SELECT * FROM reports WHERE id=?',rid)
    if current['revision']!=revision:
        conflict('报告已更新，请重新加载后再保存')
    values = encode(sorted(excluded)),encode(edits)
    if name is not None:
        if not name.strip():
            raise ReportError('NAME','报告名称不能为空')
        return db.execute("""INSERT INTO reports(task_id,name,parent_id,excluded,edits,rules_version,created_at,updated_at)
            VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)""",
            (current['task_id'],name.strip(),rid,*values,current['rules_version'])).lastrowid
    cursor = db.execute("""UPDATE reports SET excluded=?,edits=?,updated_at=CURRENT_TIMESTAMP,revision=revision+1
        WHERE id=? AND revision=? AND parent_id IS NOT NULL""",(*values,rid,revision))
    if not cursor.rowcount:
        conflict('原始报告请使用另存为')
    return rid
