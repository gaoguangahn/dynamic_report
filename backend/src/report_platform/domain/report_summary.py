"""版本汇总与导出共用同一个过滤结果，IOStat 按实际时间还原边界。"""
from statistics import mean, stdev
from .report_rows import SECTORS, START, CLICK


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def device_totals(rows):
    devices = {}
    for r in rows:
        if number(r.get('Timestamp')) is not None:
            devices.setdefault(r['sn'], []).append(r)
    for sn, items in devices.items():
        items.sort(key=lambda r: float(r['Timestamp']))
        if items[0]['Timestamp'] == items[-1]['Timestamp']:
            continue
        total = {'sn':sn}
        for field in SECTORS:
            a,b = (number(r.get(field)) for r in (items[0],items[-1]))
            total[field+'-start'],total[field+'-end'] = a,b
            total[field] = b-a if None not in (a,b) and b>=a else None
        yield total


def calculate(tables, excluded):
    metrics, active = [], []
    for table in tables:
        rows = [r for r in table['rows'] if r['_id'] not in excluded]
        result = dict(table,rows=rows)
        active.append(result)
        scene = table['name']
        def add(label,value,standard='—',raw=None):
            if isinstance(value,float):
                value = round(value,6 if '比例' in label else 2)
            metrics.append(dict(scene=scene,label=label,standard=standard,
                                value=value,raw=value if raw is None else raw))
        def values(k):
            return [v for r in rows if (v:=number(r.get(k))) is not None]
        add('有效记录数',len(rows))
        if table['module'] in (START, CLICK):
            for key in table['measures']:
                label = {'ResponseTime':'响应','SpendTime':'耗时','dur':'点击响应'}.get(key,key.removesuffix('_ns'))
                nums = values(key)
                standard = {'ResponseTime':'85/120','SpendTime':'540/800','dur':'85/120'}.get(key,'—')
                add(label+'均值 (ms)',mean(nums) if nums else None,standard)
                add(label+'标准差 (ms)',stdev(nums) if len(nums)>1 else None)
        elif table['method']=='设备汇总':
            result['deviceRows'] = totals = list(device_totals(rows))
            for k in SECTORS:
                nums=[d[k] for d in totals if d[k] is not None]
                add(k+' 设备均值',mean(nums) if nums else None)
        elif table.get('ratio'):
            pairs=[(number(r.get('read(>16ms)')),number(r.get('read_cnt'))) for r in rows]
            pairs=[(a,b) for a,b in pairs if None not in (a,b) and 0<=a<=b and b>0]
            slow,total=sum(a for a,b in pairs),sum(b for a,b in pairs)
            add('慢读比例 (%)',100*slow/total if total else None,raw=f'{slow:g}/{total:g}')
        elif table['method']=='内存均值':
            for k in table['defaultFields']:
                nums=values(k)
                size=k.startswith('/proc/meminfo')
                add(k.split(' · ')[-1]+' 均值'+(' (MiB)' if size else ''),
                    mean(nums)/(1024 if size else 1) if nums else None)
            for k in table['measures']:
                if 'kswapd_' in k:
                    add(k+' 合计',sum(values(k)))
        elif table['method']=='合计':
            for k in table['measures']:
                if k!=table.get('rowCount'):
                    add(k,sum(values(k)))
    return metrics,active
