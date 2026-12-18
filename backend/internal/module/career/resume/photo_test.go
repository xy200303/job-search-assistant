package resume

import (
	"image"
	"image/color"
	"strings"
	"testing"
)

func TestPortrait(t *testing.T) {
	source := image.NewRGBA(image.Rect(0, 0, 12, 16))
	for row := range 16 {
		for col := range 12 {
			source.SetRGBA(col, row, color.RGBA{80, 90, 100, 255})
		}
	}
	raw, err := encodePortrait(source)
	if err != nil {
		t.Fatal(err)
	}
	photo, err := decodePortrait(photoURL(raw))
	if err != nil {
		t.Fatal(err)
	}
	stats := portraitStats(photo)
	if !strings.Contains(stats, "meanRGB") || strings.Contains(stats, "base64") {
		t.Fatal("expected aggregate data only")
	}
	for _, bad := range []string{"data:image/png;base64,YWJj", strings.Replace(photoURL(raw), "jpeg", "png", 1), "", "https://invalid.invalid"} {
		if _, err := decodePortrait(bad); err == nil {
			t.Fatal("invalid photo accepted")
		}
	}
	for _, invalid := range []string{"not json", "{}", `{"brightness":29,"contrast":1,"warmth":0,"shadows":10}`, `{"brightness":0,"contrast":0,"warmth":0,"shadows":-2}`} {
		if applyPortraitAdvice(photo, invalid) == nil {
			t.Fatal("invalid adjustment accepted")
		}
	}
	before := photo.RGBAAt(3, 4)
	if err = applyPortraitAdvice(photo, `{"brightness":12,"contrast":0,"warmth":3,"shadows":0}`); err != nil {
		t.Fatal(err)
	}
	after := photo.RGBAAt(3, 4)
	if after.R != before.R+15 || after.G != before.G+12 || after.B != before.B+9 || after.A != 255 {
		t.Fatal("incorrect adjustment")
	}
}
