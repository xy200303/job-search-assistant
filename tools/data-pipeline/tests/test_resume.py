import json

from docx import Document

from resume_assistant_analytics.lexicon import load_lexicon
from resume_assistant_analytics.resume import (
    extract_resume_text,
    parse_resume_file,
    split_sections,
)


def _lexicon(tmp_path):
    path = tmp_path / "skills.json"
    path.write_text(
        json.dumps(
            {
                "version": "test-v1",
                "description": "test",
                "skills": [
                    {"code": "python", "name": "Python", "aliases": ["Python"], "category": "编程语言", "general": False},
                    {"code": "sql", "name": "SQL", "aliases": ["SQL"], "category": "数据库", "general": False},
                    {"code": "communication", "name": "沟通", "aliases": ["沟通"], "category": "沟通协作", "general": True},
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return load_lexicon(path)


def test_resume_draft(tmp_path):
    path = tmp_path / "sample.txt"
    path.write_text(
        "姓名：测试甲 | 城市：杭州\nGitHub: sample\nqa@example.org\n"
        "教育背景\n2020-2024 示例大学 软件工程 本科\n"
        "工作经历\n2024.01-2024.06 示例公司 | 实习生\n处理数据\n"
        "2024.07-至今 演示公司 | 研发\n开发系统\n项目经历\n示例平台 | 负责人\n搭建服务\n",
        encoding="utf-8",
    )
    draft = parse_resume_file(path, _lexicon(tmp_path))["structured"]["draft"]
    details = draft["details"]
    assert (draft["school"], draft["major"], draft["graduation_year"]) == ("示例大学", "软件工程", "2024")
    assert (details["name"], details["city"], details["email"]) == ("测试甲", "杭州", "qa@example.org")
    assert details["social"] == [{"platform": "GitHub", "account": "sample"}]
    assert [entry["name"] for entry in details["work"]] == ["示例公司", "演示公司"]
    assert details["projects"][0]["role"] == "负责人"


def test_parse_txt_resume_sections_and_skills(tmp_path):
    path = tmp_path / "resume.txt"
    path.write_text(
        "张三\n电话：13800138000 邮箱：test@example.com\n\n"
        "教育背景\n2019-2023 某大学 计算机科学与技术 本科\n\n"
        "实习经历\n2022 某公司 使用 Python 和 SQL 完成数据清洗\n\n"
        "技能\nPython、SQL、沟通\n",
        encoding="utf-8",
    )
    lexicon = _lexicon(tmp_path)
    result = parse_resume_file(path, lexicon)
    codes = {skill["code"] for skill in result["skills"]}
    assert {"python", "sql", "communication"} <= codes
    assert "education" in result["structured"]["sections"]
    assert "experience" in result["structured"]["sections"]
    assert "Python" in extract_resume_text(path)[0]
    assert "使用 Python 和 SQL 完成数据清洗" in next(
        skill["evidence"] for skill in result["skills"] if skill["code"] == "python"
    )


def test_parse_docx_resume_tables(tmp_path):
    path = tmp_path / "resume.docx"
    document = Document()
    document.add_paragraph("李四")
    document.add_paragraph("教育背景")
    document.add_paragraph("某大学 本科")
    table = document.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "技能"
    table.cell(0, 1).text = "Python SQL"
    document.save(path)
    result = parse_resume_file(path, _lexicon(tmp_path))
    assert {skill["code"] for skill in result["skills"]} == {"python", "sql"}
    assert "某大学 本科" in result["text"]


def test_split_sections_without_headings():
    assert split_sections("只有一段经历\n没有标题") == {"header": "只有一段经历\n没有标题"}
