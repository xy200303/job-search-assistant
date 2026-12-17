package career

import (
	"encoding/json"
	"errors"
	"fmt"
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
	ID    string             `json:"id"`
	Name  string             `json:"name"`
	Rates map[string]float64 `json:"skill_rates"`
}
type edge struct {
	Source, Target string
	Weight         float64
}

type Catalog struct {
	version     string
	jobs        []job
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
	dec := json.NewDecoder(file)
	for {
		var j job
		err := dec.Decode(&j)
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		if j.ID == "" {
			return nil, errors.New("岗位缺少编号")
		}
		c.jobs = append(c.jobs, j)
	}
	if len(c.jobs) == 0 || len(c.jobs) != manifest.Input.Count {
		return nil, errors.New("岗位数量与发布清单不一致")
	}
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
		codes := make([]string, 0, len(o.Rates))
		for code, rate := range o.Rates {
			if rate > 0 && c.names[code] != "" {
				codes = append(codes, code)
			}
		}
		sort.Slice(codes, func(i, j int) bool {
			a, b := codes[i], codes[j]
			if o.Rates[a] == o.Rates[b] {
				return a < b
			}
			return o.Rates[a] > o.Rates[b]
		})
		for _, code := range codes {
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

func (c *Catalog) Related(id string) (any, error) {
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
	for _, e := range c.edges {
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
