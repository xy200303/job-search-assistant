import json

import pytest

from resume_assistant_analytics.lexicon import (
    LexiconValidationError,
    SkillMatcher,
    load_lexicon,
)


def _write_lexicon(path, skills):
    path.write_text(
        json.dumps(
            {
                "version": "test-v1",
                "description": "test",
                "skills": skills,
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def test_skill_matching_respects_ascii_boundaries_and_longest_alias(tmp_path):
    lexicon_path = tmp_path / "skills.json"
    _write_lexicon(
        lexicon_path,
        [
            {"code": "python", "name": "Python", "aliases": ["Python"], "category": "编程语言", "general": False},
            {"code": "go", "name": "Go", "aliases": ["Go"], "category": "编程语言", "general": False},
            {"code": "ai", "name": "人工智能", "aliases": ["人工智能", "AI"], "category": "人工智能", "general": False},
            {"code": "aigc", "name": "生成式人工智能", "aliases": ["AIGC"], "category": "人工智能", "general": False},
            {"code": "c_lang", "name": "C语言", "aliases": ["C语言", "C"], "category": "编程语言", "general": False},
            {"code": "cpp", "name": "C++", "aliases": ["C++"], "category": "编程语言", "general": False},
            {"code": "communication", "name": "沟通协作", "aliases": ["沟通协作"], "category": "沟通协作", "general": True},
        ],
    )
    lexicon = load_lexicon(lexicon_path)
    matcher = SkillMatcher(lexicon)
    text = "熟悉 Python 和 Go，了解AI与 AIGC，掌握 C++ 和 C语言，重视沟通协作；Google 不作为技能。"
    codes = set(matcher.match_codes(text))
    assert {"python", "go", "ai", "aigc", "cpp", "c_lang", "communication"} <= codes
    assert len(matcher.match_codes("Google")) == 0
    assert matcher.match_codes("AIGC") == ("aigc",)
    assert matcher.match_codes("C++开发") == ("cpp",)
    assert matcher.match_codes("C") == ("c_lang",)


def test_lexicon_rejects_alias_that_belongs_to_two_skills(tmp_path):
    lexicon_path = tmp_path / "skills.json"
    _write_lexicon(
        lexicon_path,
        [
            {"code": "python", "name": "Python", "aliases": ["Python"], "category": "编程语言", "general": False},
            {"code": "sql", "name": "SQL", "aliases": ["Python"], "category": "数据库", "general": False},
        ],
    )
    with pytest.raises(LexiconValidationError):
        load_lexicon(lexicon_path)
