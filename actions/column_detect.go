package actions

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"unicode"

	"app/models"
)

type DetectionMethod = string

const (
	DetectExact        DetectionMethod = "exact"
	DetectDictionary   DetectionMethod = "dictionary"
	DetectTypo         DetectionMethod = "typo"
	DetectAbbreviation DetectionMethod = "abbreviation"
	DetectSimilar      DetectionMethod = "similar"
	DetectNone         DetectionMethod = "none"
)

const (
	minRecommendScore = 0.6
	ambiguityMargin   = 0.05
	maxCandidates     = 3
)

type ColumnCandidate struct {
	ColumnKey    string          `json:"column_key"`
	DisplayLabel string          `json:"display_label"`
	Confidence   float64         `json:"confidence"`
	Method       DetectionMethod `json:"method"`
}

// ColumnDetection explains how one uploaded header relates to the template:
// which standard column it should be stored in, how sure we are, and why.
// Only exact and Kamus matches are applied automatically; fuzzy results stay
// recommendations until the user accepts them.
type ColumnDetection struct {
	Header       string            `json:"header"`
	Method       DetectionMethod   `json:"method"`
	ColumnKey    string            `json:"column_key,omitempty"`
	DisplayLabel string            `json:"display_label,omitempty"`
	Confidence   float64           `json:"confidence"`
	Reason       string            `json:"reason"`
	AutoApply    bool              `json:"auto_apply"`
	Ambiguous    bool              `json:"ambiguous"`
	Candidates   []ColumnCandidate `json:"candidates,omitempty"`
}

// NormalizeTerm turns a header such as "Lokasi Pemb." into "lokasi_pemb" so
// punctuation, casing, and spacing differences never block a match.
func NormalizeTerm(s string) string {
	var b strings.Builder
	pendingSep := false
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if pendingSep && b.Len() > 0 {
				b.WriteByte('_')
			}
			pendingSep = false
			b.WriteRune(r)
			continue
		}
		pendingSep = true
	}
	return b.String()
}

// DetectColumns resolves each header in three stages: exact match against the
// template, lookup in the Kamus (approved suggestion_dictionary), and finally
// fuzzy analysis for typos and abbreviations. Kamus hits skip the analysis.
// Fuzzy recommendations are never applied for the user.
func DetectColumns(
	ctx context.Context,
	entityType string,
	instansiID *int64,
	headers []string,
	cols []models.DataDictionaryColumn,
) []ColumnDetection {
	validCols := make(map[string]bool, len(cols))
	colByKey := make(map[string]models.DataDictionaryColumn, len(cols))
	exact := make(map[string]string, len(cols)*2)
	for _, col := range cols {
		validCols[col.ColumnKey] = true
		colByKey[col.ColumnKey] = col
		exact[NormalizeTerm(col.ColumnKey)] = col.ColumnKey
		exact[NormalizeTerm(col.DisplayLabel)] = col.ColumnKey
	}
	kamus := loadApprovedSuggestions(ctx, entityType, instansiID, validCols)

	detections := make([]ColumnDetection, 0, len(headers))
	claimed := make(map[string]bool, len(cols))
	var pending []int

	for _, h := range headers {
		header := strings.TrimSpace(h)
		if header == "" {
			continue
		}
		norm := NormalizeTerm(header)
		d := ColumnDetection{Header: header, Method: DetectNone}

		if key, ok := exact[norm]; ok {
			d = resolved(header, colByKey[key], DetectExact,
				fmt.Sprintf("Nama kolom sama dengan kolom standar %q.", colByKey[key].DisplayLabel))
		} else if key, ok := kamus[norm]; ok {
			d = resolved(header, colByKey[key], DetectDictionary,
				fmt.Sprintf("Ditemukan di Kamus: %q sudah pernah dibenarkan menjadi %q.", header, colByKey[key].DisplayLabel))
		} else {
			pending = append(pending, len(detections))
		}
		if d.ColumnKey != "" {
			claimed[d.ColumnKey] = true
		}
		detections = append(detections, d)
	}

	for _, i := range pending {
		d := &detections[i]
		candidates := rankCandidates(d.Header, cols, claimed)
		if len(candidates) == 0 {
			d.Reason = "Tidak ditemukan kolom standar yang mirip. Pilih kolom secara manual atau abaikan."
			continue
		}

		best := candidates[0]
		d.Method = best.Method
		d.ColumnKey = best.ColumnKey
		d.DisplayLabel = best.DisplayLabel
		d.Confidence = best.Confidence
		d.Candidates = candidates
		d.Ambiguous = len(candidates) > 1 && best.Confidence-candidates[1].Confidence < ambiguityMargin
		d.Reason = fuzzyReason(d.Header, best)
		if d.Ambiguous {
			d.Reason += " Ada beberapa kolom yang sama miripnya, silakan pilih salah satu."
		}
	}

	return detections
}

func resolved(header string, col models.DataDictionaryColumn, method DetectionMethod, reason string) ColumnDetection {
	return ColumnDetection{
		Header:       header,
		Method:       method,
		ColumnKey:    col.ColumnKey,
		DisplayLabel: col.DisplayLabel,
		Confidence:   1,
		Reason:       reason,
		AutoApply:    true,
	}
}

func fuzzyReason(header string, c ColumnCandidate) string {
	pct := math.Round(c.Confidence * 100)
	switch c.Method {
	case DetectTypo:
		return fmt.Sprintf("Kemungkinan salah ketik: %q seharusnya %q (kemiripan %.0f%%).", header, c.DisplayLabel, pct)
	case DetectAbbreviation:
		return fmt.Sprintf("Terdeteksi singkatan: %q kemungkinan maksudnya %q (kemiripan %.0f%%).", header, c.DisplayLabel, pct)
	default:
		return fmt.Sprintf("Nama kolom mirip dengan %q (kemiripan %.0f%%).", c.DisplayLabel, pct)
	}
}

func rankCandidates(header string, cols []models.DataDictionaryColumn, claimed map[string]bool) []ColumnCandidate {
	out := make([]ColumnCandidate, 0, maxCandidates)
	for _, col := range cols {
		if claimed[col.ColumnKey] {
			continue
		}
		score, method := scoreHeaderAgainstColumn(header, col)
		if score < minRecommendScore {
			continue
		}
		out = append(out, ColumnCandidate{
			ColumnKey:    col.ColumnKey,
			DisplayLabel: col.DisplayLabel,
			Confidence:   math.Round(score*100) / 100,
			Method:       method,
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Confidence > out[j].Confidence })
	if len(out) > maxCandidates {
		out = out[:maxCandidates]
	}
	return out
}

// scoreHeaderAgainstColumn compares a header with both the column's label and
// key, as a whole string (catches typos) and word by word (catches
// abbreviations like "Pemb." for "Pembangunan").
func scoreHeaderAgainstColumn(header string, col models.DataDictionaryColumn) (float64, DetectionMethod) {
	h := NormalizeTerm(header)
	if h == "" {
		return 0, DetectNone
	}

	bestScore, bestMethod := 0.0, DetectNone
	for _, target := range []string{NormalizeTerm(col.DisplayLabel), NormalizeTerm(col.ColumnKey)} {
		if target == "" {
			continue
		}
		if len([]rune(h)) >= 4 {
			if s := editSimilarity(h, target); s > bestScore {
				bestScore, bestMethod = s, DetectTypo
			}
		}
		if s, m := tokenAlignmentScore(strings.Split(h, "_"), strings.Split(target, "_")); s > bestScore {
			bestScore, bestMethod = s, m
		}
	}
	return bestScore, bestMethod
}

// tokenAlignmentScore pairs each header word with its best unused column word
// and returns the F1 of the pair scores, so both missing and extra words cost.
func tokenAlignmentScore(headerTokens, colTokens []string) (float64, DetectionMethod) {
	used := make([]bool, len(colTokens))
	total := 0.0
	sawPrefix, sawTypo := false, false

	for _, ht := range headerTokens {
		bestIdx, bestScore, bestKind := -1, 0.0, ""
		for j, ct := range colTokens {
			if used[j] {
				continue
			}
			if s, kind := matchToken(ht, ct); s > bestScore {
				bestIdx, bestScore, bestKind = j, s, kind
			}
		}
		if bestIdx < 0 {
			continue
		}
		used[bestIdx] = true
		total += bestScore
		sawPrefix = sawPrefix || bestKind == DetectAbbreviation
		sawTypo = sawTypo || bestKind == DetectTypo
	}

	if total == 0 {
		return 0, DetectNone
	}
	precision := total / float64(len(headerTokens))
	recall := total / float64(len(colTokens))
	f1 := 2 * precision * recall / (precision + recall)

	switch {
	case sawPrefix:
		return f1, DetectAbbreviation
	case sawTypo:
		return f1, DetectTypo
	default:
		return f1, DetectSimilar
	}
}

func matchToken(header, col string) (float64, DetectionMethod) {
	if header == col {
		return 1, DetectExact
	}
	hl, cl := len([]rune(header)), len([]rune(col))
	if hl >= 3 && hl < cl && strings.HasPrefix(col, header) {
		return 0.9, DetectAbbreviation
	}
	if hl >= 4 && cl >= 4 {
		if s := editSimilarity(header, col); s >= 0.75 {
			return s, DetectTypo
		}
	}
	return 0, DetectNone
}

// editSimilarity is 1 - OSA distance / longest length; transposed letters
// ("Almaat") count as one edit, like any other single typo.
func editSimilarity(a, b string) float64 {
	ra, rb := []rune(a), []rune(b)
	la, lb := len(ra), len(rb)
	if la == 0 || lb == 0 {
		return 0
	}

	d := make([][]int, la+1)
	for i := range d {
		d[i] = make([]int, lb+1)
		d[i][0] = i
	}
	for j := 0; j <= lb; j++ {
		d[0][j] = j
	}
	for i := 1; i <= la; i++ {
		for j := 1; j <= lb; j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			d[i][j] = min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+cost)
			if i > 1 && j > 1 && ra[i-1] == rb[j-2] && ra[i-2] == rb[j-1] {
				d[i][j] = min(d[i][j], d[i-2][j-2]+1)
			}
		}
	}
	return 1 - float64(d[la][lb])/float64(max(la, lb))
}
