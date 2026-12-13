package feature_test

import (
	"fmt"
	"net/url"
	"testing"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestReuploadBatchFile(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	otherDivisi := client.Create(factories.Divisi.For("instansi", instansi))

	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	otherPic := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &otherDivisi.ID
	})

	seedTenantTemplate(t, client, &instansi.ID)

	csvV1 := "kode_tenant;nama_tenant;npwp;luas_m2;status_operasional\n" +
		"TNT-001;PT Lama Satu;01.111.111.1-111.000;100;aktif\n" +
		"TNT-002;PT Lama Dua;01.222.222.2-222.000;200;aktif\n"

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "tenants_v1.csv",
			Content: []byte(csvV1),
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().
		WhereEq("uploaded_by", picDivisi.ID).
		OrderByDesc("id").
		First(client.Context())
	if err != nil {
		t.Fatalf("find batch: %v", err)
	}

	// Other pic_divisi cannot reupload to this batch.
	csvV2 := "kode_tenant;nama_tenant;npwp;luas_m2;status_operasional\n" +
		"TNT-999;PT Baru;01.999.999.9-999.000;350;aktif\n"

	client.ActingAs(&otherPic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Upload(fmt.Sprintf("/submissions/%d/reupload", batch.ID), nil, webtest.File{
			Field:   "file",
			Name:    "tenants_v2.csv",
			Content: []byte(csvV2),
		}).
		AssertForbidden()

	// Reupload on draft batch replaces rows and filename.
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Upload(fmt.Sprintf("/submissions/%d/reupload", batch.ID), nil, webtest.File{
			Field:   "file",
			Name:    "tenants_v2.csv",
			Content: []byte(csvV2),
		}).
		AssertRedirect(fmt.Sprintf("/submissions/%d", batch.ID))

	reloaded, err := model.Find[models.ImportBatch](client.Context(), batch.ID)
	if err != nil {
		t.Fatalf("reload batch: %v", err)
	}
	if reloaded.FileName == nil || *reloaded.FileName != "tenants_v2.csv" {
		t.Fatalf("expected file_name=tenants_v2.csv, got %v", reloaded.FileName)
	}
	if reloaded.TotalRows != 1 || reloaded.ValidRows != 1 || reloaded.FlaggedRows != 0 {
		t.Fatalf("expected total=1 valid=1 flagged=0, got total=%d valid=%d flagged=%d", reloaded.TotalRows, reloaded.ValidRows, reloaded.FlaggedRows)
	}

	rows, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).Get(client.Context())
	if err != nil {
		t.Fatalf("query rows: %v", err)
	}
	if len(rows) != 1 || rows[0].RawData.V["kode_tenant"] != "TNT-999" {
		t.Fatalf("expected single replaced row TNT-999, got %#v", rows)
	}

	// Reupload on rejected batch resets status to draft and clears submitted_at.
	now := time.Now()
	if err := model.Update(client.Context(), &reloaded, db.Values{
		"status":       models.BatchRejected,
		"submitted_at": &now,
	}); err != nil {
		t.Fatalf("mark rejected: %v", err)
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Upload(fmt.Sprintf("/submissions/%d/reupload", batch.ID), nil, webtest.File{
			Field:   "file",
			Name:    "tenants_v3.csv",
			Content: []byte(csvV1),
		}).
		AssertRedirect(fmt.Sprintf("/submissions/%d", batch.ID))

	afterRejected, err := model.Find[models.ImportBatch](client.Context(), batch.ID)
	if err != nil {
		t.Fatalf("reload after rejected: %v", err)
	}
	if afterRejected.Status != models.BatchDraft || afterRejected.SubmittedAt != nil || afterRejected.TotalRows != 2 {
		t.Fatalf("expected draft status with nil submitted_at and 2 rows, got status=%s submitted_at=%v total=%d", afterRejected.Status, afterRejected.SubmittedAt, afterRejected.TotalRows)
	}

	// Reject submitted and published batches.
	for _, blockedStatus := range []models.BatchStatus{models.BatchSubmitted, models.BatchPublished} {
		if err := model.Update(client.Context(), &afterRejected, db.Values{"status": blockedStatus}); err != nil {
			t.Fatalf("set status %s: %v", blockedStatus, err)
		}
		client.ActingAs(&picDivisi).
			From(fmt.Sprintf("/submissions/%d", batch.ID)).
			Upload(fmt.Sprintf("/submissions/%d/reupload", batch.ID), nil, webtest.File{
				Field:   "file",
				Name:    "tenants_blocked.csv",
				Content: []byte(csvV2),
			}).
			AssertInvalid("file")
	}
}
