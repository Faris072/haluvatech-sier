package feature_test

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestPermanentTemplateLockSurvivesDraftDeletion(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "TI-LOCK", Name: "TI Lock", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})

	client.ActingAs(&admin).
		From("/templates").
		Post("/templates", url.Values{
			"entity_type": {"tenant"},
			"name":        {"Templat Lock Permanen"},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
		}).
		AssertRedirectBackWithoutErrors()

	tpl, err := model.Query[models.DataDictionaryTemplate]().WhereEq("name", "Templat Lock Permanen").First(client.Context())
	if err != nil {
		t.Fatalf("find tpl: %v", err)
	}
	client.ActingAs(&admin).From("/templates").Post(fmt.Sprintf("/templates/%d/activate", tpl.ID), url.Values{}).AssertRedirectBackWithoutErrors()

	// Submit a standard form draft -> sets locked_at on tpl.
	client.ActingAs(&pic).
		From("/submissions").
		Post("/submissions/form", url.Values{
			"period_month":    {"2026-12"},
			"rows[0][divisi]": {"TI-LOCK"},
		}).
		AssertOK()

	batch, err := model.Query[models.ImportBatch]().WhereEq("template_id", tpl.ID).First(client.Context())
	if err != nil {
		t.Fatalf("find batch: %v", err)
	}

	// Delete the draft batch completely.
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Delete(fmt.Sprintf("/submissions/%d", batch.ID)).
		AssertRedirect("/submissions/status")

	// Template MUST remain permanently locked via locked_at even with 0 batches!
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tpl.ID)).
		Put(fmt.Sprintf("/templates/%d", tpl.ID), url.Values{
			"entity_type": {"tenant"},
			"name":        {"Coba Ubah Setelah Hapus Draf"},
		}).
		AssertInvalid("template")
}

func TestSubmissionWorkflowCancelWindowStartReviewAndPartialPublish(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "KEU-WF", Name: "Keuangan WF", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Template WF",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	col := models.DataDictionaryColumn{
		TemplateID:   tpl.ID,
		ColumnKey:    "kode_aset",
		DisplayLabel: "Kode Aset",
		DataType:     models.ColumnTypeString,
		IsRequired:   true,
		IsUniqueKey:  true,
		SortOrder:    1,
	}
	_ = model.Create(client.Context(), &col)

	mapping := db.NewJSON(map[string]string{"kode_aset": "kode_aset"})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    pic.ID,
		EntityType:    "aset",
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		ColumnMapping: &mapping,
		Status:        models.BatchDraft,
		TotalRows:     1,
		ValidRows:     1,
	}
	_ = model.Create(client.Context(), &batch)
	orig := db.NewJSON(map[string]any{"kode_aset": "AST-01"})
	norm := db.NewJSON(map[string]any{"kode_aset": "AST-01"})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		OriginalRawData:      &orig,
		RawData:              db.NewJSON(map[string]any{"kode_aset": "AST-01"}),
		NormalizedData:       &norm,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	}
	_ = model.Create(client.Context(), &row)

	// 1. PIC Divisi edits row while Draft -> succeeds.
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, row.ID), url.Values{
			"raw_data[kode_aset]": {"AST-01B"},
		}).
		AssertRedirectBackWithoutErrors()

	// 2. Submit batch -> PIC Divisi cannot edit row anymore.
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, row.ID), url.Values{
			"raw_data[kode_aset]": {"AST-ILLEGAL"},
		}).
		AssertInvalid("raw_data")

	// 3. Cancel within 15-min window before StartReview -> returns to Draft!
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/cancel", batch.ID), url.Values{
			"reason": {"Perlu revisi"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("import_batches", db.Values{
		"id":     batch.ID,
		"status": models.BatchDraft,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action":      "import_batch.cancelled",
		"target_type": "import_batch",
		"target_id":   batch.ID,
	})

	// 4. Re-submit and backdate submitted_at > 15 minutes -> cancel must be rejected!
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	expiredTime := time.Now().Add(-20 * time.Minute)
	_, _ = db.Exec(client.Context(), "UPDATE import_batches SET submitted_at = ? WHERE id = ?", expiredTime, batch.ID)

	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/cancel", batch.ID), url.Values{}).
		AssertInvalid("status")

	// 5. Reset submitted_at to now, then PIC Master calls StartReview -> cancel is locked!
	_, _ = db.Exec(client.Context(), "UPDATE import_batches SET submitted_at = NOW() WHERE id = ?", batch.ID)
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/batches/%d/start-review", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/cancel", batch.ID), url.Values{}).
		AssertInvalid("status")

	// 6. Publish row -> cannot be cancelled or corrected via reconciliation anymore.
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), url.Values{
			"values[kode_aset]": {"AST-999"},
			"reason":            {"Coba ubah terbit"},
		}).
		AssertInvalid("status")
}

func TestImmutableOriginalSourceAuditChain200To250To300AndSensitiveMasking(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "OPS-TR", Name: "Operasional Trace", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	kav := models.Kavling{Code: "LOK-01", Name: ptrStr("Lokasi 01"), IsActive: true}
	_ = model.Create(client.Context(), &kav)
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.CanViewSensitive = false
		u.IsActive = true
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Template Trace",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	for idx, c := range []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_aset", DisplayLabel: "Kode Aset", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "luas", DisplayLabel: "Luas", DataType: models.ColumnTypeNumber, IsRequired: true, SortOrder: 2},
		{TemplateID: tpl.ID, ColumnKey: "nilai_kontrak", DisplayLabel: "Nilai Kontrak", DataType: models.ColumnTypeString, IsSensitive: true, SortOrder: 3},
	} {
		col := c
		col.SortOrder = idx + 1
		_ = model.Create(client.Context(), &col)
	}

	mapping := db.NewJSON(map[string]string{
		"kode_aset":     "kode_aset",
		"luas":          "luas",
		"nilai_kontrak": "nilai_kontrak",
	})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    pic.ID,
		EntityType:    "aset",
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		ColumnMapping: &mapping,
		Status:        models.BatchDraft,
		TotalRows:     1,
		ValidRows:     1,
	}
	_ = model.Create(client.Context(), &batch)

	orig := db.NewJSON(map[string]any{
		"kode_aset":     "AST-TR-01",
		"luas":          "200",
		"nilai_kontrak": "RAHASIA-999",
	})
	norm := db.NewJSON(map[string]any{
		"kode_aset": "AST-TR-01",
		"luas":      "200",
	})
	sens := db.NewJSON(map[string]any{
		"nilai_kontrak": "RAHASIA-999",
	})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		OriginalRawData:      &orig,
		RawData:              db.NewJSON(map[string]any{"kode_aset": "AST-TR-01", "luas": "200", "nilai_kontrak": "RAHASIA-999"}),
		NormalizedData:       &norm,
		SensitiveData:        &sens,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	}
	_ = model.Create(client.Context(), &row)

	// 1. PIC Divisi changes luas 200 -> 250 while Draft.
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, row.ID), url.Values{
			"raw_data[kode_aset]":     {"AST-TR-01"},
			"raw_data[luas]":          {"250"},
			"raw_data[nilai_kontrak]": {"RAHASIA-999"},
		}).
		AssertRedirectBackWithoutErrors()

	// Submit batch.
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	// 2. PIC Master corrects luas 250 -> 300 with required reason.
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), url.Values{
			"values[luas]": {"300"},
			"reason":       {"Hasil ukur ulang lapangan"},
		}).
		AssertRedirectBackWithoutErrors()

	// 3. Publish row -> master_records must have luas = 300!
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	master, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", instansi.ID).
		WhereEq("master_code", "AST-TR-01").
		First(client.Context())
	if err != nil {
		t.Fatalf("find master: %v", err)
	}
	if fmt.Sprint(master.Attributes.V["luas"]) != "300" {
		t.Fatalf("expected published master luas=300, got %v", master.Attributes.V["luas"])
	}

	// 4. Trace for PIC Master (CanViewSensitive=true): Original=200, History has 200->250 AND 250->300!
	traceBody := client.ActingAs(&picMaster).
		Get(fmt.Sprintf("/reconciliation/rows/%d/trace", row.ID)).
		AssertOK().
		Body

	var trace actions.RowTraceResponse
	if err := json.Unmarshal([]byte(traceBody), &trace); err != nil {
		t.Fatalf("unmarshal trace: %v", err)
	}
	foundOrig200 := false
	for _, f := range trace.Source.RawFields {
		if f.ColumnKey == "luas" && fmt.Sprint(f.RawValue) == "200" && fmt.Sprint(f.FinalValue) == "300" {
			foundOrig200 = true
		}
	}
	if !foundOrig200 {
		t.Fatalf("expected trace RawFields luas raw=200 final=300, got %+v", trace.Source.RawFields)
	}

	has200to250, has250to300 := false, false
	for _, h := range trace.ChangeHistory {
		for _, ch := range h.Changes {
			if ch.ColumnKey == "luas" && fmt.Sprint(ch.OldValue) == "200" && fmt.Sprint(ch.NewValue) == "250" {
				has200to250 = true
			}
			if ch.ColumnKey == "luas" && fmt.Sprint(ch.OldValue) == "250" && fmt.Sprint(ch.NewValue) == "300" {
				has250to300 = true
			}
		}
	}
	if !has200to250 || !has250to300 {
		t.Fatalf("expected audit history 200->250 and 250->300, got %+v", trace.ChangeHistory)
	}

	// 5. Trace for user without CanViewSensitive must mask RAHASIA-999!
	maskedBody := client.ActingAs(&pic).
		Get(fmt.Sprintf("/reconciliation/rows/%d/trace", row.ID)).
		AssertOK().
		Body
	if strings.Contains(maskedBody, "RAHASIA-999") {
		t.Fatalf("expected sensitive value to be masked in trace for unauthorized user")
	}
}

func TestMultiHeaderMappingConflictsAndThreeDivisionMerge(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin))

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "tenant",
		Version:    1,
		Name:       "Template Multi Konflik",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	cols := []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_tenant", DisplayLabel: "Kode Tenant", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "sewa", DisplayLabel: "Sewa", DataType: models.ColumnTypeNumber, SortOrder: 2},
		{TemplateID: tpl.ID, ColumnKey: "catatan", DisplayLabel: "Catatan", DataType: models.ColumnTypeString, SortOrder: 3},
	}
	for i := range cols {
		_ = model.Create(client.Context(), &cols[i])
	}

	// Approved Kamus rule mapping both "tagihan" and "biaya_kontrak" -> "sewa".
	rawTerms := db.NewJSON([]string{"Tagihan", "Biaya Kontrak"})
	rule := models.SuggestionDictionary{
		EntityType:      "tenant",
		Scope:           models.SuggestionScopeColumn,
		SourceTerm:      "tagihan",
		RawTerms:        &rawTerms,
		TargetColumnKey: "sewa",
		Status:          models.SuggestionApproved,
		ApprovedBy:      &admin.ID,
	}
	_ = model.Create(client.Context(), &rule)

	headers := []string{"Kode Tenant", "Tagihan", "Biaya Kontrak"}
	detections := actions.DetectColumns(client.Context(), "tenant", &instansi.ID, headers, cols)

	// Case A: Differing values (100 vs 200) -> conflict_kind == "differs", not auto-picked!
	diffRows := []models.SubmissionRow{
		{RowNumber: 1, RawData: db.NewJSON(map[string]any{"Kode Tenant": "T-1", "Tagihan": "100", "Biaya Kontrak": "200"})},
	}
	conflictsA := actions.DetectMappingHeaderConflicts(detections, cols, diffRows, true)
	if len(conflictsA) != 1 || conflictsA[0].ConflictKind != "differs" {
		t.Fatalf("expected 1 'differs' conflict, got %+v", conflictsA)
	}
	safeMap := actions.SuggestColumnMappingSafe(client.Context(), "tenant", &instansi.ID, headers, cols, []map[string]string{
		{"Kode Tenant": "T-1", "Tagihan": "100", "Biaya Kontrak": "200"},
	})
	if safeMap["Tagihan"] == "sewa" || safeMap["Biaya Kontrak"] == "sewa" {
		t.Fatalf("expected SuggestColumnMappingSafe not to silently auto-pick differing columns, got %+v", safeMap)
	}

	// Case B: Identical values (100 vs 100) -> conflict_kind == "identical"
	idRows := []models.SubmissionRow{
		{RowNumber: 1, RawData: db.NewJSON(map[string]any{"Kode Tenant": "T-1", "Tagihan": "100", "Biaya Kontrak": "100"})},
	}
	conflictsB := actions.DetectMappingHeaderConflicts(detections, cols, idRows, true)
	if len(conflictsB) != 1 || conflictsB[0].ConflictKind != "identical" {
		t.Fatalf("expected 1 'identical' conflict, got %+v", conflictsB)
	}

	// Case C: Partially empty (100 vs "") -> conflict_kind == "partial_empty"
	partRows := []models.SubmissionRow{
		{RowNumber: 1, RawData: db.NewJSON(map[string]any{"Kode Tenant": "T-1", "Tagihan": "100", "Biaya Kontrak": ""})},
	}
	conflictsC := actions.DetectMappingHeaderConflicts(detections, cols, partRows, true)
	if len(conflictsC) != 1 || conflictsC[0].ConflictKind != "partial_empty" {
		t.Fatalf("expected 1 'partial_empty' conflict, got %+v", conflictsC)
	}
}
