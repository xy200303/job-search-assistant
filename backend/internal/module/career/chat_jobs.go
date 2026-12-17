package career

import (
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
)

type chatJobSearch struct {
	DurationMS *int64    `json:"duration_ms,omitempty"`
	Version    string    `json:"version"`
	Query      string    `json:"query"`
	Results    []chatJob `json:"results"`
	HasMore    bool      `json:"has_more"`
}

type chatJob struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Company   string `json:"company"`
	Salary    string `json:"salary"`
	Cities    string `json:"cities"`
	Education string `json:"education"`
	Industry  string `json:"industry"`
}

func chatField(raw string, limit int) string {
	value, truncated := truncateRunes(strings.TrimSpace(redactResumeContacts(raw)), limit)
	if truncated {
		return value + "…"
	}
	return value
}

func searchChatJobs(version string, jobs []*catalog.Job, query string) *chatJobSearch {
	search := &chatJobSearch{Version: version, Query: query, Results: make([]chatJob, 0, 5)}
	needle := strings.ToLower(strings.TrimSpace(query))
	if needle == "" {
		return search
	}
	for _, job := range jobs {
		if job == nil || job.JobID == "" || !strings.Contains(strings.ToLower(job.Title), needle) {
			continue
		}
		if len(search.Results) == 5 {
			search.HasMore = true
			break
		}
		search.Results = append(search.Results, chatJob{
			ID: job.JobID, Title: chatField(job.Title, 100), Company: chatField(job.Company, 100),
			Salary: chatField(job.SalaryText, 60), Cities: chatField(strings.Join(job.Cities, "、"), 100),
			Education: chatField(job.EducationMin, 32), Industry: chatField(job.Industry, 64),
		})
	}
	return search
}
