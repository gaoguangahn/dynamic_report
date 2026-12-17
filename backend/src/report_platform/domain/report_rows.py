"""把运行库的采集样本投影成报告明细。身份由采集来源确定，与排序和筛选无关。"""
import json
from hashlib import sha256
from .startup import TIME_TO_MS, THREAD_STATES

START = '启动响应 / 耗时'
CLICK = '应用内点击'
SECTORS = ['R-sectors', 'W-sectors', 'discard-sectors']


def project(records):
    tables = {}
    for record in records:
        sn, loop, case = record['serial'], record['round'], record['case_name']
        context = dict(sn=sn, loop=loop, case=case)
        for artifact in json.loads(record['trace_result']) + json.loads(record['log_result']):
            if artifact.get('parse_status') == 'failed':
                continue
            for metric in artifact.get('metrics', []):
                kind = metric['metric']
                units = metric.get('unit_map', {})
                for sample in metric['samples']:
                    data = sample['values']
                    identity = [record['id'], artifact['kind'], artifact['artifact_id'], kind, sample['sample_key']]

                    def add(module, name, row, fields, method='明细', suffix='', **opts):
                        key = sha256(json.dumps([*identity, suffix]).encode()).hexdigest()
                        table = tables.setdefault((module, name), dict(module=module, name=name,
                            rows=[], measures=[], method=method, dims=list(row), **opts))
                        for field in fields:
                            if field not in table['measures']:
                                table['measures'].append(field)
                        table['rows'].append({**row, **fields, '_id': key})

                    if kind in ('startup_transition', 'click_transition'):
                        start = kind == 'startup_transition'
                        module = START if start else CLICK
                        def ms(k):
                            v = data.get(k)
                            return None if v is None else float(v)*TIME_TO_MS[units.get(k,'ms')]
                        values = dict(ResponseTime=ms('response_time'), SpendTime=ms('spend_time')) if start else dict(
                            dur=ms('launching_dur') if data.get('launching_dur') is not None else ms('response_time'))
                        state = 'thread_states' if start else 'thread_state'
                        for k, v in (data.get(state) or {}).items():
                            if k.removesuffix('_dur_ns') in THREAD_STATES and v is not None:
                                values[k.removesuffix('_dur_ns')+'_dur_ns'] = float(v)*TIME_TO_MS[units.get(state,'ns')]
                        dims = dict(SN=sn, Loop=loop, Case=case, StartType=data.get('startup_type'),
                                    Package=data.get('new_package') or data.get('new_process'),
                                    Activity=data.get('new_activity'), Scene=artifact.get('scene'))
                        add(module, '启动计时' if start else '点击响应', dims, values, '均值',
                            initial='SpendTime' if start else 'dur', tail=['Trace'],
                            defaultDims=['Package'] if start else ['Case','Package','Activity'])
                        tables[module, '启动计时' if start else '点击响应']['rows'][-1]['Trace'] = artifact['name']
                    elif kind in ('parse_animation_jank','parse_fling_jank','parse_fluency_fling_jank'):
                        for i, item in enumerate(data.get('data') or []):
                            edges = item.get('Marks') or []
                            fields = {'Numbers': 1}
                            for j, count in enumerate(item.get('Counts') or []):
                                label = f'Count {j}'
                                if edges and len(edges)+1 == len(item['Counts']):
                                    label = f'{edges[j-1] if j else 0}~{edges[j]} ms' if j<len(edges) else f'>{edges[-1]} ms'
                                fields[label] = count
                            add('性能雷达 BD',item.get('Comment') or kind,
                                dict(**context,Activity=item.get('Name'),Type=item.get('Type')), fields,
                                '合计',i,rowCount='Numbers',defaultDims=['Activity','Type'])
                    elif kind == 'parse_io_stat':
                        stage = 'start' if 'start' in artifact['name'] else 'end' if 'end' in artifact['name'] else '—'
                        add('IO','IOStat',dict(**context,stage=stage,Timestamp=data.get('Timestamp')),
                            {k:v for k,v in data.items() if k!='Timestamp'},'设备汇总',
                            defaultFields=SECTORS,defaultDims=['sn'])
                    elif kind == 'parse_io_measure':
                        for layer in ('fs','blk','scsi'):
                            prefix = 'Latency-'+layer+'.'
                            values = {k[len(prefix):]:v for k,v in data.items() if k.startswith(prefix)}
                            if values:
                                add('IO','IOMeasure · '+layer.upper(),context,values,'慢读比例',layer,
                                    defaultDims=[],ratio=dict(field='慢读比例（>16 ms）',numerator='read(>16ms)',denominator='read_cnt'))
                    elif kind in ('parse_proc_memory','parse_dumpsys_meminfo'):
                        proc = kind=='parse_proc_memory'
                        fields = {k.replace('.', ' · ',1):v for k,v in data.items()}
                        avg = [k for k in fields if k.split(' · ')[-1] in ('MemFree','MemAvailable','Active(anon)',
                            'Inactive(anon)','Active(file)','Inactive(file)','Slab','workingset_refault_anon','workingset_refault_file')]
                        add('内存','用例内存快照' if proc else '轮次内存日志',
                            context if proc else dict(sn=sn,loop=loop),fields,
                            '内存均值' if proc else '明细',defaultFields=avg,defaultDims=[])
                    elif kind == 'parse_adb_log':
                        for k, label in [('startup_res','进程启动'),('kill_res','进程清理'),('iaware_res','iAware')]:
                            for i, line in enumerate(data.get(k) or []):
                                add('自启与清理',label,dict(sn=sn,loop=loop),{},suffix=[k,i],tail=['日志'],initial='日志')
                                tables['自启与清理',label]['rows'][-1]['日志'] = line
                    else:
                        fields = {k:v for k,v in data.items() if isinstance(v,(int,float))}
                        add('其他采集', '退出动效' if kind=='exit_animation' else kind,
                            dict(**context,文件=artifact['name']),fields,tail=['其他字段'],initial=next(iter(fields),'其他字段'))
                        tables['其他采集','退出动效' if kind=='exit_animation' else kind]['rows'][-1]['其他字段'] = json.dumps(
                            {k:v for k,v in data.items() if k not in fields},ensure_ascii=False)
    return list(tables.values())
