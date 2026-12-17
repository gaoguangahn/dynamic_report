"""生成前端联调用的独立 SQLite 演示库，经真实 HTTP 写入并验收后导出。

从仓库根目录运行：backend/.venv/Scripts/python.exe backend/tools/create_demo_db.py
默认生成 backend/data/demo-two-tasks.sqlite 及配套 manifest；已有目标文件不会被覆盖。
"""

import argparse
import json
from pathlib import Path
import shutil
import sqlite3
import sys
from urllib.parse import urlencode
from uuid import uuid4

from demo_data.dataset import DEFAULT_SEED, build_dataset
from demo_data.http_client import BACKEND, running_backend


def check(condition, message):
    if not condition:
        raise RuntimeError(f'演示数据黑盒验收失败：{message}')


def report(client, task_ids, **options):
    return client.call('POST', '/api/v2/reports/query', {'task_ids': task_ids, 'limit': 1000, **options})


def write_dataset(client, data):
    for model_code in data['models']:
        client.call('PUT', f'/api/v2/catalog/models/{model_code}')
    for item in data['versions']:
        client.call('PUT', f'/api/v2/catalog/versions/{item["id"]}', item['payload'])
    for run in data['runs']:
        run_id = run['payload']['run_id']
        client.call('PUT', f'/api/v2/runs/{run_id}', run['payload'])
        for task in run['tasks']:
            task_id = task['payload']['task_id']
            registered = client.call('PUT', f'/api/v2/runs/{run_id}/tasks/{task_id}', task['payload'])
            task_revision = registered['data_revision']
            for result in task['results']:
                response = client.call('PUT', f'/api/v2/tasks/{task_id}/results', result)
                task_revision = response['task_data_revision']
            client.call('PATCH', f'/api/v2/tasks/{task_id}', {
                'status': 'completed', 'finished_at': run['finished_at'],
            }, {'If-Match': f'"{task_revision}"'})
        current = client.call('GET', f'/api/v2/runs/{run_id}')
        client.call('PATCH', f'/api/v2/runs/{run_id}', {
            'status': 'completed', 'finished_at': run['finished_at'],
        }, {'If-Match': f'"{current["data_revision"]}"'})
        print(f'已写入 {run_id}', flush=True)


def verify_dataset(client, data) -> dict:
    """验证型号导航、按用例查询、原始指标回读以及幂等上传。"""
    run = data['runs'][0]
    task_ids = [task['payload']['task_id'] for task in run['tasks']]
    models = client.call('GET', '/api/v2/catalog/models')['items']
    check([item['model_code'] for item in models] == data['models'], '型号目录')
    versions = client.call('GET', f'/api/v2/catalog/versions?model_code={data["models"][0]}')['items']
    check([item['id'] for item in versions] == [item['id'] for item in data['versions']], '完整版本目录')
    listing = client.call('GET', f'/api/v2/runs?version_id={versions[0]["id"]}')
    check(listing['total_count'] == 1 and listing['items'][0]['matched_task_ids'] == task_ids, '批次含两个设备任务')
    records = [record for task in run['tasks'] for record in task['results']]
    details = report(client, task_ids)
    check(details['matched_sample_count'] == 24, '启动样本总数')
    filtered = report(client, task_ids, filters={'case_names': ['test_dynamic[camera]'], 'startup_types': ['cold']})
    check(filtered['matched_sample_count'] == 2, '用例名和启动类型组合筛选')
    aggregate = report(client, task_ids, view='aggregate')
    response = next(row for row in aggregate['items'] if row['metric'] == 'response_time')
    check(response['statistics']['count'] == 23, '缺失响应不计入统计')
    check(any(w['code'] == 'ARTIFACT_PARSE_INCOMPLETE' for w in details['quality_warnings']), '部分解析提示')
    first_page = report(client, task_ids, limit=5)
    second_page = report(client, task_ids, limit=5, cursor=first_page['next_cursor'])
    check(not ({item['sample_id'] for item in first_page['items']} &
               {item['sample_id'] for item in second_page['items']}), '启动分页不重复')
    kinds = set()
    for task in run['tasks']:
        for record in (task['results'][0], task['results'][4]):
            endpoint = f'/api/v2/tasks/{record["task_id"]}/results'
            params = urlencode({'round': record['round'], 'case_name': record['case_name']})
            saved = client.call('GET', f'{endpoint}?{params}')
            for key in ('trace_result', 'log_result'):
                expected = {metric['metric']: metric['samples'] for item in record[key] for metric in item['metrics']}
                actual = {metric['metric']: metric['samples'] for item in saved[key] for metric in item['metrics']}
                check(expected == actual, f'{record["case_name"]} {key} 指标按原值回读')
                kinds.update(actual)
    record = records[0]
    duplicate = client.call('PUT', f'/api/v2/tasks/{record["task_id"]}/results', record)
    check(duplicate['duplicate'] and duplicate['id'] == details['items'][0]['source']['result_id'], '重传复用原 ID')
    check(report(client, task_ids)['revisions'] == details['revisions'], '重传不推进数据修订')
    return {'models': len(models), 'versions': len(versions), 'runs': 1, 'tasks': len(task_ids),
            'case_results': len(records), 'queryable_startup_samples': details['matched_sample_count'],
            'stored_metric_types': sorted(kinds)}


def main():
    # Windows 管道输出统一为 UTF-8，保证中文进度和错误信息可读。
    sys.stdout.reconfigure(encoding='utf-8')
    sys.stderr.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description='生成供前端展示的多场景模拟数据库')
    parser.add_argument('--db', type=Path, default=BACKEND / 'data' / 'demo-two-tasks.sqlite')
    parser.add_argument('--seed', type=int, default=DEFAULT_SEED)
    args = parser.parse_args()
    target = args.db.resolve()
    manifest_path = target.with_suffix('.manifest.json')
    if target.exists() or manifest_path.exists():
        parser.exit(1, f'目标已存在，不会覆盖：{target}\n可直接启动该库，或用 --db 指定新的文件路径。\n')
    data = build_dataset(args.seed)
    workdir = BACKEND / 'outputs' / 'demo-build' / uuid4().hex
    workdir.mkdir(parents=True)
    staged = workdir / 'source.sqlite'
    with running_backend(staged, workdir) as client:
        write_dataset(client, data)
        counts = verify_dataset(client, data)

    # SQLite backup 导出完整快照，避免仅复制主文件而漏掉 WAL 中已提交的数据。
    exported = workdir / 'export.sqlite'
    source, destination = sqlite3.connect(staged), sqlite3.connect(exported)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    target.parent.mkdir(parents=True, exist_ok=True)
    # 独占创建只发布新文件，永远不覆盖已有的联调库或用户测试库。
    with target.open('xb') as output, exported.open('rb') as input_file:
        shutil.copyfileobj(input_file, output)
    run = data['runs'][0]
    task_ids = [task['payload']['task_id'] for task in run['tasks']]
    manifest = {
        'notice': '全部为模拟数据，仅用于开发和演示，不代表真实设备性能。',
        'dataset_version': data['dataset_version'], 'seed': args.seed, 'counts': counts,
        'recommended_query': {'task_ids': task_ids, 'module': 'startup', 'view': 'detail'},
        'report': {'run_id': run['payload']['run_id'], 'version_id': data['versions'][0]['id'],
                   'task_ids': task_ids},
    }
    with manifest_path.open('x', encoding='utf-8') as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
        handle.write('\n')
    print(json.dumps({'database': str(target), 'manifest': str(manifest_path), 'counts': counts,
                      'http_verification': 'passed'}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
