package services

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/config"
)

type Services struct {
	AI  AISuggestionProvider
	OCR OCRProvider
}

func New(env *config.Env, app *laravel.App) Services {
	return Services{
		AI:  &MockAIProvider{},
		OCR: &MockOCRProvider{},
	}
}

func From(ctx context.Context) *Services {
	return laravel.ServicesOf[*Services](ctx)
}
