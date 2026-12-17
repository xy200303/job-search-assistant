package catalog

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Catalog is an immutable, in-process view of one published network snapshot.
type Catalog struct {
	dir              string
	manifest         Manifest
	skills           map[string]Skill
	skillOrder       []Skill
	categories       []string
	occupations      map[string]*Occupation
	occupationOrder  []*Occupation
	edges            []Edge
	neighbors        map[string][]Edge
	jobs             map[string]*Job
	jobOrder         []*Job
	jobsByOccupation map[string][]*Job
}

func Load(dir string) (*Catalog, error) {
	if strings.TrimSpace(dir) == "" {
		return nil, fmt.Errorf("岗位网络目录为空")
	}
	var manifest Manifest
	if err := readJSON(filepath.Join(dir, "manifest.json"), &manifest); err != nil {
		return nil, fmt.Errorf("读取 manifest.json 失败: %w", err)
	}
	if manifest.Version == "" {
		return nil, fmt.Errorf("manifest.json 缺少 version")
	}

	var skillFile SkillFile
	if err := readJSON(filepath.Join(dir, "skills.json"), &skillFile); err != nil {
		return nil, fmt.Errorf("读取 skills.json 失败: %w", err)
	}
	skills := make(map[string]Skill, len(skillFile.Skills))
	skillOrder := make([]Skill, 0, len(skillFile.Skills))
	for _, skill := range skillFile.Skills {
		if skill.Code == "" {
			return nil, fmt.Errorf("skills.json 中存在空技能 code")
		}
		if _, exists := skills[skill.Code]; exists {
			return nil, fmt.Errorf("skills.json 中技能 code 重复: %s", skill.Code)
		}
		skills[skill.Code] = skill
		skillOrder = append(skillOrder, skill)
	}

	var occupationList []*Occupation
	if err := readJSON(filepath.Join(dir, "occupations.json"), &occupationList); err != nil {
		return nil, fmt.Errorf("读取 occupations.json 失败: %w", err)
	}
	occupations := make(map[string]*Occupation, len(occupationList))
	occupationOrder := make([]*Occupation, 0, len(occupationList))
	for _, occupation := range occupationList {
		if occupation == nil || occupation.ID == "" {
			return nil, fmt.Errorf("occupations.json 中存在空职业节点")
		}
		if _, exists := occupations[occupation.ID]; exists {
			return nil, fmt.Errorf("occupations.json 中职业 id 重复: %s", occupation.ID)
		}
		occupations[occupation.ID] = occupation
		occupationOrder = append(occupationOrder, occupation)
	}
	sort.SliceStable(occupationOrder, func(i, j int) bool {
		if occupationOrder[i].PostingCount == occupationOrder[j].PostingCount {
			return occupationOrder[i].ID < occupationOrder[j].ID
		}
		return occupationOrder[i].PostingCount > occupationOrder[j].PostingCount
	})

	var edges []Edge
	if err := readJSON(filepath.Join(dir, "edges.json"), &edges); err != nil {
		return nil, fmt.Errorf("读取 edges.json 失败: %w", err)
	}
	neighbors := make(map[string][]Edge, len(occupations))
	for _, edge := range edges {
		if _, ok := occupations[edge.Source]; !ok {
			return nil, fmt.Errorf("边引用了不存在的职业: %s", edge.Source)
		}
		if _, ok := occupations[edge.Target]; !ok {
			return nil, fmt.Errorf("边引用了不存在的职业: %s", edge.Target)
		}
		neighbors[edge.Source] = append(neighbors[edge.Source], edge)
		neighbors[edge.Target] = append(neighbors[edge.Target], edge)
	}
	for id := range neighbors {
		sort.SliceStable(neighbors[id], func(i, j int) bool {
			return neighbors[id][i].Weight > neighbors[id][j].Weight
		})
	}

	jobFile, err := os.Open(filepath.Join(dir, "jobs.jsonl"))
	if err != nil {
		return nil, fmt.Errorf("打开 jobs.jsonl 失败: %w", err)
	}
	defer jobFile.Close()

	jobs := make(map[string]*Job, manifest.Input.RowCount)
	jobOrder := make([]*Job, 0, manifest.Input.RowCount)
	jobsByOccupation := make(map[string][]*Job, len(occupations))
	scanner := bufio.NewScanner(jobFile)
	scanner.Buffer(make([]byte, 1024*1024), 16*1024*1024)
	lineNo := 0
	for scanner.Scan() {
		lineNo++
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var job Job
		if err := json.Unmarshal([]byte(line), &job); err != nil {
			return nil, fmt.Errorf("解析 jobs.jsonl 第 %d 行失败: %w", lineNo, err)
		}
		if job.JobID == "" {
			return nil, fmt.Errorf("jobs.jsonl 第 %d 行缺少 job_id", lineNo)
		}
		if _, exists := jobs[job.JobID]; exists {
			return nil, fmt.Errorf("jobs.jsonl 中 job_id 重复: %s", job.JobID)
		}
		if _, ok := occupations[job.OccupationID]; !ok {
			return nil, fmt.Errorf("岗位 %s 引用了不存在的职业 %s", job.JobID, job.OccupationID)
		}
		jobs[job.JobID] = &job
		jobOrder = append(jobOrder, &job)
		jobsByOccupation[job.OccupationID] = append(jobsByOccupation[job.OccupationID], &job)
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("读取 jobs.jsonl 失败: %w", err)
	}

	categories := append([]string(nil), manifest.Lexicon.Categories...)
	if len(categories) == 0 {
		seen := make(map[string]struct{})
		for _, skill := range skillOrder {
			if skill.General {
				continue
			}
			if _, exists := seen[skill.Category]; !exists {
				seen[skill.Category] = struct{}{}
				categories = append(categories, skill.Category)
			}
		}
		sort.Strings(categories)
	}

	return &Catalog{
		dir:              dir,
		manifest:         manifest,
		skills:           skills,
		skillOrder:       skillOrder,
		categories:       categories,
		occupations:      occupations,
		occupationOrder:  occupationOrder,
		edges:            edges,
		neighbors:        neighbors,
		jobs:             jobs,
		jobOrder:         jobOrder,
		jobsByOccupation: jobsByOccupation,
	}, nil
}

// ReadManifest loads only manifest.json for listing available snapshots.
func ReadManifest(dir string) (Manifest, error) {
	var manifest Manifest
	if strings.TrimSpace(dir) == "" {
		return manifest, fmt.Errorf("岗位网络目录为空")
	}
	if err := readJSON(filepath.Join(dir, "manifest.json"), &manifest); err != nil {
		return manifest, fmt.Errorf("读取 manifest.json 失败: %w", err)
	}
	if manifest.Version == "" {
		return manifest, fmt.Errorf("manifest.json 缺少 version")
	}
	return manifest, nil
}

func readJSON(path string, target any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, target); err != nil {
		return err
	}
	return nil
}

func (c *Catalog) Dir() string {
	return c.dir
}

func (c *Catalog) Manifest() Manifest {
	return c.manifest
}

func (c *Catalog) Version() string {
	return c.manifest.Version
}

func (c *Catalog) Skills() []Skill {
	return c.skillOrder
}

func (c *Catalog) Skill(code string) (Skill, bool) {
	skill, ok := c.skills[code]
	return skill, ok
}

func (c *Catalog) Categories() []string {
	return c.categories
}

func (c *Catalog) Occupations() []*Occupation {
	return c.occupationOrder
}

func (c *Catalog) Occupation(id string) (*Occupation, bool) {
	occupation, ok := c.occupations[id]
	return occupation, ok
}

func (c *Catalog) Edges() []Edge {
	return c.edges
}

func (c *Catalog) Neighbors(id string) []Edge {
	return c.neighbors[id]
}

func (c *Catalog) Job(id string) (*Job, bool) {
	job, ok := c.jobs[id]
	return job, ok
}

func (c *Catalog) AllJobs() []*Job {
	return c.jobOrder
}

func (c *Catalog) JobsForOccupation(id string) []*Job {
	return c.jobsByOccupation[id]
}

func (c *Catalog) JobCount() int {
	return len(c.jobs)
}

func (c *Catalog) OccupationCount() int {
	return len(c.occupations)
}
