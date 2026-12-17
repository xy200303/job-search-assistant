import json

from resume_assistant_analytics.lexicon import load_lexicon
from resume_assistant_analytics.network import BuildParams, build_network


def _lexicon(tmp_path):
    path = tmp_path / "skills.json"
    path.write_text(
        json.dumps(
            {
                "version": "test-v1",
                "description": "test",
                "skills": [
                    {"code": "python", "name": "Python", "aliases": ["Python"], "category": "编程语言", "general": False},
                    {"code": "mysql", "name": "MySQL", "aliases": ["MySQL"], "category": "数据库", "general": False},
                    {"code": "linux", "name": "Linux", "aliases": ["Linux"], "category": "操作系统", "general": False},
                    {"code": "analysis", "name": "数据分析", "aliases": ["数据分析"], "category": "数据与统计", "general": False},
                    {"code": "excel", "name": "Excel", "aliases": ["Excel"], "category": "数据与统计", "general": False},
                    {"code": "ps", "name": "Photoshop", "aliases": ["Photoshop"], "category": "设计与创意", "general": False},
                    {"code": "recruit", "name": "招聘", "aliases": ["招聘"], "category": "人力资源", "general": False},
                    {"code": "communication", "name": "沟通", "aliases": ["沟通"], "category": "沟通协作", "general": True},
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return load_lexicon(path)


def _jobs():
    rows = [
        ("Python后端开发", "熟悉Python和MySQL，了解Linux"),
        ("Python后端开发工程师", "熟悉Python、MySQL和Linux"),
        ("数据分析师", "熟练使用数据分析与Excel"),
        ("数据分析专员", "负责数据分析，要求熟悉Excel"),
        ("视觉设计师", "熟练使用Photoshop", "沟通"),
        ("平面设计师", "使用Photoshop完成视觉设计", "沟通"),
        ("招聘专员", "负责招聘和候选人沟通"),
        ("招聘助理", "协助招聘，要求沟通能力"),
        ("行政助理", "负责资料整理和会议安排"),
        ("储备岗", "完成日常事务"),
    ]
    jobs = []
    for index, item in enumerate(rows, start=1):
        title, description = item[0], item[1] + ((" " + item[2]) if len(item) > 2 else "")
        jobs.append(
            {
                "job_id": str(index),
                "title": title,
                "title_raw": title,
                "description": description,
                "education_min": "本科",
                "company_type": "民企",
                "salary_band_monthly": (6000.0, 9000.0),
                "skills": [],
            }
        )
    return jobs


def test_build_network_assigns_all_jobs_and_builds_edges(tmp_path):
    lexicon = _lexicon(tmp_path)
    jobs = _jobs()
    params = BuildParams(
        seed=7,
        candidate_clusters=3,
        batch_size=8,
        kmeans_n_init=2,
        kmeans_max_iter=30,
        merge_skill_alone=0.9,
        merge_skill_both=0.8,
        merge_name_both=0.1,
        top_k=2,
        title_min_df=1,
        min_salary_samples=1,
    )
    artifacts = build_network(jobs, lexicon, params=params)

    assert artifacts.metrics["num_postings"] == len(jobs)
    assert artifacts.metrics["num_occupations"] == len(artifacts.occupations)
    assert all(job["occupation_id"].startswith("occ-") for job in jobs)
    assert len({job["occupation_id"] for job in jobs}) == len(artifacts.occupations)
    assert artifacts.metrics["num_no_professional_skill_postings"] == 2
    assert all(edge["source"] != edge["target"] for edge in artifacts.edges)

    valid_ids = {occupation["id"] for occupation in artifacts.occupations}
    assert all(edge["source"] in valid_ids for edge in artifacts.edges)
    assert all(edge["target"] in valid_ids for edge in artifacts.edges)
    assert all(0 <= edge["weight"] <= 1 for edge in artifacts.edges)
    assert all("skill_rates" in occupation for occupation in artifacts.occupations)


def test_network_build_is_deterministic(tmp_path):
    lexicon = _lexicon(tmp_path)
    params = BuildParams(
        seed=7,
        candidate_clusters=3,
        batch_size=8,
        kmeans_n_init=2,
        kmeans_max_iter=30,
        merge_skill_alone=0.9,
        merge_skill_both=0.8,
        merge_name_both=0.1,
        top_k=2,
        title_min_df=1,
        min_salary_samples=1,
    )
    first = build_network(_jobs(), lexicon, params=params)
    second = build_network(_jobs(), lexicon, params=params)
    assert first.metrics == second.metrics
    assert first.occupations == second.occupations
    assert first.edges == second.edges
