"""在内存库验收五表草案和合成请求。运行 python backend/tools/check_report_json_schema.py。"""
import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def example(name):
    return json.loads((ROOT / "docs/examples" / name).read_text(encoding="utf-8"))


def check(db):
    db.executescript((ROOT / "backend/schema/report_json.sqlite.sql").read_text(encoding="utf-8"))
    flow = example("report_flow_requests.json")
    projection = example("report_projection_example.json")
    task, device = flow["task"], flow["device"]
    case, logs = flow["case_result"], flow["round_result"]
    end = flow["task_finish"]
    db.execute("INSERT INTO tasks VALUES (:id,:model_code,:task_name,'running',:started_at,NULL)", task)
    device_id = db.execute(
        "INSERT INTO devices(task_id,serial,version_code,status,environment) VALUES (?,?,?,'running',?)",
        (task["id"], device["serial"], device["version_code"], json.dumps(device["environment"])),
    ).lastrowid
    # 样例约定用例主键为 42，实际上传时由数据库分配。
    db.execute("""INSERT INTO case_results VALUES
        (42, :device_id, :round, :case_name, :status, :started_at, :finished_at,
         :action_stats, :trace_result, :log_result)""",
        {"device_id": device_id, **{k: json.dumps(v) if isinstance(v, (list, dict)) else v
                                   for k, v in case.items()}})
    db.execute("INSERT INTO round_results(device_id,round,log_results) VALUES (?,?,?)",
               (device_id, logs["round"], json.dumps(logs["log_result"])))
    db.execute("""UPDATE devices SET status=:status,duration_seconds=:duration_seconds,
        case_total=:case_total,case_passed=:case_passed WHERE id=:id""", dict(flow["device_finish"], id=device_id))
    db.execute("UPDATE tasks SET status=:status,finished_at=:finished_at WHERE id=:id", dict(end, id=task["id"]))
    db.execute("""INSERT INTO reports(id,task_id,name,rules_version,created_at,updated_at)
        VALUES (17,?,'原始报告','excel-1',?,?)""", (task["id"], end["finished_at"], end["finished_at"]))
    db.commit()

    raw = db.execute("""SELECT c.* FROM case_results c JOIN devices d ON c.device_id=d.id
        WHERE d.task_id=?""", (task["id"],)).fetchone()
    source = json.loads(raw["trace_results"])[0]["data"][0]
    detail = projection["detail"]["rows"][0]
    assert source["response_time"] == detail["response_ms"] != source["launching_dur"]
    assert source["thread_state"]["running_dur_ns"] // 1_000_000 == detail["running_ms"]
    assert json.loads(raw["trace_results"])[0]["scene"] == detail["scene"]
    radar = json.loads(raw["log_results"])[0]["data"]["parse_fluency_fling_jank"]
    count = sum(item["Counts"][1] for item in radar["data"])
    assert round(count * 100 / json.loads(raw["action_stats"])["swipe"], 2) == 33.33
    assert count * 3600 * 1000 / radar["time"] == 60000

    copy = flow["copy"]
    assert copy["edits"][detail["row_id"]]["response_ms"] == projection["preview"]["summary"][0]["value"]
    created = db.execute("""INSERT INTO reports(task_id,name,parent_id,excluded,edits,rules_version,created_at,updated_at)
        SELECT task_id,?,id,?,?,rules_version,created_at,updated_at FROM reports WHERE id=? AND revision=?""",
        (copy["name"], json.dumps(copy["excluded"]), json.dumps(copy["edits"]),
         projection["detail"]["report_id"], copy["revision"]))
    assert created.rowcount == 1
    save = flow["save"]
    update = """UPDATE reports SET edits=?,excluded=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND revision=? AND parent_id IS NOT NULL"""
    args = (json.dumps(save["edits"]), json.dumps(save["excluded"]), created.lastrowid, save["revision"])
    assert db.execute(update, args).rowcount == 1
    assert db.execute(update, args).rowcount == 0
    original, modified = db.execute("SELECT * FROM reports ORDER BY id").fetchall()
    assert original["revision"] == 1 and original["excluded"] == "[]" and original["edits"] == "{}"
    assert modified["revision"] == 2 and json.loads(modified["excluded"]) == [detail["row_id"]]
    assert json.loads(modified["edits"]) == save["edits"]
    assert not db.execute("PRAGMA foreign_key_check").fetchall()
    print("五表建库、样例入库、点击及雷达字段、报告另存与覆盖、过期写入和外键检查通过")


if __name__ == "__main__":
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    try:
        check(connection)
    finally:
        connection.close()
