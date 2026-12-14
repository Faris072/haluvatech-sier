package feature_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestUserManagementSIERDefaultWithPIERFirstAlphabetically(t *testing.T) {
	client := tests.New(t)

	// Create PIER FIRST (alphabetically before SIER and lower ID) and SIER SECOND.
	pier := models.Instansi{Code: "PIER", Name: "PT PIER", Category: "kawasan", IsActive: true}
	if err := model.Create(client.Context(), &pier); err != nil {
		t.Fatalf("create PIER: %v", err)
	}
	sier := models.Instansi{Code: "SIER", Name: "PT SIER", Category: "kawasan", IsActive: true}
	if err := model.Create(client.Context(), &sier); err != nil {
		t.Fatalf("create SIER: %v", err)
	}

	divPIER := models.Divisi{InstansiID: pier.ID, Code: "PIER-D", Name: "Divisi PIER", IsActive: true}
	divSIER := models.Divisi{InstansiID: sier.ID, Code: "SIER-D", Name: "Divisi SIER", IsActive: true}
	_ = model.Create(client.Context(), &divPIER)
	_ = model.Create(client.Context(), &divSIER)

	ti := client.Create(factories.User.State(factories.AsTI), func(u *models.User) {
		u.InstansiID = &sier.ID
	})

	// 0. /lookups/divisis?q=PIER-D must NOT return PIER divisions; /users must not include PIER-D.
	pierLookup := client.ActingAs(&ti).Get("/lookups/divisis?q=PIER-D").AssertOK().Body
	if strings.Contains(pierLookup, "PIER-D") {
		t.Fatalf("expected /lookups/divisis?q=PIER-D to exclude PIER division, got %s", pierLookup)
	}
	sierLookup := client.ActingAs(&ti).Get("/lookups/divisis?q=SIER-D").AssertOK().Body
	if !strings.Contains(sierLookup, "SIER-D") {
		t.Fatalf("expected /lookups/divisis?q=SIER-D to include SIER division, got %s", sierLookup)
	}
	usersPageBody := client.ActingAs(&ti).Get("/users").AssertOK().Body
	if strings.Contains(usersPageBody, "PIER-D") {
		t.Fatalf("expected /users divisis prop to exclude PIER-D")
	}

	// 0b. Create PIC Divisi with PIER division via direct POST must be rejected!
	client.ActingAs(&ti).
		From("/users").
		Post("/users", url.Values{
			"name":      {"Illegal PIER Divisi"},
			"email":     {"illegal.pier@sier.id"},
			"password":  {"password123"},
			"role":      {string(models.RolePicDivisi)},
			"divisi_id": {strconv.FormatInt(divPIER.ID, 10)},
			"is_active": {"true"},
		}).
		AssertInvalid("divisi_id")

	// 1. Create Admin even with tampered instansi_id=PIER -> backend must still assign SIER!
	client.ActingAs(&ti).
		From("/users").
		Post("/users", url.Values{
			"name":        {"Admin SIER"},
			"email":       {"admin.sier.test@sier.id"},
			"password":    {"password123"},
			"role":        {string(models.RoleAdmin)},
			"instansi_id": {strconv.FormatInt(pier.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	adminUser, err := model.Query[models.User]().WhereEq("email", "admin.sier.test@sier.id").First(client.Context())
	if err != nil || adminUser.InstansiID == nil || *adminUser.InstansiID != sier.ID {
		t.Fatalf("expected Admin instansi_id=%d (SIER), got %v (err=%v)", sier.ID, adminUser.InstansiID, err)
	}

	// 2. Create PIC Master without instansi_id -> must default to SIER
	client.ActingAs(&ti).
		From("/users").
		Post("/users", url.Values{
			"name":      {"Master SIER"},
			"email":     {"master.sier.test@sier.id"},
			"password":  {"password123"},
			"role":      {string(models.RolePicMaster)},
			"is_active": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	masterUser, err := model.Query[models.User]().WhereEq("email", "master.sier.test@sier.id").First(client.Context())
	if err != nil || masterUser.InstansiID == nil || *masterUser.InstansiID != sier.ID {
		t.Fatalf("expected PIC Master instansi_id=%d (SIER), got %v (err=%v)", sier.ID, masterUser.InstansiID, err)
	}

	// 3. Create PIC Divisi with SIER divisi
	client.ActingAs(&ti).
		From("/users").
		Post("/users", url.Values{
			"name":      {"Divisi SIER"},
			"email":     {"divisi.sier.test@sier.id"},
			"password":  {"password123"},
			"role":      {string(models.RolePicDivisi)},
			"divisi_id": {strconv.FormatInt(divSIER.ID, 10)},
			"is_active": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	divUser, err := model.Query[models.User]().WhereEq("email", "divisi.sier.test@sier.id").First(client.Context())
	if err != nil || divUser.InstansiID == nil || *divUser.InstansiID != sier.ID || divUser.DivisiID == nil || *divUser.DivisiID != divSIER.ID {
		t.Fatalf("expected PIC Divisi instansi_id=%d divisi_id=%d, got instansi=%v divisi=%v", sier.ID, divSIER.ID, divUser.InstansiID, divUser.DivisiID)
	}

	// 3b. Edit PIC Divisi to PIER division via direct PUT must be rejected!
	client.ActingAs(&ti).
		From("/users").
		Put(fmt.Sprintf("/users/%d", divUser.ID), url.Values{
			"name":      {"Divisi SIER"},
			"email":     {"divisi.sier.test@sier.id"},
			"role":      {string(models.RolePicDivisi)},
			"divisi_id": {strconv.FormatInt(divPIER.ID, 10)},
			"is_active": {"true"},
		}).
		AssertInvalid("divisi_id")

	// 4. Edit user name even with tampered instansi_id=PIER -> preserves SIER instansi_id
	client.ActingAs(&ti).
		From("/users").
		Put(fmt.Sprintf("/users/%d", divUser.ID), url.Values{
			"name":        {"Divisi SIER Updated"},
			"email":       {"divisi.sier.test@sier.id"},
			"role":        {string(models.RolePicDivisi)},
			"instansi_id": {strconv.FormatInt(pier.ID, 10)},
			"divisi_id":   {strconv.FormatInt(divSIER.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	reloaded, _ := model.Find[models.User](client.Context(), divUser.ID)
	if reloaded.Name != "Divisi SIER Updated" || reloaded.InstansiID == nil || *reloaded.InstansiID != sier.ID {
		t.Fatalf("expected name updated & instansi_id preserved as SIER (%d), got name=%q instansi=%v", sier.ID, reloaded.Name, reloaded.InstansiID)
	}

	// 5. Change role to PIC Master (clears divisi_id) & deactivate / reactivate
	client.ActingAs(&ti).
		From("/users").
		Put(fmt.Sprintf("/users/%d", divUser.ID), url.Values{
			"name":      {"Divisi SIER Updated"},
			"email":     {"divisi.sier.test@sier.id"},
			"role":      {string(models.RolePicMaster)},
			"is_active": {"false"},
		}).
		AssertRedirectBackWithoutErrors()

	reloaded2, _ := model.Find[models.User](client.Context(), divUser.ID)
	if reloaded2.Role != models.RolePicMaster || reloaded2.DivisiID != nil || reloaded2.IsActive {
		t.Fatalf("expected role=pic_master, divisi_id=nil, is_active=false, got role=%s div=%v active=%v", reloaded2.Role, reloaded2.DivisiID, reloaded2.IsActive)
	}

	client.ActingAs(&ti).
		From("/users").
		Put(fmt.Sprintf("/users/%d", divUser.ID), url.Values{
			"name":      {"Divisi SIER Updated"},
			"email":     {"divisi.sier.test@sier.id"},
			"role":      {string(models.RolePicMaster)},
			"is_active": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	// 6. Deactivate SIER while PIER is active -> lookups/users return no PIER divisions, creating user fails without fallback!
	_, _ = db.Exec(client.Context(), "UPDATE instansis SET is_active = FALSE WHERE id = ?", sier.ID)
	noSierLookup := client.ActingAs(&ti).Get("/lookups/divisis").AssertOK().Body
	if strings.Contains(noSierLookup, "PIER-D") || strings.Contains(noSierLookup, "SIER-D") {
		t.Fatalf("expected empty lookup when SIER is inactive, got %s", noSierLookup)
	}
	noSierUsers := client.ActingAs(&ti).Get("/users").AssertOK().Body
	if strings.Contains(noSierUsers, "PIER-D") || !strings.Contains(noSierUsers, "kawasan default SIER tidak ditemukan atau tidak aktif") {
		t.Fatalf("expected /users to show SIER config error and no PIER fallback")
	}
	client.ActingAs(&ti).
		From("/users").
		Post("/users", url.Values{
			"name":      {"Should Fail"},
			"email":     {"fail.nosier@sier.id"},
			"password":  {"password123"},
			"role":      {string(models.RoleAdmin)},
			"is_active": {"true"},
		}).
		AssertInvalid("instansi_id")
}

func TestRealExcelUploadKamusMappingReconcilePublishAndTraceability(t *testing.T) {
	client := tests.New(t)
	sier := models.Instansi{Code: "SIER", Name: "PT SIER", Category: "kawasan", IsActive: true}
	_ = model.Create(client.Context(), &sier)
	divisi := models.Divisi{InstansiID: sier.ID, Code: "XLS-D", Name: "Divisi Excel", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	admin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &sier.ID
	})
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &sier.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &sier.ID
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &sier.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Template Excel E2E",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	for idx, c := range []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_aset", DisplayLabel: "Kode Aset", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true},
		{TemplateID: tpl.ID, ColumnKey: "sewa", DisplayLabel: "Sewa", DataType: models.ColumnTypeNumber, IsRequired: true},
		{TemplateID: tpl.ID, ColumnKey: "luas", DisplayLabel: "Luas", DataType: models.ColumnTypeNumber, IsRequired: true},
	} {
		col := c
		col.SortOrder = idx + 1
		_ = model.Create(client.Context(), &col)
	}

	// Approved Kamus rule: "Biaya Sewa" -> "sewa"
	rawTerms := db.NewJSON([]string{"Biaya Sewa"})
	_ = model.Create(client.Context(), &models.SuggestionDictionary{
		EntityType:      "aset",
		Scope:           models.SuggestionScopeColumn,
		SourceTerm:      "biaya sewa",
		RawTerms:        &rawTerms,
		TargetColumnKey: "sewa",
		Status:          models.SuggestionApproved,
		ApprovedBy:      &admin.ID,
	})

	// Build a real .xlsx file using excelize
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	_ = f.SetSheetRow(sheet, "A1", &[]string{"Kode Aset", "Biaya Sewa", "Luas"})
	_ = f.SetSheetRow(sheet, "A2", &[]string{"AST-XLSX-01", "1500000", "200"})
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write xlsx: %v", err)
	}

	// Upload real .xlsx via POST /submissions/import
	client.ActingAs(&pic).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "laporan_aset.xlsx",
			Content: buf.Bytes(),
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().WhereEq("file_name", "laporan_aset.xlsx").First(client.Context())
	if err != nil {
		t.Fatalf("find imported xlsx batch: %v", err)
	}
	if batch.ColumnMapping == nil || batch.ColumnMapping.V["Biaya Sewa"] != "sewa" {
		t.Fatalf("expected Kamus auto-mapping Biaya Sewa -> sewa, got %+v", batch.ColumnMapping)
	}

	row, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).First(client.Context())
	if err != nil {
		t.Fatalf("find imported row: %v", err)
	}

	// Edit luas 200 -> 250 in Draft
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, row.ID), url.Values{
			"raw_data[Kode Aset]":  {"AST-XLSX-01"},
			"raw_data[Biaya Sewa]": {"1500000"},
			"raw_data[Luas]":       {"250"},
		}).
		AssertRedirectBackWithoutErrors()

	// Submit -> PIC Master StartReview -> Correct 250 -> 300 -> Publish
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/batches/%d/start-review", batch.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), url.Values{
			"values[luas]": {"300"},
			"reason":       {"Verifikasi dokumen ukur"},
		}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	master, err := model.Query[models.MasterRecord]().WhereEq("master_code", "AST-XLSX-01").First(client.Context())
	if err != nil {
		t.Fatalf("find published master: %v", err)
	}
	sewaNum, ok := master.Attributes.V["sewa"].(float64)
	if fmt.Sprint(master.Attributes.V["luas"]) != "300" || !ok || sewaNum != 1500000 {
		t.Fatalf("unexpected published master attributes: %+v", master.Attributes.V)
	}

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
		t.Fatalf("expected original_raw_data luas=200 and final=300 in trace, got %+v", trace.Source.RawFields)
	}
}
