"""简历修订版 Word 文档生成。"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


SECTION_LABELS = {
    "education": "教育背景",
    "experience": "实习与工作",
    "projects": "项目经历",
    "skills": "技能",
    "certifications": "证书与奖项",
    "summary": "自我评价",
    "other": "其他内容",
}
SECTION_ORDER = ("education", "experience", "projects", "skills", "certifications", "summary", "other")
BULLET_PATTERN = re.compile(r"^[-*•·]\s*")


def _set_east_asian_font(style: Any, font_name: str) -> None:
    style.font.name = font_name
    rpr = style.element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:eastAsia"), font_name)


def _add_bottom_border(paragraph: Any) -> None:
    paragraph_properties = paragraph._p.get_or_add_pPr()
    borders = paragraph_properties.find(qn("w:pBdr"))
    if borders is None:
        borders = OxmlElement("w:pBdr")
        paragraph_properties.append(borders)
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "6")
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), "C5D4CB")
    borders.append(bottom)


def _add_section_heading(document: Any, label: str) -> None:
    paragraph = document.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(13)
    paragraph.paragraph_format.space_after = Pt(4)
    run = paragraph.add_run(label)
    run.bold = True
    run.font.size = Pt(12.5)
    run.font.color.rgb = RGBColor(0x1F, 0x3A, 0x34)
    _add_bottom_border(paragraph)


def render_resume_docx(payload: dict[str, Any], output_path: Path) -> None:
    sections = payload.get("sections")
    if not isinstance(sections, dict):
        raise ValueError("简历结构无效")
    document = Document()
    for section in document.sections:
        section.top_margin = Cm(1.8)
        section.bottom_margin = Cm(1.8)
        section.left_margin = Cm(2.0)
        section.right_margin = Cm(2.0)
    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)
    _set_east_asian_font(normal, "微软雅黑")
    try:
        bullet_style = document.styles["List Bullet"]
        bullet_style.font.name = "Calibri"
        bullet_style.font.size = Pt(10.5)
        _set_east_asian_font(bullet_style, "微软雅黑")
    except KeyError:
        pass

    header = str(sections.get("header") or "").strip()
    header_lines = [line.strip() for line in header.splitlines() if line.strip()]
    if header_lines:
        name_paragraph = document.add_paragraph()
        name_paragraph.paragraph_format.space_after = Pt(4)
        name_run = name_paragraph.add_run(header_lines[0])
        name_run.bold = True
        name_run.font.size = Pt(20)
        for line in header_lines[1:]:
            contact_paragraph = document.add_paragraph()
            contact_paragraph.paragraph_format.space_after = Pt(0)
            contact_run = contact_paragraph.add_run(line)
            contact_run.font.size = Pt(9.5)
            contact_run.font.color.rgb = RGBColor(0x5F, 0x6F, 0x66)

    for key in SECTION_ORDER:
        text = sections.get(key)
        if not isinstance(text, str) or not text.strip():
            continue
        _add_section_heading(document, SECTION_LABELS[key])
        for raw_line in text.splitlines():
            line = raw_line.strip()
            if not line:
                continue
            match = BULLET_PATTERN.match(line)
            if match:
                paragraph = document.add_paragraph(style="List Bullet")
                line = line[match.end() :].strip()
            else:
                paragraph = document.add_paragraph()
            paragraph.paragraph_format.space_after = Pt(2)
            paragraph.paragraph_format.line_spacing = 1.15
            paragraph.add_run(line)

    document.save(str(output_path))


def render_resume_docx_file(input_path: Path, output_path: Path) -> None:
    payload = json.loads(Path(input_path).read_text(encoding="utf-8"))
    render_resume_docx(payload, Path(output_path))
