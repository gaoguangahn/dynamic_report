"""单次读取设备、用例、轮次，明细标识取自持久化记录及其内部位置。"""
from collections import Counter, defaultdict
from dataclasses import dataclass
import json


@dataclass
class ReportDataset:
    info: dict
    startup: list
    click: list
    logs: dict
    warnings: list


def build_dataset(devices, cases, rounds):
    actions = Counter()
    startup, click, warnings = [], [], []
    logs = defaultdict(list)
    # 上传中的设备尚无最终会话摘要，先按已入库用例计数。
    total = len(cases)
    passed = sum(c['status']=='passed' for c in cases)
    if all(d['case_total'] is not None for d in devices):
        total = sum(d['case_total'] for d in devices)
        passed = sum(d['case_passed'] for d in devices)
    info = dict(devices={}, duration_seconds=max((d['duration_seconds'] for d in devices
                if d['duration_seconds'] is not None),default=None),
                case_summary=dict(total=total,passed=passed,pass_rate=round(passed/total,4) if total else 0))
    # 保留本地报告的设备目录、解析轮次和用例顺序。上传中的设备先按入库顺序展示。
    environments={d['serial']:json.loads(d['environment']) for d in devices}
    orders={sn:env.get('_result_order',{}) for sn,env in environments.items()}
    devices=sorted(devices,key=lambda d:orders[d['serial']].get('testbed','').casefold())
    positions={}
    for i,d in enumerate(devices):
        sn=d['serial']
        rank={}
        for j,r in enumerate(orders[sn].get('rounds',[])):
            rank[r['round']]=(j,{name:n for n,name in enumerate(r['cases'])})
        positions[sn]=(i,rank)
        env=environments[sn]
        info['devices'][d['serial']] = {**{k:env.get(k,'') for k in ('brand','model','mem_total','storage_size')},
                                        'system_version':d['version_code'] or ''}
        if d['status']!='completed':
            warnings.append(f"{d['serial']} 设备状态为 {d['status']}，数据可能不完整")
    def local_position(row):
        index,rank=positions[row['serial']]
        number=row['round']
        group,names=rank.get(number,(len(rank)+number,{}))
        case=names.get(row['case_name'],len(names)+row['id']) if 'case_name' in row else -1
        return index,group,case

    for r in sorted([*cases,*rounds],key=local_position):
        context = dict(serial=r['serial'],round=r['round'],case=r.get('case_name','__round_logs__'))
        prefix = ('c' if 'case_name' in r else 'r') + str(r['id'])
        if 'case_name' in r:
            counts = json.loads(r['action_stats'] or '{}')
            if 'start_app' not in counts:
                counts['start_app'] = counts.get('app_start',0)
            actions.update(counts)
            for i,trace in enumerate(json.loads(r['trace_results'])):
                name = trace.get('trace_name') or ''
                kind = trace.get('metric')
                if trace.get('success') is not True:
                    warnings.append(f'{name} 解析失败')
                    continue
                if kind not in ('startup_transition','click_transition'):
                    continue
                data = trace.get('data') or []
                for j,op in enumerate(data if isinstance(data,list) else [data]):
                    if not isinstance(op,dict) or op.get('error'):
                        continue
                    is_click = kind=='click_transition' or 'CameraPhoto' in name
                    family = 'click' if is_click else 'startup'
                    entry = {**op, **context, 'trace_name':name, 'scene':trace.get('scene') or '',
                             '_id':f'{prefix}.t{i}.{family}.{j}'}
                    if is_click and kind=='startup_transition':
                        entry['new_activity']=op.get('new_activity') or 'UNKNOWN'
                        entry['startup_type']=op.get('startup_type') or 'unknown'
                        entry['new_process'] = op.get('new_process') or op.get('new_package') or 'UNKNOWN'
                    (click if is_click else startup).append(entry)
        for i,log in enumerate(json.loads(r['log_results'])):
            name = log.get('log_name') or log.get('log_file') or ''
            stage = log.get('stage') or ('start' if '_start' in name else 'end' if '_end' in name else '')
            base = dict(context,log_name=name,stage=stage,_id=f'{prefix}.l{i}')
            if log.get('error') or not log.get('success'):
                warnings.append(f'{name} 解析失败或不完整')
            data = log.get('data')
            if not isinstance(data,dict) or not log.get('success'):
                continue
            radar = {}
            for metric,values in data.items():
                if not isinstance(values,dict) or values.get('error'):
                    continue
                if metric in ('parse_animation_jank','parse_fluency_fling_jank','parse_fling_jank'):
                    radar[metric]=values
                else:
                    logs[metric].append({**base,'_id':base['_id']+'.'+metric,'data':values})
            if radar:
                logs['radar'].append(dict(base,result=radar))
    info['action_stats'] = dict(total_start_exit=actions['start_app']+actions['start_pkg']+actions['home'],
        total_panel_opens=actions['open_control']+actions['open_notification'],total_home_slides=actions['home_slide'],
        total_hiboard_slides=actions['hiboard_slide'],total_home_search_slides=actions['home_search_slide'],
        total_swipes=actions['swipe'])
    return ReportDataset(info, startup, click, logs, warnings)
