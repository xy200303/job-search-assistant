package contract

import "context"

type Experience struct {
	Organization string `json:"organization"`
	Role         string `json:"role"`
	Period       string `json:"period"`
	Description  string `json:"description"`
}

type ResumeContent struct {
	Name       string       `json:"name"`
	Target     string       `json:"target"`
	City       string       `json:"city"`
	Phone      string       `json:"phone"`
	Email      string       `json:"email"`
	Summary    string       `json:"summary"`
	Education  []Experience `json:"education"`
	Experience []Experience `json:"experience"`
	Projects   []Experience `json:"projects"`
	Skills     []string     `json:"skills"`
	Awards     []string     `json:"awards"`
}

type ResumeInput struct {
	Photo          *string       `json:"photo,omitempty"`
	Revision       int           `json:"revision"`
	Title          string        `json:"title"`
	OriginalFileID string        `json:"original_file_id"`
	Content        ResumeContent `json:"content"`
}
type ResumeSummary struct {
	ID           string `json:"id"`
	Revision     int    `json:"revision"`
	Title        string `json:"title"`
	Target       string `json:"target"`
	OriginalName string `json:"original_name"`
	Draft        bool   `json:"draft"`
	UpdatedAt    string `json:"updated_at"`
}

type Resume struct {
	ResumeSummary
	PhotoFileID    string        `json:"-"`
	Photo          string        `json:"photo,omitempty"`
	OriginalFileID string        `json:"original_file_id"`
	OriginalURL    string        `json:"original_url,omitempty"`
	Content        ResumeContent `json:"content"`
}

type Resumes interface {
	List(context.Context, string, string, int) ([]ResumeSummary, error)
	Get(context.Context, string, string, string, bool) (*Resume, error)
	Save(context.Context, string, string, string, ResumeInput, bool) (*Resume, error)
}
