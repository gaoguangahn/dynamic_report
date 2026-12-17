"""按版本输出 Excel，文本按普通字符串写入，避免把采集内容作为公式执行。"""
from io import BytesIO
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter


def export(name, metrics, tables):
    book=Workbook()
    book.remove(book.active)

    def sheet(title, headers, rows):
        ws=book.create_sheet(title[:31])
        ws.freeze_panes='B2'
        for i, row in enumerate([headers,*rows],1):
            for j,value in enumerate(row,1):
                cell=ws.cell(i,j,value)
                if isinstance(value,float) and not value.is_integer():
                    cell.number_format='0.00'
                if isinstance(value,str):
                    cell.data_type='s'
                if i==1:
                    cell.font=Font(color='FFFFFF',bold=True)
                    cell.fill=PatternFill('solid',fgColor='27486A')
                    ws.column_dimensions[get_column_letter(j)].width=max(18,min(46,len(str(value))+8))
        ws.auto_filter.ref=ws.dimensions

    sheet('0.结果汇总',['测试场景','测试指标','标准(S/A/B)','指标值','指标数值'],
          [[m[k] for k in ('scene','label','standard','value','raw')] for m in metrics])
    book.properties.title=name
    for i,t in enumerate(tables,1):
        fields=list(dict.fromkeys(t['dims']+t['measures']+t.get('tail',[])))
        labels=[{'ResponseTime':'响应 (ms)','SpendTime':'耗时 (ms)','dur':'点击响应 (ms)'}.get(
            k,k.removesuffix('_ns')+' (ms)' if k.endswith('_dur_ns') else k) for k in fields]
        sheet(f"{i}.{t['name']}",labels,[[r.get(k) for k in fields] for r in t['rows']])
        if t.get('deviceRows'):
            keys=list(t['deviceRows'][0])
            sheet('IOStat-SN',keys,[[d[k] for k in keys] for d in t['deviceRows']])
    buf=BytesIO()
    book.save(buf)
    return buf.getvalue()
