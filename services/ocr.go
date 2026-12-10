package services

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
)

type OCRResult struct {
	ExtractedText string  `json:"extracted_text"`
	Confidence    float64 `json:"confidence"`
	Summary       string  `json:"summary"`
}

type OCRProvider interface {
	ExtractText(ctx context.Context, fileName, mimeType string, content []byte) (OCRResult, error)
}

type MockOCRProvider struct{}

const maxOCRTextRunes = 4000

func (m *MockOCRProvider) ExtractText(_ context.Context, fileName, mimeType string, content []byte) (OCRResult, error) {
	if isTextEvidence(fileName, mimeType) {
		text := strings.TrimSpace(string(content))
		runes := []rune(text)
		if len(runes) > maxOCRTextRunes {
			text = string(runes[:maxOCRTextRunes])
		}

		firstLine := "(Dokumen teks kosong)"
		if text != "" {
			firstLine = strings.SplitN(text, "\n", 2)[0]
			firstRunes := []rune(strings.TrimSpace(firstLine))
			if len(firstRunes) > 100 {
				firstLine = string(firstRunes[:100]) + "..."
			}
		}

		return OCRResult{
			ExtractedText: text,
			Confidence:    0.98,
			Summary:       fmt.Sprintf("%s (%d karakter)", firstLine, len([]rune(text))),
		}, nil
	}

	displayMime := strings.TrimSpace(mimeType)
	if displayMime == "" {
		displayMime = "application/octet-stream"
	}

	extracted := fmt.Sprintf(
		"[Mock OCR] Dokumen bukti: %s (%s, %d bytes). Terdeteksi referensi klarifikasi data master SIER.",
		fileName,
		displayMime,
		len(content),
	)

	return OCRResult{
		ExtractedText: extracted,
		Confidence:    0.87,
		Summary:       fmt.Sprintf("Ekstraksi mock %s (%d bytes)", fileName, len(content)),
	}, nil
}

func isTextEvidence(fileName, mimeType string) bool {
	if strings.HasPrefix(strings.ToLower(strings.TrimSpace(mimeType)), "text/") {
		return true
	}
	switch strings.ToLower(filepath.Ext(fileName)) {
	case ".txt", ".csv", ".json", ".md":
		return true
	default:
		return false
	}
}
