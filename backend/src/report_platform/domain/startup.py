"""将启动解析样本转换成网站明细，并提供筛选、分组及总览统计。"""

from collections import defaultdict
from datetime import datetime
from hashlib import sha256
import json

from .statistics import distribution, summarize

THREAD_STATES = (
    'running', 'runnable', 'uninterruptible_sleep', 'interruptible_sleep',
    'uninterruptible_io_sleep', 'uninterruptible_non_io_sleep',
)
TIME_TO_MS = {'ns': .000001, 'us': .001, 'ms': 1, 's': 1000}


def convert_records(tasks: list[dict], records: list[dict]) -> tuple[list[dict], list[dict]]:
    task_map = {task['task_id']: task for task in tasks}
    rows, warnings = [], []
    for record in records:
        task = task_map[record['task_id']]
        applications = task['environment'].get('applications') or []
        apps = {app['package_name']: app for app in applications}
        for artifact in sorted(record['trace_result'], key=lambda item: item['artifact_id']):
            if artifact['parse_status'] != 'success':
                warnings.append({'code': 'ARTIFACT_PARSE_INCOMPLETE', 'result_id': record['id'],
                                 'artifact_id': artifact['artifact_id']})
            if artifact['parse_status'] == 'failed':
                continue
            for metric in sorted(artifact['metrics'], key=lambda item: item['metric']):
                if metric['metric'] != 'startup_transition':
                    continue
                for sample in sorted(metric['samples'], key=lambda item: item['sample_key']):
                    raw, unit_map = sample['values'], metric['unit_map']
                    package = raw.get('new_package')
                    app = apps.get(package, {})
                    raw_type = raw.get('startup_type')
                    start_type = (raw_type or '').strip().lower()
                    # 未知类型仍属于 all，不默认为冷启动，也不从总览丢弃。
                    if start_type not in ('cold', 'warm', 'hot'):
                        start_type = 'unknown'
                    states = dict.fromkeys(THREAD_STATES)
                    for key, value in (raw.get('thread_states') or {}).items():
                        state = key.removesuffix('_dur_ns')
                        states[state] = value * TIME_TO_MS[unit_map['thread_states']] if value is not None else None
                    values = {name: raw.get(name) * TIME_TO_MS[unit_map[name]]
                              if raw.get(name) is not None else None
                              for name in ('response_time', 'spend_time')}
                    values['thread_states'] = states
                    identity = [task['task_id'], record['round'], record['case_name'], artifact['artifact_id'],
                                metric['metric'], sample['sample_key']]
                    rows.append({
                        'sample_id': sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest(),
                        'source': {'task_id': task['task_id'], 'result_id': record['id'],
                                   'artifact_id': artifact['artifact_id'], 'metric': metric['metric'],
                                   'sample_key': sample['sample_key']},
                        'dimensions': {
                            'run_id': task['run_id'], 'task_id': task['task_id'], 'serial': task['serial'],
                            'version_id': task['version_id'], 'case_name': record['case_name'],
                            'round': record['round'],
                            'scene': artifact['scene'], 'trace_name': artifact['name'],
                            'captured_at': artifact['captured_at'], 'package_name': package,
                            'app_version': app.get('version_code') or app.get('version_name'),
                            'activity': raw.get('new_activity'), 'startup_type': start_type,
                            'raw_startup_type': raw_type,
                        },
                        'values': values,
                        'units': {'response_time': 'ms', 'spend_time': 'ms', 'thread_states': 'ms'},
                        'quality': {'status': 'valid' if artifact['parse_status'] == 'success' else 'partial',
                                    'warnings': []},
                    })
    return rows, warnings


def filter_samples(samples: list[dict], filters: dict) -> list[dict]:
    dimensions = {'rounds': 'round', 'case_names': 'case_name', 'package_names': 'package_name',
                  'activities': 'activity', 'startup_types': 'startup_type'}
    selected = []
    for sample in samples:
        dims = sample['dimensions']
        if any(values and dims[field] not in values for name, field in dimensions.items()
               if (values := filters.get(name)) is not None):
            continue
        period = filters.get('time_range')
        if period:
            if not dims['captured_at']:
                continue
            timestamp = datetime.fromisoformat(dims['captured_at'])
            if period.get('start') and timestamp < datetime.fromisoformat(period['start']):
                continue
            if period.get('end') and timestamp >= datetime.fromisoformat(period['end']):
                continue
        selected.append(sample)
    return selected


def aggregate_samples(samples: list[dict], group_by: list[str]) -> list[dict]:
    groups = defaultdict(list)
    if not group_by:
        groups[()] = []
    for sample in samples:
        groups[tuple(sample['dimensions'][name] for name in group_by)].append(sample)
    result = []
    for key, rows in groups.items():
        metrics = ['response_time', 'spend_time']
        states = dict.fromkeys(THREAD_STATES)
        for row in rows:
            states.update(dict.fromkeys(row['values']['thread_states']))
        metrics += ['thread_states.' + name for name in states]
        for metric in metrics:
            values = [row['values']['thread_states'].get(metric.split('.', 1)[1])
                      if metric.startswith('thread_states.') else row['values'][metric] for row in rows]
            result.append({'dimensions': dict(zip(group_by, key)), 'metric': metric, 'unit': 'ms',
                           'statistics': summarize(values), 'rate': None, 'coverage': None})
    return result


def overview_samples(samples: list[dict]) -> list[dict]:
    cards = aggregate_samples(samples, [])
    for card in cards:
        metric = card['metric']
        if metric in ('response_time', 'spend_time'):
            marks = (155, 245, 390) if metric == 'response_time' else (1000, 2000, 3000)
            card['distribution'] = distribution([row['values'][metric] for row in samples], marks)
    return cards
