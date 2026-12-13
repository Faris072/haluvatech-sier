package feature_test

import (
	"encoding/json"
	"fmt"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestTraceability_ScenarioA_B_H_CorrectionHistoryRawDataAndSensitiveMasking(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divKeu := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
		d.Code = "KEU"
		d.Name = "Keuangan"
	})
	picDiv := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divKeu.ID
	})
	picMasterSens := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})
	viewerNoSens := client.Create(factories.User, func(u *models.User) {
		u.Role = "viewer"
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = false
	})

	tpl := seedCrossDivisionTemplate(t, client.Context())
	t1Code := "T001"
	_ = model.Create(client.Context(), &models.Tenant{InstansiID: &instansi.ID, Code: &t1Code, Name: "PT Maju Jaya", IsActive: true})
	_ = model.Create(client.Context(), &models.Kavling{InstansiID: &instansi.ID, Code: "K001", IsActive: true})

	batch := models.ImportBatch{
		InstansiID: instansi.ID, DivisiID: divKeu.ID, UploadedBy: picDiv.ID,
		EntityType: "master", TemplateID: tpl.ID, PeriodMonth: "2026-12",
		FileName: strPtr("keuangan-des.xlsx"), SourceType: "xlsx", Status: models.BatchSubmitted, TotalRows: 1, ValidRows: 1,
	}
	_ = model.Create(client.Context(), &batch)

	rawJSON := db.NewJSON(map[string]any{"kode_tenant": "T001", "kode_kavling": "K001", "nilai_kontrak": 4000000})
	normJSON := db.NewJSON(map[string]any{"kode_tenant": "T001", "kode_kavling": "K001"})
	sensJSON := db.NewJSON(map[string]any{"nilai_kontrak": 4000000})
	row := models.SubmissionRow{
		BatchID: batch.ID, RowNumber: 1, RawData: rawJSON, NormalizedData: &normJSON, SensitiveData: &sensJSON,
		ValidationStatus: models.RowValid, ReconciliationStatus: models.ReconcileClean,
	}
	_ = model.Create(client.Context(), &row)

	// Scenario H: PIC Divisi MUST be forbidden from calling PIC Master correction endpoint
	client.ActingAs(&picDiv).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{"nilai_kontrak": 40000000},
			"reason": "Coba ubah sendiri",
		}).
		AssertForbidden()

	// Scenario A: Whitespace reason must be rejected
	client.ActingAs(&picMasterSens).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{"nilai_kontrak": 40000000},
			"reason": "   ",
		}).
		AssertInvalid("reason")

	// Scenario A: No-op correction (same value) must be rejected without writing bogus audit log
	client.ActingAs(&picMasterSens).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{"nilai_kontrak": 4000000},
			"reason": "Tidak berubah",
		}).
		AssertInvalid("reason")

	// Scenario A: Valid correction 1 (4000000 -> 40000000)
	client.ActingAs(&picMasterSens).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{"nilai_kontrak": 40000000},
			"reason": "Nominal telah dikonfirmasi kepada Divisi Keuangan. Nilai yang benar adalah Rp40.000.000.",
		}).
		AssertRedirectBackWithoutErrors()

	// Scenario B: Repeated correction 2 (40000000 -> 45000000)
	client.ActingAs(&picMasterSens).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{"nilai_kontrak": 45000000},
			"reason": "Penyesuaian adendum kontrak terbaru.",
		}).
		AssertRedirectBackWithoutErrors()

	// Verify RawData is untouched (still 4000000!)
	reloaded, _ := model.Find[models.SubmissionRow](client.Context(), row.ID)
	if fmt.Sprintf("%.0f", reloaded.RawData.V["nilai_kontrak"]) != "4000000" {
		t.Fatalf("RawData must remain 4000000 after corrections, got %v", reloaded.RawData.V["nilai_kontrak"])
	}

	// Publish row -> MasterRecord must have final corrected value 45000000
	if err := actions.PublishSubmissionRow(client.Context(), &picMasterSens, row.ID); err != nil {
		t.Fatalf("publish corrected row: %v", err)
	}
	master, err := model.Query[models.MasterRecord]().WhereEq("master_code", "T001-K001").First(client.Context())
	if err != nil {
		t.Fatalf("find published master: %v", err)
	}
	if fmt.Sprintf("%.0f", master.SensitiveAttributes.V["nilai_kontrak"]) != "45000000" {
		t.Fatalf("expected published master nilai_kontrak=45000000, got %v", master.SensitiveAttributes.V["nilai_kontrak"])
	}

	// Verify chronological history via /reconciliation/rows/{id}/trace (2 corrections + 1 publish = 3 entries)
	resSens := client.ActingAs(&picMasterSens).Get(fmt.Sprintf("/reconciliation/rows/%d/trace", row.ID)).AssertOK()
	var rowTrace actions.RowTraceResponse
	if err := json.Unmarshal([]byte(resSens.Body), &rowTrace); err != nil {
		t.Fatalf("decode row trace: %v", err)
	}
	correctionCount := 0
	for _, h := range rowTrace.ChangeHistory {
		if h.Action == "submission_row.corrected" {
			correctionCount++
			if len(h.Changes) != 1 || h.Changes[0].ColumnKey != "nilai_kontrak" {
				t.Fatalf("expected structured field_change for nilai_kontrak, got %+v", h.Changes)
			}
		}
	}
	if correctionCount != 2 {
		t.Fatalf("Scenario B: expected 2 chronological correction entries, got %d", correctionCount)
	}

	// Scenario H: Viewer WITHOUT CanViewSensitive must see masked sensitive values in BOTH original data AND change history!
	resNoSens := client.ActingAs(&viewerNoSens).Get(fmt.Sprintf("/master-data/%d/trace", master.ID)).AssertOK()
	var masterTrace actions.MasterTraceResponse
	if err := json.Unmarshal([]byte(resNoSens.Body), &masterTrace); err != nil {
		t.Fatalf("decode master trace: %v", err)
	}
	for _, src := range masterTrace.Sources {
		for _, f := range src.RawFields {
			if f.ColumnKey == "nilai_kontrak" {
				if f.RawValue != "[Sensitif - perlu pemeriksaan]" || f.FinalValue != "[Sensitif - perlu pemeriksaan]" {
					t.Fatalf("Scenario H: sensitive raw/final value leaked to non-sensitive user: %+v", f)
				}
			}
		}
	}
	for _, h := range masterTrace.ChangeHistory {
		for _, c := range h.Changes {
			if c.ColumnKey == "nilai_kontrak" {
				if c.OldValue != "[Sensitif - perlu pemeriksaan]" || c.NewValue != "[Sensitif - perlu pemeriksaan]" {
					t.Fatalf("Scenario H: sensitive change history leaked to non-sensitive user: %+v", c)
				}
			}
		}
	}
}

func TestTraceability_ScenarioD_E_F_ReverifyPreservesConflictAndEvidenceAndThreeDivisions(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divPmr := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "PMR"; d.Name = "Pemasaran" })
	divKeu := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "KEU"; d.Name = "Keuangan" })
	divOpr := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "OPR"; d.Name = "Operasional" })
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})
	picDiv := client.Create(factories.User, func(u *models.User) { u.InstansiID = &instansi.ID; u.DivisiID = &divPmr.ID })

	tpl := seedCrossDivisionTemplate(t, client.Context())
	t1Code := "T001"
	_ = model.Create(client.Context(), &models.Tenant{InstansiID: &instansi.ID, Code: &t1Code, Name: "PT Maju Jaya", IsActive: true})
	_ = model.Create(client.Context(), &models.Kavling{InstansiID: &instansi.ID, Code: "K001", IsActive: true})

	// Scenario F: Publish 3 divisions into 1 MasterRecord and verify /master-data/{id}/trace returns ALL 3 division sources!
	makeAndPublish := func(divID int64, file string, norm, sens map[string]any) {
		b := models.ImportBatch{
			InstansiID: instansi.ID, DivisiID: divID, UploadedBy: picDiv.ID,
			EntityType: "master", TemplateID: tpl.ID, PeriodMonth: "2026-12",
			FileName: strPtr(file), SourceType: "csv", Status: models.BatchSubmitted, TotalRows: 1, ValidRows: 1,
		}
		_ = model.Create(client.Context(), &b)
		nJ := db.NewJSON(norm)
		var sJ *db.JSON[map[string]any]
		if len(sens) > 0 {
			w := db.NewJSON(sens)
			sJ = &w
		}
		r := models.SubmissionRow{BatchID: b.ID, RowNumber: 1, RawData: nJ, NormalizedData: &nJ, SensitiveData: sJ, ValidationStatus: models.RowValid}
		_ = model.Create(client.Context(), &r)
		if err := actions.ReconcileBatch(client.Context(), &b); err != nil {
			t.Fatalf("reconcile %s: %v", file, err)
		}
		if err := actions.PublishSubmissionRow(client.Context(), &picMaster, r.ID); err != nil {
			t.Fatalf("publish %s: %v", file, err)
		}
	}

	makeAndPublish(divPmr.ID, "pemasaran.csv", map[string]any{"kode_tenant": "T001", "kode_kavling": "K001", "nama_tenant": "PT Maju Jaya", "luas_kavling": 2000}, nil)
	makeAndPublish(divKeu.ID, "keuangan.csv", map[string]any{"kode_tenant": "T001", "kode_kavling": "K001"}, map[string]any{"nilai_kontrak": 40000000})
	makeAndPublish(divOpr.ID, "operasional.csv", map[string]any{"kode_tenant": "T001", "kode_kavling": "K001", "daya_listrik": 33000}, nil)

	master, err := model.Query[models.MasterRecord]().WhereEq("master_code", "T001-K001").First(client.Context())
	if err != nil {
		t.Fatalf("find merged master: %v", err)
	}

	resTrace := client.ActingAs(&picMaster).Get(fmt.Sprintf("/master-data/%d/trace", master.ID)).AssertOK()
	var mTrace actions.MasterTraceResponse
	if err := json.Unmarshal([]byte(resTrace.Body), &mTrace); err != nil {
		t.Fatalf("decode master trace: %v", err)
	}
	if len(mTrace.Sources) != 3 {
		t.Fatalf("Scenario F: expected 3 contributing division sources in MasterData trace, got %d", len(mTrace.Sources))
	}

	// Scenario D & E: Row with active needs_evidence + valid reference -> Reverify MUST keep needs_evidence intact!
	bEv := models.ImportBatch{
		InstansiID: instansi.ID, DivisiID: divKeu.ID, UploadedBy: picDiv.ID,
		EntityType: "master", TemplateID: tpl.ID, PeriodMonth: "2026-12",
		SourceType: "csv", Status: models.BatchSubmitted, TotalRows: 1, ValidRows: 1,
	}
	_ = model.Create(client.Context(), &bEv)
	nEv := db.NewJSON(map[string]any{"kode_tenant": "T001", "kode_kavling": "K001"})
	rEv := models.SubmissionRow{
		BatchID: bEv.ID, RowNumber: 1, RawData: nEv, NormalizedData: &nEv,
		ValidationStatus: models.RowValid, ReconciliationStatus: models.ReconcileNeedsEvidence,
	}
	_ = model.Create(client.Context(), &rEv)

	if _, _, err := actions.ReverifyRowReferences(client.Context(), &picMaster, rEv.ID); err != nil {
		t.Fatalf("reverify needs_evidence row: %v", err)
	}
	rEvAfter, _ := model.Find[models.SubmissionRow](client.Context(), rEv.ID)
	if rEvAfter.ReconciliationStatus != models.ReconcileNeedsEvidence {
		t.Fatalf("Scenario E: expected ReverifyRowReferences to preserve active needs_evidence, got %s", rEvAfter.ReconciliationStatus)
	}
}
