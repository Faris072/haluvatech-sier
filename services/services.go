package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	AI       AISuggestionProvider
	OCR      OCRProvider
	TableOCR TableOCRProvider
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		AI:  &MockAIProvider{},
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
