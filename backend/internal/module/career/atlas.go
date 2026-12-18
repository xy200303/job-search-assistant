package career

import (
	"sort"
	"strconv"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/resume"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

func (catalog *Catalog) rankedSkills(role occupation) []string {
	codes := make([]string, 0, len(role.Rates))
	for code, rate := range role.Rates {
		if rate > 0 && catalog.names[code] != "" {
			codes = append(codes, code)
		}
	}
	sort.Slice(codes, func(left, right int) bool {
		first, second := codes[left], codes[right]
		if role.Rates[first] == role.Rates[second] {
			return first < second
		}
		return role.Rates[first] > role.Rates[second]
	})
	return codes
}

type atlasNode struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Count   int      `json:"count"`
	Skills  []string `json:"skills"`
	Anchor  string   `json:"anchor,omitempty"`
	Example string   `json:"example_title,omitempty"`
}

type atlasEdge struct {
	Source string  `json:"source"`
	Target string  `json:"target"`
	Weight float64 `json:"weight"`
}

func (catalog *Catalog) overview(offset int) any {
	ids := make([]string, 0, len(catalog.occupations))
	for id := range catalog.occupations {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(left, right int) bool {
		first, second := catalog.occupations[ids[left]], catalog.occupations[ids[right]]
		if first.Count == second.Count {
			return first.ID < second.ID
		}
		return first.Count > second.Count
	})
	end := min(len(ids), offset+200)
	page := make(map[string]bool, end-offset)
	for _, id := range ids[offset:end] {
		page[id] = true
	}
	edges := make([]atlasEdge, 0)
	strongest := map[string]float64{}
	anchors := map[string]string{}
	for _, link := range catalog.edges {
		if page[link.Source] {
			edges = append(edges, atlasEdge{link.Source, link.Target, link.Weight})
		}
		if link.Weight > strongest[link.Source] {
			strongest[link.Source] = link.Weight
			anchors[link.Source] = link.Target
		}
		if link.Weight > strongest[link.Target] {
			strongest[link.Target] = link.Weight
			anchors[link.Target] = link.Source
		}
	}
	rows := make([]atlasNode, 0, end-offset)
	for _, id := range ids[offset:end] {
		role := catalog.occupations[id]
		codes := catalog.rankedSkills(role)
		skills := []string{}
		for _, code := range codes[:min(6, len(codes))] {
			skills = append(skills, catalog.names[code])
		}
		node := atlasNode{ID: id, Name: role.Name, Count: role.Count, Skills: skills, Anchor: anchors[id]}
		if examples := catalog.byRole[id]; len(examples) > 0 {
			node.Example = catalog.jobs[examples[0]].Title
		}
		rows = append(rows, node)
	}
	return gin.H{"nodes": rows, "edges": edges, "version": catalog.version, "total": len(ids), "jobs": len(catalog.jobs)}
}

func (catalog *Catalog) Network(handler *resume.Handler) gin.HandlerFunc {
	return func(request *gin.Context) {
		tenant, user, ok := handler.Actor(request)
		if !ok {
			return
		}
		if catalog == nil || (request.Query("version") != "" && request.Query("version") != catalog.version) {
			response.Fail(request, errs.New(503, 50341, "atlas.failure", "职业网络暂不可用", nil))
			return
		}
		ctx := request.Request.Context()
		id, target := request.Query("id"), request.Query("to")
		offset, err := strconv.Atoi(request.DefaultQuery("offset", "0"))
		if err != nil || offset < 0 || offset > len(catalog.jobs) || (id == "" && offset > len(catalog.occupations)) {
			response.Fail(request, errs.New(400, 40041, "atlas.failure", "无效的分页参数", nil))
			return
		}
		if id != "" && catalog.occupations[id].ID == "" || target != "" && (id == "" || catalog.occupations[target].ID == "") {
			response.Fail(request, errs.New(404, 40441, "atlas.failure", "找不到该职业", nil))
			return
		}
		var result any
		switch {
		case request.Query("resume") != "":
			item, readErr := handler.Service.Get(ctx, tenant, user, request.Query("resume"), true)
			if readErr != nil {
				response.Fail(request, readErr)
				return
			}
			result, err = catalog.Match(item.Content.Skills)
			if err != nil {
				response.Fail(request, errs.New(400, 40042, "atlas.noMatch", "请先确认简历中的专业技能", nil))
				return
			}
		case target != "":
			result = gin.H{"version": catalog.version, "path": catalog.shortestPath(id, target)}
		case id != "" && request.Query("jobs") == "true":
			result, err = catalog.Search("", "", id, offset)
		case id != "" && request.Query("expand") == "true":
			center, found := catalog.centerJob(id, request.Query("job_id"))
			if !found {
				response.Fail(request, errs.New(404, 40441, "atlas.failure", "找不到该职业下的岗位", nil))
				return
			}
			result, err = catalog.expandJobs(ctx, center)
		case id != "":
			result, err = catalog.Related(ctx, id)
		default:
			result = catalog.overview(offset)
		}
		if err != nil {
			response.Fail(request, err)
			return
		}
		response.OK(request, result)
	}
}
