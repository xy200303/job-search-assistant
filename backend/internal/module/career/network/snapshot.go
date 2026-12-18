package network

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

type Snapshot struct {
	Publication Publication
	Skills      []Skill
	Occupations []Occupation
	Edges       []Edge
	Jobs        int
	Stream      func(func(Job) error) error
}

func Identify(dir string, version string) (Publication, error) {
	hash := sha256.New()
	for _, name := range []string{"manifest.json", "skills.json", "occupations.json", "edges.json", "jobs.jsonl"} {
		file, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			return Publication{}, err
		}
		part := sha256.New()
		_, err = io.Copy(part, file)
		file.Close()
		if err != nil {
			return Publication{}, err
		}
		hash.Write(part.Sum(nil))
	}
	return Publication{Version: version, Digest: fmt.Sprintf("%x", hash.Sum(nil))}, nil
}

func Open(dir string) (Snapshot, error) {
	var snapshot Snapshot
	var manifest struct {
		Version string
		Input   struct {
			Count int `json:"row_count"`
		}
	}
	var dictionary struct{ Skills []Skill }
	for name, dest := range map[string]any{"manifest.json": &manifest, "skills.json": &dictionary, "occupations.json": &snapshot.Occupations, "edges.json": &snapshot.Edges} {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			return snapshot, err
		}
		if err = json.Unmarshal(data, dest); err != nil {
			return snapshot, err
		}
	}
	if manifest.Version == "" || manifest.Version != filepath.Base(dir) || manifest.Input.Count <= 0 || len(dictionary.Skills) == 0 || len(snapshot.Occupations) == 0 {
		return snapshot, errors.New("invalid graph manifest")
	}
	snapshot.Skills = dictionary.Skills
	snapshot.Jobs = manifest.Input.Count
	publication, err := Identify(dir, manifest.Version)
	if err != nil {
		return snapshot, err
	}
	snapshot.Publication = publication
	snapshot.Stream = func(visit func(Job) error) error {
		file, err := os.Open(filepath.Join(dir, "jobs.jsonl"))
		if err != nil {
			return err
		}
		defer file.Close()
		decoder := json.NewDecoder(file)
		count := 0
		for {
			var job Job
			if err := decoder.Decode(&job); err == io.EOF {
				break
			} else if err != nil {
				return err
			}
			if job.ID == "" || job.Occupation == "" {
				return errors.New("missing job or occupation ID")
			}
			if err = visit(job); err != nil {
				return err
			}
			count++
		}
		if count != snapshot.Jobs {
			return errors.New("job count mismatch")
		}
		actual, err := Identify(dir, manifest.Version)
		if err != nil || actual != publication {
			return errors.New("snapshot changed during import")
		}
		return nil
	}
	return snapshot, nil
}
