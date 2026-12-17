"""简历文本提取、段落切分和技能证据。"""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from typing import Any

from .lexicon import Lexicon, SkillMatcher


class ResumeParseError(ValueError):
    """简历无法读取或抽取文本时抛出。"""


SUPPORTED_TEXT_EXTENSIONS = {".txt", ".md"}
SUPPORTED_DOCUMENT_EXTENSIONS = {".pdf", ".docx"}

SECTION_PATTERNS: dict[str, list[re.Pattern[str]]] = {
    "education": [
        re.compile(r"^\s*(?:教育背景|教育经历|学历背景|Education)\s*[：:]?\s*$", re.I)
    ],
    "experience": [
        re.compile(
            r"^\s*(?:实习经历|实习经验|工作经历|工作经验|实践经历|Experience|Work Experience|Professional Experience)\s*[：:]?\s*$",
            re.I,
        )
    ],
    "projects": [
        re.compile(r"^\s*(?:项目经历|项目经验|Projects?|Research Experience)\s*[：:]?\s*$", re.I)
    ],
    "skills": [
        re.compile(r"^\s*(?:技能特长|个人技能|技能|专业技能|技术栈|Skills?|Technical Skills)\s*[：:]?\s*$", re.I)
    ],
    "certifications": [
        re.compile(r"^\s*(?:证书与奖项|荣誉奖项|证书|荣誉|获奖经历|奖项|Certifications?|Awards?)\s*[：:]?\s*$", re.I)
    ],
    "summary": [
        re.compile(r"^\s*(?:自我评价|个人总结|个人简介|Summary|Profile|About Me)\s*[：:]?\s*$", re.I)
    ],
}

PHONE_PATTERN = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
EMAIL_PATTERN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
EDUCATION_LEVEL_PATTERN = re.compile(r"博士后|博士|硕士|本科|大专|高中|中专")


def _normalize_text(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u200b", "").replace("\ufeff", "")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    # 保留有意义的单空行，同时压缩连续空行。
    result: list[str] = []
    previous_blank = False
    for line in lines:
        if not line:
            if not previous_blank:
                result.append("")
            previous_blank = True
        else:
            result.append(line)
            previous_blank = False
    return "\n".join(result).strip()


def _decode_text_bytes(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ResumeParseError("文本简历不是受支持的 UTF-8 或 GB18030 编码")


def _extract_pdf(path: Path) -> tuple[str, dict[str, Any]]:
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise ResumeParseError("缺少 pypdf，无法解析 PDF") from exc

    try:
        reader = PdfReader(str(path))
    except Exception as exc:
        raise ResumeParseError(f"PDF 无法打开: {exc}") from exc
    pages: list[str] = []
    for index, page in enumerate(reader.pages, start=1):
        try:
            pages.append(page.extract_text() or "")
        except Exception as exc:
            raise ResumeParseError(f"PDF 第 {index} 页文本读取失败: {exc}") from exc
    text = _normalize_text("\n".join(pages))
    if not text:
        raise ResumeParseError("PDF 中没有可读取的文本，扫描件或图片简历暂不支持")
    return text, {"format": "pdf", "page_count": len(reader.pages)}


def _extract_docx(path: Path) -> tuple[str, dict[str, Any]]:
    try:
        from docx import Document
    except ImportError as exc:
        raise ResumeParseError("缺少 python-docx，无法解析 DOCX") from exc

    try:
        document = Document(str(path))
    except Exception as exc:
        raise ResumeParseError(f"DOCX 无法打开: {exc}") from exc

    lines: list[str] = []
    for paragraph in document.paragraphs:
        if paragraph.text.strip():
            lines.append(paragraph.text.strip())
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if cells:
                lines.append(" | ".join(cells))
    text = _normalize_text("\n".join(lines))
    if not text:
        raise ResumeParseError("DOCX 中没有可读取的文本")
    return text, {"format": "docx", "paragraph_count": len(document.paragraphs)}


def _extract_text_file(path: Path) -> tuple[str, dict[str, Any]]:
    text = _normalize_text(_decode_text_bytes(path.read_bytes()))
    if not text:
        raise ResumeParseError("文本简历内容为空")
    return text, {"format": "text"}


def extract_resume_text(path: str | Path) -> tuple[str, dict[str, Any]]:
    source = Path(path)
    if not source.is_file():
        raise FileNotFoundError(f"简历文件不存在: {source}")
    suffix = source.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf(source)
    if suffix == ".docx":
        return _extract_docx(source)
    if suffix in SUPPORTED_TEXT_EXTENSIONS:
        return _extract_text_file(source)
    if suffix == ".doc":
        raise ResumeParseError("旧版 DOC 暂不支持，请另存为 DOCX 或 PDF 后再上传")
    raise ResumeParseError(f"暂不支持的文件格式: {suffix or '无扩展名'}")


def _match_section_heading(line: str) -> tuple[str, str] | None:
    stripped = line.strip()
    if not stripped or len(stripped) > 40:
        return None
    for section, patterns in SECTION_PATTERNS.items():
        for pattern in patterns:
            if pattern.match(stripped):
                return section, stripped
    return None


def split_sections(text: str) -> dict[str, str]:
    sections: dict[str, list[str]] = {"header": [], "other": []}
    current = "header"
    for line in text.split("\n"):
        heading = _match_section_heading(line)
        if heading:
            current = heading[0]
            sections.setdefault(current, [])
            continue
        sections.setdefault(current, []).append(line)
    return {
        name: "\n".join(lines).strip()
        for name, lines in sections.items()
        if any(line.strip() for line in lines)
    }


def _contact_info(text: str) -> dict[str, Any]:
    phone_match = PHONE_PATTERN.search(text)
    email_match = EMAIL_PATTERN.search(text)
    levels = list(dict.fromkeys(EDUCATION_LEVEL_PATTERN.findall(text)))
    header_lines = [line.strip() for line in text.split("\n")[:8] if line.strip()]
    return {
        "phone": phone_match.group(0) if phone_match else "",
        "email": email_match.group(0) if email_match else "",
        "education_levels": levels,
        "header_lines": header_lines,
    }


def _experiences(section: str) -> list[dict[str, str]]:
    dates = re.compile(r"(?:19|20)\d{2}(?:[./年-]\d{1,2}月?)?\s*(?:-|—|–|~|至)\s*(?:(?:19|20)\d{2}(?:[./年-]\d{1,2}月?)?|至今|现在|Present)", re.I)
    entries: list[dict[str, str]] = []
    for block in re.split(r"\n\n+|\n(?=(?:19|20)\d{2}[./年-])", section):
        if not block.strip():
            continue
        title, _, body = block.strip().partition("\n")
        period = dates.search(title)
        header = dates.sub("", title).strip(" |·")
        if not header and body:
            header, _, body = body.partition("\n")
        parts = re.split(r"\s*[|·]\s*|\s+", header, maxsplit=2)
        name = re.sub(r"^(?:公司|项目名称|项目)\s*:\s*", "", parts[0])
        role = parts[1] if len(parts) > 1 else ""
        if len(parts) > 2:
            body = (parts[2] + "\n" + body).strip()
        if len(name) > 128 or len(role) > 128:
            name, role, body = "", "", block
        link = re.search(r"https?://[^\s|]+", block)
        entries.append({"name": name, "role": role, "period": period[0] if period else "",
                        "description": body[:4000], "link": link[0][:512] if link else ""})
    return entries[:30]


def _profile_draft(sections: dict[str, str], contact: dict[str, Any]) -> dict[str, Any]:
    header = sections.get("header", "")
    education = sections.get("education", "")

    def field(label: str) -> str:
        match = re.search(rf"(?:^|[\s|])(?:{label})\s*:\s*([^\n|,;，；]+?)(?=\s+[^\s:]+:|[\n|,;，；]|$)", header + "\n" + education, re.I)
        return match[1].strip()[:128] if match else ""

    name = field("姓名|Name")
    first = header.partition("\n")[0].strip()
    if not name and re.fullmatch(r"[\u4e00-\u9fff]{2,4}", first) and first not in {"个人简历", "求职简历", "基本信息", "简历", "个人信息"}:
        name = first
    school = re.search(r"([\u4e00-\u9fff]{2,}(?:大学|学院|学校))(?:\s|[|,]|$)", education)
    years = re.findall(r"(?:19|20)\d{2}", education.partition("\n")[0])
    major = field("专业|Major")
    if school and not major:
        match = re.match(r"[\s|]+([^\s|]+)[\s|]+(?:本科|硕士|博士|大专)", education[school.end(1):])
        major = match[1][:64] if match else ""
    year = field("毕业年份|毕业时间")[:4]
    accounts = re.findall(r"(?:^|[\s|])(GitHub|LinkedIn|微信号?|个人主页|博客|Gitee)\s*:\s*([^\s|]+)", header, re.I)
    return {
        "education": next(iter(contact["education_levels"]), ""),
        "school": field("学校|毕业院校|院校") or (school[1][:128] if school else ""),
        "major": major[:64],
        "graduation_year": year if re.fullmatch(r"(?:19|20)\d{2}", year) else years[1] if len(years) == 2 else "",
        "details": {
            "name": name, "phone": contact["phone"], "email": contact["email"][:254],
            "city": field("现居城市|现居地|城市|City"), "target": field("期望职位|求职意向|目标岗位"),
            "summary": sections.get("summary", "")[:4000], "skills": sections.get("skills", "")[:4000],
            "awards": sections.get("certifications", "")[:4000],
            "work": _experiences(sections.get("experience", "")),
            "projects": _experiences(sections.get("projects", "")),
            "social": [{"platform": platform, "account": account[:512]} for platform, account in accounts[:20]],
        },
    }


def _evidence_for_match(text: str, start: int, end: int) -> str:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    if line_end < 0:
        line_end = len(text)
    line = text[line_start:line_end].strip()
    if len(line) <= 240:
        return line
    left = max(0, start - 80)
    right = min(len(text), end + 80)
    return text[left:right].replace("\n", " ").strip()


def extract_resume_skills(text: str, lexicon: Lexicon) -> list[dict[str, Any]]:
    matcher = SkillMatcher(lexicon)
    skills: list[dict[str, Any]] = []
    for code, start, end in matcher.find(text):
        skill = lexicon.by_code[code]
        skills.append(
            {
                "code": skill.code,
                "name": skill.name,
                "category": skill.category,
                "general": skill.general,
                "evidence": _evidence_for_match(text, start, end),
                "mastery": 1.0,
                "confirmed": False,
                "source": "parsed",
            }
        )
    return skills


def parse_resume_file(
    path: str | Path,
    lexicon: Lexicon,
) -> dict[str, Any]:
    source = Path(path)
    text, metadata = extract_resume_text(source)
    sections = split_sections(text)
    contact = _contact_info(text)
    skills = extract_resume_skills(text, lexicon)
    warnings: list[str] = []
    if not skills:
        warnings.append("简历中没有匹配到词典里的技能，可在技能画像中自行补充")
    if not sections.get("education"):
        warnings.append("没有识别到明确的教育背景段落")
    if not any(
        sections.get(name) for name in ("experience", "projects")
    ):
        warnings.append("没有识别到实习或项目经历段落")
    return {
        "source": {
            "file_name": source.name,
            "format": metadata.get("format", ""),
            **{key: value for key, value in metadata.items() if key != "format"},
            "char_count": len(text),
        },
        "text": text,
        "structured": {
            "contact": contact,
            "draft": _profile_draft(sections, contact),
            "sections": sections,
        },
        "skills": skills,
        "warnings": warnings,
    }
