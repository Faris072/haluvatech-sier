package services

import (
	"context"
	"fmt"
	"math"
	"slices"
	"strings"

	"app/models"
)

type AISuggestion struct {
	SourceHeader    string  `json:"source_header"`
	TargetColumnKey string  `json:"target_column_key"`
	Confidence      float64 `json:"confidence"`
	Reason          string  `json:"reason"`
}

// AISuggestionProvider suggests column mappings using only schema metadata (F.2-safe).
type AISuggestionProvider interface {
	SuggestMappings(ctx context.Context, entityType string, unmappedHeaders []string, columns []models.DataDictionaryColumn) ([]AISuggestion, error)
}

type MockAIProvider struct{}

var domainSynonyms = map[string][]string{
	"npwp":        {"npwp"},
	"pajak":       {"npwp"},
	"tax":         {"npwp"},
	"nomor_pajak": {"npwp"},
	"perusahaan":  {"nama_tenant", "kode_tenant"},
	"tenant":      {"nama_tenant", "kode_tenant"},
	"penyewa":     {"nama_tenant", "kode_tenant"},
	"pt":          {"nama_tenant", "kode_tenant"},
	"cv":          {"nama_tenant", "kode_tenant"},
	"lokasi":      {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"blok":        {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"kavling":     {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"zona":        {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"alamat":      {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"wilayah":     {"kode_lokasi", "nama_lokasi", "alamat", "zona"},
	"daya":        {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"listrik":     {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"kwh":         {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"kva":         {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"watt":        {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"air":         {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"utilitas":    {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"meteran":     {"kapasitas", "daya_listrik", "pemakaian_kwh", "kode_utilitas"},
	"aset":        {"kode_aset", "nama_aset", "kategori"},
	"gedung":      {"kode_aset", "nama_aset", "kategori"},
	"bangunan":    {"kode_aset", "nama_aset", "kategori"},
	"inventaris":  {"kode_aset", "nama_aset", "kategori"},
	"barang":      {"kode_aset", "nama_aset", "kategori"},
}

var codePrefixTokens = map[string]bool{
	"kode":  true,
	"id":    true,
	"nomor": true,
	"no":    true,
}

func (m *MockAIProvider) SuggestMappings(_ context.Context, _ string, unmappedHeaders []string, columns []models.DataDictionaryColumn) ([]AISuggestion, error) {
	type candidate struct {
		headerIdx int
		header    string
		colKey    string
		score     float64
		reason    string
	}

	var candidates []candidate
	for idx, header := range unmappedHeaders {
		tokens := tokenizeHeader(header)
		if len(tokens) == 0 {
			continue
		}
		normalizedHeader := strings.Join(tokens, "_")
		for _, col := range columns {
			score, reason := scoreColumnMatch(normalizedHeader, tokens, col)
			if score >= 0.35 {
				if score > 1.0 {
					score = 1.0
				}
				candidates = append(candidates, candidate{
					headerIdx: idx,
					header:    header,
					colKey:    col.ColumnKey,
					score:     score,
					reason:    reason,
				})
			}
		}
	}

	slices.SortFunc(candidates, func(a, b candidate) int {
		if a.score > b.score {
			return -1
		}
		if a.score < b.score {
			return 1
		}
		if a.headerIdx != b.headerIdx {
			if a.headerIdx < b.headerIdx {
				return -1
			}
			return 1
		}
		return strings.Compare(a.colKey, b.colKey)
	})

	usedHeaders := make(map[string]bool, len(unmappedHeaders))
	usedTargets := make(map[string]bool, len(columns))
	suggestions := make([]AISuggestion, 0, len(unmappedHeaders))
	for _, c := range candidates {
		if usedHeaders[c.header] || usedTargets[c.colKey] {
			continue
		}
		usedHeaders[c.header] = true
		usedTargets[c.colKey] = true
		suggestions = append(suggestions, AISuggestion{
			SourceHeader:    c.header,
			TargetColumnKey: c.colKey,
			Confidence:      math.Round(c.score*100) / 100,
			Reason:          c.reason,
		})
	}
	return suggestions, nil
}

func scoreColumnMatch(normalizedHeader string, headerTokens []string, col models.DataDictionaryColumn) (float64, string) {
	colKey := strings.ToLower(strings.TrimSpace(col.ColumnKey))
	if normalizedHeader == colKey {
		return 1.0, fmt.Sprintf("Kecocokan langsung dengan kolom (%s)", col.ColumnKey)
	}

	colTokens := make(map[string]bool)
	for _, t := range tokenizeHeader(col.ColumnKey) {
		colTokens[t] = true
	}
	for _, t := range tokenizeHeader(col.DisplayLabel) {
		colTokens[t] = true
	}

	overlap := 0
	for _, t := range headerTokens {
		if colTokens[t] {
			overlap++
		}
	}

	tokenScore := 0.0
	if len(colTokens) > 0 && overlap > 0 {
		union := len(headerTokens) + len(colTokens) - overlap
		if union > 0 {
			tokenScore = 0.85 * float64(overlap) / float64(union)
		}
	}

	synonymScore := 0.0
	var matchedTerms []string
	if targets, ok := domainSynonyms[normalizedHeader]; ok && containsString(targets, colKey) {
		synonymScore = 0.85
		matchedTerms = append(matchedTerms, normalizedHeader)
	}
	hasStemOverlap := false
	for _, t := range headerTokens {
		if codePrefixTokens[t] {
			continue
		}
		if colTokens[t] {
			hasStemOverlap = true
			break
		}
		if targets, ok := domainSynonyms[t]; ok && containsString(targets, colKey) {
			hasStemOverlap = true
			break
		}
	}

	for _, t := range headerTokens {
		if targets, ok := domainSynonyms[t]; ok && containsString(targets, colKey) {
			if synonymScore < 0.75 {
				synonymScore = 0.75
			}
			matchedTerms = append(matchedTerms, t)
		} else if codePrefixTokens[t] && strings.HasPrefix(colKey, "kode_") && hasStemOverlap {
			if synonymScore < 0.45 {
				synonymScore = 0.45
			}
			matchedTerms = append(matchedTerms, t)
		}
	}

	score := tokenScore
	if synonymScore > score {
		score = synonymScore
	} else if synonymScore > 0 && tokenScore > 0 {
		score = math.Min(0.95, tokenScore+0.25)
	}

	if len(matchedTerms) > 0 && synonymScore >= tokenScore {
		return score, fmt.Sprintf("Kecocokan token & sinonim domain (%s)", strings.Join(uniqueStrings(matchedTerms), ", "))
	}
	if overlap > 0 {
		return score, fmt.Sprintf("Kecocokan token dengan kolom %s", col.ColumnKey)
	}
	return score, ""
}

func tokenizeHeader(s string) []string {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "" {
		return nil
	}
	fields := strings.FieldsFunc(s, func(r rune) bool {
		return r == '_' || r == '-' || r == ' ' || r == '/'
	})
	out := make([]string, 0, len(fields))
	for _, f := range fields {
		if f != "" {
			out = append(out, f)
		}
	}
	return out
}

func containsString(items []string, target string) bool {
	for _, item := range items {
		if item == target {
			return true
		}
	}
	return false
}

func uniqueStrings(items []string) []string {
	seen := make(map[string]bool, len(items))
	out := make([]string, 0, len(items))
	for _, item := range items {
		if !seen[item] {
			seen[item] = true
			out = append(out, item)
		}
	}
	return out
}
