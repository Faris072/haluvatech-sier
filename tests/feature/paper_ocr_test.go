package feature_test

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/url"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"

	"go.laravel.com/laraveltest"
	"go.laravel.com/model"
	"go.laravel.com/process"
	"go.laravel.com/processtest"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/models"
	"app/services"
	"app/tests"
)

type ocrCell struct {
	left int
	text string
}

// tesseractTSV renders lines of cells as tesseract word-level TSV output,
// 10px per character with 6px spaces, each line 40px below the previous.
func tesseractTSV(lines ...[]ocrCell) string {
	var b strings.Builder
	b.WriteString("level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n")
	for li, cells := range lines {
		top := 100 + li*40
		fmt.Fprintf(&b, "4\t1\t1\t1\t%d\t0\t0\t%d\t0\t20\t-1\t\n", li+1, top)
		word := 0
		for _, c := range cells {
			x := c.left
			for _, w := range strings.Fields(c.text) {
				word++
				width := 10 * len([]rune(w))
				fmt.Fprintf(&b, "5\t1\t1\t1\t%d\t%d\t%d\t%d\t%d\t20\t91.5\t%s\n", li+1, word, x, top, width, w)
				x += width + 6
			}
		}
	}
	return b.String()
}

var utilitasPhotoTSV = tesseractTSV(
	[]ocrCell{{300, "LAPORAN UTILITAS DESEMBER 2026"}},
	[]ocrCell{{40, "|"}, {50, "Kode Utilitas"}, {300, "Nama Util."}, {700, "Kapasitsa"}, {1000, "1"}},
	[]ocrCell{{50, "UTL-101"}, {300, "Gardu Listrik Blok K-10"}, {700, "1500"}},
	[]ocrCell{{50, "UTL-102"}, {300, "Instalasi Air Bersih"}, {700, "650"}},
	[]ocrCell{{300, "Blok K-11"}},
)

func TestAssembleTableRebuildsRowsAndColumnsFromWordPositions(t *testing.T) {
	words, err := services.ParseTesseractTSV(utilitasPhotoTSV)
	if err != nil {
		t.Fatalf("parse TSV: %v", err)
	}

	table := services.AssembleTable(words)

	if want := []string{"Kode Utilitas", "Nama Util.", "Kapasitsa"}; !slices.Equal(table.Headers, want) {
		t.Fatalf("expected the title line and the empty speck column dropped, headers %v, got %v", want, table.Headers)
	}
	want := [][]string{
		{"UTL-101", "Gardu Listrik Blok K-10", "1500"},
		{"UTL-102", "Instalasi Air Bersih Blok K-11", "650"},
	}
	if len(table.Rows) != len(want) {
		t.Fatalf("expected %d rows (wrapped line merged), got %v", len(want), table.Rows)
	}
	for i := range want {
		if !slices.Equal(table.Rows[i], want[i]) {
			t.Errorf("row %d: expected %v, got %v", i, want[i], table.Rows[i])
		}
	}
	if table.Confidence != 0.92 {
		t.Errorf("expected mean confidence 0.92, got %v", table.Confidence)
	}
}

func TestAssembleTableKeepsLongCellsInTheirColumn(t *testing.T) {
	words, _ := services.ParseTesseractTSV(tesseractTSV(
		[]ocrCell{{50, "Kode"}, {200, "Nama"}, {420, "Satuan"}},
		// The name runs past the midpoint between "Nama" and "Satuan".
		[]ocrCell{{50, "UTL-1"}, {200, "Pompa Hidran Blok L-02"}, {470, "liter"}},
	))

	table := services.AssembleTable(words)

	if len(table.Rows) != 1 || !slices.Equal(table.Rows[0], []string{"UTL-1", "Pompa Hidran Blok L-02", "liter"}) {
		t.Fatalf("expected the long name to stay in the Nama column, got %v", table.Rows)
	}
}

func pngPhoto(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, w, h))
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

// rotatedJPEG returns a w×h white JPEG with an ink mark in its top-left
// corner whose EXIF says it must be turned 90° clockwise to be upright, as
// phone cameras store portrait photos.
func rotatedJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			if x < 4 && y < 4 {
				img.Set(x, y, color.Black)
			} else {
				img.Set(x, y, color.White)
			}
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, nil); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	tiff := []byte("MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00\x06\x00\x00\x00\x00\x00\x00")
	payload := append([]byte("Exif\x00\x00"), tiff...)
	app1 := append([]byte{0xFF, 0xE1, byte((len(payload) + 2) >> 8), byte(len(payload) + 2)}, payload...)
	raw := buf.Bytes()
	return append(append([]byte{0xFF, 0xD8}, app1...), raw[2:]...)
}

func uploadPhoto(client *laraveltest.Client, user *models.User, name string, content []byte) *webtest.Response {
	return client.ActingAs(user).
		From("/submissions").
		Upload("/submissions/hardfile", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{Field: "file", Name: name, Content: content})
}

func TestPhotoOfPaperTableBecomesADraftBatchForReview(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	seedTenantTemplate(t, client, &instansi.ID)

	processes := processtest.New(client).
		Respond("tesseract *", processtest.Result{Output: tesseractTSV(
			[]ocrCell{{50, "Kode Tenant"}, {300, "Nama Tenat"}, {600, "Luas M2"}, {800, "Status Operasional"}},
			[]ocrCell{{50, "TNT-OCR-1"}, {300, "PT Kertas Jaya"}, {600, "250"}, {800, "aktif"}},
		)}).
		PreventStrayProcesses()

	uploadPhoto(client, &picDivisi, "laporan.png", pngPhoto(t, 40, 20)).
		AssertRedirectContains("/submissions/")

	processes.AssertRanWhere(func(cmd *process.Command) bool {
		return cmd.Program == "tesseract" &&
			slices.Equal(cmd.Args[1:], []string{"stdout", "-l", "ind+eng", "--dpi", "300", "--psm", "6", "tsv"})
	})

	batch, err := model.Query[models.ImportBatch]().WhereEq("uploaded_by", picDivisi.ID).First(client.Context())
	if err != nil {
		t.Fatalf("expected a draft batch: %v", err)
	}
	if batch.SourceType != models.SourceHardfile || batch.Status != models.BatchDraft || batch.WizardStep != 2 {
		t.Fatalf("expected hardfile draft at wizard step 2, got %s/%s/%d", batch.SourceType, batch.Status, batch.WizardStep)
	}
	if want := []string{"Kode Tenant", "Nama Tenat", "Luas M2", "Status Operasional"}; !slices.Equal(batch.SourceHeaders.V, want) {
		t.Fatalf("expected OCR headers %v, got %v", want, batch.SourceHeaders.V)
	}
	mapping := batch.ColumnMapping.V
	if mapping["Kode Tenant"] != "kode_tenant" || mapping["Luas M2"] != "luas_m2" {
		t.Fatalf("expected exact headers mapped automatically, got %#v", mapping)
	}
	if _, ok := mapping["Nama Tenat"]; ok {
		t.Fatalf("expected the misread header to wait for the user, got %#v", mapping)
	}

	row, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).First(client.Context())
	if err != nil {
		t.Fatalf("expected a submission row: %v", err)
	}
	if row.RawData.V["Nama Tenat"] != "PT Kertas Jaya" || row.RawData.V["Kode Tenant"] != "TNT-OCR-1" {
		t.Fatalf("expected OCR cells keyed by header, got %#v", row.RawData.V)
	}
	if row.OCRExtractedText == nil || !strings.Contains(*row.OCRExtractedText, "PT Kertas Jaya") {
		t.Fatalf("expected the OCR text kept on the row, got %v", row.OCRExtractedText)
	}
}

func TestPhonePhotoIsTurnedUprightBeforeOCR(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	seedTenantTemplate(t, client, &instansi.ID)

	var got image.Image
	processtest.New(client).
		Respond("tesseract *", processtest.AnswerFunc(func(cmd *process.Command) processtest.Answer {
			f, err := os.Open(cmd.Args[0])
			if err == nil {
				got, _ = png.Decode(f)
				f.Close()
			}
			return processtest.Result{}
		}))

	uploadPhoto(client, &picDivisi, "foto.jpg", rotatedJPEG(t, 64, 16)).
		AssertRedirectBackWithErrors("file")

	if got == nil || got.Bounds().Dx() != 16 || got.Bounds().Dy() != 64 {
		t.Fatalf("expected the 64x16 photo turned to 16x64 before OCR, got %v", got)
	}
	brightness := func(x, y int) uint8 { return color.GrayModel.Convert(got.At(x, y)).(color.Gray).Y }
	if brightness(14, 1) > 128 || brightness(1, 1) < 128 {
		t.Fatalf("expected the top-left mark to end up top-right after a clockwise turn")
	}
}

func TestPhotoUploadExplainsWhatWentWrong(t *testing.T) {
	cases := []struct {
		name     string
		fileName string
		content  func(t *testing.T) []byte
		answer   processtest.Answer
		ran      bool
	}{
		{"unsupported format", "foto.heic", func(*testing.T) []byte { return []byte("ftypheic") }, processtest.Result{}, false},
		{"tesseract not installed", "foto.png", func(t *testing.T) []byte { return pngPhoto(t, 20, 20) }, processtest.FailedToStart(exec.ErrNotFound), true},
		{"language data missing", "foto.png", func(t *testing.T) []byte { return pngPhoto(t, 20, 20) },
			processtest.Result{ExitCode: 1, ErrorOutput: "Failed loading language 'ind'"}, true},
		{"no table found", "foto.png", func(t *testing.T) []byte { return pngPhoto(t, 20, 20) },
			processtest.Result{Output: tesseractTSV([]ocrCell{{50, "foto buram"}})}, true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := tests.New(t)
			instansi := client.Create(factories.Instansi)
			divisi := client.Create(factories.Divisi.For("instansi", instansi))
			picDivisi := client.Create(factories.User, func(u *models.User) {
				u.InstansiID = &instansi.ID
				u.DivisiID = &divisi.ID
			})
			seedTenantTemplate(t, client, &instansi.ID)
			processes := processtest.New(client).Respond("tesseract *", tc.answer)

			uploadPhoto(client, &picDivisi, tc.fileName, tc.content(t)).
				AssertRedirectBackWithErrors("file")

			if tc.ran {
				processes.AssertRanWhere(func(cmd *process.Command) bool { return cmd.Program == "tesseract" })
			} else {
				processes.AssertNothingRan()
			}
			if count, _ := model.Query[models.ImportBatch]().Count(client.Context()); count != 0 {
				t.Fatalf("expected no batch to be created, got %d", count)
			}
		})
	}
}

func TestCleanPhotoErasesTableRulesButKeepsText(t *testing.T) {
	img := image.NewGray(image.Rect(0, 0, 400, 200))
	for i := range img.Pix {
		img.Pix[i] = 230
	}
	fill := func(x0, y0, x1, y1 int, v uint8) {
		for y := y0; y < y1; y++ {
			for x := x0; x < x1; x++ {
				img.Pix[y*img.Stride+x] = v
			}
		}
	}
	fill(20, 100, 380, 102, 30) // a table border
	fill(50, 40, 56, 60, 30)    // a letter stroke
	fill(300, 10, 302, 190, 30) // a column rule

	clean := services.CleanPhoto(img)

	ink := func(x, y int) bool { return clean.GrayAt(x, y).Y < 128 }
	if ink(200, 100) || ink(301, 150) {
		t.Fatalf("expected the table rules erased")
	}
	if !ink(53, 50) {
		t.Fatalf("expected the letter stroke kept")
	}
}
