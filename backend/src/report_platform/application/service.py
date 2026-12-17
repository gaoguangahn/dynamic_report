"""编排目录登记、幂等结果上传与启动报告查询，统一事务和数据修订规则。"""

from datetime import datetime, timezone

from report_platform.domain.errors import ReportError
from report_platform.domain.startup import aggregate_samples, convert_records, filter_samples, overview_samples
from .pagination import fingerprint, paginate
from .ports import Store


def now_utc():
    return datetime.now(timezone.utc).isoformat(timespec='microseconds').replace('+00:00', 'Z')


def require(value, name='资源'):
    if value is None:
        raise ReportError('NOT_FOUND', f'{name}不存在', 404)
    return value


def public(row):
    return {key: value for key, value in row.items() if key not in ('registration', 'content_hash')}


class ReportService:
    def __init__(self, store: Store):
        self.store = store

    def register_catalog(self, kind, identity, payload):
        with self.store.transaction(write=True) as repo:
            existing = repo.get_catalog(kind, identity)
            if existing:
                if any(existing[key] != value for key, value in payload.items()):
                    raise ReportError('CATALOG_CONFLICT', '同一目录 ID 已登记不同内容', 409)
                return public(existing), False
            if kind == 'versions':
                require(repo.get_catalog('models', payload['model_code']), '型号')
            return public(repo.add_catalog(kind, identity, payload, now_utc())), True

    def catalog(self, kind, parent=None):
        with self.store.transaction() as repo:
            if kind == 'versions':
                require(repo.get_catalog('models', parent), '型号')
            return {'items': repo.list_catalog(kind, parent), 'next_cursor': None, 'has_more': False}

    @staticmethod
    def _identity(payload, **identities):
        for key, value in identities.items():
            if payload.get(key) is not None and payload[key] != value:
                raise ReportError('IDENTITY_MISMATCH', f'{key} 与 URL 不一致', 422)
            payload[key] = value

    def register_run(self, run_id, payload):
        self._identity(payload, run_id=run_id)
        with self.store.transaction(write=True) as repo:
            existing = repo.get_run(run_id)
            if existing:
                if existing['registration'] != payload:
                    raise ReportError('RUN_CONTENT_CONFLICT', '同一批次 ID 已登记不同内容', 409)
                return public(existing), False
            now = now_utc()
            row = {**payload, 'finished_at': None, 'registration': payload.copy(),
                   'data_revision': 1, 'created_at': now, 'updated_at': now}
            repo.add_run(row)
            return public(row), True

    def register_task(self, run_id, task_id, payload):
        self._identity(payload, run_id=run_id, task_id=task_id)
        with self.store.transaction(write=True) as repo:
            run = require(repo.get_run(run_id), '批次')
            existing = repo.get_task(task_id)
            if existing:
                if existing['registration'] != payload:
                    raise ReportError('TASK_CONTENT_CONFLICT', '同一设备任务 ID 已登记不同内容', 409)
                return public(existing), False
            version = require(repo.find_version(payload['model_code'], payload['version_code']),
                              '已登记的型号/完整版本组合')
            now = now_utc()
            row = {key: payload[key] for key in ('task_id', 'run_id', 'serial', 'started_at', 'status', 'environment')}
            row.update(version_id=version['id'], finished_at=None, registration=payload.copy(),
                       data_revision=1, created_at=now, updated_at=now)
            repo.add_task(row)
            repo.update_run(run_id, {'data_revision': run['data_revision'] + 1, 'updated_at': now})
            return public(row), True

    def patch_state(self, resource, identity, payload, expected_revision):
        with self.store.transaction(write=True) as repo:
            row = require(repo.get_run(identity) if resource == 'run' else repo.get_task(identity))
            if expected_revision != row['data_revision']:
                raise ReportError('PRECONDITION_FAILED', '资源修订已变化', 412)
            if payload.get('finished_at') and payload['finished_at'] < row['started_at']:
                raise ReportError('INVALID_TIME_RANGE', '结束时间不能早于开始时间')
            if all(row[key] == value for key, value in payload.items()):
                return public(row)
            now = now_utc()
            changes = {**payload, 'data_revision': row['data_revision'] + 1, 'updated_at': now}
            if resource == 'run':
                repo.update_run(identity, changes)
            else:
                repo.update_task(identity, changes)
                run = require(repo.get_run(row['run_id']))
                repo.update_run(run['run_id'], {'data_revision': run['data_revision'] + 1, 'updated_at': now})
            return public({**row, **changes})

    def upload_result(self, task_id, payload, expected_hash=None):
        self._identity(payload, task_id=task_id)
        payload.pop('schema_version')
        content_hash = fingerprint(payload)
        with self.store.transaction(write=True) as repo:
            task = require(repo.get_task(task_id), '设备任务')
            run = require(repo.get_run(task['run_id']), '批次')
            existing = repo.get_result(task_id, payload['round'], payload['case_name'])
            if expected_hash is not None and (not existing or expected_hash != existing['content_hash']):
                raise ReportError('PRECONDITION_FAILED', '结果内容已变化或尚不存在', 412)
            duplicate = bool(existing and existing['content_hash'] == content_hash)
            if existing and not duplicate and expected_hash is None:
                raise ReportError('RESULT_CONTENT_CONFLICT', '内容已变化，重解析需要 If-Match', 409)
            if duplicate:
                result_id = existing['id']
            else:
                artifact_ids = {a['artifact_id'] for a in payload['log_result'] + payload['trace_result']}
                others = (row for row in repo.results_for_tasks([task_id]) if not existing or row['id'] != existing['id'])
                if any(a['artifact_id'] in artifact_ids for row in others for a in row['log_result'] + row['trace_result']):
                    raise ReportError('ARTIFACT_IDENTITY_CONFLICT', '产物已在同一任务的其他记录中上传', 409)
                now = now_utc()
                result_id = repo.save_result({**payload, 'content_hash': content_hash, 'updated_at': now},
                                             existing['id'] if existing else None)
                repo.update_task(task_id, {'data_revision': task['data_revision'] + 1, 'updated_at': now})
                repo.update_run(run['run_id'], {'data_revision': run['data_revision'] + 1, 'updated_at': now})
            return ({'id': result_id, 'task_data_revision': task['data_revision'] + (not duplicate),
                     'run_data_revision': run['data_revision'] + (not duplicate), 'duplicate': duplicate},
                    existing is None, content_hash)

    def result(self, task_id, round_number, case_name):
        with self.store.transaction() as repo:
            row = require(repo.get_result(task_id, round_number, case_name), '结果')
            return public(row), row['content_hash']

    def run(self, run_id):
        with self.store.transaction() as repo:
            run = public(require(repo.get_run(run_id), '批次'))
            run['tasks'] = [public(task) for task in repo.tasks_for_run(run_id)]
            return run

    def runs(self, version_id, cursor, limit):
        with self.store.transaction() as repo:
            if version_id:
                require(repo.get_catalog('versions', version_id), '版本')
            runs = repo.list_runs(version_id)
            revisions = {row['run_id']: row['data_revision'] for row in runs}
            page = paginate(runs, {'version_id': version_id, 'limit': limit}, revisions, cursor, limit)
            page['total_count'] = len(runs)
            for index, row in enumerate(page['items']):
                tasks = repo.tasks_for_run(row['run_id'])
                matched = [task['task_id'] for task in tasks if not version_id or task['version_id'] == version_id]
                page['items'][index] = {**public(row), 'matched_task_ids': matched,
                                        'total_device_count': len(tasks), 'matched_device_count': len(matched)}
            return page

    def report(self, query):
        # 目录、任务快照、数据修订和解析 JSON 必须在一个读事务中获取。
        with self.store.transaction() as repo:
            tasks = [require(repo.get_task(identity), f'设备任务 {identity}') for identity in query['task_ids']]
            runs = {task['run_id']: require(repo.get_run(task['run_id'])) for task in tasks}
            revisions = {'tasks': {task['task_id']: task['data_revision'] for task in tasks},
                         'runs': {identity: run['data_revision'] for identity, run in runs.items()}}
            expected = query.get('expected_revisions')
            if expected and (expected['tasks'] != revisions['tasks'] or expected.get('runs') and expected['runs'] != revisions['runs']):
                raise ReportError('REVISION_CHANGED', '所选数据修订已变化，请重新加载', 409, revisions)
            records = repo.results_for_tasks(query['task_ids'])
        samples, warnings = convert_records(tasks, records)
        samples = filter_samples(samples, query['filters'])
        selection = {key: value for key, value in query.items() if key not in ('cursor', 'expected_revisions')}
        if query['view'] == 'detail':
            items = samples
        elif query['view'] == 'aggregate':
            items = aggregate_samples(samples, query['group_by'])
        else:
            items = overview_samples(samples)
        page = paginate(items, selection, revisions, query.get('cursor'), query['limit'])
        incomplete = any(task['status'] != 'completed' for task in tasks) or bool(warnings)
        if not records:
            warnings.append({'code': 'NO_UPLOADED_RESULTS'})
            incomplete = True
        if any(not task['environment'].get('model') or not task['environment'].get('system_version') for task in tasks):
            warnings.append({'code': 'INCOMPLETE_ENVIRONMENT'})
        # 当前尚无预期结果清单，执行完成不等于上传齐全，不能宣称报告 complete。
        completeness = 'partial' if incomplete else 'unknown'
        if not incomplete:
            warnings.append({'code': 'UPLOAD_COMPLETENESS_UNVERIFIED'})
        return {'schema_version': 'report.v1', 'transform_version': 'transform.v1',
                'statistics_version': 'statistics.v1', 'selection': selection, 'revisions': revisions,
                'completeness': completeness, 'quality_warnings': warnings,
                'matched_sample_count': len(samples), **page}
