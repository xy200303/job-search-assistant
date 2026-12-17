import json

from docx import Document

from resume_assistant_analytics.document import render_resume_docx, render_resume_docx_file


def test_render_resume_docx_preserves_sections_and_header(tmp_path):
    payload = {
        "sections": {
            "header": "林青\n电话：13800001111 邮箱：linqing@example.com",
            "education": "2023.09-2027.06 深圳大学 计算机科学与技术 本科",
            "experience": "2026.03-2026.08 某互联网公司 数据分析实习生\n- 使用 Python 清洗数据",
            "skills": "Python、SQL、Pandas",
        }
    }
    source = tmp_path / "resume.json"
    target = tmp_path / "resume.docx"
    source.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    render_resume_docx_file(source, target)

    document = Document(str(target))
    text = "\n".join(paragraph.text for paragraph in document.paragraphs)
    assert "林青" in text
    assert "教育背景" in text
    assert "深圳大学" in text
    assert "实习与工作" in text
    assert "使用 Python 清洗数据" in text
    assert "技能" in text
    assert "Python、SQL、Pandas" in text


def test_render_resume_docx_rejects_invalid_structure(tmp_path):
    output = tmp_path / "resume.docx"
    try:
        render_resume_docx({"sections": "not-a-map"}, output)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid structured resume must be rejected")
