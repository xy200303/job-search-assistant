"""把招聘表和技能词典构建为版本化网络快照。"""

from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from . import __version__
from .ingest import RAW_SHEET, read_jobs
from .lexicon import load_lexicon
from .network import BuildParams, build_network


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _write_json(path: Path, value: Any) -> None:
    path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _write_jobs(path: Path, jobs: list[dict[str, Any]]) -> int:
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as stream:
        for job in jobs:
            stream.write(
                json.dumps(job, ensure_ascii=False, separators=(",", ":")) + "\n"
            )
            count += 1
    return count


def build_snapshot(
    input_path: str | Path,
    lexicon_path: str | Path,
    output_dir: str | Path,
    version: str = "jobs-2026.12-draft-v1",
    params: BuildParams | None = None,
    progress: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    params = params or BuildParams()
    report = progress or (lambda _: None)
    input_file = Path(input_path)
    lexicon_file = Path(lexicon_path)
    output = Path(output_dir)
    if output.exists():
        raise FileExistsError(f"输出目录已存在，网络版本不能覆盖: {output}")
    if not input_file.is_file():
        raise FileNotFoundError(f"招聘表不存在: {input_file}")
    if not lexicon_file.is_file():
        raise FileNotFoundError(f"技能词典不存在: {lexicon_file}")

    report("加载技能词典")
    lexicon = load_lexicon(lexicon_file)
    report("读取招聘数据")
    jobs, ingest_stats = read_jobs(input_file)
    artifacts = build_network(jobs, lexicon, params=params, progress=progress)

    output.parent.mkdir(parents=True, exist_ok=True)
    temp_dir = Path(
        tempfile.mkdtemp(prefix=f".{output.name}.tmp-", dir=str(output.parent))
    )
    try:
        report("写入网络快照")
        shutil.copyfile(lexicon_file, temp_dir / "skills.json")
        _write_json(temp_dir / "occupations.json", artifacts.occupations)
        _write_json(temp_dir / "edges.json", artifacts.edges)
        job_rows = _write_jobs(temp_dir / "jobs.jsonl", jobs)

        manifest = {
            "schema_version": 1,
            "version": version,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "generator": {
                "name": "resume-assistant-analytics",
                "version": __version__,
            },
            "input": {
                "file_name": input_file.name,
                "sha256": _sha256(input_file),
                "size_bytes": input_file.stat().st_size,
                "sheet": RAW_SHEET,
                "row_count": len(jobs),
            },
            "lexicon": {
                "file_name": lexicon_file.name,
                "sha256": _sha256(lexicon_file),
                "version": lexicon.version,
                "description": lexicon.description,
                "skill_count": lexicon.skill_count,
                "similarity_skill_count": lexicon.professional_count,
                "general_skill_count": lexicon.general_count,
                "category_count": len(lexicon.category_names),
                "categories": list(lexicon.category_names),
            },
            "params": asdict(params),
            "data_quality": ingest_stats,
            "metrics": artifacts.metrics,
            "files": {
                "jobs": {"name": "jobs.jsonl", "rows": job_rows},
                "occupations": {
                    "name": "occupations.json",
                    "rows": len(artifacts.occupations),
                },
                "edges": {"name": "edges.json", "rows": len(artifacts.edges)},
                "skills": {"name": "skills.json"},
            },
            "warnings": [
                "技能词典由项目根据岗位数据整理的草稿版本生成，与研究稿提到的 457 项外部词典不保证一致。",
                "职业名称相似度按岗位名称字符 1-3 元语法 TF-IDF 余弦计算；研究稿没有给出名称相似度的具体实现，本版本采用这个口径。",
                "薪资区间先按计薪周期折算为月薪：日薪乘 21.75、年薪除以 12、时薪乘 174，月薪保持不变。",
                "没有命中专业技能（非通用素质）的岗位，按岗位名称向量归入最近的职业节点；它们计入岗位数量，但不参与节点名称、技能出现率和职业相似度的计算。",
                "职业名称优先取节点内达到 5% 占比且至少出现两次的主导岗位名称；名称分散时使用最突出技能或类别命名，重名时追加序号。",
                "网络边先对每个职业节点取权重最高的 top-k 邻居，再合并为无向边。",
                "其余参数按研究稿和研究材料中的规则设置；本快照不代表复现了研究稿的全部网络结果。",
            ],
        }
        _write_json(temp_dir / "manifest.json", manifest)
        temp_dir.rename(output)
    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise
    report("网络快照写入完成")
    return manifest
