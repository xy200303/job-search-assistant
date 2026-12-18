"""读取并规范化招聘 Excel 数据。"""

from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import pandas as pd


RAW_SHEET = "岗位数据"
RAW_COLUMNS = (
    "序号",
    "岗位ID",
    "岗位名称",
    "公司",
    "届别",
    "招聘类型",
    "类别",
    "公司类型",
    "行业",
    "工作城市",
    "覆盖城市数",
    "城市范围",
    "最低学历",
    "可投学历",
    "专业要求",
    "薪资",
    "薪资下限(元)",
    "薪资上限(元)",
    "计薪周期",
    "同岗位记录数",
    "岗位职责与技能要求",
    "投递链接",
)

EDUCATION_RANK = {
    "高中": 0,
    "中专": 0,
    "中技": 0,
    "大专": 1,
    "本科": 2,
    "硕士": 3,
    "博士": 4,
    "博士后": 5,
}

COMPANY_TYPE_RANK = {
    "民企": 0,
    "外企": 1,
    "央国企": 2,
    "银行": 3,
    "事业单位": 4,
}

PERIOD_TO_MONTHLY = {
    "月": 1.0,
    "日": 21.75,
    "年": 1.0 / 12.0,
    "时": 174.0,
    "": 1.0,
}

SKILL_METADATA_LINE = re.compile(
    r"^\s*(?:\d+\s*[.、)）]\s*)?"
    r"(?:此岗位工作地点|工作地点|工作城市|招聘类型|面向届别|届别|最低学历|学历要求|学历|"
    r"专业要求|专业类别|需求专业|专业|招聘对象|薪资|投递方式|福利待遇|公司类型|行业)"
    r"\s*[:：]"
)

SKILL_HEADING_LINE = re.compile(
    r"^\s*(?:岗位职责|岗位要求|任职要求|工作职责|职位描述|专业不限|专业)\s*[:：]?\s*$"
)

CLUSTER_TITLE_NOISE = re.compile(
    r"(?:实习生|实习|校招|社招|应届生|春招|秋招|提前批|校园招聘|社会招聘|"
    r"储备干部|管理培训生|管培生|储备岗)"
)


def _is_missing(value: Any) -> bool:
    if value is None:
        return True
    try:
        result = pd.isna(value)
    except (TypeError, ValueError):
        return False
    return bool(result) if not hasattr(result, "__len__") else False


def _text(value: Any) -> str:
    if _is_missing(value):
        return ""
    return str(value).strip()


def _id_text(value: Any) -> str:
    if _is_missing(value):
        return ""
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _int_or_none(value: Any) -> int | None:
    if _is_missing(value):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return int(number)


def _float_or_none(value: Any) -> float | None:
    if _is_missing(value):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return number


def _split_multi(value: str, separators: str = "、") -> list[str]:
    if not value:
        return []
    parts = re.split(f"[{re.escape(separators)}]", value)
    return [part.strip() for part in parts if part.strip()]


def _parse_cities(value: str) -> list[str]:
    cleaned = re.sub(r"\s*等\s*\d+\s*城\s*$", "", value).strip()
    if not cleaned or cleaned in {"多城", "广泛", "单城", "全国"}:
        return []
    return [part.strip() for part in cleaned.split("、") if part.strip()]


def clean_title(raw_title: str, company: str = "") -> str:
    title = unicodedata.normalize("NFKC", raw_title or "").strip()
    company_norm = unicodedata.normalize("NFKC", company or "").strip()
    if company_norm and title.casefold().startswith(company_norm.casefold()):
        title = title[len(company_norm) :].lstrip(" -_—:：·")

    title = re.sub(r"\([^()]*\d{2,4}\s*届[^()]*\)", " ", title)
    title = re.sub(r"\s*\d{2,4}\s*届(?:校园招聘|校招|校园|实习|提前批)?", " ", title)
    title = re.sub(r"[Jj]\d{3,}", " ", title)
    title = re.sub(
        r"(?:(?:20\d{2}\s*年)?(?:校园|社会|人才)?招聘(?:启事|公告|计划)?(?:\([^()]*\))?)\s*$",
        " ",
        title,
    )
    title = re.sub(r"\(\s*\)", " ", title)
    title = re.sub(r"\s+", " ", title).strip(" -_—:：·|")
    return title or "储备岗"


def clean_skill_text(description: str) -> str:
    """去掉招聘模板中的专业、地点、学历等元数据，避免把专业名称算成技能。"""
    kept: list[str] = []
    for raw_line in (description or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if SKILL_METADATA_LINE.match(line) or SKILL_HEADING_LINE.match(line):
            continue
        kept.append(line)
    return "\n".join(kept)


def clean_cluster_title(title: str) -> str:
    """去掉应届层级词，让职业聚类按岗位方向而不是“都是实习生”聚合。"""
    normalized = unicodedata.normalize("NFKC", title or "").strip()
    cleaned = CLUSTER_TITLE_NOISE.sub(" ", normalized)
    cleaned = re.sub(r"[（(]\s*[）)]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" -_—:：·|")
    wrapped = re.fullmatch(r"\(\s*(.*?)\s*\)", cleaned)
    if wrapped:
        cleaned = wrapped.group(1).strip()
    if not cleaned:
        return normalized or "储备岗"
    return cleaned


AD_LABEL_MARKERS = (
    "急聘",
    "诚聘",
    "直聘",
    "急招",
    "热招",
    "高薪",
    "无责底薪",
    "底薪",
    "月入",
    "月薪",
    "年薪",
    "包吃",
    "包住",
    "包食宿",
    "免费住宿",
    "提供住宿",
    "事少",
    "双休",
    "五险一金",
    "上市公司",
    "大平台",
    "学历不限",
    "经验不限",
    "无需经验",
    "可接受",
    "就近分配",
    "综合月薪",
    "工资",
    "薪资",
    "待遇",
    "福利",
    "联系电话",
    "微信",
)


def is_clean_label_title(title: str) -> bool:
    """判断岗位名称是否适合直接作为职业节点名称，过滤广告式标题。"""
    normalized = unicodedata.normalize("NFKC", title or "").strip()
    if len(normalized) < 2 or len(normalized) > 24:
        return False
    if any(marker in normalized for marker in AD_LABEL_MARKERS):
        return False
    if re.search(r"[+＋,，、/／|｜【】\[\]<>《》]", normalized):
        return False
    if re.search(r"\d{4,}", normalized):
        return False
    if not re.search(r"[\u4e00-\u9fffA-Za-z]", normalized):
        return False
    return True


def education_rank(value: str) -> int | None:
    return EDUCATION_RANK.get(value.strip())


def company_type_rank(value: str) -> int | None:
    return COMPANY_TYPE_RANK.get(value.strip())


def monthly_salary_band(
    lower: float | None, upper: float | None, period: str
) -> tuple[float, float] | None:
    if lower is None or upper is None:
        return None
    factor = PERIOD_TO_MONTHLY.get(period.strip(), 1.0)
    lo, hi = lower * factor, upper * factor
    if lo <= 0 or hi <= 0:
        return None
    if lo > hi:
        lo, hi = hi, lo
    return round(lo, 2), round(hi, 2)


def normalize_job_row(row: dict[str, Any], source_row: int) -> dict[str, Any]:
    company = _text(row.get("公司"))
    title_raw = _text(row.get("岗位名称"))
    title = clean_title(title_raw, company)
    recruitment_type = _text(row.get("招聘类型"))
    graduation = _text(row.get("届别"))
    lowest_education = _text(row.get("最低学历"))
    company_type = _text(row.get("公司类型"))
    salary_period = _text(row.get("计薪周期"))
    salary_lower = _float_or_none(row.get("薪资下限(元)"))
    salary_upper = _float_or_none(row.get("薪资上限(元)"))
    cities = _parse_cities(_text(row.get("工作城市")))
    description = _text(row.get("岗位职责与技能要求"))

    return {
        "job_id": _id_text(row.get("岗位ID")) or f"row-{source_row}",
        "source_row": source_row,
        "title": title,
        "title_raw": title_raw,
        "company": company,
        "recruitment_type": recruitment_type,
        "recruitment_types": _split_multi(recruitment_type),
        "graduation_years": _split_multi(graduation),
        "category": _text(row.get("类别")),
        "company_type": company_type,
        "industry": _text(row.get("行业")),
        "cities": cities,
        "city_count": _int_or_none(row.get("覆盖城市数")),
        "city_scope": _text(row.get("城市范围")),
        "education_min": lowest_education,
        "education_rank": education_rank(lowest_education),
        "education_accepted": _split_multi(_text(row.get("可投学历"))),
        "majors": _split_multi(_text(row.get("专业要求"))),
        "salary_text": _text(row.get("薪资")),
        "salary_min": salary_lower,
        "salary_max": salary_upper,
        "salary_period": salary_period,
        "salary_band_monthly": monthly_salary_band(
            salary_lower, salary_upper, salary_period
        ),
        "duplicate_count": _int_or_none(row.get("同岗位记录数")),
        "description": description,
        "apply_url": _text(row.get("投递链接")),
    }


def read_jobs(path: str | Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    source = Path(path)
    frame = pd.read_excel(source, sheet_name=RAW_SHEET, dtype=object)
    missing_columns = [column for column in RAW_COLUMNS if column not in frame.columns]
    if missing_columns:
        raise ValueError(f"招聘表缺少字段: {', '.join(missing_columns)}")

    jobs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    duplicate_ids: Counter[str] = Counter()
    input_rows = 0

    for index, row in frame.iterrows():
        input_rows += 1
        job = normalize_job_row(row.to_dict(), int(index) + 2)
        job_id = job["job_id"]
        if job_id in seen_ids:
            duplicate_ids[job_id] += 1
            continue
        seen_ids.add(job_id)
        jobs.append(job)

    stats = {
        "input_rows": input_rows,
        "rows": len(jobs),
        "duplicate_job_id_rows": int(sum(duplicate_ids.values())),
        "missing_fields": {
            column: int(frame[column].isna().sum())
            for column in RAW_COLUMNS
            if frame[column].isna().any()
        },
    }
    return jobs, stats
