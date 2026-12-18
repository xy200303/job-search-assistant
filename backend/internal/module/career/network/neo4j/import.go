package neo4j

import (
	"context"
	"errors"
	"fmt"
	"strconv"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/network"
)

const batchSize = 1000

type Snapshot = network.Snapshot

func (store *Store) count(ctx context.Context, statement string, arguments params) (int, error) {
	rows, err := store.query(ctx, statement, arguments)
	if err != nil {
		return 0, err
	}
	if len(rows) != 1 || len(rows[0]) != 1 {
		return 0, errors.New("unexpected graph count")
	}
	return strconv.Atoi(string(rows[0][0]))
}

func (store *Store) Import(ctx context.Context, snapshot Snapshot) error {
	publication := snapshot.Publication
	for _, schema := range []string{
		"CREATE CONSTRAINT career_version IF NOT EXISTS FOR (release:CareerRelease) REQUIRE release.version IS UNIQUE",
		"CREATE CONSTRAINT career_skill IF NOT EXISTS FOR (skill:Skill) REQUIRE (skill.version,skill.code) IS UNIQUE",
		"CREATE CONSTRAINT career_occupation IF NOT EXISTS FOR (role:Occupation) REQUIRE (role.version,role.id) IS UNIQUE",
		"CREATE CONSTRAINT career_job IF NOT EXISTS FOR (job:Job) REQUIRE (job.version,job.id) IS UNIQUE",
	} {
		if _, err := store.query(ctx, schema, params{}); err != nil {
			return err
		}
	}
	args := params{"version": publication.Version, "digest": publication.Digest}
	state, err := store.count(ctx, `MERGE (release:CareerRelease {version:$version})
 ON CREATE SET release.digest=$digest,release.ready=false
 RETURN CASE WHEN release.digest<>$digest THEN -1 WHEN release.ready THEN 1 ELSE 0 END`, args)
	if err != nil {
		return err
	}
	if state < 0 {
		return errors.New("snapshot changed under existing version")
	}
	if state == 1 {
		return store.Verify(ctx, snapshot)
	}
	write := func(statement string, rows []params) error {
		for len(rows) > 0 {
			size := min(batchSize, len(rows))
			matched, err := store.count(ctx, `MATCH (:CareerRelease {version:$version,digest:$digest,ready:false})
    UNWIND $rows AS row `+statement, params{"version": publication.Version, "digest": publication.Digest, "rows": rows[:size]})
			if err != nil {
				return err
			}
			if matched != size {
				return fmt.Errorf("graph batch matched %d of %d", matched, size)
			}
			rows = rows[size:]
		}
		return nil
	}
	skills := []params{}
	for _, skill := range snapshot.Skills {
		skills = append(skills, params{"code": skill.Code, "name": skill.Name})
	}
	if err = write(`MERGE (skill:Skill {version:$version,code:row.code}) SET skill.name=row.name RETURN count(*)`, skills); err != nil {
		return err
	}
	occupations, rates := []params{}, []params{}
	for _, role := range snapshot.Occupations {
		occupations = append(occupations, params{"id": role.ID, "name": role.Name})
		for code, rate := range role.Rates {
			if rate > 0 {
				rates = append(rates, params{"id": role.ID, "code": code, "rate": rate})
			}
		}
	}
	if err = write(`MERGE (role:Occupation {version:$version,id:row.id}) SET role.name=row.name RETURN count(*)`, occupations); err != nil {
		return err
	}
	if err = write(`MATCH (role:Occupation {version:$version,id:row.id})
 MATCH (skill:Skill {version:$version,code:row.code})
 MERGE (role)-[rel:REQUIRES]->(skill) SET rel.rate=row.rate RETURN count(*)`, rates); err != nil {
		return err
	}
	edges := []params{}
	for index, edge := range snapshot.Edges {
		edges = append(edges, params{"edge": edge, "ordinal": index})
	}
	if err = write(`MATCH (src:Occupation {version:$version,id:row.edge.source})
 MATCH (dst:Occupation {version:$version,id:row.edge.target})
 MERGE (src)-[rel:SIMILAR]->(dst) SET rel=row.edge,rel.ordinal=row.ordinal RETURN count(*)`, edges); err != nil {
		return err
	}
	jobs := make([]params, 0, batchSize)
	flush := func() error {
		err := write(`MATCH (role:Occupation {version:$version,id:row.occupation_id})
  MERGE (job:Job {version:$version,id:row.job_id})
  SET job.title=row.title,job.company=row.company
  MERGE (job)-[:BELONGS_TO]->(role)
  WITH job,row
  CALL (job,row) {
   UNWIND row.skills AS code
   MATCH (skill:Skill {version:$version,code:code})
   MERGE (job)-[:USES]->(skill)
  }
  RETURN count(*)`, jobs)
		jobs = jobs[:0]
		return err
	}
	err = snapshot.Stream(func(job network.Job) error {
		jobs = append(jobs, params{"job_id": job.ID, "title": job.Title, "company": job.Company, "occupation_id": job.Occupation, "skills": job.Skills})
		if len(jobs) == batchSize {
			return flush()
		}
		return nil
	})
	if err != nil {
		return err
	}
	if err = flush(); err != nil {
		return err
	}
	if err = store.Verify(ctx, snapshot); err != nil {
		return err
	}
	total, err := store.count(ctx, `MATCH (release:CareerRelease {version:$version,digest:$digest,ready:false})
 SET release.ready=true,release.publishedAt=datetime() RETURN count(*)`, args)
	if err != nil {
		return err
	}
	if total != 1 {
		return errors.New("release not activated")
	}
	return nil
}

func (store *Store) Verify(ctx context.Context, snapshot Snapshot) error {
	rates := 0
	for _, role := range snapshot.Occupations {
		for _, value := range role.Rates {
			if value > 0 {
				rates++
			}
		}
	}
	uses := 0
	if err := snapshot.Stream(func(job network.Job) error { uses += len(job.Skills); return nil }); err != nil {
		return err
	}
	for pattern, want := range map[string]int{
		"(job:Job {version:$version})":                                                  snapshot.Jobs,
		"(role:Occupation {version:$version})":                                          len(snapshot.Occupations),
		"(skill:Skill {version:$version})":                                              len(snapshot.Skills),
		"(:Job {version:$version})-[:BELONGS_TO]->(:Occupation {version:$version})":     snapshot.Jobs,
		"(:Job {version:$version})-[:USES]->(:Skill {version:$version})":                uses,
		"(:Occupation {version:$version})-[:SIMILAR]->(:Occupation {version:$version})": len(snapshot.Edges),
		"(:Occupation {version:$version})-[:REQUIRES]->(:Skill {version:$version})":     rates,
	} {
		got, err := store.count(ctx, "MATCH "+pattern+" RETURN count(*)", params{"version": snapshot.Publication.Version})
		if err != nil {
			return err
		}
		if got != want {
			return fmt.Errorf("graph verification %s got %d want %d", pattern, got, want)
		}
	}
	return nil
}
