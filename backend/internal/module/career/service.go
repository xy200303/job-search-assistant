package career

import (
	"context"
	"log"
	"time"

	"encoding/json"
	"errors"
	"fmt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/algorithm"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type job struct {
	ID         string   `json:"job_id"`
	Title      string   `json:"title"`
	Company    string   `json:"company"`
	Cities     []string `json:"cities"`
	Salary     string   `json:"salary_text"`
	Education  string   `json:"education_min"`
	Kind       string   `json:"recruitment_type"`
	Occupation string   `json:"occupation_id"`
}

type occupation struct {
	Count int                `json:"posting_count"`
	ID    string             `json:"id"`
	Name  string             `json:"name"`
	Rates map[string]float64 `json:"skill_rates"`
}
type edge = network.Edge

func (catalog *Catalog) shortestPath(start, goal string) []string {
	return algorithm.ShortestPath(start, goal, catalog.edges, func(id string) bool {
		_, exists := catalog.occupations[id]
		return exists
	})
}

type Catalog struct {
	graph       network.Reader
	publication network.Publication
	version     string
	jobs        []job
	byRole      map[string][]int
	jobSkills   [][]string
	occupations map[string]occupation
	edges       []edge
	codes       map[string]string
	names       map[string]string
}

// Load reads one immutable publication. Never fall back to a draft directory.
func Load(dir string) (*Catalog, error) {
	read := func(file string, value any) error {
		data, err := os.ReadFile(filepath.Join(dir, file))
		if err != nil {
			return err
		}
		return json.Unmarshal(data, value)
	}
	var manifest struct {
		Version string
		Input   struct {
			Count int `json:"row_count"`
		}
	}
	var dictionary struct {
		Skills []struct {
			Name, Code string
			Aliases    []string
		}
	}
	var occupations []occupation
	c := &Catalog{occupations: map[string]occupation{}, codes: map[string]string{}, names: map[string]string{}}
	for f, v := range map[string]any{"manifest.json": &manifest, "skills.json": &dictionary, "occupations.json": &occupations, "edges.json": &c.edges} {
		if err := read(f, v); err != nil {
			return nil, fmt.Errorf("%s: %w", f, err)
		}
	}
	if manifest.Version == "" || manifest.Version != filepath.Base(dir) || len(dictionary.Skills) == 0 || len(occupations) == 0 {
		return nil, errors.New("岗位发布版本或词典无效")
	}
	c.version = manifest.Version
	for _, sk := range dictionary.Skills {
		c.names[sk.Code] = sk.Name
		for _, key := range append(sk.Aliases, sk.Name, sk.Code) {
			c.codes[strings.ToLower(key)] = sk.Code
		}
	}
	for _, o := range occupations {
		c.occupations[o.ID] = o
	}
	file, err := os.Open(filepath.Join(dir, "jobs.jsonl"))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	c.byRole = make(map[string][]int)
	dec := json.NewDecoder(file)
	for {
		var row struct {
			job
			Skills []string `json:"skills"`
		}
		err := dec.Decode(&row)
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		if row.ID == "" {
			return nil, errors.New("岗位缺少编号")
		}
		c.byRole[row.Occupation] = append(c.byRole[row.Occupation], len(c.jobs))
		c.jobs = append(c.jobs, row.job)
		c.jobSkills = append(c.jobSkills, row.Skills)
	}
	if len(c.jobs) == 0 || len(c.jobs) != manifest.Input.Count {
		return nil, errors.New("岗位数量与发布清单不一致")
	}
	c.rankExamples()
	return c, nil
}

func (c *Catalog) Search(query, city, occupationID string, offset int) (any, error) {
	query = strings.ToLower(strings.TrimSpace(query))
	city = strings.TrimSpace(city)
	if (query == "" && occupationID == "") || offset < 0 || offset > len(c.jobs) {
		return nil, errors.New("请指定岗位关键词或职业编号及有效偏移量")
	}
	rows := make([]job, 0, 5)
	more := false
	for _, j := range c.jobs {
		if occupationID != "" && j.Occupation != occupationID {
			continue
		}
		if !strings.Contains(strings.ToLower(j.Title+" "+j.Company), query) || !strings.Contains(strings.Join(j.Cities, " "), city) {
			continue
		}
		if offset > 0 {
			offset--
			continue
		}
		if len(rows) == cap(rows) {
			more = true
			break
		}
		rows = append(rows, j)
	}
	return map[string]any{"version": c.version, "jobs": rows, "has_more": more}, nil
}

func (c *Catalog) Match(skills []string) (any, error) {
	have := map[string]bool{}
	for _, s := range skills {
		if code := c.codes[strings.ToLower(strings.TrimSpace(s))]; code != "" {
			have[code] = true
		}
	}
	if len(have) == 0 {
		return nil, errors.New("未命中发布词典，请补充明确的专业技能")
	}
	type match struct {
		ID       string   `json:"occupation_id"`
		Name     string   `json:"name"`
		Coverage float64  `json:"weighted_skill_coverage"`
		Hits     []string `json:"matched"`
		Missing  []string `json:"missing"`
	}
	results := []match{}
	for _, o := range c.occupations {
		var hit, total float64
		row := match{ID: o.ID, Name: o.Name}
		for _, code := range c.rankedSkills(o) {
			total += o.Rates[code]
			if have[code] {
				hit += o.Rates[code]
				row.Hits = append(row.Hits, c.names[code])
			} else if len(row.Missing) < 5 {
				row.Missing = append(row.Missing, c.names[code])
			}
		}
		if hit > 0 {
			row.Coverage = hit / total
			results = append(results, row)
		}
	}
	sort.Slice(results, func(i, j int) bool {
		a, b := results[i], results[j]
		if a.Coverage == b.Coverage {
			return a.ID < b.ID
		}
		return a.Coverage > b.Coverage
	})
	return map[string]any{"version": c.version, "method": "weighted_skill_coverage_v1", "occupations": results[:min(5, len(results))]}, nil
}

func (catalog *Catalog) UseGraph(reader network.Reader, dir string) error {
	publication, err := network.Identify(dir, catalog.version)
	if err != nil {
		return err
	}
	catalog.publication = publication
	catalog.graph = reader
	return nil
}

func (c *Catalog) Related(ctx context.Context, id string) (any, error) {
	source, ok := c.occupations[id]
	if !ok {
		return nil, errors.New("当前发布版本没有该职业")
	}
	type neighbor struct {
		ID     string  `json:"occupation_id"`
		Name   string  `json:"name"`
		Weight float64 `json:"weight"`
	}
	rows := []neighbor{}
	edges, err := c.incident(ctx, id)
	if err != nil {
		return nil, err
	}
	for _, e := range edges {
		other := e.Target
		if other == id {
			other = e.Source
		} else if e.Source != id {
			continue
		}
		if o, ok := c.occupations[other]; ok {
			rows = append(rows, neighbor{o.ID, o.Name, e.Weight})
		}
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Weight > rows[j].Weight })
	return map[string]any{"version": c.version, "occupation": source.Name, "neighbors": rows[:min(8, len(rows))]}, nil
}

func (catalog *Catalog) incident(ctx context.Context, id string) ([]edge, error) {
	if catalog.graph == nil {
		return catalog.edges, ctx.Err()
	}
	queryCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	result, err := catalog.graph.Incident(queryCtx, catalog.publication, id)
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil {
		log.Printf("career graph unavailable, using snapshot %s: %v", catalog.version, err)
		return catalog.edges, nil
	}
	return result, nil
}
