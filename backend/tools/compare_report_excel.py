"""逐格核对本地和网页生成的 Excel。运行 python compare_report_excel.py local.xlsx web.xlsx。"""
import argparse
from openpyxl import load_workbook


def compare(local, web):
    if local.sheetnames != web.sheetnames:
        raise ValueError(f"工作表名称或顺序不同 {local.sheetnames} / {web.sheetnames}")
    count = 0
    for sheet in local:
        other = web[sheet.title]
        if sheet.dimensions != other.dimensions or sheet.merged_cells.ranges != other.merged_cells.ranges:
            raise ValueError(f"{sheet.title} 表格范围或合并区域不同")
        for row in sheet:
            for cell in row:
                peer = other[cell.coordinate]
                for attr in ("value", "data_type", "number_format"):
                    if getattr(cell, attr) != getattr(peer, attr):
                        raise ValueError(f"{sheet.title}!{cell.coordinate} 的 {attr} 不一致")
                count += 1
    print(f"{len(local.sheetnames)} 张工作表、{count} 个单元格核对通过")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("local")
    parser.add_argument("web")
    args = parser.parse_args()
    compare(load_workbook(args.local), load_workbook(args.web))
