package feature_test

import (
	"fmt"
	"net/url"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func addLocationColumns(t *testing.T, client *laraveltest.Client, templateID int64) {
	t.Helper()
	for i, col := range []models.DataDictionaryColumn{
		{ColumnKey: "alamat", DisplayLabel: "Alamat"},
		{ColumnKey: "lokasi_pembangunan", DisplayLabel: "Lokasi Pembangunan"},
		{ColumnKey: "kode_lokasi", DisplayLabel: "Kode Lokasi"},
	} {
		col.TemplateID = templateID
		col.DataType = models.ColumnTypeString
		col.SortOrder = 10 + i
		if err := model.Create(client.Context(), &col); err != nil {
			t.Fatalf("create column %s: %v", col.ColumnKey, err)
		}
	}
}

func detectionFor(t *testing.T, detections []actions.ColumnDetection, header string) actions.ColumnDetection {
	t.Helper()
	for _, d := range detections {
		if d.Header == header {
			return d
		}
	}
	t.Fatalf("no detection for header %q in %#v", header, detections)
	return actions.ColumnDetection{}
}

func TestDetectColumnsRecognizesTyposAbbreviationsAndAmbiguity(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	tpl := seedTenantTemplate(t, client, &instansi.ID)
	addLocationColumns(t, client, tpl.ID)

	cols, err := model.Query[models.DataDictionaryColumn]().WhereEq("template_id", tpl.ID).Get(client.Context())
	if err != nil {
		t.Fatalf("load columns: %v", err)
	}

	detections := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID,
		[]string{"Nama Tenant", "Alamay", "Lokasi Pemb.", "Kode", "Warna Favorit"}, cols)

	cases := []struct {
		header    string
		method    actions.DetectionMethod
		columnKey string
		autoApply bool
	}{
		{"Nama Tenant", actions.DetectExact, "nama_tenant", true},
		{"Alamay", actions.DetectTypo, "alamat", false},
		{"Lokasi Pemb.", actions.DetectAbbreviation, "lokasi_pembangunan", false},
		{"Warna Favorit", actions.DetectNone, "", false},
	}
	for _, tc := range cases {
		d := detectionFor(t, detections, tc.header)
		if d.Method != tc.method || d.ColumnKey != tc.columnKey || d.AutoApply != tc.autoApply {
			t.Errorf("%s: expected method=%s column=%q auto=%v, got method=%s column=%q auto=%v (%s)",
				tc.header, tc.method, tc.columnKey, tc.autoApply, d.Method, d.ColumnKey, d.AutoApply, d.Reason)
		}
		if tc.columnKey != "" && d.Reason == "" {
			t.Errorf("%s: expected an explanation for the recommendation", tc.header)
		}
	}

	kode := detectionFor(t, detections, "Kode")
	if !kode.Ambiguous || kode.AutoApply || len(kode.Candidates) < 2 {
		t.Errorf("expected Kode to be ambiguous between Kode Tenant and Kode Lokasi, got %#v", kode)
	}
}

func TestConfirmedColumnCorrectionsAreLearnedByTheKamus(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	tpl := seedTenantTemplate(t, client, &instansi.ID)
	addLocationColumns(t, client, tpl.ID)

	upload := func(name, csv string) models.ImportBatch {
		t.Helper()
		client.ActingAs(&picDivisi).
			From("/submissions").
			Upload("/submissions/import", url.Values{
				"entity_type":  {models.EntityTenant},
				"period_month": {"2026-12"},
			}, webtest.File{Field: "file", Name: name, Content: []byte(csv)}).
			AssertRedirectContains("/submissions/")

		batch, err := model.Query[models.ImportBatch]().
			WhereEq("uploaded_by", picDivisi.ID).
			OrderByDesc("id").
			First(client.Context())
		if err != nil {
			t.Fatalf("find batch: %v", err)
		}
		return batch
	}

	batch := upload("typo.csv",
		"Kode Tenant,Nama Tenant,Luas M2,Status Operasional,Alamay,Lokasi Pemb.\n"+
			"TNT-1,PT Satu,100,aktif,Jl. Rungkut,Blok A\n")

	mapping := batch.ColumnMapping.V
	if _, ok := mapping["Alamay"]; ok {
		t.Fatalf("expected typo to stay unmapped until the user accepts it, got %#v", mapping)
	}
	if _, ok := mapping["Lokasi Pemb."]; ok {
		t.Fatalf("expected abbreviation to stay unmapped until the user accepts it, got %#v", mapping)
	}
	if mapping["Nama Tenant"] != "nama_tenant" {
		t.Fatalf("expected exact header to be mapped automatically, got %#v", mapping)
	}

	mapping["Alamay"] = "alamat"
	mapping["Lokasi Pemb."] = "lokasi_pembangunan"
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping":   mapping,
			"save_suggestions": true,
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"entity_type":       models.EntityTenant,
		"source_term":       "alamay",
		"target_column_key": "alamat",
		"instansi_id":       instansi.ID,
		"status":            models.SuggestionApproved,
		"approved_by":       picDivisi.ID,
	})
	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"source_term":       "lokasi_pemb",
		"target_column_key": "lokasi_pembangunan",
		"status":            models.SuggestionApproved,
	})
	client.AssertDatabaseMissing("suggestion_dictionary", db.Values{"source_term": "nama_tenant"})

	cols, _ := model.Query[models.DataDictionaryColumn]().WhereEq("template_id", tpl.ID).Get(client.Context())
	detections := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID,
		[]string{"ALAMAY", "lokasi pemb"}, cols)
	for _, header := range []string{"ALAMAY", "lokasi pemb"} {
		if d := detectionFor(t, detections, header); d.Method != actions.DetectDictionary {
			t.Errorf("%s: expected Kamus hit on the next upload, got %s", header, d.Method)
		}
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping":   mapping,
			"save_suggestions": true,
		}).
		AssertRedirectBackWithoutErrors()

	count, _ := model.Query[models.SuggestionDictionary]().WhereEq("source_term", "alamay").Count(client.Context())
	if count != 1 {
		t.Fatalf("expected confirming twice to keep a single Kamus entry, got %d", count)
	}
}

func TestConfirmingMappingPromotesPendingKamusEntriesButNotDisabledOnes(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	tpl := seedTenantTemplate(t, client, &instansi.ID)
	addLocationColumns(t, client, tpl.ID)

	pending := models.SuggestionDictionary{
		EntityType: models.EntityTenant, SourceTerm: "nomor_pajak", TargetColumnKey: "npwp",
		InstansiID: &instansi.ID, Status: models.SuggestionPending,
	}
	disabled := models.SuggestionDictionary{
		EntityType: models.EntityTenant, SourceTerm: "almt", TargetColumnKey: "alamat",
		InstansiID: &instansi.ID, Status: models.SuggestionDisabled,
	}
	for _, s := range []*models.SuggestionDictionary{&pending, &disabled} {
		if err := model.Create(client.Context(), s); err != nil {
			t.Fatalf("create suggestion: %v", err)
		}
	}

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{Field: "file", Name: "t.csv", Content: []byte(
			"kode_tenant,nama_tenant,luas_m2,status_operasional,Nomor Pajak,Almt\n" +
				"TNT-1,PT Satu,100,aktif,01.234,Jl. A\n")}).
		AssertRedirectContains("/submissions/")
	batch, _ := model.Query[models.ImportBatch]().WhereEq("uploaded_by", picDivisi.ID).First(client.Context())

	mapping := map[string]string{
		"kode_tenant": "kode_tenant", "nama_tenant": "nama_tenant", "luas_m2": "luas_m2",
		"status_operasional": "status_operasional", "Nomor Pajak": "npwp", "Almt": "alamat",
	}
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping":   mapping,
			"save_suggestions": true,
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id": pending.ID, "status": models.SuggestionApproved, "approved_by": picDivisi.ID,
	})
	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id": disabled.ID, "status": models.SuggestionDisabled,
	})
	count, _ := model.Query[models.SuggestionDictionary]().WhereEq("source_term", "almt").Count(client.Context())
	if count != 1 {
		t.Fatalf("expected the disabled entry to block re-learning, got %d entries", count)
	}
}
