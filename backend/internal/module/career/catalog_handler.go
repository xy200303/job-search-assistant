package career

import (
	"sort"
	"strconv"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type nodeSkill struct {
	Code string  `json:"code"`
	Name string  `json:"name"`
	Rate float64 `json:"rate"`
}

type networkNode struct {
	ID           string               `json:"id"`
	Name         string               `json:"name"`
	PostingCount int                  `json:"posting_count"`
	Degree       int                  `json:"degree"`
	Education    *catalog.Education   `json:"education,omitempty"`
	CompanyType  *catalog.CompanyType `json:"company_type,omitempty"`
	SalaryBand   *catalog.SalaryBand  `json:"salary_band_monthly,omitempty"`
	TopSkills    []nodeSkill          `json:"top_skills"`
}

type networkEdge struct {
	Source             string  `json:"source"`
	Target             string  `json:"target"`
	Weight             float64 `json:"weight"`
	SkillSimilarity    float64 `json:"skill_similarity"`
	CategorySimilarity float64 `json:"category_similarity"`
}

type neighborNode struct {
	ID                 string  `json:"id"`
	Name               string  `json:"name"`
	Weight             float64 `json:"weight"`
	PostingCount       int     `json:"posting_count"`
	Degree             int     `json:"degree"`
	SkillSimilarity    float64 `json:"skill_similarity"`
	CategorySimilarity float64 `json:"category_similarity"`
}

type JobSkillTag struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Category string `json:"category"`
	General  bool   `json:"general"`
}

type lexiconSkill struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Category string `json:"category"`
	General  bool   `json:"general"`
}

type jobSearchItem struct {
	JobID            string        `json:"job_id"`
	Title            string        `json:"title"`
	Company          string        `json:"company"`
	RecruitmentType  string        `json:"recruitment_type"`
	RecruitmentTypes []string      `json:"recruitment_types"`
	Cities           []string      `json:"cities"`
	EducationMin     string        `json:"education_min"`
	Industry         string        `json:"industry"`
	SalaryText       string        `json:"salary_text"`
	SalaryMin        *float64      `json:"salary_min,omitempty"`
	SalaryMax        *float64      `json:"salary_max,omitempty"`
	ApplyURL         string        `json:"apply_url"`
	OccupationID     string        `json:"occupation_id"`
	Skills           []JobSkillTag `json:"skills"`
}

func (h *Handler) GetNetwork(c *gin.Context) {
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	occupations := cat.Occupations()
	nodes := make([]networkNode, 0, len(occupations))
	for _, occupation := range occupations {
		topSkills := topSkillBriefs(cat, occupation, 5)
		nodes = append(nodes, networkNode{
			ID:           occupation.ID,
			Name:         occupation.Name,
			PostingCount: occupation.PostingCount,
			Degree:       occupation.Degree,
			Education:    occupation.Education,
			CompanyType:  occupation.CompanyType,
			SalaryBand:   occupation.SalaryBandMonthly,
			TopSkills:    topSkills,
		})
	}
	edges := make([]networkEdge, 0, len(cat.Edges()))
	for _, edge := range cat.Edges() {
		edges = append(edges, networkEdge{
			Source:             edge.Source,
			Target:             edge.Target,
			Weight:             edge.Weight,
			SkillSimilarity:    edge.SkillSimilarity,
			CategorySimilarity: edge.CategorySimilarity,
		})
	}
	response.OK(c, gin.H{
		"version": cat.Version(),
		"nodes":   nodes,
		"edges":   edges,
	})
}

func (h *Handler) GetOccupation(c *gin.Context) {
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	occupation, ok := cat.Occupation(c.Param("id"))
	if !ok {
		response.Fail(c, notFound("岗位类型不存在"))
		return
	}
	neighbors := make([]neighborNode, 0, len(cat.Neighbors(occupation.ID)))
	for _, edge := range cat.Neighbors(occupation.ID) {
		otherID := edge.Target
		if otherID == occupation.ID {
			otherID = edge.Source
		}
		other, exists := cat.Occupation(otherID)
		if !exists {
			continue
		}
		neighbors = append(neighbors, neighborNode{
			ID:                 other.ID,
			Name:               other.Name,
			Weight:             edge.Weight,
			PostingCount:       other.PostingCount,
			Degree:             other.Degree,
			SkillSimilarity:    edge.SkillSimilarity,
			CategorySimilarity: edge.CategorySimilarity,
		})
	}
	response.OK(c, gin.H{
		"occupation": occupation,
		"neighbors":  neighbors,
	})
}

func (h *Handler) ListJobs(c *gin.Context) {
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("page_size", "20"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > response.MaxPageSize {
		pageSize = response.MaxPageSize
	}
	query := strings.ToLower(strings.TrimSpace(c.Query("q")))
	occupationID := strings.TrimSpace(c.Query("occupation_id"))
	recruitmentType := strings.TrimSpace(c.Query("recruitment_type"))
	city := normalizeCity(c.Query("city"))
	skillCode := strings.TrimSpace(c.Query("skill"))

	var source []*catalog.Job
	if occupationID != "" {
		source = cat.JobsForOccupation(occupationID)
	} else {
		source = cat.AllJobs()
	}
	filtered := make([]*catalog.Job, 0, len(source))
	for _, job := range source {
		if query != "" && !strings.Contains(
			strings.ToLower(job.Title+" "+job.Company), query,
		) {
			continue
		}
		if recruitmentType != "" && !containsFold(job.RecruitmentTypes, recruitmentType) {
			continue
		}
		if city != "" {
			matchedCity := false
			for _, value := range job.Cities {
				if normalizeCity(value) == city {
					matchedCity = true
					break
				}
			}
			if !matchedCity {
				continue
			}
		}
		if skillCode != "" && !containsFold(job.Skills, skillCode) {
			continue
		}
		filtered = append(filtered, job)
	}
	sort.SliceStable(filtered, func(i, j int) bool {
		if filtered[i].SourceRow == filtered[j].SourceRow {
			return filtered[i].JobID < filtered[j].JobID
		}
		return filtered[i].SourceRow < filtered[j].SourceRow
	})
	total := len(filtered)
	start := (page - 1) * pageSize
	if start > total {
		start = total
	}
	end := start + pageSize
	if end > total {
		end = total
	}
	items := make([]jobSearchItem, 0, end-start)
	for _, job := range filtered[start:end] {
		items = append(items, jobSearchItemFromCatalog(cat, job))
	}
	response.OK(c, response.PageOf(response.PageQuery{Page: page, PageSize: pageSize}, items, int64(total)))
}

func (h *Handler) GetJob(c *gin.Context) {
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	job, ok := cat.Job(c.Param("id"))
	if !ok {
		response.Fail(c, notFound("岗位不存在"))
		return
	}
	response.OK(c, gin.H{
		"job":          job,
		"skill_labels": jobSkillTags(cat, job, 20),
	})
}

func (h *Handler) GetLexicon(c *gin.Context) {
	cat := h.svc.Catalog()
	if cat == nil {
		response.Fail(c, catalogUnavailable())
		return
	}
	skills := cat.Skills()
	items := make([]lexiconSkill, 0, len(skills))
	for _, skill := range skills {
		items = append(items, lexiconSkill{
			Code:     skill.Code,
			Name:     skill.Name,
			Category: skill.Category,
			General:  skill.General,
		})
	}
	response.OK(c, gin.H{
		"version": cat.Manifest().Lexicon.Version,
		"skills":  items,
	})
}

func topSkillBriefs(cat *catalog.Catalog, occupation *catalog.Occupation, limit int) []nodeSkill {
	type rated struct {
		code string
		rate float64
	}
	values := make([]rated, 0, len(occupation.SkillRates))
	for code, rate := range occupation.SkillRates {
		values = append(values, rated{code: code, rate: rate})
	}
	sort.SliceStable(values, func(i, j int) bool {
		if values[i].rate == values[j].rate {
			return values[i].code < values[j].code
		}
		return values[i].rate > values[j].rate
	})
	out := make([]nodeSkill, 0, limit)
	for _, item := range values {
		skill, ok := cat.Skill(item.code)
		if !ok {
			continue
		}
		out = append(out, nodeSkill{Code: skill.Code, Name: skill.Name, Rate: round4(item.rate)})
		if len(out) >= limit {
			break
		}
	}
	return out
}

func jobSkillTags(cat *catalog.Catalog, job *catalog.Job, limit int) []JobSkillTag {
	out := make([]JobSkillTag, 0, limit)
	for _, code := range job.Skills {
		skill, ok := cat.Skill(code)
		if !ok {
			continue
		}
		out = append(out, JobSkillTag{
			Code:     skill.Code,
			Name:     skill.Name,
			Category: skill.Category,
			General:  skill.General,
		})
		if len(out) >= limit {
			break
		}
	}
	return out
}

func jobSearchItemFromCatalog(cat *catalog.Catalog, job *catalog.Job) jobSearchItem {
	return jobSearchItem{
		JobID:            job.JobID,
		Title:            job.Title,
		Company:          job.Company,
		RecruitmentType:  job.RecruitmentType,
		RecruitmentTypes: job.RecruitmentTypes,
		Cities:           job.Cities,
		EducationMin:     job.EducationMin,
		Industry:         job.Industry,
		SalaryText:       job.SalaryText,
		SalaryMin:        job.SalaryMin,
		SalaryMax:        job.SalaryMax,
		ApplyURL:         job.ApplyURL,
		OccupationID:     job.OccupationID,
		Skills:           jobSkillTags(cat, job, 6),
	}
}
