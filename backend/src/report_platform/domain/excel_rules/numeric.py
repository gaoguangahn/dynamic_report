"""汇总计算、线性插值与卡顿档位，按动态模型原报告口径适配。"""
def format_duration(seconds):
    seconds = int(seconds)
    h = seconds // 3600
    m = (seconds % 3600) // 60
    s = seconds % 60
    return f"{h}小时{m}分钟{s}秒"


def safe_int(value):
    """安全转 int，无法转换返回 None"""
    try:
        if value in (None, ""):
            return None
        return int(value)
    except Exception:
        return None


def _avg_and_std(numbers):
    """计算平均值和标准差"""
    if not numbers:
        return 0, 0.0
    mean = sum(numbers) / len(numbers)
    variance = sum((x - mean) ** 2 for x in numbers) / len(numbers)
    std_dev = variance**0.5
    return round(mean, 2), round(std_dev, 2)


def _counts_in_range(numbers, lower=None, upper=None):
    """计算给定范围内出现的次数"""
    count = 0
    for number in numbers:
        if lower is not None and upper is not None:
            if lower <= number < upper:
                count += 1
        elif lower is not None:
            if number >= lower:
                count += 1
        elif upper is not None:
            if number < upper:
                count += 1
    return count


def _get_range_percent(values, lower, upper, multiple, total, digits=2):
    """计算给定范围内出现的百分比"""
    if total == 0:
        return "-", "-"
    cnt = _counts_in_range(values, lower, upper)
    percent = round(cnt * multiple / total, digits)
    return percent, f"{cnt} / {total}"


def _gen_count_and_label2(numerator, denominator, multiplier=1, ndigits=2):
    """剩下的百分比计算"""
    if denominator == 0:
        return 0, 0
    value = round(numerator * multiplier / denominator, ndigits)
    label = f"{numerator} / {round(denominator, 2)}"
    return value, label


def percentile(values, q):
    ordered = sorted(values)
    pos = (len(ordered) - 1) * q / 100
    lo = int(pos)
    return ordered[lo] + (ordered[min(lo+1, len(ordered)-1)] - ordered[lo]) * (pos-lo)


def jank_count(counts):
    return sum(counts[1:])
