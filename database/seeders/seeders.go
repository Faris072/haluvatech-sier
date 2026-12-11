package seeders

import (
	"context"

	laravel "go.laravel.com"
	"go.laravel.com/db"
	"go.laravel.com/hash"
	"go.laravel.com/model"

	"app/models"
)

var All = []laravel.Seeder{
	{Name: "database", Run: database, WithoutEvents: true},
}

func database(ctx context.Context) error {
	sier, err := seedInstansi(ctx, "SIER", "PT Surabaya Industrial Estate Rungkut")
	if err != nil {
		return err
	}
	if _, err := seedInstansi(ctx, "PIER", "Pasuruan Industrial Estate Rembang"); err != nil {
		return err
	}

	tiDivisi, err := seedDivisi(ctx, sier.ID, "TI", "Teknologi Informasi")
	if err != nil {
		return err
	}
	keuDivisi, err := seedDivisi(ctx, sier.ID, "KEU", "Keuangan & Akuntansi")
	if err != nil {
		return err
	}
	if _, err := seedDivisi(ctx, sier.ID, "OPR", "Operasional Kawasan"); err != nil {
		return err
	}

	if err := seedDemoUsers(ctx, sier.ID, tiDivisi.ID, keuDivisi.ID); err != nil {
		return err
	}

	return seedDictionaryAndSuggestions(ctx)
}

func seedInstansi(ctx context.Context, code, name string) (models.Instansi, error) {
	existing, err := model.Query[models.Instansi]().WhereEq("code", code).First(ctx)
	if err == nil {
		return existing, nil
	}

	instansi := models.Instansi{
		Code:     code,
		Name:     name,
		Category: "Kawasan Industri",
		IsActive: true,
	}
	err = model.Create(ctx, &instansi)
	return instansi, err
}

func seedDivisi(ctx context.Context, instansiID int64, code, name string) (models.Divisi, error) {
	existing, err := model.Query[models.Divisi]().
		WhereEq("instansi_id", instansiID).
		WhereEq("code", code).
		First(ctx)
	if err == nil {
		return existing, nil
	}

	divisi := models.Divisi{
		InstansiID: instansiID,
		Code:       code,
		Name:       name,
		IsActive:   true,
	}
	err = model.Create(ctx, &divisi)
	return divisi, err
}

func seedDemoUsers(ctx context.Context, instansiID, tiDivisiID, keuDivisiID int64) error {
	demos := []struct {
		email            string
		name             string
		role             models.Role
		instansiID       *int64
		divisiID         *int64
		canViewSensitive bool
	}{
		{"ti@sier.id", "Superadmin TI", models.RoleTI, &instansiID, &tiDivisiID, true},
		{"admin@sier.id", "Admin Sistem", models.RoleAdmin, &instansiID, nil, true},
		{"pic.divisi@sier.id", "PIC Divisi Keuangan", models.RolePicDivisi, &instansiID, &keuDivisiID, false},
		{"pic.master@sier.id", "PIC Master Data", models.RolePicMaster, &instansiID, nil, true},
	}

	var hashed string
	for _, d := range demos {
		if _, err := model.Query[models.User]().WhereEq("email", d.email).First(ctx); err == nil {
			continue
		}
		if hashed == "" {
			var err error
			hashed, err = hash.Make(ctx, "password")
			if err != nil {
				return err
			}
		}
		user := models.User{
			Name:             d.name,
			Email:            d.email,
			Password:         hashed,
			Role:             d.role,
			InstansiID:       d.instansiID,
			DivisiID:         d.divisiID,
			CanViewSensitive: d.canViewSensitive,
			IsActive:         true,
		}
		if err := model.Create(ctx, &user); err != nil {
			return err
		}
	}
	return nil
}

type seedColumnSpec struct {
	key            string
	label          string
	dataType       models.ColumnDataType
	required       bool
	unique         bool
	sensitive      bool
	relationTarget string
	rules          map[string]any
}

func seedDictionaryAndSuggestions(ctx context.Context) error {
	templates := []struct {
		entityType models.EntityType
		name       string
		desc       string
		columns    []seedColumnSpec
	}{
		{
			entityType: models.EntityLokasi,
			name:       "Template Master Lokasi v1",
			desc:       "Standar data lokasi dan kavling kawasan industri.",
			columns: []seedColumnSpec{
				{key: "kode_lokasi", label: "Kode Lokasi", dataType: models.ColumnTypeString, required: true, unique: true},
				{key: "nama_lokasi", label: "Nama Lokasi", dataType: models.ColumnTypeString, required: true},
				{key: "luas_ha", label: "Luas (Ha)", dataType: models.ColumnTypeNumber},
				{key: "zona", label: "Zona", dataType: models.ColumnTypeEnum, rules: map[string]any{"enum_values": []string{"Industri", "Komersial", "Utilitas", "Hijau"}}},
			},
		},
		{
			entityType: models.EntityTenant,
			name:       "Template Master Tenant v1",
			desc:       "Standar data perusahaan penyewa/tenant kawasan.",
			columns: []seedColumnSpec{
				{key: "kode_tenant", label: "Kode Tenant", dataType: models.ColumnTypeString, required: true, unique: true},
				{key: "nama_tenant", label: "Nama Tenant", dataType: models.ColumnTypeString, required: true},
				{key: "npwp", label: "NPWP", dataType: models.ColumnTypeString, sensitive: true},
				{key: "status_sewa", label: "Status Sewa", dataType: models.ColumnTypeEnum, rules: map[string]any{"enum_values": []string{"Aktif", "Proses", "Berakhir"}}},
				{key: "luas_sewa_m2", label: "Luas Sewa (m2)", dataType: models.ColumnTypeNumber},
			},
		},
		{
			entityType: models.EntityAset,
			name:       "Template Master Aset v1",
			desc:       "Standar data aset tetap dan fasilitas kawasan.",
			columns: []seedColumnSpec{
				{key: "kode_aset", label: "Kode Aset", dataType: models.ColumnTypeString, required: true, unique: true},
				{key: "nama_aset", label: "Nama Aset", dataType: models.ColumnTypeString, required: true},
				{key: "kode_lokasi", label: "Kode Lokasi", dataType: models.ColumnTypeString, required: true, relationTarget: models.EntityLokasi},
				{key: "kode_tenant", label: "Kode Tenant", dataType: models.ColumnTypeString, relationTarget: models.EntityTenant},
				{key: "nilai_perolehan", label: "Nilai Perolehan", dataType: models.ColumnTypeNumber},
				{key: "tanggal_perolehan", label: "Tanggal Perolehan", dataType: models.ColumnTypeDate},
			},
		},
		{
			entityType: models.EntityUtilitas,
			name:       "Template Master Utilitas v1",
			desc:       "Standar data jaringan dan kapasitas utilitas kawasan.",
			columns: []seedColumnSpec{
				{key: "kode_utilitas", label: "Kode Utilitas", dataType: models.ColumnTypeString, required: true, unique: true},
				{key: "nama_utilitas", label: "Nama Utilitas", dataType: models.ColumnTypeString, required: true},
				{key: "kode_lokasi", label: "Kode Lokasi", dataType: models.ColumnTypeString, required: true, relationTarget: models.EntityLokasi},
				{key: "kapasitas", label: "Kapasitas", dataType: models.ColumnTypeNumber},
				{key: "satuan", label: "Satuan", dataType: models.ColumnTypeString},
			},
		},
		{
			entityType: "kavling",
			name:       "Template Master Kavling v1",
			desc:       "Standar data kavling dan alamat wilayah kawasan.",
			columns: []seedColumnSpec{
				{key: "kode_kavling", label: "Kode Kavling", dataType: models.ColumnTypeString, required: true, unique: true},
				{key: "nama_kavling", label: "Nama Kavling", dataType: models.ColumnTypeString, required: true},
				{key: "kode_lokasi", label: "Kode Lokasi", dataType: models.ColumnTypeString, relationTarget: models.EntityLokasi},
				{key: "kota", label: "Kota / Kabupaten", dataType: models.ColumnTypeString},
				{key: "luas_m2", label: "Luas (m2)", dataType: models.ColumnTypeNumber},
			},
		},
	}

	for _, t := range templates {
		if _, err := model.Query[models.DataDictionaryTemplate]().
			WhereEq("entity_type", t.entityType).
			WhereEq("version", 1).
			First(ctx); err == nil {
			continue
		}

		desc := t.desc
		tpl := models.DataDictionaryTemplate{
			EntityType:  t.entityType,
			Version:     1,
			Name:        t.name,
			Description: &desc,
			IsActive:    true,
		}
		if err := model.Create(ctx, &tpl); err != nil {
			return err
		}

		for idx, c := range t.columns {
			var relTarget *string
			if c.relationTarget != "" {
				rt := c.relationTarget
				relTarget = &rt
			}
			var rules *db.JSON[map[string]any]
			if c.rules != nil {
				r := db.NewJSON(c.rules)
				rules = &r
			}
			col := models.DataDictionaryColumn{
				TemplateID:      tpl.ID,
				ColumnKey:       c.key,
				DisplayLabel:    c.label,
				DataType:        c.dataType,
				IsRequired:      c.required,
				IsUniqueKey:     c.unique,
				IsSensitive:     c.sensitive,
				ValidationRules: rules,
				RelationTarget:  relTarget,
				SortOrder:       idx + 1,
			}
			if err := model.Create(ctx, &col); err != nil {
				return err
			}
		}
	}

	suggestions := []struct {
		entityType models.EntityType
		source     string
		target     string
	}{
		{models.EntityLokasi, "kode_kawasan", "kode_lokasi"},
		{models.EntityLokasi, "blok", "kode_lokasi"},
		{models.EntityLokasi, "kawasan", "nama_lokasi"},
		{models.EntityTenant, "id_tenant", "kode_tenant"},
		{models.EntityTenant, "perusahaan", "nama_tenant"},
		{models.EntityTenant, "nama_perusahaan", "nama_tenant"},
		{models.EntityTenant, "no_npwp", "npwp"},
		{models.EntityAset, "no_aset", "kode_aset"},
		{models.EntityAset, "nama_barang", "nama_aset"},
		{models.EntityAset, "lokasi", "kode_lokasi"},
		{models.EntityAset, "tenant", "kode_tenant"},
		{models.EntityUtilitas, "kode_layanan", "kode_utilitas"},
		{models.EntityUtilitas, "jenis_utilitas", "nama_utilitas"},
		{models.EntityUtilitas, "lokasi", "kode_lokasi"},
	}

	for _, s := range suggestions {
		if _, err := model.Query[models.SuggestionDictionary]().
			WhereEq("entity_type", s.entityType).
			WhereEq("source_term", s.source).
			First(ctx); err == nil {
			continue
		}
		entry := models.SuggestionDictionary{
			EntityType:      s.entityType,
			SourceTerm:      s.source,
			TargetColumnKey: s.target,
			Scope:           models.SuggestionScopeColumn,
			Status:          models.SuggestionApproved,
		}
		if err := model.Create(ctx, &entry); err != nil {
			return err
		}
	}

	valueSuggestions := []struct {
		entityType string
		canonical  string
		rawTerms   []string
		targetCol  string
	}{
		{"kavling", "Kabupaten Malang", []string{"kab malang", "kab. malang"}, "kota"},
		{"kavling", "Kota Surabaya", []string{"kota sby", "sby", "surabaya"}, "kota"},
	}

	for _, vs := range valueSuggestions {
		if _, err := model.Query[models.SuggestionDictionary]().
			WhereEq("entity_type", vs.entityType).
			WhereEq("scope", models.SuggestionScopeValue).
			WhereEq("source_term", vs.canonical).
			First(ctx); err == nil {
			continue
		}
		rawJSON := db.NewJSON(vs.rawTerms)
		entry := models.SuggestionDictionary{
			EntityType:      vs.entityType,
			SourceTerm:      vs.canonical,
			RawTerms:        &rawJSON,
			TargetColumnKey: vs.targetCol,
			Scope:           models.SuggestionScopeValue,
			Status:          models.SuggestionApproved,
		}
		if err := model.Create(ctx, &entry); err != nil {
			return err
		}
	}

	return nil
}
