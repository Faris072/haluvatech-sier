package feature_test

import (
	"fmt"
	"net/url"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestDestroyDraftAndRejectedSubmissionBatch(t *testing.T) {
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

	csvBody := "kode_tenant;nama_tenant;npwp;luas_m2;status_operasional\n" +
		"TNT-001;PT Satu;01.111.111.1-111.000;100;aktif\n" +
		"TNT-002;PT Dua;01.222.222.2-222.000;200;aktif\n"

	createBatch := func() models.ImportBatch {
		client.ActingAs(&picDivisi).
			From("/submissions").
			Upload("/submissions/import", url.Values{
				"period_month": {"2026-12"},
			}, webtest.File{
				Field:   "file",
				Name:    "tenants.csv",
				Content: []byte(csvBody),
			}).
			AssertRedirectContains("/submissions/")

		batch, err := model.Query[models.ImportBatch]().
			WhereEq("uploaded_by", picDivisi.ID).
			OrderByDesc("id").
			First(client.Context())
		if err != nil {
			t.Fatalf("find created batch: %v", err)
		}
		return batch
	}

	// Cross-divisi user gets 403 and batch/rows remain intact.
	draftBatch := createBatch()
	client.ActingAs(&otherPic).
		From(fmt.Sprintf("/submissions/%d", draftBatch.ID)).
		Delete(fmt.Sprintf("/submissions/%d", draftBatch.ID)).
		AssertForbidden()

	if _, err := model.Find[models.ImportBatch](client.Context(), draftBatch.ID); err != nil {
		t.Fatalf("expected batch %d to remain after 403, got err: %v", draftBatch.ID, err)
	}

	// Owner pic_divisi can delete own draft batch and its submission_rows.
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", draftBatch.ID)).
		Delete(fmt.Sprintf("/submissions/%d", draftBatch.ID)).
		AssertRedirect("/submissions/status")

	if _, err := model.Find[models.ImportBatch](client.Context(), draftBatch.ID); err == nil {
		t.Fatalf("expected draft batch %d to be deleted", draftBatch.ID)
	}
	remainingRows, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", draftBatch.ID).Count(client.Context())
	if err != nil {
		t.Fatalf("count rows after draft delete: %v", err)
	}
	if remainingRows != 0 {
		t.Fatalf("expected 0 remaining rows after draft delete, got %d", remainingRows)
	}

	// Owner pic_divisi can delete own rejected batch and its submission_rows.
	rejectedBatch := createBatch()
	if err := model.Update(client.Context(), &rejectedBatch, db.Values{"status": models.BatchRejected}); err != nil {
		t.Fatalf("mark rejected: %v", err)
	}

	client.ActingAs(&picDivisi).
		From("/submissions/status").
		Delete(fmt.Sprintf("/submissions/%d", rejectedBatch.ID)).
		AssertRedirect("/submissions/status")

	if _, err := model.Find[models.ImportBatch](client.Context(), rejectedBatch.ID); err == nil {
		t.Fatalf("expected rejected batch %d to be deleted", rejectedBatch.ID)
	}
	remainingRejectedRows, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", rejectedBatch.ID).Count(client.Context())
	if err != nil {
		t.Fatalf("count rows after rejected delete: %v", err)
	}
	if remainingRejectedRows != 0 {
		t.Fatalf("expected 0 remaining rows after rejected delete, got %d", remainingRejectedRows)
	}

	// Submitted and published batches cannot be deleted.
	lockedBatch := createBatch()
	for _, blockedStatus := range []models.BatchStatus{models.BatchSubmitted, models.BatchPublished} {
		if err := model.Update(client.Context(), &lockedBatch, db.Values{"status": blockedStatus}); err != nil {
			t.Fatalf("set status %s: %v", blockedStatus, err)
		}
		client.ActingAs(&picDivisi).
			From("/submissions/status").
			Delete(fmt.Sprintf("/submissions/%d", lockedBatch.ID)).
			AssertInvalid("batch")

		if _, err := model.Find[models.ImportBatch](client.Context(), lockedBatch.ID); err != nil {
			t.Fatalf("expected %s batch %d to remain, got err: %v", blockedStatus, lockedBatch.ID, err)
		}
	}
}
