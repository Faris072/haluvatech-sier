package services

import (
	"context"
	"strings"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	AI       AISuggestionProvider
	OCR      OCRProvider
	TableOCR TableOCRProvider
}

func New(env *config.Env, app *laravel.App) Services {
	aiEnabled := env.Bool("AI_ENABLED", false)
	geminiKey := strings.TrimSpace(env.String("GEMINI_API_KEY", ""))
	geminiModel := env.String("GEMINI_MODEL", "gemini-2.5-flash")

	var aiProvider AISuggestionProvider = &MockAIProvider{}
	if aiEnabled && geminiKey != "" {
		aiProvider = &GeminiAIProvider{
			APIKey:   geminiKey,
			Model:    geminiModel,
			Fallback: &MockAIProvider{},
		}
	}

	return Services{
		AI:  aiProvider,
		OCR: &MockOCRProvider{},
		TableOCR: &TesseractOCR{
			Binary:    env.String("OCR_TESSERACT_BIN", "tesseract"),
			Languages: env.String("OCR_LANGUAGES", "ind+eng"),
		},
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
