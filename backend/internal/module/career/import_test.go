package career

import "testing"

func TestCareerImportVersionPattern(t *testing.T) {
	for _, valid := range []string{"jobs-2026.12-import-1", "Jobs_2026.v3", "a"} {
		if !careerImportVersionPattern.MatchString(valid) {
			t.Fatalf("valid version rejected: %s", valid)
		}
	}
	for _, invalid := range []string{"", ".hidden", "../escape", "with space", "版本一", "-leading"} {
		if careerImportVersionPattern.MatchString(invalid) {
			t.Fatalf("invalid version accepted: %s", invalid)
		}
	}
}

func TestTailTextKeepsSuffix(t *testing.T) {
	value := "0123456789"
	if tailText(value, 4) != "6789" {
		t.Fatalf("unexpected tail: %s", tailText(value, 4))
	}
	if tailText("short", 20) != "short" {
		t.Fatal("short text should be returned unchanged")
	}
}

func TestPythonImportMessageExtractsBuildFailure(t *testing.T) {
	message := pythonImportMessage("Traceback...\n构建失败: 输入文件缺少必要列\nmore context")
	if message != "招聘数据构建失败：输入文件缺少必要列" {
		t.Fatalf("unexpected message: %s", message)
	}
}
