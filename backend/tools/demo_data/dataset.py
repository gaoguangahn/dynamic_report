"""生成同批次两台设备的合成用例和整轮日志，指标值沿用旧解析器格式。"""

from datetime import datetime, timedelta, timezone
from random import Random

DATASET_VERSION = 'demo.v2'
DEFAULT_SEED = 20261117
APPS = (
    ('camera', '模拟相机', 90, 760),
    ('browser', '模拟浏览器', 125, 1050),
    ('messages', '模拟消息', 75, 540),
    ('video', '模拟视频', 160, 1380),
)
THREAD_SHARES = {
    'running': .24, 'runnable': .06, 'uninterruptible_sleep': .02,
    'interruptible_sleep': .35, 'uninterruptible_io_sleep': .008,
    'uninterruptible_non_io_sleep': .012,
}


def stamp(value: datetime) -> str:
    return value.isoformat(timespec='milliseconds').replace('+00:00', 'Z')


MODEL = 'DEMO-BVL-AN00'
VERSION = 'DEMO 1.0.0 (BVL-AN00)'
RUN_ID = 'demo-metrics-run'
VERSION_ID = 'demo-bvl-an00-v1'


def metric(name, values, units=None):
    return {'metric': name, 'unit_map': units or {},
            'samples': [{'sample_key': 'sample-001', 'values': values}]}


def artifact(prefix, key, filename, kind, stage, time, metrics, *, scene=None, status='success', errors=(), end=None):
    identity = f'{prefix}-{key}'
    return {
        'artifact_id': identity, 'name': filename, 'kind': kind, 'scene': scene, 'stage': stage,
        'captured_at': stamp(time), 'parse_status': status, 'errors': list(errors),
        'coverage': {'coverage_id': identity, 'start': stamp(time), 'end': stamp(end), 'unit': 's'} if end else None,
        'parser': {'name': 'demo-dynamic', 'version': DATASET_VERSION}, 'metrics': metrics,
    }


def execution(start, end, status='passed'):
    return {'status': status, 'started_at': stamp(start), 'finished_at': stamp(end), 'error': None}


def case_logs(prefix, start, end, activity, device, index):
    base = 8000 + device * 2000 + index * 100
    counts = [60 + index, 3 + device, 1, 0]
    marks = [17, 33, 50]
    radar = []
    for name, comment, type_name in (
        ('animation_jank', 'ANIMATION_JANK_FRAME', 'HOME_TO_APP_ANIMATION'),
        ('fling_jank', 'FLING_JANK_FRAME', 'FLING'),
        ('fluency_fling_jank', 'FLUENCY_FLING_JANK_FRAME', 'FLING'),
    ):
        values = {'time': int((end - start).total_seconds()),
                  'data': [{'Comment': comment, 'Name': activity, 'Type': type_name,
                            'Marks': marks, 'Counts': counts}]}
        radar.append(metric(f'parse_{name}', values, {'time': 's', 'Marks': 'ms', 'Counts': 'count'}))
    io_measure = {}
    for layer, factor in (('fs', 3), ('blk', 2), ('scsi', 1)):
        io_measure.update({f'Latency-{layer}.{key}': value * factor for key, value in {
            'read_cnt': 130, 'write_cnt': 44, 'other_cnt': 9, 'all_cnt': 183,
            'read(4~8ms)': 16, 'write(4~8ms)': 7, 'read(8~16ms)': 5,
            'write(8~16ms)': 2, 'read(>16ms)': index + 1, 'write(>16ms)': 1,
        }.items()})
    logs = [
        artifact(prefix, 'radar', f'actionstats_{(end - start).seconds}.txt', 'log', 'end', start, radar, end=end),
        artifact(prefix, 'io-measure', 'io_measure.txt', 'log', 'end', start,
                 [metric('parse_io_measure', io_measure)], end=end),
    ]
    for stage, when, delta in (('start', start, 0), ('end', end, 1)):
        io = dict(zip(
            ('Read-cnt', 'Rmerge-cnt', 'R-sectors', 'Read-ms', 'Write-cnt', 'Wmerge-cnt',
             'W-sectors', 'Write-ms', 'inflat-IO', 'IO-time', 'IO-weighted-ms', 'Discard-cnt',
             'discard-merge-cnt', 'discard-sectors', 'discard-ms', 'flush-cnt', 'flush-ms'),
            map(str, (base, 0, base * 8 + delta * 128, base // 3, base // 2, 0,
                      base * 4 + delta * 64, base // 5, 0, base // 3,
                      base // 2, 1, 0, 8, 2, 0, 0)),
        ))
        io['Timestamp'] = int(when.timestamp())
        mem = {'/proc/meminfo.MemTotal': 12400000, '/proc/meminfo.MemAvailable': 6300000 - base * 40 - delta * 28000,
               '/proc/vmstat.direct_reclaim': device + delta, '/proc/vmstat.pgpgin': str(base + delta),
               '/proc/pressure/memory.some_avg10': 0.05 + delta * 0.15}
        logs.extend((
            artifact(prefix, f'io-stat-{stage}', f'io_stat_{stage}_{io["Timestamp"]}.txt', 'log', stage, when,
                     [metric('parse_io_stat', io, {'Timestamp': 's', 'R-sectors': 'sector', 'W-sectors': 'sector'})]),
            artifact(prefix, f'memory-{stage}', f'proc_memory_{stage}.txt', 'log', stage, when,
                     [metric('parse_proc_memory', mem, {'/proc/meminfo.MemAvailable': 'kB'})]),
        ))
    return logs


def round_logs(task_id, number, start, end):
    prefix = f'r{number}-round'
    date = start.strftime('%m-%d %H:%M:%S')
    startup = [f'{date}.101  123  456 I ActivityManager: Start proc 4321:com.demo.browser/u0a105 for service {{com.demo.browser/.SyncService}}']
    iaware = [f'{date}.100  123  456 I AwareLog: AppStart: req: service, pkg: com.demo.browser']
    raw_events = {'kill_res': [f'{date}.201  123  456 I ActivityManager: Killing 4321:com.demo.browser/u0a105 (adj 900): cached'],
                  'startup_res': startup, 'iaware_res': iaware, 'merge_res': startup + iaware}
    logs = [
        artifact(prefix, 'adb', 'AdbLog.txt', 'log', 'round', start, [metric('parse_adb_log', raw_events)], end=end),
        artifact(prefix, 'jank', 'JankRaw.log', 'log', 'round', start, [
            metric('parse_jank_log', {'logcat日志.lmkd': 1, 'logcat日志.JLOG475': 2,
                                      'logcat日志.JLOG480': 0, 'type_jank': ['68', '106']})], end=end),
        artifact(prefix, 'dumpsys', 'DumpsysMeminfo.txt', 'log', 'end', end, [
            metric('parse_dumpsys_meminfo', {'dumpsys meminfo.FreeRAM': '5,108,480K',
                                            'dumpsys meminfo.GPU_private': '20480K',
                                            'dumpsys meminfo.ZRAM_swap': '120832K'})]),
    ]
    return {'schema_version': 'report.v1', 'task_id': task_id, 'round': number,
            'case_name': '__round_logs__', 'execution': execution(start, end), 'action_stats': None,
            'trace_result': [], 'log_result': logs}


def build_dataset(seed: int = DEFAULT_SEED) -> dict:
    rng = Random(seed)
    started = datetime(2026, 11, 24, 1, tzinfo=timezone.utc)
    finished = started + timedelta(minutes=15)
    run = {'payload': {'run_id': RUN_ID, 'name': '模拟报告 · 动态模型双设备',
                       'note': '相同版本的两台模拟设备，每台执行三轮。',
                       'started_at': stamp(started)},
           'tasks': [], 'finished_at': stamp(finished)}
    for device in range(2):
        task_id = f'{RUN_ID}-d{device + 1}'
        task = {'payload': {
            'run_id': RUN_ID, 'task_id': task_id, 'serial': f'DEMO-BVL-{device + 1:03d}',
            'model_code': MODEL, 'version_code': VERSION, 'started_at': stamp(started),
            'environment': {
                'synthetic': True, 'brand': 'DEMO', 'model': MODEL, 'system_version': VERSION,
                'memory': '12 GiB', 'storage': '256 GiB', 'tool_version': DATASET_VERSION,
                'applications': [{'package_name': f'com.demo.{key}', 'version_name': '1.0.0',
                                  'version_code': '100'} for key, *_ in APPS],
            },
        }, 'results': []}
        run['tasks'].append(task)
        for number, startup_type in enumerate(('cold', 'warm', 'hot'), 1):
            round_start = started + timedelta(minutes=(number - 1) * 5)
            for index, (app, title, base_response, base_spend) in enumerate(APPS):
                start = round_start + timedelta(seconds=index * 35 + 5)
                end = start + timedelta(seconds=12)
                prefix = f'r{number}-{app}'
                package = f'com.demo.{app}'
                activity = f'{package}.{("DetailActivity" if number == 2 else "MainActivity")}'
                response = int(base_response + device * 12 + rng.uniform(-12, 12))
                spend = int(base_spend * (1, .62, .30)[number - 1] + device * 15 + rng.uniform(-30, 30))
                if app == 'video' and number == 1 and device:
                    response, spend = 450, 3200
                states = {key + '_dur_ns': int(spend * share * 1_000_000) for key, share in THREAD_SHARES.items()}
                partial = number == 2 and app == 'camera' and device == 1
                animation = {'animator_fps': 120, 'animation_frames': [8.33, 8.34, 16.67, 8.33],
                             'transaction_frames': [8.33, 16.67, 8.33]}
                trace_ns = (number * 1000 + index * 35) * 1_000_000_000
                startup = {'new_package': package, 'new_activity': activity, 'op_start': trace_ns,
                           'startup_type': 'unknown' if number == 3 and app == 'messages' else startup_type,
                           'response_time': None if partial else response, 'spend_time': spend,
                           'thread_states': states, **animation}
                traces = [
                    artifact(prefix, 'launch', f'{prefix}__AppLaunch.pftrace', 'trace', 'case', start, [
                        metric('startup_transition', startup, {'response_time': 'ms', 'spend_time': 'ms',
                               'thread_states': 'ns', 'op_start': 'ns', 'animation_frames': 'ms',
                               'transaction_frames': 'ms'})],
                        scene=title, status='partial' if partial else 'success',
                        errors=['模拟：启动首帧缺失'] if partial else []),
                    artifact(prefix, 'click', f'{prefix}__AppClick.pftrace', 'trace', 'case',
                             start + timedelta(seconds=4), [metric('click_transition',
                         {'new_process': package, 'new_activity': f'{package}.DetailActivity',
                          'op_start': trace_ns + 4_000_000_000, 'startup_type': 'hot',
                          'response_time': 72 + index * 11, 'launching_dur': 87.2 + index * 11,
                          'wmshell': app == 'camera', 'thread_state': states},
                         {'response_time': 'ms', 'launching_dur': 'ms', 'thread_state': 'ns', 'op_start': 'ns'})], scene=title),
                    artifact(prefix, 'exit', f'{prefix}__AppExit.pftrace', 'trace', 'case',
                             start + timedelta(seconds=8), [metric('exit_animation',
                         {'name': activity, 'op_start': trace_ns + 8_000_000_000,
                          'animator_time': 310.25 + device * 8, **animation},
                         {'animator_time': 'ms', 'op_start': 'ns', 'animation_frames': 'ms',
                          'transaction_frames': 'ms'})], scene=title),
                ]
                task['results'].append({
                    'schema_version': 'report.v1', 'task_id': task_id, 'round': number,
                    'case_name': f'test_dynamic[{app}]', 'execution': execution(start, end),
                    'action_stats': {'click': 1, 'swipe': 2, 'start_app': 1, 'home': 1},
                    'log_result': case_logs(prefix, start, end, activity, device, index), 'trace_result': traces,
                })
            task['results'].append(round_logs(task_id, number, round_start, round_start + timedelta(minutes=5)))
    return {'dataset_version': DATASET_VERSION, 'seed': seed, 'models': [MODEL],
            'versions': [{'id': VERSION_ID, 'payload': {'model_code': MODEL, 'version_code': VERSION}}],
            'runs': [run]}
