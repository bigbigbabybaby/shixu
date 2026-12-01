#!/usr/bin/env python3
"""食序配比工具，可在电脑上试算或保存自定义构建的配比。仅依赖 Python 3 标准库。"""
import argparse
import json
import math
from pathlib import Path
import tempfile

ASSET = Path("app/src/main/assets/ratios.js")
PREFIX = "window.ShixuRatios = "
DAYS = {"rest": "休息日", "exercise": "运动日"}


def amount(text):
    value = float(text)
    if not math.isfinite(value) or value < 0:
        raise ValueError("数值必须有限且不小于 0")
    return value


def rule_from_values(values):
    if len(values) == 3:
        low, protein, start_fat = values
        high, end_fat = low, start_fat
    elif len(values) == 5:
        low, high, protein, start_fat, end_fat = values
    else:
        raise ValueError("每组需填 5 项范围配比或 3 项固定配比。")
    if high < low or (low == high and start_fat != end_fat):
        raise ValueError("碳水上限需大于等于下限，固定碳水时两端的脂肪也须相同。")
    if not all(math.isfinite(n * 1000) for n in (low, high, protein)):
        raise ValueError("配比过大，请输入可计算的数值。")
    return dict(carbsPerKg=low, maxCarbsPerKg=high, proteinPerKg=protein,
                fatGrams=start_fat, fatAtMaxCarbs=end_fat)


def load_rules(path):
    text = path.read_text(encoding="utf-8").strip()
    if not text.startswith(PREFIX) or not text.endswith(";"):
        raise ValueError("无法识别配比文件。")
    data = json.loads(text[len(PREFIX):-1])
    for day in DAYS:
        rule = data[day]
        low, start_fat = rule["carbsPerKg"], rule["fatGrams"]
        values = (low, rule.get("maxCarbsPerKg", low), rule["proteinPerKg"],
                  start_fat, rule.get("fatAtMaxCarbs", start_fat))
        data[day] = rule_from_values([amount(value) for value in values])
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key, label in DAYS.items():
        parser.add_argument("--" + key, nargs="+", metavar="数值", type=amount,
                            help=label + "：低碳、高碳、蛋白质（g/kg）、低碳端脂肪、高碳端脂肪（g/日）。"
                            "固定配比也可填写碳水、蛋白质、脂肪共三项。")
    parser.add_argument("--weight", type=amount, help="输入体重（kg）以预览每日目标")
    parser.add_argument("--step", type=int, choices=range(11), help="预览指定的碳水档位（0 最低，10 最高）")
    parser.add_argument("--apply", action="store_true", help="把配比写入本地食序源码，供重新构建使用")
    args = parser.parse_args()
    if args.weight is not None and not 0 < args.weight <= 1000:
        parser.error("请输入大于 0 且不超过 1000 kg 的体重。")
    path = Path(__file__).resolve().parent.parent / ASSET
    if not path.is_file():
        path = Path.cwd() / ASSET
    try:
        if path.is_file():
            rules = load_rules(path)
        elif args.apply or args.rest is None or args.exercise is None:
            parser.error("请在食序源码根目录运行；单文件试算请同时传入 --rest 和 --exercise。")
        else:
            rules = {}
        for day, label in DAYS.items():
            values = getattr(args, day)
            if values is not None:
                rules[day] = rule_from_values(values)
            rule = rules[day]
            low, high = rule["carbsPerKg"], rule["maxCarbsPerKg"]
            start_fat, end_fat = rule["fatGrams"], rule["fatAtMaxCarbs"]
            protein = rule["proteinPerKg"]
            steps = [0] if low == high else [0, 10]
            for step in ([args.step] if args.step is not None else steps):
                fraction = step / 10
                carbs = low + (high - low) * fraction
                fat = start_fat + (end_fat - start_fat) * fraction
                print(f"{label}　碳水 {carbs:g} g/kg　蛋白质 {protein:g} g/kg　脂肪 {fat:g} g/日")
                if args.weight is not None:
                    print(f"  {args.weight:g} kg → 碳水 {args.weight * carbs:.1f} g　"
                          f"蛋白质 {args.weight * protein:.1f} g　脂肪 {fat:.1f} g")
        if args.apply:
            data = PREFIX + json.dumps(rules, indent=2, allow_nan=False) + ";\n"
            with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as out:
                out.write(data)
            Path(out.name).replace(path)
            print("配比已保存。重新构建 APK 后即可在手机上使用。")
    except (KeyError, TypeError, ValueError, OSError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
