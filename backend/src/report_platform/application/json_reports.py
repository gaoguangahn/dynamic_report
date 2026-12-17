"""同一修订的读取、草稿、分组、保存与导出共用计算入口。"""
from collections import defaultdict
import json
from statistics import mean, stdev

from ..domain.errors import ReportError
from ..domain.report_dataset import build_dataset
from ..domain.report_result import calculate, numeric
from ..domain.excel_rules.numeric import percentile
from ..infrastructure import json_store as repo


def render(store, rid, revision=None, draft=None):
    with store.connect() as db:
        report,devices,cases,rounds=repo.inputs(db,rid)
        versions=repo.listing(db,report['task_id'])
    if revision is not None and report['revision']!=revision:
        repo.conflict('报告修订已变化，请刷新后重试')
    if report['rules_version']!='excel-1':
        repo.conflict('报告统计规则不可用')
    excluded,edits=(draft.excluded,draft.edits) if draft else (json.loads(report['excluded']),json.loads(report['edits']))
    # 支持外部调用方的单位显式键和现有工作簿界面的列键。
    for row,changes in edits.items():
        for public,column in [('response_ms','dur' if '.click.' in row else 'ResponseTime'),
                              ('running_ms','running_dur_ns'),('duration_ms','SpendTime')]:
            if public in changes:
                if column in changes:
                    raise ReportError('FIELD','同一指标不能同时提交两种列名')
                changes[column]=changes.pop(public)
    try:
        data=build_dataset(devices,cases,rounds)
        result=calculate(data,excluded,edits)
    except (TypeError,ValueError,AttributeError,KeyError,IndexError,ArithmeticError) as exc:
        raise ReportError('INVALID_INPUT','解析结果结构不符合报告规则，请核对上传样本') from exc
    return result,versions,data.warnings


def view(store,rid,draft=None):
    result,versions,warnings=render(store,rid,draft.revision if draft else None,draft)
    metrics=[dict(scene=m['测试场景'],label=m['测试指标'],standard=m['标准(S/A/B)'],
                  value=m['指标值'],raw=m['指标数值']) for m in result.metrics]
    return dict(id=rid,versions=versions,excluded=sorted(result.excluded),edits=result.edits,
                original=result.original,metrics=metrics,tables=list(result.tables.values()),
                header=result.header,totals=result.totals,warnings=warnings)


def save(store,rid,draft,name=None):
    result,_,_=render(store,rid,draft.revision,draft)
    with store.connect(True) as db:
        target=repo.save(db,rid,draft.revision,result.excluded,result.edits,name)
    return view(store,target)


def query(store,rid,q):
    result,_,_=render(store,rid,q.revision,q.draft)
    table=result.tables.get({'click':'点击响应','startup':'启动分析'}.get(q.module,q.module))
    if not table:
        raise ReportError('MODULE','没有对应的指标页',404)
    alias={'package':'Package','round':'Loop' if 'Loop' in table['dims'] else 'loop',
           'response_ms':'dur' if table['name']=='点击响应' else 'ResponseTime','running_ms':'running_dur_ns',
           'duration_ms':'SpendTime'}
    def key(name):
        return alias.get(name,name)
    fields=q.measures or table['measures']
    if any(key(k) not in table['dims'] for k in [*q.filters,*q.group_by]) or any(
            key(k) not in table['measures'] for k in fields):
        raise ReportError('FIELDS','当前模块不支持所选维度或指标')
    rows=[r for r in table['rows'] if all(r.get(key(k)) in v for k,v in q.filters.items())]
    if q.view=='details':
        return dict(table,rows=[dict(r,excluded=r.get('_id') in result.excluded) for r in rows])
    if table['method'] not in ('均值','合计'):
        raise ReportError('METHOD','此模块使用专用统计结果，请读取报告模块')
    groups=defaultdict(list)
    for r in rows:
        if r.get('_id') not in result.excluded:
            groups[tuple(r.get(key(k)) for k in q.group_by)].append(r)
    methods={'Avg':mean,'Std':lambda a:stdev(a) if len(a)>1 else 0,'Max':max,'Min':min,
             '25%':lambda a:percentile(a,25),'50%':lambda a:percentile(a,50),'75%':lambda a:percentile(a,75)}
    if table['method']=='合计':
        methods={'Sum':sum}
    output=[]
    for method in q.methods or [next(iter(methods))]:
        if method not in methods:
            raise ReportError('METHOD','不支持此统计方式')
        for group,items in groups.items():
            values={}
            for f in fields:
                nums=[v for r in items if (v:=numeric(r.get(key(f)))) is not None]
                values[f]=methods[method](nums) if nums else None
            output.append(dict(group_by=q.group_by,key=group,method=method,values=values,sample_count=len(items)))
    return {'rows':output}
