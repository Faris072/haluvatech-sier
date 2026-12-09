package feature_test

import (
	"testing"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestNonAdminCannotViewAuditLogs(t *testing.T) {
	client := tests.New(t)

	picDivisi := client.Create(factories.User)
	picMaster := client.Create(factories.User.State(factories.AsPicMaster))

	for _, user := range []models.User{picDivisi, picMaster} {
		client.ActingAs(&user).
			Get("/audit-logs").
			AssertForbidden()
	}
}

func TestAdminAndTICanViewAndFilterAuditLogs(t *testing.T) {
	client := tests.New(t)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	ti := client.Create(factories.User.State(factories.AsTI))

	targetID := int64(10)
	if err := actions.RecordAudit(client.Context(), &ti, "instansi.created", "instansi", &targetID, nil, map[string]any{"code": "SIER"}, nil); err != nil {
		t.Fatalf("record audit 1: %v", err)
	}
	if err := actions.RecordAudit(client.Context(), &admin, "auth.login", "user", &admin.ID, nil, nil, nil); err != nil {
		t.Fatalf("record audit 2: %v", err)
	}

	for _, actor := range []models.User{admin, ti} {
		client.ActingAs(&actor).
			Get("/audit-logs").
			AssertOK().
			AssertInertia("AuditLogs/Index")

		client.ActingAs(&actor).
			Get("/audit-logs?action=instansi.created&target_type=instansi").
			AssertOK().
			AssertInertia("AuditLogs/Index").
			AssertProp("filters.action", "instansi.created").
			AssertProp("filters.target_type", "instansi").
			AssertProp("audit_logs.data.0.action", "instansi.created")
	}
}
