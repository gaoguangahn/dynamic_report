"""把已计算的模块结果写成原报告工作簿，禁止将日志文本解释为公式。"""
from io import BytesIO
from .excel_generator import ExcelGenerator
from .cover import Cover
from .startup_sheet import TraceStartupSheet
from .app_click_sheet import TraceAppClickSheet
from .radar_sheet import LogRadarSheet
from .memory_io_sheet import LogMemoryIoSheet
from .io_stat_sheet import LogIoStatSheet
from .auto_start_clean_sheet import LogAutoStartCleanSheet


def export(result):
    stream=BytesIO()
    excel=ExcelGenerator(stream)
    sheets={'startup':TraceStartupSheet,'click':TraceAppClickSheet,'radar':LogRadarSheet,
            'memory':LogMemoryIoSheet,'io':LogIoStatSheet,'events':LogAutoStartCleanSheet}
    for name,writer in sheets.items():
        if name in result.sheets:
            writer(excel).generate_all(result.sheets[name])
    title='0.结果汇总'
    excel.add_sheet({title:['测试场景','测试指标','标准(S/A/B)','指标值','指标数值']},
                    result.metrics,merge_cols=[1],header_offset=1)
    Cover(excel).insert_summary_line(title,result.header)
    excel.move_sheet_to_front(title)
    for sheet in excel.wb:
        for row in sheet:
            for cell in row:
                if cell.data_type=='f':
                    cell.data_type='s'
    excel.save()
    return stream.getvalue()
