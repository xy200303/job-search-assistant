package career

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
)

const publishedNetworkMarker = ".active-career-network"

type NetworkVersionSummary struct {
	Version         string         `json:"version"`
	Active          bool           `json:"active"`
	CreatedAt       string         `json:"created_at"`
	InputFileName   string         `json:"input_file_name"`
	InputRowCount   int            `json:"input_row_count"`
	LexiconVersion  string         `json:"lexicon_version"`
	OccupationCount int            `json:"occupation_count"`
	EdgeCount       int            `json:"edge_count"`
	PostingsCount   int            `json:"postings_count"`
	SkilledCount    int            `json:"skilled_postings_count"`
	SkillCount      int            `json:"skill_count"`
	Warnings        []string       `json:"warnings"`
	Metrics         map[string]any `json:"metrics"`
}

type NetworkVersionsResponse struct {
	ActiveVersion string                  `json:"active_version"`
	Versions      []NetworkVersionSummary `json:"versions"`
}

type AdminCareerSummary struct {
	Students        int    `json:"students"`
	Resumes         int    `json:"resumes"`
	Assessments     int    `json:"assessments"`
	Recommendations int    `json:"recommendations"`
	CoachRuns       int    `json:"coach_runs"`
	NetworkVersion  string `json:"network_version"`
	LexiconVersion  string `json:"lexicon_version"`
	OccupationCount int    `json:"occupation_count"`
	EdgeCount       int    `json:"edge_count"`
	JobCount        int    `json:"job_count"`
	SkillCount      int    `json:"skill_count"`
}

func (s *Service) ListNetworkVersions() (*NetworkVersionsResponse, error) {
	if s.snapshotRoot == "" {
		return nil, catalogUnavailable()
	}
	directories, err := s.networkVersionDirectories()
	if err != nil {
		return nil, err
	}
	activeVersion := ""
	if cat := s.Catalog(); cat != nil {
		activeVersion = cat.Version()
	}
	versions := make([]NetworkVersionSummary, 0, len(directories))
	for version, dir := range directories {
		manifest, err := catalog.ReadManifest(dir)
		if err != nil {
			continue
		}
		versions = append(versions, networkVersionSummary(manifest, version, activeVersion))
	}
	sort.SliceStable(versions, func(i, j int) bool {
		if versions[i].CreatedAt == versions[j].CreatedAt {
			return versions[i].Version > versions[j].Version
		}
		return versions[i].CreatedAt > versions[j].CreatedAt
	})
	return &NetworkVersionsResponse{ActiveVersion: activeVersion, Versions: versions}, nil
}

func (s *Service) PublishNetworkVersion(version string) (*NetworkVersionsResponse, error) {
	version = strings.TrimSpace(version)
	if version == "" {
		return nil, badRequest("err.career.admin.version_required", "请指定要发布的网络版本")
	}
	directories, err := s.networkVersionDirectories()
	if err != nil {
		return nil, err
	}
	dir, ok := directories[version]
	if !ok {
		return nil, notFound("没有找到这个网络版本")
	}
	loaded, err := catalog.Load(dir)
	if err != nil {
		return nil, errs.New(
			http.StatusUnprocessableEntity,
			42232,
			"err.career.admin.version_invalid",
			"该网络版本无法发布："+err.Error(),
			nil,
		)
	}
	if err := s.writePublishedVersion(version); err != nil {
		return nil, internalError(err)
	}
	s.catalogMu.Lock()
	s.catalog = loaded
	s.catalogMu.Unlock()
	return s.ListNetworkVersions()
}

func (s *Service) AdminCareerSummary(ctx context.Context, tenantID string) (*AdminCareerSummary, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, internalError(fmt.Errorf("database unavailable"))
	}
	summary := &AdminCareerSummary{}
	queries := []struct {
		target *int
		sql    string
		args   []any
	}{
		{
			target: &summary.Students,
			sql: `SELECT COUNT(*) FROM users u
				WHERE u.tenant_id = ? AND EXISTS (
					SELECT 1 FROM user_roles ur JOIN sys_roles r ON r.id = ur.role_id
					WHERE ur.user_id = u.id AND r.code = 'student'
				)`,
			args: []any{tenantID},
		},
		{target: &summary.Resumes, sql: `SELECT COUNT(*) FROM career_resumes WHERE tenant_id = ?`, args: []any{tenantID}},
		{target: &summary.Assessments, sql: `SELECT COUNT(*) FROM career_assessments WHERE tenant_id = ?`, args: []any{tenantID}},
		{target: &summary.Recommendations, sql: `SELECT COUNT(*) FROM career_recommendation_runs WHERE tenant_id = ?`, args: []any{tenantID}},
		{target: &summary.CoachRuns, sql: `SELECT COUNT(*) FROM career_coach_runs WHERE tenant_id = ?`, args: []any{tenantID}},
	}
	for _, query := range queries {
		if err := s.store.DB.WithContext(ctx).Raw(query.sql, query.args...).Scan(query.target).Error; err != nil {
			return nil, internalError(err)
		}
	}
	if cat := s.Catalog(); cat != nil {
		manifest := cat.Manifest()
		summary.NetworkVersion = manifest.Version
		summary.LexiconVersion = manifest.Lexicon.Version
		summary.OccupationCount = manifestInt(manifest.Metrics, "num_occupations")
		summary.EdgeCount = manifestInt(manifest.Metrics, "num_edges")
		summary.JobCount = manifestInt(manifest.Metrics, "num_postings")
		summary.SkillCount = manifestInt(manifest.Metrics, "num_skills_total")
	}
	return summary, nil
}

func (s *Service) networkVersionDirectories() (map[string]string, error) {
	entries, err := os.ReadDir(s.snapshotRoot)
	if err != nil {
		return nil, errs.New(
			http.StatusServiceUnavailable,
			50330,
			"err.career.catalog_unavailable",
			"岗位网络目录暂时不可用",
			nil,
		)
	}
	directories := make(map[string]string)
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		dir := filepath.Join(s.snapshotRoot, entry.Name())
		manifest, err := catalog.ReadManifest(dir)
		if err != nil {
			continue
		}
		if manifest.Version != entry.Name() {
			continue
		}
		directories[manifest.Version] = dir
	}
	return directories, nil
}

func networkVersionSummary(manifest catalog.Manifest, version, activeVersion string) NetworkVersionSummary {
	return NetworkVersionSummary{
		Version:         version,
		Active:          version == activeVersion,
		CreatedAt:       manifest.CreatedAt,
		InputFileName:   manifest.Input.FileName,
		InputRowCount:   manifest.Input.RowCount,
		LexiconVersion:  manifest.Lexicon.Version,
		OccupationCount: manifestInt(manifest.Metrics, "num_occupations"),
		EdgeCount:       manifestInt(manifest.Metrics, "num_edges"),
		PostingsCount:   manifestInt(manifest.Metrics, "num_postings"),
		SkilledCount:    manifestInt(manifest.Metrics, "num_skilled_postings"),
		SkillCount:      manifestInt(manifest.Metrics, "num_skills_total"),
		Warnings:        nonNilStrings(manifest.Warnings),
		Metrics:         manifest.Metrics,
	}
}

func manifestInt(metrics map[string]any, key string) int {
	value, ok := metrics[key]
	if !ok {
		return 0
	}
	switch number := value.(type) {
	case float64:
		return int(number)
	case int:
		return number
	case int64:
		return int(number)
	default:
		return 0
	}
}

func nonNilStrings(values []string) []string {
	if values == nil {
		return []string{}
	}
	return values
}

func (s *Service) loadPublishedSnapshot() {
	version, err := os.ReadFile(filepath.Join(s.snapshotRoot, publishedNetworkMarker))
	if err != nil {
		return
	}
	versionName := strings.TrimSpace(string(version))
	if versionName == "" || filepath.Base(versionName) != versionName {
		return
	}
	if s.catalog != nil && s.catalog.Version() == versionName {
		return
	}
	loaded, err := catalog.Load(filepath.Join(s.snapshotRoot, versionName))
	if err != nil {
		return
	}
	s.catalog = loaded
}

func (s *Service) writePublishedVersion(version string) error {
	temp, err := os.CreateTemp(s.snapshotRoot, publishedNetworkMarker+".tmp-*")
	if err != nil {
		return err
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	if _, err := temp.WriteString(version + "\n"); err != nil {
		_ = temp.Close()
		return err
	}
	if err := temp.Chmod(0o600); err != nil {
		_ = temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(tempPath, filepath.Join(s.snapshotRoot, publishedNetworkMarker))
}
