package services

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"app/models"
)

func TestGeminiAIProviderSuggestMappingsValid(t *testing.T) {
	var gotPath string
	var gotAPIKey string
	var gotReq geminiGenerateRequest

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAPIKey = r.Header.Get("x-goog-api-key")
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Fatalf("read request body: %v", err)
		}
		if err := json.Unmarshal(body, &gotReq); err != nil {
			t.Fatalf("unmarshal request: %v", err)
		}

		suggestionsJSON, _ := json.Marshal([]AISuggestion{
			{
				SourceHeader:    "Nama Perusahaan",
				TargetColumnKey: "nama_tenant",
				Confidence:      1.25,
				Reason:          "Cocok dengan nama tenant",
			},
			{
				SourceHeader:    "Nama Perusahaan",
				TargetColumnKey: "npwp",
				Confidence:      0.5,
				Reason:          "Duplikat source header harus diabaikan",
			},
			{
				SourceHeader:    "Nomor Pajak",
				TargetColumnKey: "nama_tenant",
				Confidence:      0.8,
				Reason:          "Duplikat target column harus diabaikan",
			},
			{
				SourceHeader:    "Header Tidak Ada",
				TargetColumnKey: "npwp",
				Confidence:      0.9,
				Reason:          "Header tidak valid",
			},
			{
				SourceHeader:    "Nomor Pajak",
				TargetColumnKey: "kolom_tidak_ada",
				Confidence:      0.9,
				Reason:          "Kolom tidak valid",
			},
			{
				SourceHeader:    "Nomor Pajak",
				TargetColumnKey: "npwp",
				Confidence:      -0.2,
				Reason:          "Cocok dengan NPWP",
			},
		})

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"candidates": []map[string]any{
				{
					"content": map[string]any{
						"parts": []map[string]any{
							{"text": string(suggestionsJSON)},
						},
					},
				},
			},
		})
	}))
	defer srv.Close()

	provider := &GeminiAIProvider{
		APIKey:   "test-gemini-key",
		Model:    "gemini-2.5-flash",
		BaseURL:  srv.URL,
		Fallback: &MockAIProvider{},
	}

	headers := []string{"Nama Perusahaan", "Nomor Pajak"}
	cols := []models.DataDictionaryColumn{
		{ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant", DataType: models.ColumnTypeString, IsRequired: true},
		{ColumnKey: "npwp", DisplayLabel: "NPWP", DataType: models.ColumnTypeString},
	}

	got, err := provider.SuggestMappings(context.Background(), "tenant", headers, cols)
	if err != nil {
		t.Fatalf("SuggestMappings error: %v", err)
	}

	if gotPath != "/models/gemini-2.5-flash:generateContent" {
		t.Fatalf("unexpected path: %q", gotPath)
	}
	if gotAPIKey != "test-gemini-key" {
		t.Fatalf("unexpected x-goog-api-key header: %q", gotAPIKey)
	}
	if gotReq.GenerationConfig.ResponseMimeType != "application/json" || gotReq.GenerationConfig.Temperature != 0.1 {
		t.Fatalf("unexpected generationConfig: %+v", gotReq.GenerationConfig)
	}
	if len(gotReq.Contents) != 1 || len(gotReq.Contents[0].Parts) != 1 {
		t.Fatalf("unexpected contents payload: %+v", gotReq.Contents)
	}
	prompt := gotReq.Contents[0].Parts[0].Text
	if !strings.Contains(prompt, "Nama Perusahaan") || !strings.Contains(prompt, "nama_tenant") {
		t.Fatalf("prompt missing metadata: %s", prompt)
	}

	if len(got) != 2 {
		t.Fatalf("expected 2 validated 1-to-1 suggestions, got %d: %+v", len(got), got)
	}
	if got[0].SourceHeader != "Nama Perusahaan" || got[0].TargetColumnKey != "nama_tenant" || got[0].Confidence != 1.0 {
		t.Fatalf("unexpected first suggestion: %+v", got[0])
	}
	if got[1].SourceHeader != "Nomor Pajak" || got[1].TargetColumnKey != "npwp" || got[1].Confidence != 0.0 {
		t.Fatalf("unexpected second suggestion: %+v", got[1])
	}
}

func TestGeminiAIProviderFallback(t *testing.T) {
	headers := []string{"Nomor Pajak", "Perusahaan"}
	cols := []models.DataDictionaryColumn{
		{ColumnKey: "npwp", DisplayLabel: "NPWP"},
		{ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant"},
	}

	wantFallback, err := (&MockAIProvider{}).SuggestMappings(context.Background(), "tenant", headers, cols)
	if err != nil || len(wantFallback) == 0 {
		t.Fatalf("expected non-empty mock fallback, got %+v, err=%v", wantFallback, err)
	}

	cases := []struct {
		name    string
		apiKey  string
		handler http.HandlerFunc
	}{
		{
			name:   "http_500",
			apiKey: "test-key",
			handler: func(w http.ResponseWriter, r *http.Request) {
				http.Error(w, "internal error", http.StatusInternalServerError)
			},
		},
		{
			name:   "invalid_json",
			apiKey: "test-key",
			handler: func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"text":"not-json"}]}}]}`))
			},
		},
		{
			name:   "empty_api_key",
			apiKey: "",
			handler: func(w http.ResponseWriter, r *http.Request) {
				t.Fatalf("expected no HTTP call when APIKey is empty")
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(tc.handler)
			defer srv.Close()

			provider := &GeminiAIProvider{
				APIKey:   tc.apiKey,
				BaseURL:  srv.URL,
				Fallback: &MockAIProvider{},
			}

			got, err := provider.SuggestMappings(context.Background(), "tenant", headers, cols)
			if err != nil {
				t.Fatalf("SuggestMappings error: %v", err)
			}
			if len(got) != len(wantFallback) {
				t.Fatalf("expected %d fallback suggestions, got %d: %+v", len(wantFallback), len(got), got)
			}
			for i := range wantFallback {
				if got[i] != wantFallback[i] {
					t.Fatalf("fallback[%d] = %+v, want %+v", i, got[i], wantFallback[i])
				}
			}
		})
	}

	emptyProvider := &GeminiAIProvider{APIKey: "test-key", Fallback: &MockAIProvider{}}
	if got, err := emptyProvider.SuggestMappings(context.Background(), "tenant", nil, cols); err != nil || got != nil {
		t.Fatalf("expected nil, nil for empty headers; got %+v, %v", got, err)
	}
	if got, err := emptyProvider.SuggestMappings(context.Background(), "tenant", headers, nil); err != nil || got != nil {
		t.Fatalf("expected nil, nil for empty columns; got %+v, %v", got, err)
	}
}
