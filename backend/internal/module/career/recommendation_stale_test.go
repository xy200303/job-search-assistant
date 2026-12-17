package career

import "testing"

func TestRecommendationIsStaleWhenInputsChange(t *testing.T) {
	if !recommendationIsStale("resume-1", "assessment-1", "resume-2", "assessment-1") {
		t.Fatal("a changed current resume should mark the recommendation stale")
	}
	if !recommendationIsStale("resume-1", "assessment-1", "resume-1", "assessment-2") {
		t.Fatal("a changed assessment should mark the recommendation stale")
	}
	if !recommendationIsStale("resume-1", "", "resume-1", "assessment-1") {
		t.Fatal("a newly available assessment should mark the recommendation stale")
	}
	if recommendationIsStale("", "", "", "") {
		t.Fatal("two cold-start recommendations should not be stale")
	}
	if recommendationIsStale("resume-1", "assessment-1", "resume-1", "assessment-1") {
		t.Fatal("matching inputs should not be stale")
	}
	if !recommendationNetworkIsStale("jobs-v1", "jobs-v2") {
		t.Fatal("a published network version change should mark the recommendation stale")
	}
	if recommendationNetworkIsStale("jobs-v2", "jobs-v2") || recommendationNetworkIsStale("jobs-v2", "") {
		t.Fatal("matching or unavailable current network must not mark the recommendation stale")
	}
}
