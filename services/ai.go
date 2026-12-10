package services

import (
	"context"
	"fmt"
	"math"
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
	suggestions := make([]AISuggestion, 0)
	for _, header := range unmappedHeaders {
		tokens := tokenizeHeader(header)
		if len(tokens) == 0 {
			continue
		}

		bestScore := 0.0
		bestCol := ""
		bestReason := ""
		normalizedHeader := strings.Join(tokens, "_")

		for _, col := range columns {
			score, reason := scoreColumnMatch(normalizedHeader, tokens, col)
			if score > bestScore {
				bestScore = score
				bestCol = col.ColumnKey
				bestReason = reason
			}
		}

		if bestScore >= 0.35 && bestCol != "" {
			if bestScore > 1.0 {
				bestScore = 1.0
			}
			suggestions = append(suggestions, AISuggestion{
				SourceHeader:    header,
				TargetColumnKey: bestCol,
				Confidence:      math.Round(bestScore*100) / 100,
				Reason:          bestReason,
			})
		}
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
	for _, t := range headerTokens {
		if targets, ok := domainSynonyms[t]; ok && containsString(targets, colKey) {
			if synonymScore < 0.75 {
				synonymScore = 0.75
			}
			matchedTerms = append(matchedTerms, t)
		} else if codePrefixTokens[t] && strings.HasPrefix(colKey, "kode_") {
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
