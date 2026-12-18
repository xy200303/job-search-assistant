package career

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"math"
	"strings"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

var invalidPhoto = errs.New(400, 40041, "resume.photoInvalid", "请选择 5 MB 以内、最多 1600 万像素的 JPG 或 PNG 照片", nil)
var photoUnavailable = errs.New(502, 50241, "resume.photoFailed", "AI 调光失败，请重试或保留原图", nil)

type PhotoAdvisor func(ctx context.Context, tenant, user, client, stats string) (string, error)

func decodePortrait(value string) (*image.RGBA, error) {
	header, encoded, ok := strings.Cut(value, ",")
	if !ok || (header != "data:image/jpeg;base64" && header != "data:image/png;base64") || len(encoded) > base64.StdEncoding.EncodedLen(5<<20) {
		return nil, invalidPhoto
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) > 5<<20 {
		return nil, invalidPhoto
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || header != "data:image/"+format+";base64" || config.Width < 1 || config.Height < 1 || config.Width > 8192 || config.Height > 8192 || config.Width*config.Height > 16000000 {
		return nil, invalidPhoto
	}
	source, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, invalidPhoto
	}
	width, height := config.Width, config.Height
	scale := max(1, float64(max(width, height))/1024)
	dest := image.NewRGBA(image.Rect(0, 0, max(1, int(float64(width)/scale)), max(1, int(float64(height)/scale))))
	draw.Draw(dest, dest.Bounds(), image.White, image.Point{}, draw.Src)
	if scale == 1 {
		draw.Draw(dest, dest.Bounds(), source, image.Point{}, draw.Over)
	} else {
		for row := range dest.Bounds().Dy() {
			for col := range dest.Bounds().Dx() {
				red, green, blue, alpha := source.At(int((float64(col)+0.5)*scale), int((float64(row)+0.5)*scale)).RGBA()
				white := uint32(65535) - alpha
				dest.SetRGBA(col, row, color.RGBA{uint8((red + white) >> 8), uint8((green + white) >> 8), uint8((blue + white) >> 8), 255})
			}
		}
	}
	return dest, nil
}

func encodePortrait(photo image.Image) ([]byte, error) {
	var output bytes.Buffer
	if err := jpeg.Encode(&output, photo, &jpeg.Options{Quality: 93}); err != nil {
		return nil, invalidPhoto
	}
	return output.Bytes(), nil
}

func photoURL(data []byte) string {
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data)
}

func portraitStats(photo *image.RGBA) string {
	var red, green, blue, center, count int
	var histogram [8]int
	width, height := photo.Bounds().Dx(), photo.Bounds().Dy()
	for row := range height {
		for col := range width {
			pixel := photo.RGBAAt(col, row)
			red += int(pixel.R)
			green += int(pixel.G)
			blue += int(pixel.B)
			light := (77*int(pixel.R) + 150*int(pixel.G) + 29*int(pixel.B)) >> 8
			histogram[light/32]++
			if col >= width/4 && col < width-width/4 && row >= height/6 && row < height-height/3 {
				center += light
				count++
			}
		}
	}
	total := width * height
	for index := range histogram {
		histogram[index] = histogram[index] * 100 / total
	}
	raw, _ := json.Marshal(map[string]any{"meanRGB": [3]int{red / total, green / total, blue / total}, "centerLuma": center / max(1, count), "lumaPercentBy32": histogram})
	return string(raw)
}

func applyPortraitAdvice(photo *image.RGBA, advice string) error {
	start, end := strings.IndexByte(advice, '{'), strings.LastIndexByte(advice, '}')
	var values map[string]float64
	if start < 0 || end <= start || json.Unmarshal([]byte(advice[start:end+1]), &values) != nil || len(values) != 4 {
		return photoUnavailable
	}
	for name, limit := range map[string]float64{"brightness": 28, "contrast": 20, "warmth": 14, "shadows": 30} {
		value, exists := values[name]
		if !exists || math.Abs(value) > limit || (name == "shadows" && value < 0) {
			return photoUnavailable
		}
	}
	gain := 1 + values["contrast"]/100
	warmth := values["warmth"]
	for offset := 0; offset < len(photo.Pix); offset += 4 {
		pixel := photo.Pix[offset : offset+3]
		luma := (77*int(pixel[0]) + 150*int(pixel[1]) + 29*int(pixel[2])) >> 8
		shade := 1 - float64(luma)/255
		shift := values["brightness"] + values["shadows"]*shade*shade
		for channel, tint := range [3]float64{warmth, 0, -warmth} {
			value := (float64(pixel[channel])-128)*gain + 128 + shift + tint
			pixel[channel] = uint8(math.Round(max(0, min(255, value))))
		}
	}
	return nil
}

func (handler *ResumeHandler) EnhancePhoto(request *gin.Context) {
	tenant, user, ok := handler.actor(request)
	if !ok {
		return
	}
	var input struct {
		Photo   string `json:"photo"`
		Consent bool   `json:"consent"`
		Client  string `json:"client"`
	}
	if request.ShouldBindJSON(&input) != nil {
		response.Fail(request, invalidPhoto)
		return
	}
	if !input.Consent {
		response.Fail(request, errs.ErrForbidden)
		return
	}
	photo, err := decodePortrait(input.Photo)
	if err != nil {
		response.Fail(request, err)
		return
	}
	if handler.Advise == nil {
		response.Fail(request, photoUnavailable)
		return
	}
	if input.Client != "miniprogram" {
		input.Client = "web"
	}
	advice, err := handler.Advise(request.Request.Context(), tenant, user, input.Client, portraitStats(photo))
	if err != nil {
		response.Fail(request, err)
		return
	}
	if err = applyPortraitAdvice(photo, advice); err != nil {
		response.Fail(request, err)
		return
	}
	preview, err := encodePortrait(photo)
	if err != nil {
		response.Fail(request, err)
		return
	}
	response.OK(request, gin.H{"photo": photoURL(preview)})
}
