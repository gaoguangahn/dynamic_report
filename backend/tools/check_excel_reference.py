"""只读核对 example.xlsx 第 0 页。运行 python tools/check_excel_reference.py 路径。"""
import argparse
from statistics import mean, pstdev
from itertools import zip_longest

from openpyxl import load_workbook


def compare(book):
    # 这是一份固定样本的回归基准，不作为生产导入器。行号与 Excel 保持一致。
    def sheet(prefix):
        page = next(s for s in book if s.title.startswith(prefix + '.'))
        return list(page.values)

    summary = [None, *sheet('0')]
    computed = {}

    def readings(rows, col):
        # 原表 vmstat 计数含文本数字，缺失占位符不进入分母。
        return [float(row[col]) for row in rows if row[col] not in (None, '', '-', '—')]

    def avg(a):
        return round(mean(a), 2)

    def std(a):
        return round(pstdev(a), 2)

    def timing(rows, col, base, cuts):
        numbers = readings(rows, col)
        groups = [readings([r for r in rows if r[7] == t], col) for t in ('cold','warm','hot')]
        computed[base] = len(numbers)
        computed[base+1] = avg(numbers)
        offset = base+2
        if base == 3:
            computed[offset] = std(numbers)
        else:
            computed[offset] = [round(len(a)/len(numbers), 2) for a in groups]
            computed[offset+2] = [std(a) for a in groups]
            offset += 1
        computed[base+3] = [avg(a) for a in groups]
        for i, (lo, hi) in enumerate(zip(cuts, [*cuts[1:], float('inf')])):
            computed[offset+2+i] = round(100*sum(lo <= v < hi for v in numbers)/len(numbers), 2)

    start, click = sheet('1')[1:], sheet('5')[1:]
    timing(start, 8, 3, [155,245,390])
    timing(start, 9, 10, [1000,2000,3000])
    timing(click, 8, 18, [155,245,390])
    for rows, base, col in [(start,80,10), (click,86,9)]:
        for i, delta in enumerate([0,1,3,2,4,5]):
            nums = readings(rows, col+delta)
            computed[base+i] = [avg(nums), std(nums)]

    io = sheet('12')[2:]
    for i, col in enumerate([3,13,23]):
        total = sum(readings(io,col))
        computed[92+i] = round(sum(readings(io,col+8))/total,6) if total else 0
    devices = sheet('14')[1:]
    for i in range(3):
        computed[95+i] = avg(readings(devices,i+1))
    memory = sheet('10')
    for n in range(98,109):
        label = summary[n][1].split()[0]
        nums = readings(memory[2:], memory[1].index(label))
        computed[n] = sum(nums) if n>=107 else avg(nums) if n>=105 else round(avg(nums)/1024,2)

    errors = []
    for n, value in sorted(computed.items()):
        expected = summary[n][3]
        if isinstance(value,list):
            expected = list(map(float,expected.split('/')))
        if expected != value:
            errors.append((n,summary[n][1],expected,value))
    print(f'非雷达指标复算 {len(computed)-len(errors)}/{len(computed)}，包含按第 14 页验证的设备均值')

    # 工作簿缺少用例操作计数和精确 BD 秒数，只对 48 个比率的分子做独立核对。
    bd = sheet('7')[1:]
    scenes = [('HOME_TO_APP_ANIMATION','APP_TO_HOME_ANIMATION'),
              ('APP_CONTROL_CENTER_PANEL','APP_NOTIFICATION_PANEL'),
              ('LAUNCHER_SLIDE_ANIMATION',),('HIBOARD_SLIDE_OUT','HIBOARD_SLIDE_IN'),
              ('PULL_TO_SEARCH_ANIMATION',), ()]
    matched = 0
    for i, types in enumerate(scenes):
        kind = 'ANIMATION_JANK_FRAME' if types else 'FLUENCY_FLING_JANK_FRAME'
        vectors = [r[6:] for r in bd if r[3]==kind and (not types or r[5] in types)]
        buckets = [sum(v or 0 for v in col) for col in zip_longest(*vectors)]
        buckets += [0]*4
        counts = ([sum(buckets[1:]),buckets[1],buckets[2],sum(buckets[2:])] if types else
                  [buckets[1],sum(buckets[2:4]),sum(buckets[4:]),sum(buckets[2:])])
        for n, count in enumerate(counts*2,27+9*i):
            numerator = float(str(summary[n][4]).split('/')[0])
            if numerator == count:
                matched += 1
            else:
                errors.append((n,summary[n][1],numerator,count))
    print(f'雷达分子核对 {matched}/48，6 项操作总数和精确时长需另核对框架输出')
    for error in errors:
        print('行号、指标、表中值、复算值',error)
    return not errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook')
    args = parser.parse_args()
    workbook = load_workbook(args.workbook,read_only=True,data_only=True)
    try:
        raise SystemExit(0 if compare(workbook) else 1)
    finally:
        workbook.close()
