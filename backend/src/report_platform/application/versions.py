"""以运行批次作为报告范围。第一次打开冻结样本，后续补传不会覆盖历史版本。"""
import json
import math
import zlib
from hashlib import sha256
from ..domain.errors import ReportError
from ..domain.report_rows import project
from ..domain.report_summary import calculate

COLUMNS='id,run_id,version_no,name,parent_id,source_revision,created_at'


def insert(db, run, name, revision, parent=None, snapshot=None):
    # 调用者持有 BEGIN IMMEDIATE，编号与排除记录在同一事务提交。
    return db.execute("""INSERT INTO report_versions(run_id,version_no,name,source_revision,parent_id,snapshot)
        SELECT ?,coalesce(max(version_no),-1)+1,?,?,?,? FROM report_versions WHERE run_id=?""",
        (run,name,revision,parent,snapshot,run)).lastrowid


def open_run(db, run):
    records=db.execute("""SELECT c.*,t.serial FROM case_results c JOIN device_tasks t USING(task_id)
        WHERE t.run_id=? ORDER BY c.id""",(run,)).fetchall()
    if not records:
        raise ReportError('NO_RESULTS','该任务还没有测试结果',404)
    revision=sha256(json.dumps([(r['id'],r['serial'],r['content_hash']) for r in records]).encode()).hexdigest()
    original=db.execute('SELECT id FROM report_versions WHERE run_id=? AND source_revision=? AND snapshot IS NOT NULL',
                        (run,revision)).fetchone()
    if not original:
        tables=project(records)
        if not tables:
            raise ReportError('NO_SAMPLES','当前批次没有可用样本')
        insert(db,run,'原始报告',revision,snapshot=zlib.compress(json.dumps(tables,ensure_ascii=False).encode()))
    return db.execute('SELECT id FROM report_versions WHERE run_id=? AND source_revision=? ORDER BY version_no DESC LIMIT 1',
                      (run,revision)).fetchone()[0]


def catalog(db):
    return [dict(r) for r in db.execute("""SELECT DISTINCT r.run_id,r.name,r.started_at,v.model_code
        FROM test_runs r JOIN device_tasks t USING(run_id) JOIN case_results c USING(task_id)
        JOIN software_versions v ON v.id=t.version_id
        WHERE r.status!='running' ORDER BY v.model_code,r.started_at DESC""")]


def listing(db, run):
    return [dict(r) for r in db.execute("""SELECT v.id,v.run_id,v.name,v.parent_id,v.version_no,v.created_at,
        coalesce(c.revision,0) revision,
        (SELECT count(*) FROM report_exclusions e WHERE e.version_id=v.id) excluded_count,
        (SELECT count(*) FROM json_tree(c.edits) WHERE type IN ('integer','real')) edited_count
        FROM report_versions v LEFT JOIN report_changes c ON c.version_id=v.id
        WHERE v.run_id=? ORDER BY v.version_no DESC""",(run,))]


def apply_edits(tables, edits):
    # 仅接受快照中真实存在的数值指标，设备、用例、时间戳与派生列均不可改。
    original = {}
    pending = set(edits)
    for table in tables:
        for row in table['rows']:
            key = row['_id']
            if key not in pending:
                continue
            pending.remove(key)
            original[key] = {}
            for field, value in edits[key].items():
                if (field not in table['measures'] or field == table.get('rowCount')
                        or type(row.get(field)) not in (int, float)
                        or not math.isfinite(value) or value < 0):
                    raise ReportError('INVALID_EDIT', '只允许修改已有的非负数值指标')
                original[key][field] = row[field]
                row[field] = value
    if pending:
        raise ReportError('INVALID_SAMPLE', '修改记录不属于当前报告')
    return original


def load(db, vid, draft=None, edits=None):
    version=db.execute(f'SELECT {COLUMNS} FROM report_versions WHERE id=?',(vid,)).fetchone()
    if not version:
        raise ReportError('NOT_FOUND','报告版本不存在',404)
    snapshot=db.execute('SELECT snapshot FROM report_versions WHERE run_id=? AND source_revision=? AND snapshot IS NOT NULL',
                        (version['run_id'],version['source_revision'])).fetchone()
    tables=json.loads(zlib.decompress(snapshot[0]))
    excluded=set(draft) if draft is not None else {r[0] for r in db.execute(
        'SELECT sample_id FROM report_exclusions WHERE version_id=?',(vid,))}
    if draft is not None and excluded.difference(r['_id'] for t in tables for r in t['rows']):
        raise ReportError('INVALID_SAMPLE','排除记录不属于当前报告',422)
    change = db.execute('SELECT edits FROM report_changes WHERE version_id=?',(vid,)).fetchone()
    if edits is None:
        edits = json.loads(change[0]) if change else {}
    original = apply_edits(tables, edits)
    return version, tables, excluded, edits, original


def view(db, vid, draft=None, edits=None):
    version,tables,excluded,edits,original = load(db,vid,draft,edits)
    metrics,active=calculate(tables,excluded)
    return dict(id=vid,versions=listing(db,version['run_id']),excluded=sorted(excluded),
                edits=edits,original=original,metrics=metrics,
                tables=[dict(t,rows=raw['rows']) for t,raw in zip(active,tables)])


def save(db,vid,name,ids,edits,revision=None):
    version,_,excluded,edits,_ = load(db,vid,ids,edits)
    if revision is None:
        if not name.strip():
            raise ReportError('EMPTY_NAME','请填写报告名称')
        vid=insert(db,version['run_id'],name.strip(),version['source_revision'],vid)
        revision=0
    else:
        if version['parent_id'] is None:
            raise ReportError('ORIGINAL','原始报告请另存为新报告',409)
        current=db.execute('SELECT revision FROM report_changes WHERE version_id=?',(vid,)).fetchone()
        if revision != (current[0] if current else 0):
            raise ReportError('CONFLICT','此报告已被更新，请另存为或重新加载',409)
        db.execute('DELETE FROM report_exclusions WHERE version_id=?',(vid,))
    db.executemany('INSERT INTO report_exclusions VALUES (?,?)',[(vid,key) for key in excluded])
    db.execute('INSERT OR REPLACE INTO report_changes VALUES (?,?,?)',
               (vid,revision+1,json.dumps(edits,allow_nan=False)))
    return vid
