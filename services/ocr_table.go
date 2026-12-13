package services

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/jpeg"
	"image/png"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"go.laravel.com/process"
)

// ErrUnsupportedPhoto means the upload is not an image the reader can decode.
var ErrUnsupportedPhoto = errors.New("format foto tidak didukung")

// ErrOCRUnavailable means the OCR engine is not installed or cannot load its
// language data on this server.
var ErrOCRUnavailable = errors.New("mesin OCR belum terpasang di server")

// OCRTable is a table read from a photo of a paper document. Headers come
// from the table's header row; each row has one cell per header.
type OCRTable struct {
	Headers    []string
	Rows       [][]string
	Confidence float64
	Text       string
}

// TableOCRProvider turns a photo of a printed table into rows of text.
type TableOCRProvider interface {
	ExtractTable(ctx context.Context, fileName string, content []byte) (OCRTable, error)
}

// TesseractOCR reads photos locally with the tesseract CLI, so document
// contents never leave the server.
type TesseractOCR struct {
	Binary    string
	Languages string
}

const tesseractTimeout = 2 * time.Minute

func (t *TesseractOCR) ExtractTable(ctx context.Context, fileName string, content []byte) (OCRTable, error) {
	img, err := decodePhoto(fileName, content)
	if err != nil {
		return OCRTable{}, err
	}

	dir, err := os.MkdirTemp("", "sier-ocr-*")
	if err != nil {
		return OCRTable{}, err
	}
	defer os.RemoveAll(dir)

	path := filepath.Join(dir, "page.png")
	if err := writePNG(path, CleanPhoto(img)); err != nil {
		return OCRTable{}, err
	}

	// psm 6 reads the page as one uniform block, which keeps each table row
	// on a single OCR line.
	res, err := process.Timeout(tesseractTimeout).
		Run(ctx, t.Binary, path, "stdout", "-l", t.Languages, "--dpi", "300", "--psm", "6", "tsv")
	if errors.Is(err, exec.ErrNotFound) {
		return OCRTable{}, ErrOCRUnavailable
	}
	if err != nil {
		return OCRTable{}, err
	}
	if res.Failed() {
		if strings.Contains(res.ErrorOutput, "Failed loading language") {
			return OCRTable{}, fmt.Errorf("%w: data bahasa %q tidak ditemukan", ErrOCRUnavailable, t.Languages)
		}
		return OCRTable{}, fmt.Errorf("tesseract gagal (exit %d): %s", res.ExitCode, strings.TrimSpace(res.ErrorOutput))
	}

	words, err := ParseTesseractTSV(res.Output)
	if err != nil {
		return OCRTable{}, err
	}
	return AssembleTable(words), nil
}

// OCRWord is one recognized word and its bounding box in pixels.
type OCRWord struct {
	Text       string
	Left       int
	Top        int
	Width      int
	Height     int
	Confidence float64
	Line       string
}

func (w OCRWord) right() int    { return w.Left + w.Width }
func (w OCRWord) centerX() int  { return w.Left + w.Width/2 }
func (w OCRWord) bottom() int   { return w.Top + w.Height }
func (w OCRWord) hasText() bool { return strings.IndexFunc(w.Text, isWordRune) >= 0 }

func isWordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }

// ParseTesseractTSV reads the word-level rows of tesseract's TSV output.
func ParseTesseractTSV(tsv string) ([]OCRWord, error) {
	reader := csv.NewReader(strings.NewReader(tsv))
	reader.Comma = '\t'
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true

	var words []OCRWord
	for i := 0; ; i++ {
		rec, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("membaca hasil OCR: %w", err)
		}
		// Columns: level page block par line word left top width height conf text.
		if i == 0 || len(rec) < 12 || rec[0] != "5" {
			continue
		}
		nums := make([]int, 0, 4)
		for _, field := range rec[6:10] {
			n, err := strconv.Atoi(field)
			if err != nil {
				return nil, fmt.Errorf("membaca hasil OCR: %w", err)
			}
			nums = append(nums, n)
		}
		conf, _ := strconv.ParseFloat(rec[10], 64)
		text := strings.TrimSpace(rec[11])
		if text == "" || conf < 0 {
			continue
		}
		words = append(words, OCRWord{
			Text:       text,
			Left:       nums[0],
			Top:        nums[1],
			Width:      nums[2],
			Height:     nums[3],
			Confidence: conf,
			Line:       strings.Join(rec[1:5], "."),
		})
	}
	return words, nil
}

type ocrLine struct {
	words []OCRWord
	cells [][]OCRWord
}

func (l ocrLine) top() int {
	top := l.words[0].Top
	for _, w := range l.words {
		top = min(top, w.Top)
	}
	return top
}

// AssembleTable rebuilds a table from positioned words. The header is the
// first line with about as many cells as the widest line; lines above it
// (titles, periods) are dropped. Column boundaries sit in the emptiest gap
// between neighbouring header cells, so long data cells stay in their column.
func AssembleTable(words []OCRWord) OCRTable {
	lines := groupLines(words)
	if len(lines) == 0 {
		return OCRTable{}
	}

	gap := 1.0 * medianHeight(words)
	maxCells := 0
	for i := range lines {
		lines[i].cells = splitCells(lines[i].words, gap)
		maxCells = max(maxCells, len(lines[i].cells))
	}

	headerIdx := -1
	for i, l := range lines {
		if len(l.cells) >= 2 && float64(len(l.cells)) >= 0.6*float64(maxCells) {
			headerIdx = i
			break
		}
	}
	if headerIdx < 0 {
		return OCRTable{Text: linesText(lines), Confidence: meanConfidence(words)}
	}

	header := lines[headerIdx]
	headers := make([]string, len(header.cells))
	for i, c := range header.cells {
		headers[i] = joinWords(c)
	}

	var dataWords []OCRWord
	for _, l := range lines[headerIdx+1:] {
		dataWords = append(dataWords, l.words...)
	}
	bounds := columnBoundaries(header.cells, dataWords)

	var rows [][]string
	for _, l := range lines[headerIdx+1:] {
		row := make([][]OCRWord, len(headers))
		for _, w := range l.words {
			col := columnFor(w.centerX(), bounds)
			row[col] = append(row[col], w)
		}
		cells := make([]string, len(headers))
		for i, ws := range row {
			cells[i] = joinWords(ws)
		}

		// A line with no first-column value continues the row above it, as
		// happens when a long cell wraps onto a second line.
		if cells[0] == "" && len(rows) > 0 {
			prev := rows[len(rows)-1]
			for i, c := range cells {
				if c != "" {
					prev[i] = strings.TrimSpace(prev[i] + " " + c)
				}
			}
			continue
		}
		if slices.ContainsFunc(cells, func(c string) bool { return c != "" }) {
			rows = append(rows, cells)
		}
	}

	headers, rows = dropEmptyColumns(headers, rows)
	return OCRTable{
		Headers:    headers,
		Rows:       rows,
		Confidence: meanConfidence(words),
		Text:       linesText(lines),
	}
}

// dropEmptyColumns removes columns with no value in any row. Specks at the
// paper's edge can read as a header of their own, and an empty column gives
// the user nothing to map.
func dropEmptyColumns(headers []string, rows [][]string) ([]string, [][]string) {
	keep := make([]bool, len(headers))
	for _, row := range rows {
		for i, c := range row {
			keep[i] = keep[i] || c != ""
		}
	}

	var kept []string
	for i, h := range headers {
		if keep[i] {
			kept = append(kept, h)
		}
	}
	for r, row := range rows {
		var cells []string
		for i, c := range row {
			if keep[i] {
				cells = append(cells, c)
			}
		}
		rows[r] = cells
	}
	return kept, rows
}

func groupLines(words []OCRWord) []ocrLine {
	byLine := make(map[string][]OCRWord)
	var order []string
	for _, w := range words {
		if !w.hasText() {
			continue
		}
		if _, ok := byLine[w.Line]; !ok {
			order = append(order, w.Line)
		}
		byLine[w.Line] = append(byLine[w.Line], w)
	}

	lines := make([]ocrLine, 0, len(order))
	for _, key := range order {
		ws := byLine[key]
		slices.SortFunc(ws, func(a, b OCRWord) int { return a.Left - b.Left })
		lines = append(lines, ocrLine{words: ws})
	}
	slices.SortStableFunc(lines, func(a, b ocrLine) int { return a.top() - b.top() })
	return lines
}

// splitCells breaks a line where the space between words is wider than gap;
// spaces inside a cell are far narrower than the space between columns.
func splitCells(words []OCRWord, gap float64) [][]OCRWord {
	var cells [][]OCRWord
	for i, w := range words {
		if i == 0 || float64(w.Left-words[i-1].right()) > gap {
			cells = append(cells, nil)
		}
		cells[len(cells)-1] = append(cells[len(cells)-1], w)
	}
	return cells
}

// columnBoundaries returns, for each pair of neighbouring header cells, the
// middle of the widest stretch between them that the fewest data words
// cross. Spaces inside a cell are narrow, so the widest empty stretch is the
// gap between the columns even when a long cell runs past the header.
func columnBoundaries(headerCells [][]OCRWord, data []OCRWord) []int {
	bounds := make([]int, 0, len(headerCells)-1)
	for i := 0; i+1 < len(headerCells); i++ {
		from := headerCells[i][len(headerCells[i])-1].right()
		to := headerCells[i+1][0].Left
		if to <= from {
			bounds = append(bounds, (from+to)/2)
			continue
		}

		cover := make([]int, to-from)
		for _, w := range data {
			for x := max(w.Left, from); x < min(w.right(), to); x++ {
				cover[x-from]++
			}
		}
		least := slices.Min(cover)

		best, bestWidth := (from+to)/2, 0
		for start := 0; start < len(cover); {
			if cover[start] != least {
				start++
				continue
			}
			end := start
			for end < len(cover) && cover[end] == least {
				end++
			}
			if end-start > bestWidth {
				best, bestWidth = from+(start+end)/2, end-start
			}
			start = end
		}
		bounds = append(bounds, best)
	}
	return bounds
}

func columnFor(x int, bounds []int) int {
	for i, b := range bounds {
		if x < b {
			return i
		}
	}
	return len(bounds)
}

func joinWords(words []OCRWord) string {
	parts := make([]string, len(words))
	for i, w := range words {
		parts[i] = w.Text
	}
	return strings.Join(parts, " ")
}

func linesText(lines []ocrLine) string {
	out := make([]string, len(lines))
	for i, l := range lines {
		out[i] = joinWords(l.words)
	}
	return strings.Join(out, "\n")
}

func medianHeight(words []OCRWord) float64 {
	heights := make([]int, 0, len(words))
	for _, w := range words {
		if w.hasText() {
			heights = append(heights, w.Height)
		}
	}
	if len(heights) == 0 {
		return 0
	}
	slices.Sort(heights)
	return float64(heights[len(heights)/2])
}

func meanConfidence(words []OCRWord) float64 {
	if len(words) == 0 {
		return 0
	}
	total := 0.0
	for _, w := range words {
		total += w.Confidence
	}
	return math.Round(total/float64(len(words))) / 100
}

// decodePhoto decodes a JPEG or PNG photo upright and in grayscale. Phone
// cameras store rotation in EXIF instead of the pixels, and tesseract
// ignores EXIF, so the rotation is applied here.
func decodePhoto(fileName string, content []byte) (*image.Gray, error) {
	var (
		src image.Image
		err error
	)
	switch {
	case bytes.HasPrefix(content, []byte{0xFF, 0xD8}):
		src, err = jpeg.Decode(bytes.NewReader(content))
	case bytes.HasPrefix(content, []byte("\x89PNG")):
		src, err = png.Decode(bytes.NewReader(content))
	default:
		return nil, fmt.Errorf("%w: %s (gunakan JPG atau PNG)", ErrUnsupportedPhoto, filepath.Ext(fileName))
	}
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnsupportedPhoto, err)
	}

	gray := image.NewGray(src.Bounds())
	draw.Draw(gray, gray.Bounds(), src, src.Bounds().Min, draw.Src)
	return orient(gray, exifOrientation(content)), nil
}

func writePNG(path string, img image.Image) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	if err := png.Encode(f, img); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

// orient applies an EXIF orientation (1-8) so the image is upright.
func orient(src *image.Gray, orientation int) *image.Gray {
	if orientation < 2 || orientation > 8 {
		return src
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	swap := orientation >= 5
	dw, dh := w, h
	if swap {
		dw, dh = h, w
	}
	dst := image.NewGray(image.Rect(0, 0, dw, dh))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch orientation {
			case 2:
				dx, dy = w-1-x, y
			case 3:
				dx, dy = w-1-x, h-1-y
			case 4:
				dx, dy = x, h-1-y
			case 5:
				dx, dy = y, x
			case 6:
				dx, dy = h-1-y, x
			case 7:
				dx, dy = h-1-y, w-1-x
			case 8:
				dx, dy = y, w-1-x
			}
			dst.Pix[dy*dst.Stride+dx] = src.Pix[(y)*src.Stride+x]
		}
	}
	return dst
}

// exifOrientation reads the orientation tag from a JPEG's EXIF block, or
// returns 1 (upright) when there is none.
func exifOrientation(data []byte) int {
	if !bytes.HasPrefix(data, []byte{0xFF, 0xD8}) {
		return 1
	}
	for i := 2; i+4 <= len(data); {
		if data[i] != 0xFF {
			return 1
		}
		marker := data[i+1]
		size := int(data[i+2])<<8 | int(data[i+3])
		if marker == 0xDA || size < 2 || i+2+size > len(data) {
			return 1
		}
		seg := data[i+4 : i+2+size]
		if marker == 0xE1 && bytes.HasPrefix(seg, []byte("Exif\x00\x00")) {
			return tiffOrientation(seg[6:])
		}
		i += 2 + size
	}
	return 1
}

func tiffOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}
	var u16 func([]byte) int
	var u32 func([]byte) int
	switch string(tiff[:2]) {
	case "II":
		u16 = func(b []byte) int { return int(b[0]) | int(b[1])<<8 }
		u32 = func(b []byte) int { return u16(b) | u16(b[2:])<<16 }
	case "MM":
		u16 = func(b []byte) int { return int(b[0])<<8 | int(b[1]) }
		u32 = func(b []byte) int { return u16(b)<<16 | u16(b[2:]) }
	default:
		return 1
	}
	ifd := u32(tiff[4:])
	if ifd+2 > len(tiff) {
		return 1
	}
	count := u16(tiff[ifd:])
	for e := 0; e < count; e++ {
		off := ifd + 2 + e*12
		if off+12 > len(tiff) {
			return 1
		}
		if u16(tiff[off:]) == 0x0112 {
			return u16(tiff[off+8:])
		}
	}
	return 1
}
