"""技能词典加载、校验和文本匹配。"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import ahocorasick


class LexiconValidationError(ValueError):
    """技能词典不符合约定时抛出。"""


@dataclass(frozen=True)
class Skill:
    code: str
    name: str
    aliases: tuple[str, ...]
    category: str
    general: bool


class Lexicon:
    def __init__(
        self,
        version: str,
        description: str,
        skills: Iterable[Skill],
    ) -> None:
        self.version = version
        self.description = description
        self.skills = tuple(skills)
        self.by_code = {skill.code: skill for skill in self.skills}
        self.professional_skills = tuple(
            skill for skill in self.skills if not skill.general
        )
        self.general_skills = tuple(skill for skill in self.skills if skill.general)
        self.professional_codes = tuple(skill.code for skill in self.professional_skills)
        self.category_names = tuple(
            sorted({skill.category for skill in self.professional_skills})
        )

    @property
    def skill_count(self) -> int:
        return len(self.skills)

    @property
    def professional_count(self) -> int:
        return len(self.professional_skills)

    @property
    def general_count(self) -> int:
        return len(self.general_skills)


def _validated_alias(value: object) -> str:
    if not isinstance(value, str):
        raise LexiconValidationError(f"技能别名必须是字符串: {value!r}")
    alias = value.strip()
    if not alias:
        raise LexiconValidationError("技能别名不能为空")
    return alias


def load_lexicon(path: str | Path) -> Lexicon:
    source = Path(path)
    data = json.loads(source.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise LexiconValidationError("词典文件顶层必须是 JSON 对象")

    version = data.get("version")
    if not isinstance(version, str) or not version.strip():
        raise LexiconValidationError("词典缺少 version")

    raw_skills = data.get("skills")
    if not isinstance(raw_skills, list) or not raw_skills:
        raise LexiconValidationError("词典缺少非空的 skills 数组")

    code_set: set[str] = set()
    name_set: set[str] = set()
    alias_owner: dict[str, str] = {}
    skills: list[Skill] = []

    for index, item in enumerate(raw_skills):
        if not isinstance(item, dict):
            raise LexiconValidationError(f"skills[{index}] 必须是对象")
        code = str(item.get("code", "")).strip()
        name = str(item.get("name", "")).strip()
        category = str(item.get("category", "")).strip()
        if not code or not name or not category:
            raise LexiconValidationError(
                f"skills[{index}] 缺少 code、name 或 category"
            )
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*", code):
            raise LexiconValidationError(f"技能 code 只能使用小写字母、数字和 ._-: {code!r}")
        if code in code_set:
            raise LexiconValidationError(f"技能 code 重复: {code}")
        if name.casefold() in name_set:
            raise LexiconValidationError(f"技能名称重复: {name}")

        aliases_raw = item.get("aliases", [])
        if not isinstance(aliases_raw, list):
            raise LexiconValidationError(f"{code} 的 aliases 必须是数组")
        aliases: list[str] = []
        for value in [name, *aliases_raw]:
            alias = _validated_alias(value)
            if alias not in aliases:
                aliases.append(alias)

        for alias in aliases:
            key = alias.casefold()
            owner = alias_owner.get(key)
            if owner is not None and owner != code:
                raise LexiconValidationError(
                    f"别名 {alias!r} 同时属于 {owner} 和 {code}"
                )
            alias_owner[key] = code

        code_set.add(code)
        name_set.add(name.casefold())
        skills.append(
            Skill(
                code=code,
                name=name,
                aliases=tuple(aliases),
                category=category,
                general=bool(item.get("general", False)),
            )
        )

    return Lexicon(
        version=version.strip(),
        description=str(data.get("description", "")).strip(),
        skills=skills,
    )


def _contains_ascii_alnum(value: str) -> bool:
    return any(char.isascii() and char.isalnum() for char in value)


class SkillMatcher:
    """按词典别名查找技能，使用 Aho-Corasick 扫描并保留 ASCII 词边界。"""

    def __init__(self, lexicon: Lexicon) -> None:
        self.lexicon = lexicon
        pairs: list[tuple[str, str]] = []
        for skill in lexicon.skills:
            for alias in skill.aliases:
                pairs.append((alias, skill.code))
        if not pairs:
            raise LexiconValidationError("词典没有可用于匹配的别名")
        pairs.sort(key=lambda pair: (-len(pair[0]), pair[0].casefold(), pair[1]))

        automaton = ahocorasick.Automaton()
        self._alias_to_code: dict[str, str] = {}
        for alias, code in pairs:
            folded = alias.casefold()
            if folded not in self._alias_to_code:
                automaton.add_word(folded, (folded, code))
                self._alias_to_code[folded] = code
        automaton.make_automaton()
        self._automaton = automaton

    def find(self, text: str) -> list[tuple[str, int, int]]:
        if not text:
            return []
        folded_text = text.casefold()
        candidates: list[tuple[int, int, int, str]] = []
        for end_index, (alias, code) in self._automaton.iter(folded_text):
            start_index = end_index - len(alias) + 1
            if not self._boundary_ok(folded_text, alias, start_index, end_index):
                continue
            candidates.append((start_index, end_index, len(alias), code))

        # 左边优先，起点相同时长别名优先；随后丢弃与已选片段重叠的结果。
        candidates.sort(key=lambda item: (item[0], -item[2], item[1], item[3]))
        selected: list[tuple[str, int, int]] = []
        last_end = -1
        seen_codes: set[str] = set()
        for start, end, _, code in candidates:
            if code in seen_codes:
                continue
            if start <= last_end:
                continue
            seen_codes.add(code)
            selected.append((code, start, end + 1))
            last_end = end
        return selected

    @staticmethod
    def _boundary_ok(
        text: str, alias: str, start: int, end_inclusive: int
    ) -> bool:
        if not _contains_ascii_alnum(alias):
            return True
        if start > 0:
            before = text[start - 1]
            if before.isascii() and before.isalnum():
                return False
        after_index = end_inclusive + 1
        if after_index < len(text):
            after = text[after_index]
            if after.isascii() and after.isalnum():
                return False
        return True

    def match_codes(self, text: str) -> tuple[str, ...]:
        return tuple(code for code, _, _ in self.find(text))
