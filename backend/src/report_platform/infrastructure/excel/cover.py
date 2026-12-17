"""首页设备和会话摘要，按动态模型原报告口径适配。"""
from openpyxl.styles import Alignment, Font

class Cover:
    def __init__(self, excel):
        self.excel = excel

    def insert_summary_line(self, sheet_name, summary_dict, merge_cols=5):
        """
        在sheet最上面插入一行汇总信息
        """
        ws = self.excel.sheet_map[sheet_name]

        if summary_dict is None:
            summary_text = ""
        else:
            # 第一行：原汇总信息（不包含devices）
            summary_items = []
            devices = summary_dict.get("devices", {})
            for k, v in summary_dict.items():
                if k != "devices":
                    summary_items.append(f"{k}: {v}")

            lines = [" | ".join(summary_items)]

            # 后面每个设备一行
            for sn, info in devices.items():
                model = info.get("model", "")
                brand = info.get("brand", "")
                system_version = info.get("system_version", "")
                mem_total = info.get("mem_total", "")
                storage_size = info.get("storage_size", "")
                lines.append(
                    f"{sn} | {brand} {model} | {system_version} | {mem_total} + {storage_size}"
                )

            summary_text = "\n".join(lines)

        cell = ws.cell(row=1, column=1, value=summary_text)
        cell.font = Font(name="等线", size=11, bold=True)
        cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        ws.merge_cells(
            start_row=1,
            start_column=1,
            end_row=1,
            end_column=merge_cols,
        )

        # 根据换行数自动调整行高
        line_count = summary_text.count("\n") + 1
        ws.row_dimensions[1].height = line_count * 18
