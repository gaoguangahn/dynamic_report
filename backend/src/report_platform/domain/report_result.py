"""统一生成网页数据与 Excel 输入。排除和数值修改仅应用在本次请求的副本上。"""
from dataclasses import dataclass, field
import json
import math
import re
from pathlib import Path

from .errors import ReportError
from .report_dataset import ReportDataset
from .excel_rules import startup_processor, click_processor, radar, memory_io, io_stat, adb_log
from .excel_rules.summary import Summary

APP_MAP = json.loads(Path(__file__).with_name('excel_rules').joinpath('app_map.json').read_text(encoding='utf-8-sig'))
THREADS = list(startup_processor.THREAD_STATE_COLUMNS)
MEMORY = {'MemAvailable','MemFree','Active(anon)','Inactive(anon)','Active(file)','Inactive(file)',
          'Slab','workingset_refault_anon','workingset_refault_file'}


def numeric(v):
    if type(v) is str:
        try:
            v = float(v)
        except ValueError:
            return None
    if type(v) in (int,float) and math.isfinite(v):
        return int(v) if int(v)==v else v
    return None


@dataclass
class ReportResult:
    excluded: set
    edits: dict
    original: dict = field(default_factory=dict)
    tables: dict = field(default_factory=dict)
    sheets: dict = field(default_factory=dict)
    summary: dict = field(default_factory=dict)
    seen: set = field(default_factory=set)
    metrics: list = field(default_factory=list)
    header: dict = field(default_factory=dict)
    totals: dict = field(default_factory=dict)

    def row(self, module, name, key, dims, values, method='明细', integer=False, **attrs):
        t = self.tables.setdefault(name,dict(module=module,name=name,dims=list(dims),measures=[],
                                             rows=[],method=method,**attrs))
        for k in values:
            if k not in t['measures']:
                t['measures'].append(k)
        if key:
            if key in self.seen:
                raise ReportError('DUPLICATE','来源行重复')
            self.seen.add(key)
            for k,v in self.edits.get(key,{}).items():
                if (k not in values or numeric(values[k]) is None or k==t.get('rowCount')
                        or v<0 or v>1e18 or not math.isfinite(v) or (integer and int(v)!=v)):
                    raise ReportError('INVALID_EDIT','该列不可改或数值超出范围，计数应为非负整数')
                self.original.setdefault(key,{})[k]=values[k]
                values[k]=int(v) if integer else v
        row = {**dims,**values}
        if key:
            row['_id']=key
        t['rows'].append(row)
        return row

    def collect(self, name, result):
        self.sheets[name]=result['sheets_data']
        self.summary.update(result['summary_data'])


def timing(result, dataset, click):
    records = dataset.click if click else dataset.startup
    if not records:
        # 本地生成器也会运行无样本的模块，由各工作表决定保留空表还是跳过。
        empty = click_processor.process_all_click_data([]) if click else startup_processor.process_all_startup_data([],APP_MAP)
        result.collect('click' if click else 'startup',empty)
        return
    detail = click_processor._process_click_detail if click else startup_processor._process_detail
    rows,_ = detail(records)
    fields = (['dur'] if click else ['ResponseTime','SpendTime']) + THREADS
    dims = ['Case','Package','Activity','SN','Loop','Scene','Type'] if click else [
        'Package','StartType','Activity','SN','Loop','Case','Scene']
    valid=[]
    for record, raw in zip(records,rows,strict=True):
        key=record['_id']
        options = {'initial':'dur','defaultDims':dims[:3],'context':['SN','Loop','Case','Type','Package','Activity','Scene']} if click else {
            'initial':'SpendTime','defaultDims':['Package']}
        row=result.row('应用内点击' if click else '启动响应 / 耗时','点击响应' if click else '启动分析',
                       key,{k:raw.get(k) for k in dims},{k:raw.get(k) for k in fields},'均值',tail=['Trace'],**options)
        row['Trace']=raw.get('Trace')
        if key not in result.excluded:
            valid.append(dict(record,_changes=result.edits.get(key,{})))
    if click:
        result.collect('click',click_processor.process_all_click_data(valid))
    else:
        result.collect('startup',startup_processor.process_all_startup_data(valid,APP_MAP))


def radar_rows(result, files):
    schemas={}
    for item in files:
        for metric,block in item['result'].items():
            if metric=='parse_fling_jank':
                continue
            anim=metric=='parse_animation_jank'
            keep=[]
            for i,entry in enumerate(block.get('data') or []):
                key=f"{item['_id']}.{metric}.{i}"
                counts, marks = entry['Counts'],entry['Marks']
                if len(counts)!=len(marks) or not marks or schemas.setdefault(metric,marks)!=marks:
                    raise ReportError('RADAR_BUCKETS','同类雷达分档不一致，不能按序号合并')
                labels=radar.parse_marks(marks)
                dims=dict(sn=item['serial'],loop=item['round'],case=item['case'],
                          Activity=radar.normalize_activity_string((entry.get('Name') or '').split('@')[0]))
                if anim:
                    dims['Type']=entry.get('Type','')
                row=result.row('性能雷达 BD','动效 ANIMATOR' if anim else '滑动 FLUENCY',key,dims,
                               {'Numbers':1,**dict(zip(labels,counts))},'合计',True,
                               defaultDims=['Activity','Type'] if anim else ['Activity'],rowCount='Numbers')
                if key not in result.excluded:
                    keep.append(dict(entry,Counts=[row[k] for k in labels]))
            # 即使所有条目都被排除，仍保留原日志的覆盖时长。
            block['data']=keep
    result.collect('radar',radar.process_all_radar_data(files))


def memory_rows(result, logs):
    for metric in ('parse_proc_memory','parse_dumpsys_meminfo','parse_jank_log'):
        kept=[]
        for item in logs[metric]:
            proc = metric=='parse_proc_memory'
            dims=dict(sn=item['serial'],loop=item['round'])
            if proc:
                dims.update(case=item['case'],stage=item['stage'])
            data=item['data']
            groups=[{},{}]
            for k,v in data.items():
                if '.' not in k:
                    continue
                label=k.replace('.',' · ',1)
                counter=k.endswith(('.lmkd','.am_kill','kswapd_high_wmark_hit_quickly','kswapd_low_wmark_hit_quickly'))
                if metric=='parse_jank_log' and not counter:
                    continue
                # dumpsys 的 Free RAM 可能带千分位、K 后缀和括号说明，网页用 KiB 数值。
                if k.startswith('dumpsys meminfo.') and isinstance(v,str):
                    match=re.match(r'^\s*(-?[\d,]+)K\b',v)
                    if match:
                        v=match[1].replace(',','')
                groups[int(counter)][label]=numeric(v)
            for count,values in enumerate(groups):
                if not values:
                    continue
                name=(('用例内存快照','kswapd 计数') if proc else ('轮次内存日志','轮次清理计数'))[count]
                key=item['_id']+'.'+str(count)
                table=result.row('内存',name,key,dims,values,('合计' if count else '内存均值') if proc else '明细',
                                 bool(count),defaultDims=[])
                if proc and not count:
                    result.tables[name]['defaultFields']=[k for k in result.tables[name]['measures'] if k.split(' · ')[-1] in MEMORY]
                for k in values:
                    source=k.replace(' · ','.',1)
                    if key in result.excluded:
                        data.pop(source,None)
                    elif k in result.edits.get(key,{}):
                        data[source]=str(table[k])+'K' if source.startswith('dumpsys meminfo.') else table[k]
            if data:
                kept.append(item)
        logs[metric]=kept


def io_rows(result, logs):
    kept=[]
    for item in logs['parse_io_measure']:
        data=item['data']
        retain=False
        for layer in ('fs','blk','scsi'):
            prefix=f'Latency-{layer}.'
            values={k[len(prefix):]:numeric(v) for k,v in data.items() if k.startswith(prefix)}
            if not values:
                continue
            key=item['_id']+'.'+layer
            row=result.row('IO','IOMeasure · '+layer.upper(),key,dict(sn=item['serial'],loop=item['round'],case=item['case']),
                           values,'慢读比例',True,defaultDims=[],tail=['log_name'],
                           ratio=dict(field='慢读比例（>16 ms）',numerator='read(>16ms)',denominator='read_cnt'))
            row['log_name']=item['log_name']
            if (row.get('read(>16ms)') or 0) > (row.get('read_cnt') or 0):
                raise ReportError('IO_RATIO','慢读次数不能大于总读次数')
            for k in values:
                if key in result.excluded or row[k] is None:
                    data.pop(prefix+k,None)
                else:
                    if k in result.edits.get(key,{}):
                        data[prefix+k]=row[k]
                    retain=True
        if retain:
            kept.append(item)
    logs['parse_io_measure']=kept
    active=[]
    for item in logs['parse_io_stat']:
        data=item['data']
        key=item['_id']
        dims=dict(sn=item['serial'],loop=item['round'],case=item['case'],stage=item['stage'])
        values={k:numeric(v) for k,v in data.items() if k!='Timestamp'}
        result.row('IO','IOStat',key,dims,values,'设备汇总',True,defaultDims=['sn'],
                   initial='R-sectors',defaultFields=['R-sectors','W-sectors','discard-sectors'])
        if key not in result.excluded:
            # 数字化仅用于网页统计，原始 Excel 保持解析器输出的单元格类型。
            active.append(dict(item,data={**data,**{k:values[k] for k in result.edits.get(key,{})}}))
    result.collect('io',io_stat.process_all_io_stat_data(active))
    if 'IOStat' in result.tables:
        result.tables['IOStat']['deviceRows']=result.sheets['io']['stat_summary']


def events(result, files):
    if not files:
        result.collect('events',adb_log.process_all_adb_log_data([]))
        return
    for item in files:
        for field,title in [('startup_res','启动'),('kill_res','清理'),('iaware_res','iAware')]:
            active=[]
            for i,line in enumerate(item['data'].get(field) or []):
                key=f"{item['_id']}.{field}.{i}"
                row=result.row('自启与清理','事件明细',key,dict(sn=item['serial'],loop=item['round'],类型=title),
                               {},tail=['日志'],initial='日志')
                row['日志']=line
                if key not in result.excluded:
                    active.append(line)
            item['data'][field]=active
    result.collect('events',adb_log.process_all_adb_log_data(files))
    stats=result.sheets['events']['start_cleanup']
    result.totals={k:stats[v] for k,v in [('自启总次数','total_start_num'),('单次启动次数','single_start_num'),
        ('多次启动次数','multi_start_num'),('iAware 拦截','total_iAware_num'),('清理总次数','total_kill_num'),
        ('多次被杀','total_kill_num_repeat')]}
    for kind,start in [('start_reasons',True),('kill_process_reasons',False)]:
        for row in stats[kind]:
            dims={'进程名':row['process_name']}
            if start:
                dims.update({label:'、'.join(sorted(row[k])) for label,k in [('自启原因','reason'),('拉起方','caller'),('拉起方式','req')]})
            else:
                dims['清理原因']='、'.join(sorted(row['reasons']))
            result.row('自启与清理','进程启动' if start else '进程清理',None,dims,
                       {'自启次数':row['start_times']} if start else {'清理次数':row['kill_times']},'原表汇总')
    for reason,stats_row in stats['kill_reason_stats'].items():
        result.row('自启与清理','清理原因',None,{'清理原因':reason},{'清理次数':stats_row['count'],'比例':stats_row['percent']},'原表汇总')
    for key,title in [('start_high_freq_segments','高频自启时间段'),('high_freq_kill_segments','高频被清理时间段')]:
        for r in stats[key]:
            for segment in r['segments']:
                row=result.row('自启与清理',title,None,{'进程名':r['process_name']},{},tail=[title],initial=title)
                row[title]='、'.join(segment)


def calculate(data: ReportDataset, excluded, edits):
    result=ReportResult(set(excluded),edits)
    timing(result,data,False)
    timing(result,data,True)
    logs=data.logs
    radar_rows(result,logs['radar'])
    memory_rows(result,logs)
    io_rows(result,logs)
    sources=[logs[k] for k in ('parse_io_measure','parse_proc_memory','parse_dumpsys_meminfo','parse_jank_log')]
    result.collect('memory',memory_io.process_all_memory_io_data(*(src or None for src in sources)))
    events(result,logs['parse_adb_log'])
    if (set(edits)|result.excluded)-result.seen:
        raise ReportError('INVALID_SAMPLE','修改项不属于当前任务')
    result.metrics,result.header=Summary().generate_all(result.summary,data.info)
    return result
