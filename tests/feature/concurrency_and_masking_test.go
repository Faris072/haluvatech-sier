package feature_test

import (
	"fmt"
	"net/url"
	"strings"
	"sync"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestSensitiveDataMaskingAcrossAllLayersAndEndpoints(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "FIN-S", Name: "Finance Sens", IsActive: true}
	_ = model.Create(client.Context(), &divisi)

	noSensUser := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.CanViewSensitive = false
		u.IsActive = true
	})
	sensAdmin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})
	noSensAdmin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = false
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Template Sensitif",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	cols := []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_aset", DisplayLabel: "Kode Aset", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "nilai_kontrak", DisplayLabel: "Nilai Kontrak", DataType: models.ColumnTypeString, IsSensitive: true, SortOrder: 2},
	}
	for i := range cols {
		_ = model.Create(client.Context(), &cols[i])
	}

	headers := db.NewJSON([]string{"Kode Aset", "Nilai Kontrak"})
	mapping := db.NewJSON(map[string]string{"Kode Aset": "kode_aset", "Nilai Kontrak": "nilai_kontrak"})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    noSensUser.ID,
		EntityType:    "aset",
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		SourceHeaders: &headers,
		ColumnMapping: &mapping,
		Status:        models.BatchDraft,
		TotalRows:     1,
		ValidRows:     1,
	}
	_ = model.Create(client.Context(), &batch)

	secret := "TOP-SECRET-987654"
	orig := db.NewJSON(map[string]any{"Kode Aset": "A-01", "Nilai Kontrak": secret})
	norm := db.NewJSON(map[string]any{"kode_aset": "A-01"})
	sens := db.NewJSON(map[string]any{"nilai_kontrak": secret})
	ocr := "Kode Aset: A-01 | Nilai Kontrak: " + secret
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		OriginalRawData:      &orig,
		RawData:              db.NewJSON(map[string]any{"Kode Aset": "A-01", "Nilai Kontrak": secret}),
		NormalizedData:       &norm,
		SensitiveData:        &sens,
		OCRExtractedText:     &ocr,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	}
	_ = model.Create(client.Context(), &row)

	// Record an audit log with sensitive field_changes
	_ = actions.RecordAudit(client.Context(), &sensAdmin, "submission_row.corrected", "submission_row", &row.ID, nil, map[string]any{
		"field_changes": []map[string]any{
			{"column_key": "nilai_kontrak", "label": "Nilai Kontrak", "old_value": secret, "new_value": "NEW-SECRET-111", "is_sensitive": true},
		},
	}, nil)

	// 1. /submissions/{batch} as user WITHOUT CanViewSensitive must NOT leak secret in any field!
	subBody := client.ActingAs(&noSensUser).Get(fmt.Sprintf("/submissions/%d", batch.ID)).AssertOK().Body
	if strings.Contains(subBody, secret) {
		t.Fatalf("sensitive value leaked in /submissions/%d for user without CanViewSensitive", batch.ID)
	}

	// 2. /audit-logs as Admin WITHOUT CanViewSensitive must NOT leak secret or NEW-SECRET-111!
	auditBody := client.ActingAs(&noSensAdmin).Get("/audit-logs").AssertOK().Body
	if strings.Contains(auditBody, secret) || strings.Contains(auditBody, "NEW-SECRET-111") {
		t.Fatalf("sensitive value leaked in /audit-logs for admin without CanViewSensitive")
	}

	// 3. /submissions/{batch} as Admin WITH CanViewSensitive CAN see secret (stored intact in DB).
	authBody := client.ActingAs(&sensAdmin).Get(fmt.Sprintf("/submissions/%d", batch.ID)).AssertOK().Body
	if !strings.Contains(authBody, secret) {
		t.Fatalf("expected authorized admin to see unmasked sensitive value")
	}
}

func TestPartialEmptyComplementaryColumnMergeAndManualConflictGuard(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "KEU-M", Name: "Keuangan Merge", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "tenant",
		Version:    1,
		Name:       "Template Merge",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	cols := []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_tenant", DisplayLabel: "Kode Tenant", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "sewa", DisplayLabel: "Sewa", DataType: models.ColumnTypeNumber, IsRequired: true, SortOrder: 2},
	}
	for i := range cols {
		_ = model.Create(client.Context(), &cols[i])
	}

	rawTerms := db.NewJSON([]string{"Tagihan", "Biaya Kontrak"})
	_ = model.Create(client.Context(), &models.SuggestionDictionary{
		EntityType:      "tenant",
		Scope:           models.SuggestionScopeColumn,
		SourceTerm:      "tagihan",
		RawTerms:        &rawTerms,
		TargetColumnKey: "sewa",
		Status:          models.SuggestionApproved,
		ApprovedBy:      &admin.ID,
	})

	headers := db.NewJSON([]string{"Kode Tenant", "Tagihan", "Biaya Kontrak"})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    pic.ID,
		EntityType:    "tenant",
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		SourceHeaders: &headers,
		Status:        models.BatchDraft,
		TotalRows:     2,
	}
	_ = model.Create(client.Context(), &batch)

	origA := db.NewJSON(map[string]any{"Kode Tenant": "T-A", "Tagihan": "100000", "Biaya Kontrak": ""})
	origB := db.NewJSON(map[string]any{"Kode Tenant": "T-B", "Tagihan": "", "Biaya Kontrak": "200000"})
	rowA := models.SubmissionRow{BatchID: batch.ID, RowNumber: 1, OriginalRawData: &origA, RawData: db.NewJSON(origA.V), OperationType: "new", ValidationStatus: models.RowValid, ReconciliationStatus: models.ReconcilePending}
	rowB := models.SubmissionRow{BatchID: batch.ID, RowNumber: 2, OriginalRawData: &origB, RawData: db.NewJSON(origB.V), OperationType: "new", ValidationStatus: models.RowValid, ReconciliationStatus: models.ReconcilePending}
	_ = model.Create(client.Context(), &rowA)
	_ = model.Create(client.Context(), &rowB)

	// Merge complementary values via UpdateMapping -> both 100000 and 200000 preserved!
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/mapping", batch.ID), url.Values{
			"column_mapping[Kode Tenant]": {"kode_tenant"},
			"column_mapping[Tagihan]":     {"sewa"},
			"merge_targets[sewa][0]":      {"Tagihan"},
			"merge_targets[sewa][1]":      {"Biaya Kontrak"},
		}).
		AssertRedirectBackWithoutErrors()

	rB, _ := model.Find[models.SubmissionRow](client.Context(), rowB.ID)
	if fmt.Sprint(rB.NormalizedData.V["sewa"]) != "200000" {
		t.Fatalf("expected merged Row B sewa=200000, got %v", rB.NormalizedData.V["sewa"])
	}
	// Original snapshot of Row B must still have Tagihan="" and Biaya Kontrak="200000"
	if fmt.Sprint(rB.OriginalRawData.V["Biaya Kontrak"]) != "200000" {
		t.Fatalf("expected original_raw_data preserved, got %+v", rB.OriginalRawData.V)
	}

	// If a row has two DIFFERENT non-empty values, merge must be rejected on backend!
	origC := db.NewJSON(map[string]any{"Kode Tenant": "T-C", "Tagihan": "100000", "Biaya Kontrak": "300000"})
	rowC := models.SubmissionRow{BatchID: batch.ID, RowNumber: 3, OriginalRawData: &origC, RawData: db.NewJSON(origC.V), OperationType: "new", ValidationStatus: models.RowValid, ReconciliationStatus: models.ReconcilePending}
	_ = model.Create(client.Context(), &rowC)

	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/mapping", batch.ID), url.Values{
			"column_mapping[Kode Tenant]": {"kode_tenant"},
			"column_mapping[Tagihan]":     {"sewa"},
			"merge_targets[sewa][0]":      {"Tagihan"},
			"merge_targets[sewa][1]":      {"Biaya Kontrak"},
		}).
		AssertInvalid("column_mapping")
}

func TestConcurrentWorkflowOperationsRemainConsistent(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "CONC", Name: "Concurrency", IsActive: true}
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

	tpl := models.DataDictionaryTemplate{InstansiID: &instansi.ID, EntityType: "aset", Version: 1, Name: "Tpl Conc", IsActive: true}
	_ = model.Create(client.Context(), &tpl)
	_ = model.Create(client.Context(), &models.DataDictionaryColumn{TemplateID: tpl.ID, ColumnKey: "kode_aset", DisplayLabel: "Kode Aset", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1})

	// 1. Concurrent Cancel vs StartReview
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
	orig := db.NewJSON(map[string]any{"kode_aset": "C-01"})
	norm := db.NewJSON(map[string]any{"kode_aset": "C-01"})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		OriginalRawData:      &orig,
		RawData:              db.NewJSON(orig.V),
		NormalizedData:       &norm,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileClean,
	}
	_ = model.Create(client.Context(), &row)

	client.ActingAs(&pic).From(fmt.Sprintf("/submissions/%d", batch.ID)).Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).AssertRedirectBackWithoutErrors()

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		client.ActingAs(&pic).From(fmt.Sprintf("/submissions/%d", batch.ID)).Post(fmt.Sprintf("/submissions/%d/cancel", batch.ID), url.Values{})
	}()
	go func() {
		defer wg.Done()
		client.ActingAs(&picMaster).From("/reconciliation").Post(fmt.Sprintf("/reconciliation/batches/%d/start-review", batch.ID), url.Values{})
	}()
	wg.Wait()

	reloadedBatch, _ := model.Find[models.ImportBatch](client.Context(), batch.ID)
	if reloadedBatch.Status == models.BatchDraft && reloadedBatch.ReviewStartedAt != nil {
		t.Fatalf("inconsistent state: batch is draft yet review_started_at is set")
	}

	// Ensure batch is submitted & ready, then test concurrent PublishRow by two actors -> no duplicate MasterRecord!
	if reloadedBatch.Status == models.BatchDraft {
		client.ActingAs(&pic).From(fmt.Sprintf("/submissions/%d", batch.ID)).Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).AssertRedirectBackWithoutErrors()
	}

	wg.Add(2)
	go func() {
		defer wg.Done()
		_ = actions.PublishSubmissionRow(client.Context(), &picMaster, row.ID)
	}()
	go func() {
		defer wg.Done()
		_ = actions.PublishSubmissionRow(client.Context(), &picMaster, row.ID)
	}()
	wg.Wait()

	masterCount, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", instansi.ID).
		WhereEq("master_code", "C-01").
		Count(client.Context())
	if err != nil || masterCount != 1 {
		t.Fatalf("expected exactly 1 master_record after concurrent publish, got %d (err=%v)", masterCount, err)
	}
}
