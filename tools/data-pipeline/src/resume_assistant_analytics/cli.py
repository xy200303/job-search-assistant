"""命令行入口。"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .lexicon import load_lexicon
from .network import BuildParams
from .pipeline import build_snapshot
from .resume import parse_resume_file
from .document import render_resume_docx_file


def _default_root() -> Path:
    return Path(__file__).resolve().parents[4]


def _progress(message: str) -> None:
    print(f"[analytics] {message}", file=sys.stderr, flush=True)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="resume-assistant-analytics",
        description="求职智能助手的招聘数据与简历分析工具",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    build = subparsers.add_parser("build-network", help="构建岗位技能网络快照")
    build.add_argument(
        "--input",
        type=Path,
        default=_default_root() / "data" / "raw" / "职优越岗位_5万条.xlsx",
        help="招聘 Excel 文件",
    )
    build.add_argument(
        "--lexicon",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "lexicon" / "skills_v1.json",
        help="技能词典 JSON 文件",
    )
    build.add_argument(
        "--version",
        default="jobs-2026.12-draft-v1",
        help="网络版本号，会写入 manifest 并作为默认输出目录名",
    )
    build.add_argument(
        "--output",
        type=Path,
        default=None,
        help="输出目录；默认是 data/processed/<version>",
    )
    build.add_argument("--seed", type=int, default=42)
    build.add_argument("--candidate-clusters", type=int, default=650)
    build.add_argument(
        "--no-merge",
        action="store_false",
        dest="merge_candidates",
        default=True,
        help="保留 MiniBatchKMeans 候选簇，不执行候选簇合并",
    )
    build.add_argument("--top-k", type=int, default=8)
    build.add_argument("--title-weight", type=float, default=0.7)
    build.add_argument("--skill-weight", type=float, default=0.3)
    build.add_argument("--batch-size", type=int, default=2048)
    build.add_argument("--kmeans-n-init", type=int, default=3)
    build.add_argument("--kmeans-max-iter", type=int, default=100)
    build.add_argument("--title-max-features", type=int, default=30000)
    build.add_argument("--title-min-df", type=int, default=2)
    build.add_argument("--min-salary-samples", type=int, default=5)
    build.add_argument("--merge-skill-alone", type=float, default=0.88)
    build.add_argument("--merge-skill-both", type=float, default=0.72)
    build.add_argument("--merge-name-both", type=float, default=0.22)

    validate = subparsers.add_parser("validate-lexicon", help="校验技能词典")
    validate.add_argument(
        "--lexicon",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "lexicon" / "skills_v1.json",
    )

    resume = subparsers.add_parser("parse-resume", help="抽取简历文本、段落和技能证据")
    resume.add_argument("--file", type=Path, required=True, help="PDF、DOCX、TXT 或 MD 简历")
    resume.add_argument(
        "--lexicon",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "lexicon" / "skills_v1.json",
        help="技能词典 JSON 文件",
    )
    render = subparsers.add_parser("render-resume-docx", help="根据结构化简历生成 Word 修订版")
    render.add_argument("--input", type=Path, required=True, help="结构化简历 JSON 文件")
    render.add_argument("--output", type=Path, required=True, help="输出 DOCX 文件")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "validate-lexicon":
        try:
            lexicon = load_lexicon(args.lexicon)
        except Exception as exc:
            print(f"技能词典校验失败: {exc}", file=sys.stderr)
            return 1
        categories: dict[str, int] = {}
        for skill in lexicon.skills:
            categories[skill.category] = categories.get(skill.category, 0) + 1
        print(
            json.dumps(
                {
                    "version": lexicon.version,
                    "skill_count": lexicon.skill_count,
                    "similarity_skill_count": lexicon.professional_count,
                    "general_skill_count": lexicon.general_count,
                    "category_count": len(categories),
                    "categories": categories,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if args.command == "build-network":
        output = args.output or (
            _default_root() / "data" / "processed" / args.version
        )
        params = BuildParams(
            seed=args.seed,
            candidate_clusters=args.candidate_clusters,
            merge_candidates=args.merge_candidates,
            batch_size=args.batch_size,
            kmeans_n_init=args.kmeans_n_init,
            kmeans_max_iter=args.kmeans_max_iter,
            title_weight=args.title_weight,
            skill_weight=args.skill_weight,
            top_k=args.top_k,
            title_max_features=args.title_max_features,
            title_min_df=args.title_min_df,
            min_salary_samples=args.min_salary_samples,
            merge_skill_alone=args.merge_skill_alone,
            merge_skill_both=args.merge_skill_both,
            merge_name_both=args.merge_name_both,
        )
        try:
            manifest = build_snapshot(
                input_path=args.input,
                lexicon_path=args.lexicon,
                output_dir=output,
                version=args.version,
                params=params,
                progress=_progress,
            )
        except Exception as exc:
            print(f"构建失败: {exc}", file=sys.stderr)
            return 1
        print(
            json.dumps(
                {
                    "version": manifest["version"],
                    "output": str(output),
                    "row_count": manifest["input"]["row_count"],
                    "lexicon_version": manifest["lexicon"]["version"],
                    "metrics": manifest["metrics"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if args.command == "parse-resume":
        try:
            lexicon = load_lexicon(args.lexicon)
            parsed = parse_resume_file(args.file, lexicon)
        except Exception as exc:
            print(f"简历解析失败: {exc}", file=sys.stderr)
            return 1
        print(json.dumps(parsed, ensure_ascii=False, indent=2))
        return 0

    if args.command == "render-resume-docx":
        try:
            render_resume_docx_file(args.input, args.output)
        except Exception as exc:
            print(f"简历导出失败: {exc}", file=sys.stderr)
            return 1
        print(json.dumps({"output": str(args.output)}, ensure_ascii=False))
        return 0

    parser.error("未知命令")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
