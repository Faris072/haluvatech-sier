package feature_test

import (
	"fmt"
	"net/url"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestFase4StrictRBACAndRoleLoginRedirects(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	ti := client.Create(factories.User.State(factories.AsTI), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	admin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picDivisi.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "form",
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	norm := db.NewJSON(map[string]any{"kode_tenant": "TNT-RBAC-1", "nama_tenant": "PT RBAC Test"})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileNeedsEvidence,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	// Admin has read-only monitoring on reconciliation, but cannot submit data, submit evidence, or publish.
	client.ActingAs(&admin).Get("/submissions").AssertForbidden()
	client.ActingAs(&admin).Post("/submissions/form", url.Values{
		"entity_type":  {models.EntityTenant},
		"period_month": {"2026-12"},
	}).AssertForbidden()
	client.ActingAs(&admin).Get("/reconciliation").AssertOK()
	client.ActingAs(&admin).Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), nil).AssertForbidden()
	client.ActingAs(&admin).Post(fmt.Sprintf("/reconciliation/rows/%d/evidence", row.ID), url.Values{
		"evidence_note": {"note"},
	}).AssertForbidden()

	// Superadmin TI can access everything (admin, submissions, and reconciliation).
	client.ActingAs(&ti).Get("/submissions").AssertOK()
	client.ActingAs(&ti).Get("/reconciliation").AssertOK()

	// PIC Divisi can access submissions & submit evidence, cannot publish.
	client.ActingAs(&picDivisi).Get("/submissions").AssertOK()
	client.ActingAs(&picDivisi).Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), nil).AssertForbidden()
	client.ActingAs(&picDivisi).From("/reconciliation").Post(fmt.Sprintf("/reconciliation/rows/%d/evidence", row.ID), url.Values{
		"evidence_note": {"Bukti dari PIC Divisi"},
	}).AssertRedirectBackWithoutErrors()

	// PIC Master can access reconciliation, cannot access submissions.
	client.ActingAs(&picMaster).Get("/submissions").AssertForbidden()
	client.ActingAs(&picMaster).Get("/reconciliation").AssertOK()

	// Role-based login redirects.
	client.Post("/login", url.Values{"email": {picDivisi.Email}, "password": {"password"}}).AssertRedirect("/submissions")
	client.Post("/logout", nil)
	client.Post("/login", url.Values{"email": {picMaster.Email}, "password": {"password"}}).AssertRedirect("/reconciliation")
	client.Post("/logout", nil)
	client.Post("/login", url.Values{"email": {admin.Email}, "password": {"password"}}).AssertRedirect("/dashboard")
}

func TestFase4IntraAndInterPendingDuplicateDetection(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divA := client.Create(factories.Divisi.For("instansi", instansi))
	divB := client.Create(factories.Divisi.For("instansi", instansi))
	picA := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divA.ID
	})
	picB := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divB.ID
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)

	// Batch A (submitted first, still pending reconciliation).
	batchA := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divA.ID,
		UploadedBy:  picA.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batchA); err != nil {
		t.Fatalf("create batchA: %v", err)
	}
	normA1 := db.NewJSON(map[string]any{"kode_tenant": "TNT-DUP-1", "nama_tenant": "PT Alpha Satu"})
	rowA1 := models.SubmissionRow{
		BatchID:              batchA.ID,
		RowNumber:            1,
		RawData:              normA1,
		NormalizedData:       &normA1,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileClean,
	}
	if err := model.Create(client.Context(), &rowA1); err != nil {
		t.Fatalf("create rowA1: %v", err)
	}

	// Batch B contains:
	// Row 1: inter-pending-batch value anomaly (same kode_tenant TNT-DUP-1 as rowA1, different nama_tenant)
	// Row 2: clean row TNT-UNIQ-1
	// Row 3: intra-batch duplicate of Row 2 (same kode_tenant TNT-UNIQ-1, same values)
	batchB := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divB.ID,
		UploadedBy:  picB.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchSubmitted,
		TotalRows:   3,
		ValidRows:   3,
	}
	if err := model.Create(client.Context(), &batchB); err != nil {
		t.Fatalf("create batchB: %v", err)
	}

	makeRow := func(num int, code, name string) models.SubmissionRow {
		n := db.NewJSON(map[string]any{"kode_tenant": code, "nama_tenant": name})
		r := models.SubmissionRow{
			BatchID:          batchB.ID,
			RowNumber:        num,
			RawData:          n,
			NormalizedData:   &n,
			ValidationStatus: models.RowValid,
		}
		if err := model.Create(client.Context(), &r); err != nil {
			t.Fatalf("create row %d: %v", num, err)
		}
		return r
	}
	rB1 := makeRow(1, "TNT-DUP-1", "PT Alpha Berbeda")
	rB2 := makeRow(2, "TNT-UNIQ-1", "PT Unik Bersama")
	rB3 := makeRow(3, "TNT-UNIQ-1", "PT Unik Bersama")

	if err := actions.ReconcileBatch(client.Context(), &batchB); err != nil {
		t.Fatalf("ReconcileBatch: %v", err)
	}

	gotB1, _ := model.Find[models.SubmissionRow](client.Context(), rB1.ID)
	gotB2, _ := model.Find[models.SubmissionRow](client.Context(), rB2.ID)
	gotB3, _ := model.Find[models.SubmissionRow](client.Context(), rB3.ID)

	if gotB1.ReconciliationStatus != models.ReconcileConflict || gotB1.ConflictRowID == nil || *gotB1.ConflictRowID != rowA1.ID {
		t.Fatalf("expected rowB1 conflict with rowA1 (%d), got status=%s conflict_row_id=%v", rowA1.ID, gotB1.ReconciliationStatus, gotB1.ConflictRowID)
	}
	if gotB1.AnomalyType == nil || *gotB1.AnomalyType != models.AnomalyValueAnomaly {
		t.Fatalf("expected rowB1 anomaly_type=%s, got %v", models.AnomalyValueAnomaly, gotB1.AnomalyType)
	}
	if gotB2.ReconciliationStatus != models.ReconcileClean || gotB2.MasterCode == nil || *gotB2.MasterCode != "TNT-UNIQ-1" {
		t.Fatalf("expected rowB2 clean with master_code=TNT-UNIQ-1, got status=%s code=%v", gotB2.ReconciliationStatus, gotB2.MasterCode)
	}
	if gotB3.ReconciliationStatus != models.ReconcileConflict || gotB3.ConflictRowID == nil || *gotB3.ConflictRowID != rB2.ID {
		t.Fatalf("expected rowB3 intra conflict with rowB2 (%d), got status=%s conflict_row_id=%v", rB2.ID, gotB3.ReconciliationStatus, gotB3.ConflictRowID)
	}
	if gotB3.AnomalyType == nil || *gotB3.AnomalyType != models.AnomalyIntraDuplicate {
		t.Fatalf("expected rowB3 anomaly_type=%s, got %v", models.AnomalyIntraDuplicate, gotB3.AnomalyType)
	}
}

func TestFase4CorrectRowValuesAndAuditLog(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)
	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picDivisi.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "form",
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	norm := db.NewJSON(map[string]any{"kode_tenant": "TNT-COR-1", "nama_tenant": "PT Salah Ketik"})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileConflict,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	// Empty reason must fail.
	if _, err := actions.CorrectRowValues(client.Context(), &picMaster, row.ID, map[string]any{"nama_tenant": "PT Benar"}, "   "); err == nil {
		t.Fatalf("expected error for empty correction reason")
	}

	updated, err := actions.CorrectRowValues(client.Context(), &picMaster, row.ID, map[string]any{
		"nama_tenant": "PT Sudah Benar",
	}, "Perbaikan typo sesuai akta")
	if err != nil {
		t.Fatalf("CorrectRowValues: %v", err)
	}
	if updated.DisplayName == nil || *updated.DisplayName != "PT Sudah Benar" {
		t.Fatalf("expected display_name=PT Sudah Benar, got %v", updated.DisplayName)
	}

	audit, err := model.Query[models.AuditLog]().
		WhereEq("action", "submission_row.corrected").
		WhereEq("target_type", "submission_row").
		WhereEq("target_id", row.ID).
		First(client.Context())
	if err != nil {
		t.Fatalf("query audit log: %v", err)
	}
	if audit.Reason == nil || *audit.Reason != "Perbaikan typo sesuai akta" {
		t.Fatalf("expected audit reason, got %v", audit.Reason)
	}
}

func TestFase4InstansiCategoryCRUD(t *testing.T) {
	client := tests.New(t)
	admin := client.Create(factories.User.State(factories.AsAdmin))

	client.ActingAs(&admin).
		From("/instansis").
		Post("/instansis", url.Values{
			"code":      {"KIK"},
			"name":      {"Kawasan Industri Kendal"},
			"category":  {"Kawasan Ekonomi Khusus"},
			"is_active": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	instansi, err := model.Query[models.Instansi]().WhereEq("code", "KIK").First(client.Context())
	if err != nil {
		t.Fatalf("find created instansi: %v", err)
	}
	if instansi.Category != "Kawasan Ekonomi Khusus" {
		t.Fatalf("expected category=Kawasan Ekonomi Khusus, got %q", instansi.Category)
	}

	client.ActingAs(&admin).
		From("/instansis").
		Put(fmt.Sprintf("/instansis/%d", instansi.ID), url.Values{
			"code":      {"KIK"},
			"name":      {"Kawasan Industri Kendal"},
			"category":  {"BUMN / Instansi"},
			"is_active": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("instansis", db.Values{
		"id":       instansi.ID,
		"category": "BUMN / Instansi",
	})
}
