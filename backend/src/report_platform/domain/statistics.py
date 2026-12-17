"""统一计算有效样本统计；使用样本标准差与线性插值分位数。"""

import math
from statistics import fmean, stdev


def summarize(values: list[float | None]) -> dict:
    valid = sorted(v for v in values if v is not None)
    count = len(valid)
    result = dict.fromkeys(('avg', 'stddev', 'min', 'max', 'p25', 'p50', 'p75'))
    result.update(count=count, invalid_count=len(values) - count, excluded_count=0)
    if not valid:
        return result

    def percentile(q: float) -> float:
        position = (count - 1) * q
        low, high = math.floor(position), math.ceil(position)
        return valid[low] + (valid[high] - valid[low]) * (position - low)

    # 总览与明细复用此算法，避免旧报告使用两种标准差定义。
    result.update(avg=fmean(valid), stddev=stdev(valid) if count > 1 else 0.0,
                  min=valid[0], max=valid[-1], p25=percentile(.25),
                  p50=percentile(.5), p75=percentile(.75))
    return result


def distribution(values: list[float | None], marks: tuple[int, ...]) -> list[dict]:
    """返回左闭右开区间和同一有效样本集合下的百次率。"""
    valid = [v for v in values if v is not None]
    buckets = []
    for index, lower in enumerate(marks):
        upper = marks[index + 1] if index + 1 < len(marks) else None
        numerator = sum(v >= lower and (upper is None or v < upper) for v in valid)
        buckets.append({
            'lower': lower, 'upper': upper, 'lower_inclusive': True,
            'upper_inclusive': False, 'numerator': numerator, 'denominator': len(valid),
            'denominator_kind': 'valid_samples', 'scale': 100,
            'value': numerator / len(valid) * 100 if valid else None,
        })
    return buckets
