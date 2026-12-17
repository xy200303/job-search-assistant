"""岗位技能网络构建：技能匹配、职业聚类、相似边和网络指标。"""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass
from typing import Any, Callable

import numpy as np
from scipy import sparse
from scipy.sparse.csgraph import connected_components
from sklearn.cluster import MiniBatchKMeans
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import normalize

from .ingest import clean_cluster_title, clean_skill_text, is_clean_label_title
from .lexicon import Lexicon, SkillMatcher


@dataclass(frozen=True)
class BuildParams:
    seed: int = 42
    candidate_clusters: int = 650
    merge_candidates: bool = True
    batch_size: int = 2048
    kmeans_n_init: int = 3
    kmeans_max_iter: int = 100
    title_weight: float = 0.7
    skill_weight: float = 0.3
    merge_skill_alone: float = 0.88
    merge_skill_both: float = 0.72
    merge_name_both: float = 0.22
    item_similarity_weight: float = 0.7
    category_similarity_weight: float = 0.3
    top_k: int = 8
    salary_floor: float = 0.2
    company_penalty_per_step: float = 0.08
    company_penalty_max_steps: int = 2
    title_max_features: int = 30000
    title_min_df: int = 2
    min_salary_samples: int = 5


@dataclass
class NetworkArtifacts:
    occupations: list[dict[str, Any]]
    edges: list[dict[str, Any]]
    metrics: dict[str, Any]


class _UnionFind:
    def __init__(self, count: int) -> None:
        self.parent = list(range(count))

    def find(self, value: int) -> int:
        while self.parent[value] != value:
            self.parent[value] = self.parent[self.parent[value]]
            value = self.parent[value]
        return value

    def union(self, left: int, right: int) -> None:
        root_left = self.find(left)
        root_right = self.find(right)
        if root_left == root_right:
            return
        if root_left < root_right:
            self.parent[root_right] = root_left
        else:
            self.parent[root_left] = root_right


def _round(value: Any, digits: int = 6) -> float:
    return round(float(value), digits)


def _mean_sparse_row(matrix: sparse.spmatrix, indices: np.ndarray) -> sparse.csr_matrix:
    average = matrix[indices].mean(axis=0)
    return sparse.csr_matrix(np.asarray(average))


def _mode_text(values: list[str], ignored: set[str] | None = None) -> str | None:
    skip = ignored or set()
    counter = Counter(value for value in values if value and value not in skip)
    if not counter:
        return None
    return counter.most_common(1)[0][0]


def _occupation_name(titles: list[str]) -> str:
    counter = Counter(titles)
    max_count = max(counter.values())
    candidates = [title for title, count in counter.items() if count == max_count]
    return min(candidates, key=lambda title: (len(title), title))


def _penalty_education(ranks: list[int | None]) -> np.ndarray:
    array = np.array([-1 if rank is None else rank for rank in ranks], dtype=int)
    valid = (array[:, None] >= 0) & (array[None, :] >= 0)
    difference = np.abs(array[:, None] - array[None, :])
    factors = np.ones((len(array), len(array)), dtype=np.float64)
    factors[valid & (difference == 2)] = 0.7
    factors[valid & (difference >= 3)] = 0.4
    return factors


def _penalty_company(ranks: list[int | None], params: BuildParams) -> np.ndarray:
    array = np.array([-1 if rank is None else rank for rank in ranks], dtype=int)
    valid = (array[:, None] >= 0) & (array[None, :] >= 0)
    difference = np.abs(array[:, None] - array[None, :])
    steps = np.minimum(difference, params.company_penalty_max_steps)
    factors = np.ones((len(array), len(array)), dtype=np.float64)
    factors[valid] = 1.0 - params.company_penalty_per_step * steps[valid]
    return factors


def _penalty_salary(
    bands: list[tuple[float, float] | None], params: BuildParams
) -> np.ndarray:
    count = len(bands)
    low = np.full(count, np.nan, dtype=np.float64)
    high = np.full(count, np.nan, dtype=np.float64)
    for index, band in enumerate(bands):
        if band is not None:
            low[index], high[index] = band

    intersection = np.maximum(
        0.0, np.minimum(high[:, None], high[None, :]) - np.maximum(low[:, None], low[None, :])
    )
    union = np.maximum(high[:, None], high[None, :]) - np.minimum(
        low[:, None], low[None, :]
    )
    overlap = np.divide(
        intersection,
        union,
        out=np.zeros_like(intersection),
        where=union > 0,
    )
    both_present = (~np.isnan(low[:, None])) & (~np.isnan(low[None, :]))
    factors = np.ones((count, count), dtype=np.float64)
    factors[both_present] = np.maximum(params.salary_floor, overlap[both_present])
    return factors


def build_network(
    jobs: list[dict[str, Any]],
    lexicon: Lexicon,
    params: BuildParams | None = None,
    progress: Callable[[str], None] | None = None,
) -> NetworkArtifacts:
    params = params or BuildParams()
    if not jobs:
        raise ValueError("没有可用于构建网络的岗位")
    if not lexicon.professional_skills:
        raise ValueError("技能词典没有可用于相似度计算的非通用技能")

    report = progress or (lambda _: None)
    job_count = len(jobs)
    matcher = SkillMatcher(lexicon)

    report("匹配岗位技能")
    for job in jobs:
        skill_text = clean_skill_text(job.get("description", ""))
        matched = matcher.match_codes(f"{job.get('title', '')}\n{skill_text}")
        job["skills"] = list(matched)
        job["skill_count"] = len(matched)

    professional_codes = lexicon.professional_codes
    skill_index = {code: index for index, code in enumerate(professional_codes)}
    skill_matrix_dense = np.zeros((job_count, len(professional_codes)), dtype=np.float32)
    for row_index, job in enumerate(jobs):
        for code in job["skills"]:
            column_index = skill_index.get(code)
            if column_index is not None:
                skill_matrix_dense[row_index, column_index] = 1.0

    titles = [
        clean_cluster_title(job.get("title", "储备岗") or "储备岗")
        for job in jobs
    ]
    report("计算岗位名称特征")
    vectorizer = TfidfVectorizer(
        analyzer="char",
        ngram_range=(1, 3),
        lowercase=True,
        sublinear_tf=True,
        max_features=params.title_max_features,
        min_df=params.title_min_df,
    )
    title_matrix = vectorizer.fit_transform(titles).tocsr()

    skilled_mask = skill_matrix_dense.sum(axis=1) > 0
    skilled_indices = np.flatnonzero(skilled_mask)
    if len(skilled_indices) == 0:
        raise ValueError("所有岗位都没有命中专业技能，无法聚类")

    report("执行职业聚类")
    combined = sparse.hstack(
        [
            params.title_weight * title_matrix,
            params.skill_weight * sparse.csr_matrix(skill_matrix_dense),
        ],
        format="csr",
    )
    cluster_count = min(params.candidate_clusters, len(skilled_indices))
    kmeans = MiniBatchKMeans(
        n_clusters=cluster_count,
        random_state=params.seed,
        batch_size=params.batch_size,
        n_init=params.kmeans_n_init,
        max_iter=params.kmeans_max_iter,
        verbose=0,
    )
    labels = kmeans.fit_predict(combined[skilled_indices])
    unique_labels = np.unique(labels)
    label_to_candidate = {int(label): index for index, label in enumerate(unique_labels)}
    candidates_count = len(unique_labels)

    report("计算候选簇中心")
    skill_centroids = np.zeros(
        (candidates_count, len(professional_codes)), dtype=np.float32
    )
    title_rows: list[sparse.csr_matrix] = []
    candidate_members: list[np.ndarray] = []
    for label, candidate_index in label_to_candidate.items():
        members = skilled_indices[labels == label]
        candidate_members.append(members)
        skill_centroids[candidate_index] = skill_matrix_dense[members].mean(axis=0)
        title_rows.append(_mean_sparse_row(title_matrix, members))

    title_centroids = normalize(sparse.vstack(title_rows), norm="l2", copy=False)
    candidate_skill_similarity = cosine_similarity(skill_centroids)
    candidate_title_similarity = cosine_similarity(title_centroids)

    report("合并相近候选职业")
    union_find = _UnionFind(candidates_count)
    if params.merge_candidates:
        for left in range(candidates_count):
            for right in range(left + 1, candidates_count):
                skill_similarity = candidate_skill_similarity[left, right]
                if skill_similarity >= params.merge_skill_alone:
                    union_find.union(left, right)
                elif (
                    skill_similarity >= params.merge_skill_both
                    and candidate_title_similarity[left, right] >= params.merge_name_both
                ):
                    union_find.union(left, right)

    root_to_group: dict[int, int] = {}
    candidate_to_group: list[int] = []
    for candidate in range(candidates_count):
        root = union_find.find(candidate)
        if root not in root_to_group:
            root_to_group[root] = len(root_to_group)
        candidate_to_group.append(root_to_group[root])
    merged_group_count = len(root_to_group)

    job_group = np.full(job_count, -1, dtype=int)
    for candidate, members in enumerate(candidate_members):
        job_group[members] = candidate_to_group[candidate]

    report("按名称归入无技能岗位")
    professional_matrix_sparse = sparse.csr_matrix(skill_matrix_dense)
    group_title_centroids: list[sparse.csr_matrix] = []
    group_skilled_members: list[np.ndarray] = []
    for group in range(merged_group_count):
        members = np.flatnonzero(job_group == group)
        group_skilled_members.append(members)
        group_title_centroids.append(_mean_sparse_row(title_matrix, members))
    group_title_matrix = normalize(
        sparse.vstack(group_title_centroids), norm="l2", copy=False
    )

    unskilled_indices = np.flatnonzero(~skilled_mask)
    if len(unskilled_indices) > 0:
        scores = title_matrix[unskilled_indices] @ group_title_matrix.T
        scores_dense = (
            scores.toarray() if sparse.issparse(scores) else np.asarray(scores)
        )
        best_group = scores_dense.argmax(axis=1)
        best_score = scores_dense.max(axis=1)
        largest_group = max(
            range(merged_group_count), key=lambda group: len(group_skilled_members[group])
        )
        for row_index, job_index in enumerate(unskilled_indices):
            job_group[job_index] = (
                int(best_group[row_index])
                if best_score[row_index] > 0
                else int(largest_group)
            )

    all_group_members = [np.flatnonzero(job_group == group) for group in range(merged_group_count)]
    old_names = [
        _occupation_name([titles[index] for index in members])
        for members in all_group_members
    ]
    order = sorted(
        range(merged_group_count),
        key=lambda group: (-len(all_group_members[group]), old_names[group], group),
    )
    old_to_new = {old: new for new, old in enumerate(order)}
    output_members = [all_group_members[old] for old in order]
    output_skilled_members = [
        all_group_members[old][skilled_mask[all_group_members[old]]]
        for old in order
    ]
    occupation_ids = [f"occ-{index + 1:04d}" for index in range(merged_group_count)]
    for job_index, old_group in enumerate(job_group):
        jobs[job_index]["occupation_id"] = occupation_ids[old_to_new[int(old_group)]]

    report("汇总职业节点")
    category_names = list(lexicon.category_names)
    category_index = {name: index for index, name in enumerate(category_names)}
    category_map = np.zeros((len(professional_codes), len(category_names)), dtype=np.float32)
    for code, column_index in skill_index.items():
        skill = lexicon.by_code[code]
        category_map[column_index, category_index[skill.category]] = 1.0
    category_matrix_dense = (skill_matrix_dense @ category_map > 0).astype(np.float32)

    occupation_skill_matrix = np.zeros(
        (merged_group_count, len(professional_codes)), dtype=np.float64
    )
    occupation_category_matrix = np.zeros(
        (merged_group_count, len(category_names)), dtype=np.float64
    )
    for new_group, skilled_members in enumerate(output_skilled_members):
        if len(skilled_members) == 0:
            raise ValueError("出现没有技能证据的职业节点")
        occupation_skill_matrix[new_group] = skill_matrix_dense[skilled_members].mean(axis=0)
        occupation_category_matrix[new_group] = category_matrix_dense[skilled_members].mean(axis=0)

    final_names: list[str] = []
    label_sources: list[str] = []
    used_names: dict[str, int] = {}
    for new_group, members in enumerate(output_members):
        skilled_members = output_skilled_members[new_group]
        title_indices = skilled_members if len(skilled_members) else members
        title_counts = Counter(
            titles[index] for index in title_indices if is_clean_label_title(titles[index])
        )
        top_title, top_title_count = (
            title_counts.most_common(1)[0] if title_counts else ("", 0)
        )
        title_threshold = max(2, math.ceil(0.05 * len(title_indices)))
        if top_title_count >= title_threshold:
            base_name = top_title
            label_source = "title"
        else:
            top_skill_index = int(np.argmax(occupation_skill_matrix[new_group]))
            top_skill_rate = float(occupation_skill_matrix[new_group, top_skill_index])
            top_category_index = int(np.argmax(occupation_category_matrix[new_group]))
            top_category_rate = float(
                occupation_category_matrix[new_group, top_category_index]
            )
            if top_skill_rate >= 0.35:
                top_skill_code = professional_codes[top_skill_index]
                base_name = f"{lexicon.by_code[top_skill_code].name}相关岗位"
                label_source = "skill"
            elif top_category_rate >= 0.50:
                base_name = f"{category_names[top_category_index]}类岗位"
                label_source = "category"
            else:
                base_name = "综合岗位"
                label_source = "mixed"
        occurrence = used_names.get(base_name, 0) + 1
        used_names[base_name] = occurrence
        final_names.append(base_name if occurrence == 1 else f"{base_name}（{occurrence}）")
        label_sources.append(label_source)

    occupation_records: list[dict[str, Any]] = []
    for new_group, members in enumerate(output_members):
        skilled_members = output_skilled_members[new_group]
        skill_rates = {
            code: float(occupation_skill_matrix[new_group, column_index])
            for code, column_index in skill_index.items()
        }
        skill_rates = {
            code: rate for code, rate in sorted(skill_rates.items(), key=lambda item: (-item[1], item[0]))
            if rate > 0
        }
        category_rates = {
            name: _round(occupation_category_matrix[new_group, index])
            for name, index in category_index.items()
            if occupation_category_matrix[new_group, index] > 0
        }

        job_slice = [jobs[index] for index in members]
        title_indices = skilled_members if len(skilled_members) else members
        titles_slice = [titles[index] for index in title_indices]
        title_counts = Counter(
            title for title in titles_slice if is_clean_label_title(title)
        ).most_common(5)
        education_label = _mode_text(
            [job.get("education_min", "") for job in job_slice], {"未标注", "不限"}
        )
        company_label = _mode_text([job.get("company_type", "") for job in job_slice])
        salary_bands = [
            job.get("salary_band_monthly")
            for job in job_slice
            if job.get("salary_band_monthly") is not None
        ]
        salary_band: dict[str, float] | None = None
        if len(salary_bands) >= params.min_salary_samples:
            lows = np.array([band[0] for band in salary_bands], dtype=np.float64)
            highs = np.array([band[1] for band in salary_bands], dtype=np.float64)
            lower_bound = float(np.percentile(lows, 25))
            upper_bound = float(np.percentile(highs, 75))
            if lower_bound <= upper_bound:
                salary_band = {
                    "lower": round(lower_bound, 2),
                    "upper": round(upper_bound, 2),
                }

        occupation_records.append(
            {
                "id": occupation_ids[new_group],
                "name": final_names[new_group],
                "posting_count": int(len(members)),
                "skilled_posting_count": int(len(skilled_members)),
                "label_source": label_sources[new_group],
                "degree": 0,
                "skill_rates": {
                    code: _round(rate, 6) for code, rate in skill_rates.items()
                },
                "category_rates": category_rates,
                "top_titles": [
                    {"title": title, "count": int(count)}
                    for title, count in title_counts
                ],
                "education": (
                    {"label": education_label, "rank": _education_rank_value(education_label)}
                    if education_label
                    else None
                ),
                "company_type": (
                    {"label": company_label, "rank": _company_rank_value(company_label)}
                    if company_label
                    else None
                ),
                "salary_band_monthly": salary_band,
            }
        )

    report("计算职业相似边")
    item_similarity = cosine_similarity(occupation_skill_matrix)
    category_similarity = cosine_similarity(occupation_category_matrix)
    base_similarity = (
        params.item_similarity_weight * item_similarity
        + params.category_similarity_weight * category_similarity
    )
    education_factor = _penalty_education(
        [record["education"]["rank"] if record["education"] else None for record in occupation_records]
    )
    salary_factor = _penalty_salary(
        [
            (
                (record["salary_band_monthly"]["lower"], record["salary_band_monthly"]["upper"])
                if record["salary_band_monthly"]
                else None
            )
            for record in occupation_records
        ],
        params,
    )
    company_factor = _penalty_company(
        [
            record["company_type"]["rank"] if record["company_type"] else None
            for record in occupation_records
        ],
        params,
    )
    final_weight = base_similarity * education_factor * salary_factor * company_factor
    np.fill_diagonal(final_weight, 0.0)
    final_weight = np.clip(final_weight, 0.0, 1.0)

    adjacency = np.zeros((merged_group_count, merged_group_count), dtype=bool)
    for source in range(merged_group_count):
        neighbor_order = np.argsort(-final_weight[source], kind="stable")
        chosen = [
            int(target)
            for target in neighbor_order
            if final_weight[source, target] > 0
        ][: params.top_k]
        for target in chosen:
            adjacency[source, target] = True
            adjacency[target, source] = True

    edges: list[dict[str, Any]] = []
    for left in range(merged_group_count):
        for right in range(left + 1, merged_group_count):
            if not adjacency[left, right]:
                continue
            edges.append(
                {
                    "source": occupation_ids[left],
                    "target": occupation_ids[right],
                    "weight": _round(final_weight[left, right]),
                    "base_similarity": _round(base_similarity[left, right]),
                    "skill_similarity": _round(item_similarity[left, right]),
                    "category_similarity": _round(category_similarity[left, right]),
                    "education_factor": _round(education_factor[left, right]),
                    "salary_factor": _round(salary_factor[left, right]),
                    "company_factor": _round(company_factor[left, right]),
                }
            )
            occupation_records[left]["degree"] += 1
            occupation_records[right]["degree"] += 1

    degrees = adjacency.sum(axis=1)
    edge_count = len(edges)
    component_count, component_labels = connected_components(
        sparse.csr_matrix(adjacency), directed=False
    )
    component_sizes = np.bincount(component_labels)
    largest_component_share = (
        float(component_sizes.max() / merged_group_count)
        if merged_group_count > 0
        else 0.0
    )
    no_skill_count = sum(1 for job in jobs if not job["skills"])
    no_professional_skill_count = sum(1 for job in jobs if not any(
        code in skill_index for code in job["skills"]
    ))

    metrics = {
        "num_postings": job_count,
        "num_skilled_postings": int(len(skilled_indices)),
        "num_no_skill_postings": int(no_skill_count),
        "num_no_professional_skill_postings": int(no_professional_skill_count),
        "num_skills_total": lexicon.skill_count,
        "num_similarity_skills": lexicon.professional_count,
        "num_categories_similarity": len(category_names),
        "title_feature_count": int(title_matrix.shape[1]),
        "num_candidate_clusters_requested": params.candidate_clusters,
        "num_candidate_clusters_used": int(cluster_count),
        "num_candidate_clusters_nonempty": int(candidates_count),
        "num_occupations": int(merged_group_count),
        "num_edges": int(edge_count),
        "average_degree": round(float(2 * edge_count / merged_group_count), 4),
        "num_connected_components": int(component_count),
        "largest_component_share": round(largest_component_share, 6),
        "num_isolated_occupations": int((degrees == 0).sum()),
        "max_degree": int(degrees.max()) if len(degrees) else 0,
    }
    return NetworkArtifacts(
        occupations=occupation_records,
        edges=edges,
        metrics=metrics,
    )


def _education_rank_value(label: str | None) -> int | None:
    from .ingest import education_rank

    return education_rank(label or "")


def _company_rank_value(label: str | None) -> int | None:
    from .ingest import company_type_rank

    return company_type_rank(label or "")
