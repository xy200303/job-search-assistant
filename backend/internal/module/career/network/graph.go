package network

import "context"

type Publication struct {
	Version string
	Digest  string
}

type Edge struct {
	Source    string  `json:"source"`
	Target    string  `json:"target"`
	Weight    float64 `json:"weight"`
	Base      float64 `json:"base_similarity"`
	Skill     float64 `json:"skill_similarity"`
	Category  float64 `json:"category_similarity"`
	Education float64 `json:"education_factor"`
	Salary    float64 `json:"salary_factor"`
	Company   float64 `json:"company_factor"`
}

type Reader interface {
	Incident(context.Context, Publication, string) ([]Edge, error)
}

type Job struct {
	ID         string   `json:"job_id"`
	Title      string   `json:"title"`
	Company    string   `json:"company"`
	Occupation string   `json:"occupation_id"`
	Skills     []string `json:"skills"`
}

type Occupation struct {
	ID    string             `json:"id"`
	Name  string             `json:"name"`
	Rates map[string]float64 `json:"skill_rates"`
}

type Skill struct {
	Code    string   `json:"code"`
	Name    string   `json:"name"`
	Aliases []string `json:"aliases"`
}
