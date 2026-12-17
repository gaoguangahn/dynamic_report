"""通过 HTTP 登记演示目录、批次和启动结果，方便前端联调；重复执行保持幂等。

先启动后端，再从 backend 目录运行：python tools/load_demo.py
所有数据均来自 docs/examples 的合成样例，使用 DEMO 标识，不是实机结果。
"""

import argparse
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, ProxyHandler


def main():
    parser = argparse.ArgumentParser(description='加载合成启动报告演示数据')
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    args = parser.parse_args()
    example = json.loads((Path(__file__).resolve().parents[2] / 'docs/examples/report_contract_example.json').read_text(encoding='utf-8'))
    opener = build_opener(ProxyHandler({}))

    def send(method, path, body):
        request = Request(args.base_url.rstrip('/') + path, method=method,
                          data=json.dumps(body, ensure_ascii=False).encode(),
                          headers={'Content-Type': 'application/json'})
        try:
            with opener.open(request, timeout=10) as response:
                return json.load(response)
        except HTTPError as exc:
            raise SystemExit(f'HTTP {exc.code}: {exc.read().decode()}') from exc

    task, run, result = (example[name] for name in ('task', 'run', 'result'))
    send('PUT', f'/api/v2/catalog/models/{task["model_code"]}', None)
    send('PUT', '/api/v2/catalog/versions/v-demo', {'model_code': task['model_code'], 'version_code': task['version_code']})
    send('PUT', f'/api/v2/runs/{run["run_id"]}', run)
    send('PUT', f'/api/v2/runs/{run["run_id"]}/tasks/{task["task_id"]}', task)
    send('PUT', f'/api/v2/tasks/{task["task_id"]}/results', result)
    report = send('POST', '/api/v2/reports/query', {'task_ids': [task['task_id']], 'view': 'aggregate'})
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
