package services

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"slices"
	"strings"
	"time"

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

const (
	defaultGeminiModel   = "gemini-2.5-flash"
	defaultGeminiBaseURL = "https://generativelanguage.googleapis.com/v1beta"
	defaultGeminiTimeout = 12 * time.Second
)

// GeminiAIProvider suggests column mappings via Gemini using schema metadata only (F.2-safe).
type GeminiAIProvider struct {
	APIKey     string
	Model      string
	BaseURL    string
	HTTPClient *http.Client
	Fallback   *MockAIProvider
}

func (g *GeminiAIProvider) SuggestMappings(ctx context.Context, entityType string, unmappedHeaders []string, columns []models.DataDictionaryColumn) ([]AISuggestion, error) {
	if len(unmappedHeaders) == 0 || len(columns) == 0 {
		return nil, nil
	}
	apiKey := strings.TrimSpace(g.APIKey)
	if apiKey == "" {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}

	model := strings.TrimSpace(g.Model)
	if model == "" {
		model = defaultGeminiModel
	}
	baseURL := strings.TrimRight(strings.TrimSpace(g.BaseURL), "/")
	if baseURL == "" {
		baseURL = defaultGeminiBaseURL
	}
	client := g.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: defaultGeminiTimeout}
	}

	reqBody, err := json.Marshal(geminiGenerateRequest{
		Contents: []geminiContent{{
			Parts: []geminiPart{{Text: buildMappingPrompt(entityType, unmappedHeaders, columns)}},
		}},
		GenerationConfig: geminiGenerationConfig{
			ResponseMimeType: "application/json",
			Temperature:      0.1,
		},
	})
	if err != nil {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}

	endpoint := fmt.Sprintf("%s/models/%s:generateContent", baseURL, model)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(reqBody))
	if err != nil {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", apiKey)

	resp, err := client.Do(req)
	if err != nil {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}
	defer resp.Body.Close()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}

	suggestions, ok := parseGeminiSuggestions(body, unmappedHeaders, columns)
	if !ok {
		return g.fallback(ctx, entityType, unmappedHeaders, columns)
	}
	return suggestions, nil
}

func (g *GeminiAIProvider) fallback(ctx context.Context, entityType string, unmappedHeaders []string, columns []models.DataDictionaryColumn) ([]AISuggestion, error) {
	if g.Fallback != nil {
		return g.Fallback.SuggestMappings(ctx, entityType, unmappedHeaders, columns)
	}
	return (&MockAIProvider{}).SuggestMappings(ctx, entityType, unmappedHeaders, columns)
}

type geminiGenerateRequest struct {
	Contents         []geminiContent        `json:"contents"`
	GenerationConfig geminiGenerationConfig `json:"generationConfig"`
}

type geminiContent struct {
	Parts []geminiPart `json:"parts"`
}

type geminiPart struct {
	Text string `json:"text"`
}

type geminiGenerationConfig struct {
	ResponseMimeType string  `json:"responseMimeType"`
	Temperature      float64 `json:"temperature"`
}

type geminiGenerateResponse struct {
	Candidates []struct {
		Content struct {
			Parts []geminiPart `json:"parts"`
		} `json:"content"`
	} `json:"candidates"`
}

func buildMappingPrompt(entityType string, unmappedHeaders []string, columns []models.DataDictionaryColumn) string {
	type columnMeta struct {
		ColumnKey    string `json:"column_key"`
		DisplayLabel string `json:"display_label"`
		DataType     string `json:"data_type"`
		IsRequired   bool   `json:"is_required"`
	}
	colMeta := make([]columnMeta, 0, len(columns))
	for _, col := range columns {
		colMeta = append(colMeta, columnMeta{
			ColumnKey:    col.ColumnKey,
			DisplayLabel: col.DisplayLabel,
			DataType:     string(col.DataType),
			IsRequired:   col.IsRequired,
		})
	}
	payload, _ := json.Marshal(struct {
		EntityType      string       `json:"entity_type"`
		UnmappedHeaders []string     `json:"unmapped_headers"`
		TargetColumns   []columnMeta `json:"target_columns"`
	}{
		EntityType:      entityType,
		UnmappedHeaders: unmappedHeaders,
		TargetColumns:   colMeta,
	})
	return "Map each unmapped source header to at most one target column key using only the schema metadata below. " +
		"Return a JSON array of objects with keys: source_header, target_column_key, confidence (0..1), reason (brief Indonesian explanation). " +
		"Enforce 1-to-1 mapping and omit uncertain matches.\nMetadata:\n" + string(payload)
}

func parseGeminiSuggestions(body []byte, unmappedHeaders []string, columns []models.DataDictionaryColumn) ([]AISuggestion, bool) {
	var resp geminiGenerateResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, false
	}
	if len(resp.Candidates) == 0 || len(resp.Candidates[0].Content.Parts) == 0 {
		return nil, false
	}

	rawText := strings.TrimSpace(resp.Candidates[0].Content.Parts[0].Text)
	rawText = strings.TrimPrefix(rawText, "```json")
	rawText = strings.TrimPrefix(rawText, "```")
	rawText = strings.TrimSuffix(rawText, "```")
	rawText = strings.TrimSpace(rawText)

	var parsed []AISuggestion
	if err := json.Unmarshal([]byte(rawText), &parsed); err != nil {
		return nil, false
	}

	validHeaders := make(map[string]bool, len(unmappedHeaders))
	for _, h := range unmappedHeaders {
		validHeaders[h] = true
	}
	validColumns := make(map[string]bool, len(columns))
	for _, c := range columns {
		validColumns[c.ColumnKey] = true
	}

	usedHeaders := make(map[string]bool, len(unmappedHeaders))
	usedTargets := make(map[string]bool, len(columns))
	out := make([]AISuggestion, 0, len(parsed))
	for _, s := range parsed {
		if !validHeaders[s.SourceHeader] || !validColumns[s.TargetColumnKey] {
			continue
		}
		if usedHeaders[s.SourceHeader] || usedTargets[s.TargetColumnKey] {
			continue
		}
		usedHeaders[s.SourceHeader] = true
		usedTargets[s.TargetColumnKey] = true

		conf := s.Confidence
		if math.IsNaN(conf) || conf < 0 {
			conf = 0
		} else if conf > 1 {
			conf = 1
		}
		out = append(out, AISuggestion{
			SourceHeader:    s.SourceHeader,
			TargetColumnKey: s.TargetColumnKey,
			Confidence:      math.Round(conf*100) / 100,
			Reason:          strings.TrimSpace(s.Reason),
		})
	}
	if len(out) == 0 {
		return nil, false
	}
	return out, true
}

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
