package submissions

import (
	"bytes"
	"cmp"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/storage"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
	"app/services"
)

const periodMonthPattern = `^\d{4}-(0[1-9]|1[0-2])$`

type ImportCSVForm struct {
	PeriodMonth string      `json:"period_month"`
	InstansiID  *int64      `json:"instansi_id"`
	DivisiID    *int64      `json:"divisi_id"`
	File        *web.Upload `json:"file"`
}

func (ImportCSVForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SubmitData())
}

func (f *ImportCSVForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PeriodMonth, rule.Required, rule.Regex(periodMonthPattern)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
		rule.Field(&f.File, rule.Required),
	)
}

type ReuploadForm struct {
	File *web.Upload `json:"file"`

	batch models.ImportBatch
}

func (f *ReuploadForm) Authorize(r *web.Request) error {
	if err := auth.Authorize(r, policies.AccessBatch(f.batch)); err != nil {
		return err
	}
	return auth.Authorize(r, policies.SubmitData())
}

func (f *ReuploadForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.File, rule.Required, rule.File, rule.Extensions("xlsx", "csv"), rule.Max(10240)),
	)
}

type StoreStandardForm struct {
	PeriodMonth string           `json:"period_month"`
	InstansiID  *int64           `json:"instansi_id"`
	DivisiID    *int64           `json:"divisi_id"`
	Data        map[string]any   `json:"data"`
	Rows        []map[string]any `json:"rows"`
}

func (StoreStandardForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SubmitData())
}

func (f *StoreStandardForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PeriodMonth, rule.Required, rule.Regex(periodMonthPattern)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
	)
}

type HardfileOCRForm struct {
	PeriodMonth string      `json:"period_month"`
	InstansiID  *int64      `json:"instansi_id"`
	DivisiID    *int64      `json:"divisi_id"`
	File        *web.Upload `json:"file"`
}

func (HardfileOCRForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SubmitData())
}

func (f *HardfileOCRForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PeriodMonth, rule.Required, rule.Regex(periodMonthPattern)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
		rule.Field(&f.File, rule.Required),
	)
}

type IntegrationForm struct {
	PeriodMonth string           `json:"period_month"`
	InstansiID  *int64           `json:"instansi_id"`
	DivisiID    *int64           `json:"divisi_id"`
	SourceApp   string           `json:"source_app"`
	Rows        []map[string]any `json:"rows"`
}

func (IntegrationForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SubmitData())
}

func (f *IntegrationForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PeriodMonth, rule.Required, rule.Regex(periodMonthPattern)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
		rule.Field(&f.SourceApp, rule.Max(128)),
	)
}

type ConfirmValueRow struct {
	ID      int64          `json:"id"`
	Data    map[string]any `json:"data"`
	RawData map[string]any `json:"raw_data"`
}

type ConfirmValuesForm struct {
	Rows []ConfirmValueRow `json:"rows"`

	batch models.ImportBatch
}

func (f *ConfirmValuesForm) Authorize(r *web.Request) error {
	if err := auth.Authorize(r, policies.AccessBatch(f.batch)); err != nil {
		return err
	}
	return auth.Authorize(r, policies.SubmitData())
}

func (f *ConfirmValuesForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Rows, rule.Required),
	)
}

type UpdateMappingForm struct {
	ColumnMapping   map[string]string   `json:"column_mapping"`
	MergeTargets    map[string][]string `json:"merge_targets"`
	SaveSuggestions bool                `json:"save_suggestions"`

	batch models.ImportBatch
}

func (f *UpdateMappingForm) Authorize(r *web.Request) error {
	if err := auth.Authorize(r, policies.AccessBatch(f.batch)); err != nil {
		return err
	}
	return auth.Authorize(r, policies.SubmitData())
}

func (f *UpdateMappingForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.ColumnMapping, rule.Required),
	)
}

type UpdateRowForm struct {
	RawData map[string]any `json:"raw_data"`

	batch models.ImportBatch
}

func (f *UpdateRowForm) Authorize(r *web.Request) error {
	if err := auth.Authorize(r, policies.AccessBatch(f.batch)); err != nil {
		return err
	}
	return auth.Authorize(r, policies.SubmitData())
}

func (f *UpdateRowForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.RawData, rule.Required),
	)
}

func Index(r *web.Request) *web.Response {
	return renderIndex(r, "upload")
}

func Status(r *web.Request) *web.Response {
	return renderIndex(r, "status")
}

func renderIndex(r *web.Request, view string) *web.Response {
	ability := policies.SubmitData()
	if view == "status" {
		ability = policies.ViewSubmissionFlow()
	}
	if err := auth.Authorize(r, ability); err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	query := model.Query[models.ImportBatch]().With("instansi", "divisi", "template")

	if user != nil && !user.IsAdminOrTI() {
		if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil {
			query = query.WhereEq("divisi_id", *user.DivisiID)
		} else if user.HasRole(models.RolePicMaster) && user.InstansiID != nil {
			query = query.WhereEq("instansi_id", *user.InstansiID)
		}
	}

	batches, err := query.OrderByDesc("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	templates, err := model.Query[models.DataDictionaryTemplate]().
		With("columns").
		WhereEq("is_active", true).
		OrderByDesc("is_active").
		OrderByDesc("version").
		OrderByDesc("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}
	for i := range templates {
		sortColumns(templates[i].Columns)
	}

	return inertia.Render("Submissions/Index", inertia.Props{
		"batches":   batches,
		"templates": templates,
		"view":      view,
	})
}

func DownloadTemplate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.SubmitData()); err != nil {
		return web.Fail(err)
	}

	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	cols, err := loadTemplateColumns(r, tpl.ID)
	if err != nil {
		return web.Fail(err)
	}

	headers := make([]string, len(cols))
	for i, c := range cols {
		headers[i] = c.ColumnKey
	}

	format := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("format")))
	if format == "csv" {
		var buf bytes.Buffer
		buf.Write([]byte{0xEF, 0xBB, 0xBF})
		w := csv.NewWriter(&buf)
		if err := w.Write(headers); err != nil {
			return web.Fail(err)
		}
		w.Flush()
		if err := w.Error(); err != nil {
			return web.Fail(err)
		}
		payload := buf.Bytes()
		return web.StreamDownload(fmt.Sprintf("template-%s.csv", tpl.EntityType), func(out io.Writer) error {
			_, err := out.Write(payload)
			return err
		})
	}

	refOptions, err := loadTemplateRefOptions(r, models.CurrentUser(r), cols)
	if err != nil {
		return web.Fail(err)
	}

	payload, err := actions.WriteTemplateWithRulesXLSX(tpl.EntityType, cols, refOptions)
	if err != nil {
		return web.Fail(err)
	}
	return web.StreamDownload(fmt.Sprintf("template-%s.xlsx", tpl.EntityType), func(out io.Writer) error {
		_, err := out.Write(payload)
		return err
	})
}

func loadTemplateRefOptions(ctx context.Context, user *models.User, cols []models.DataDictionaryColumn) (map[string][]string, error) {
	var instansiID *int64
	if user != nil && user.InstansiID != nil {
		instansiID = user.InstansiID
	}
	return loadTemplateRefOptionsForInstansi(ctx, instansiID, cols)
}

func loadTemplateRefOptionsByColumnKey(ctx context.Context, instansiID *int64, cols []models.DataDictionaryColumn) (map[string][]string, error) {
	byTarget, err := loadTemplateRefOptionsForInstansi(ctx, instansiID, cols)
	if err != nil || len(byTarget) == 0 {
		return nil, err
	}
	out := make(map[string][]string)
	for _, col := range cols {
		if col.RelationTarget == nil {
			continue
		}
		rel := strings.ToLower(strings.TrimSpace(*col.RelationTarget))
		if opts := byTarget[rel]; len(opts) > 0 {
			out[col.ColumnKey] = opts
		}
	}
	return out, nil
}

func loadTemplateRefOptionsForInstansi(ctx context.Context, instansiID *int64, cols []models.DataDictionaryColumn) (map[string][]string, error) {
	needed := make(map[string]bool)
	relFieldByTarget := make(map[string]string)
	for _, col := range cols {
		if col.RelationTarget == nil {
			continue
		}
		if rel := strings.ToLower(strings.TrimSpace(*col.RelationTarget)); rel != "" {
			needed[rel] = true
			if _, exists := relFieldByTarget[rel]; !exists {
				relFieldByTarget[rel] = actions.RelationField(col)
			}
		}
	}
	if len(needed) == 0 {
		return nil, nil
	}

	out := make(map[string][]string, len(needed))
	appendUnique := func(rel, val string) {
		val = strings.TrimSpace(val)
		if val == "" || slices.Contains(out[rel], val) {
			return
		}
		out[rel] = append(out[rel], val)
	}

	pickField := func(relField string, id int64, code, name string) string {
		switch relField {
		case "id":
			return strconv.FormatInt(id, 10)
		case "code":
			return code
		case "name":
			return name
		default:
			if strings.TrimSpace(code) != "" {
				return code
			}
			return name
		}
	}

	var allowedByTarget map[string][]actions.RelationFieldOption
	loadDynamic := func(relTarget, relField string) (bool, error) {
		if relField == "" || relField == "id" || relField == "code" || relField == "name" {
			return false, nil
		}
		if allowedByTarget == nil {
			allowedByTarget = actions.LoadReferenceTableColumns(ctx)
		}
		allowed := false
		for _, opt := range allowedByTarget[relTarget] {
			if opt.Value == relField {
				allowed = true
				break
			}
		}
		if !allowed {
			return true, nil
		}
		vals, err := loadDynamicRefColumnOptions(ctx, relTarget, relField, instansiID)
		if err != nil {
			return true, err
		}
		for _, v := range vals {
			appendUnique(relTarget, v)
		}
		return true, nil
	}

	if needed["divisi"] {
		relField := relFieldByTarget["divisi"]
		handled, err := loadDynamic("divisi", relField)
		if err != nil {
			return nil, err
		}
		if !handled {
			q := model.Query[models.Divisi]().WhereEq("is_active", true).OrderBy("code")
			if instansiID != nil {
				q = q.WhereEq("instansi_id", *instansiID)
			}
			rows, err := q.Get(ctx)
			if err != nil {
				return nil, err
			}
			for _, d := range rows {
				appendUnique("divisi", pickField(relField, d.ID, d.Code, d.Name))
			}
		}
	}

	if needed["tenant"] {
		relField := relFieldByTarget["tenant"]
		handled, err := loadDynamic("tenant", relField)
		if err != nil {
			return nil, err
		}
		if !handled {
			rows, err := model.Query[models.Tenant]().WhereEq("is_active", true).OrderBy("name").Get(ctx)
			if err != nil {
				return nil, err
			}
			for _, t := range rows {
				if instansiID != nil && t.InstansiID != nil && *t.InstansiID != *instansiID {
					continue
				}
				code := ""
				if t.Code != nil {
					code = *t.Code
				}
				appendUnique("tenant", pickField(relField, t.ID, code, t.Name))
			}
		}
	}

	if needed["kavling"] {
		relField := relFieldByTarget["kavling"]
		handled, err := loadDynamic("kavling", relField)
		if err != nil {
			return nil, err
		}
		if !handled {
			rows, err := model.Query[models.Kavling]().WhereEq("is_active", true).OrderBy("code").Get(ctx)
			if err != nil {
				return nil, err
			}
			for _, k := range rows {
				if instansiID != nil && k.InstansiID != nil && *k.InstansiID != *instansiID {
					continue
				}
				name := ""
				if k.Name != nil {
					name = *k.Name
				}
				appendUnique("kavling", pickField(relField, k.ID, k.Code, name))
			}
		}
	}

	return out, nil
}

func loadDynamicRefColumnOptions(ctx context.Context, relTarget, colName string, instansiID *int64) ([]string, error) {
	table, ok := actions.ReferenceTableName(relTarget)
	if !ok {
		return nil, nil
	}
	query := fmt.Sprintf("SELECT DISTINCT COALESCE(CAST(%s AS TEXT), '') FROM %s WHERE is_active = ?", colName, table)
	args := []any{true}
	if instansiID != nil {
		if relTarget == "divisi" {
			query += " AND instansi_id = ?"
		} else {
			query += " AND (instansi_id IS NULL OR instansi_id = ?)"
		}
		args = append(args, *instansiID)
	}
	query += fmt.Sprintf(" ORDER BY COALESCE(CAST(%s AS TEXT), '')", colName)
	return db.Select[string](ctx, query, args...)
}

func ImportCSV(r *web.Request) *web.Response {
	form, err := r.Validate[ImportCSVForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	instansiID, divisiID, err := resolveActorScope(r, user, form.InstansiID, form.DivisiID)
	if err != nil {
		return web.Invalid("divisi_id", err.Error())
	}

	file, err := form.File.Open()
	if err != nil {
		return web.Invalid("file", "Gagal membaca berkas yang diunggah.")
	}
	defer file.Close()

	content, readErr := io.ReadAll(file)
	if readErr != nil {
		return web.Invalid("file", "Gagal membaca isi berkas yang diunggah.")
	}

	headers, parsedRows, sourceType, err := actions.ParseTabularFile(form.File.Name, bytes.NewReader(content))
	if err != nil {
		return web.Invalid("file", err.Error())
	}
	if len(parsedRows) == 0 {
		return web.Invalid("file", "Berkas tidak memiliki baris data.")
	}

	tmpl, cols, err := resolveActiveTemplateForSubmission(r, instansiID, headers)
	if err != nil {
		return web.Invalid("file", "Templat format aktif belum tersedia. Hubungi admin untuk mengaktifkan templat.")
	}

	suggestedMapping := actions.SuggestColumnMappingSafe(r, tmpl.EntityType, &instansiID, headers, cols, parsedRows)
	headersJSON := db.NewJSON(headers)
	mappingJSON := db.NewJSON(suggestedMapping)

	fileName := form.File.Name
	filePath, fileMime := persistSubmissionFile(r, form.PeriodMonth, fileName, form.File.ContentType(), content)
	batch := models.ImportBatch{
		InstansiID:    instansiID,
		DivisiID:      divisiID,
		UploadedBy:    user.ID,
		EntityType:    tmpl.EntityType,
		TemplateID:    tmpl.ID,
		PeriodMonth:   form.PeriodMonth,
		FileName:      &fileName,
		FilePath:      filePath,
		FileMime:      fileMime,
		SourceType:    sourceType,
		SourceHeaders: &headersJSON,
		ColumnMapping: &mappingJSON,
		Status:        models.BatchDraft,
	}
	if err := storeTabularBatch(r, &batch, headers, parsedRows, cols, nil); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", fmt.Sprintf("File %s berhasil diunggah dan divalidasi.", strings.ToUpper(sourceType)))

	return web.Redirect(fmt.Sprintf("/submissions/%d", batch.ID))
}

func createBatchSubmissionRows(ctx context.Context, batchID int64, parsedRows []map[string]string) error {
	for i, rowMap := range parsedRows {
		rawMap := make(map[string]any, len(rowMap))
		for k, v := range rowMap {
			rawMap[k] = v
		}
		orig := db.NewJSON(maps.Clone(rawMap))
		row := models.SubmissionRow{
			BatchID:              batchID,
			RowNumber:            i + 1,
			OriginalRawData:      &orig,
			RawData:              db.NewJSON(rawMap),
			OperationType:        "new",
			ValidationStatus:     models.RowValid,
			ReconciliationStatus: models.ReconcilePending,
		}
		if err := model.Create(ctx, &row); err != nil {
			return err
		}
	}
	return nil
}

func Reupload(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}

	form := ReuploadForm{batch: batch}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	if batch.Status != models.BatchDraft && batch.Status != models.BatchRejected {
		return web.Invalid("file", "Hanya pengajuan berstatus draf atau ditolak yang dapat diunggah ulang.")
	}

	file, err := form.File.Open()
	if err != nil {
		return web.Invalid("file", "Gagal membaca berkas yang diunggah.")
	}
	defer file.Close()

	headers, parsedRows, sourceType, err := actions.ParseTabularFile(form.File.Name, file)
	if err != nil {
		return web.Invalid("file", err.Error())
	}
	if len(parsedRows) == 0 {
		return web.Invalid("file", "Berkas tidak memiliki baris data.")
	}

	tmpl, cols, err := resolveActiveTemplateForSubmission(r, batch.InstansiID, headers)
	if err != nil {
		return web.Invalid("file", "Templat format aktif belum tersedia. Hubungi admin untuk mengaktifkan templat.")
	}

	suggestedMapping := actions.SuggestColumnMappingSafe(r, tmpl.EntityType, &batch.InstansiID, headers, cols, parsedRows)
	headersJSON := db.NewJSON(headers)
	mappingJSON := db.NewJSON(suggestedMapping)
	fileName := form.File.Name

	err = db.Transaction(r, func(ctx context.Context) error {
		if _, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).Delete(ctx); err != nil {
			return err
		}

		if err := model.Update(ctx, &batch, db.Values{
			"entity_type":    tmpl.EntityType,
			"template_id":    tmpl.ID,
			"file_name":      &fileName,
			"source_type":    sourceType,
			"source_headers": &headersJSON,
			"column_mapping": &mappingJSON,
			"status":         models.BatchDraft,
			"wizard_step":    2,
			"submitted_at":   nil,
		}); err != nil {
			return err
		}

		if err := createBatchSubmissionRows(ctx, batch.ID, parsedRows); err != nil {
			return err
		}

		return actions.ValidateBatchRows(ctx, &batch, cols)
	})
	if err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", "Berkas berhasil diunggah ulang.")

	return web.Redirect(fmt.Sprintf("/submissions/%d", batch.ID))
}

func StoreForm(r *web.Request) *web.Response {
	form, err := r.Validate[StoreStandardForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	instansiID, divisiID, err := resolveActorScope(r, user, form.InstansiID, form.DivisiID)
	if err != nil {
		return web.Invalid("divisi_id", err.Error())
	}

	rowInputs := form.Rows
	if len(rowInputs) == 0 && len(form.Data) > 0 {
		rowInputs = []map[string]any{form.Data}
	}
	rowInputs = filterNonEmptyRows(rowInputs)
	if len(rowInputs) == 0 {
		return web.Invalid("rows", "Minimal satu baris data harus diisi.")
	}

	headers := collectRowHeaders(rowInputs)
	tmpl, cols, err := resolveActiveTemplateForSubmission(r, instansiID, headers)
	if err != nil {
		return web.Invalid("rows", "Templat format aktif belum tersedia. Hubungi admin untuk mengaktifkan templat.")
	}

	colMapping := make(map[string]string, len(cols))
	for _, col := range cols {
		colMapping[col.ColumnKey] = col.ColumnKey
	}
	mappingJSON := db.NewJSON(colMapping)

	batch := models.ImportBatch{
		InstansiID:    instansiID,
		DivisiID:      divisiID,
		UploadedBy:    user.ID,
		EntityType:    tmpl.EntityType,
		TemplateID:    tmpl.ID,
		PeriodMonth:   form.PeriodMonth,
		SourceType:    "form",
		ColumnMapping: &mappingJSON,
		Status:        models.BatchDraft,
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		if err := model.Create(ctx, &batch); err != nil {
			return err
		}

		if err := lockTemplatePermanently(ctx, batch.TemplateID); err != nil {
			return err
		}

		for idx, rawRow := range rowInputs {
			orig := db.NewJSON(maps.Clone(rawRow))
			row := models.SubmissionRow{
				BatchID:              batch.ID,
				RowNumber:            idx + 1,
				OriginalRawData:      &orig,
				RawData:              db.NewJSON(maps.Clone(rawRow)),
				OperationType:        "new",
				ValidationStatus:     models.RowValid,
				ReconciliationStatus: models.ReconcilePending,
			}
			if err := model.Create(ctx, &row); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return web.Fail(err)
	}

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", "Draf form standar berhasil disimpan.")

	return web.Redirect(fmt.Sprintf("/submissions/%d", batch.ID))
}

func StoreHardfileOCR(r *web.Request) *web.Response {
	form, err := r.Validate[HardfileOCRForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	instansiID, divisiID, err := resolveActorScope(r, user, form.InstansiID, form.DivisiID)
	if err != nil {
		return web.Invalid("divisi_id", err.Error())
	}

	f, err := form.File.Open()
	if err != nil {
		return web.Invalid("file", "Gagal membaca foto dokumen.")
	}
	content, readErr := io.ReadAll(f)
	_ = f.Close()
	if readErr != nil {
		return web.Invalid("file", "Gagal membaca isi foto dokumen.")
	}

	table, err := services.From(r).TableOCR.ExtractTable(r, form.File.Name, content)
	switch {
	case errors.Is(err, services.ErrUnsupportedPhoto):
		return web.Invalid("file", "Format foto tidak didukung. Unggah foto atau hasil scan dalam format JPG atau PNG.")
	case errors.Is(err, services.ErrOCRUnavailable):
		return web.Invalid("file", "Mesin pembaca foto (OCR) belum terpasang di server. Hubungi tim TI.")
	case err != nil:
		return web.Fail(err)
	}
	if len(table.Headers) == 0 || len(table.Rows) == 0 {
		return web.Invalid("file", "Tabel tidak terbaca dari foto. Pastikan foto tegak, terang, fokus, dan seluruh tabel beserta baris judul kolomnya terlihat.")
	}

	headers, rows := tableToRecords(table)
	tmpl, cols, err := resolveActiveTemplateForSubmission(r, instansiID, headers)
	if err != nil {
		return web.Invalid("file", "Templat format aktif belum tersedia. Hubungi admin untuk mengaktifkan templat.")
	}

	fileName := form.File.Name
	hardfilePath, hardfileMime := persistSubmissionFile(r, form.PeriodMonth, fileName, form.File.ContentType(), content)
	batch := models.ImportBatch{
		InstansiID:  instansiID,
		DivisiID:    divisiID,
		UploadedBy:  user.ID,
		EntityType:  tmpl.EntityType,
		TemplateID:  tmpl.ID,
		PeriodMonth: form.PeriodMonth,
		FileName:    &fileName,
		FilePath:    hardfilePath,
		FileMime:    hardfileMime,
		SourceType:  models.SourceHardfile,
		Status:      models.BatchDraft,
		WizardStep:  2,
	}
	if err := storeTabularBatch(r, &batch, headers, rows, cols, &table.Text); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", fmt.Sprintf(
		"Foto dokumen terbaca: %d baris, %d kolom (keyakinan OCR %.0f%%). Periksa kolom dan nilainya sebelum diajukan.",
		len(rows), len(headers), table.Confidence*100,
	))
	return web.Redirect(fmt.Sprintf("/submissions/%d", batch.ID))
}

// tableToRecords keys each OCR row by its header, giving blank or repeated
// headers a unique name so no column is lost.
func tableToRecords(table services.OCRTable) ([]string, []map[string]string) {
	headers := make([]string, len(table.Headers))
	seen := make(map[string]int, len(headers))
	for i, h := range table.Headers {
		name := strings.TrimSpace(h)
		if name == "" {
			name = fmt.Sprintf("Kolom %d", i+1)
		}
		seen[name]++
		if seen[name] > 1 {
			name = fmt.Sprintf("%s (%d)", name, seen[name])
		}
		headers[i] = name
	}

	rows := make([]map[string]string, 0, len(table.Rows))
	for _, cells := range table.Rows {
		row := make(map[string]string, len(headers))
		for i, h := range headers {
			if i < len(cells) {
				row[h] = cells[i]
			}
		}
		rows = append(rows, row)
	}
	return headers, rows
}

// storeTabularBatch saves a draft batch with its rows, pre-maps the headers
// that need no user decision, and validates the rows against the template.
func storeTabularBatch(
	ctx context.Context,
	batch *models.ImportBatch,
	headers []string,
	rows []map[string]string,
	cols []models.DataDictionaryColumn,
	ocrText *string,
) error {
	instansiID := batch.InstansiID
	if batch.SourceHeaders == nil {
		headersJSON := db.NewJSON(headers)
		batch.SourceHeaders = &headersJSON
	}
	if batch.ColumnMapping == nil {
		mappingJSON := db.NewJSON(actions.SuggestColumnMappingUnique(ctx, batch.EntityType, &instansiID, headers, cols))
		batch.ColumnMapping = &mappingJSON
	}

	err := db.Transaction(ctx, func(ctx context.Context) error {
		if err := model.Create(ctx, batch); err != nil {
			return err
		}
		if err := lockTemplatePermanently(ctx, batch.TemplateID); err != nil {
			return err
		}
		for i, rowMap := range rows {
			raw := make(map[string]any, len(rowMap))
			for k, v := range rowMap {
				raw[k] = v
			}
			orig := db.NewJSON(maps.Clone(raw))
			row := models.SubmissionRow{
				BatchID:              batch.ID,
				RowNumber:            i + 1,
				OriginalRawData:      &orig,
				RawData:              db.NewJSON(raw),
				OperationType:        "new",
				ValidationStatus:     models.RowValid,
				ReconciliationStatus: models.ReconcilePending,
				OCRExtractedText:     ocrText,
			}
			if err := model.Create(ctx, &row); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}

	return actions.ValidateBatchRows(ctx, batch, cols)
}

func StoreIntegration(r *web.Request) *web.Response {
	form, err := r.Validate[IntegrationForm]()
	if err != nil {
		return web.Fail(err)
	}
	if len(form.Rows) == 0 {
		return web.Invalid("rows", "Minimal satu baris data integrasi harus diisi.")
	}

	user := models.CurrentUser(r)
	instansiID, divisiID, err := resolveActorScope(r, user, form.InstansiID, form.DivisiID)
	if err != nil {
		return web.Invalid("divisi_id", err.Error())
	}

	headers := collectRowHeaders(form.Rows)
	tmpl, cols, err := resolveActiveTemplateForSubmission(r, instansiID, headers)
	if err != nil {
		return web.Invalid("rows", "Templat format aktif belum tersedia. Hubungi admin untuk mengaktifkan templat.")
	}

	headersJSON := db.NewJSON(headers)

	suggested := actions.SuggestColumnMappingUnique(r, tmpl.EntityType, &instansiID, headers, cols)
	mappingJSON := db.NewJSON(suggested)

	var fileName *string
	if trimmedApp := strings.TrimSpace(form.SourceApp); trimmedApp != "" {
		fileName = &trimmedApp
	}

	batch := models.ImportBatch{
		InstansiID:    instansiID,
		DivisiID:      divisiID,
		UploadedBy:    user.ID,
		EntityType:    tmpl.EntityType,
		TemplateID:    tmpl.ID,
		PeriodMonth:   form.PeriodMonth,
		FileName:      fileName,
		SourceType:    models.SourceIntegration,
		SourceHeaders: &headersJSON,
		ColumnMapping: &mappingJSON,
		Status:        models.BatchDraft,
		WizardStep:    2,
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		if err := model.Create(ctx, &batch); err != nil {
			return err
		}
		if err := lockTemplatePermanently(ctx, batch.TemplateID); err != nil {
			return err
		}
		for idx, rawRow := range form.Rows {
			orig := db.NewJSON(maps.Clone(rawRow))
			row := models.SubmissionRow{
				BatchID:              batch.ID,
				RowNumber:            idx + 1,
				OriginalRawData:      &orig,
				RawData:              db.NewJSON(maps.Clone(rawRow)),
				OperationType:        "new",
				ValidationStatus:     models.RowValid,
				ReconciliationStatus: models.ReconcilePending,
			}
			if err := model.Create(ctx, &row); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return web.Fail(err)
	}

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", "Data integrasi berhasil dimuat sebagai draf.")
	return web.Redirect(fmt.Sprintf("/submissions/%d", batch.ID))
}

func Show(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	_ = model.Load(r, &batch, "instansi", "divisi", "template")

	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		OrderBy("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	mappingWarnings, templateMismatch := computeMappingWarnings(batch, cols)

	var detections []actions.ColumnDetection
	var mappingConflicts []actions.MappingHeaderConflict
	if batch.Status == models.BatchDraft && batch.SourceHeaders != nil {
		instansiID := batch.InstansiID
		detections = actions.DetectColumns(r, batch.EntityType, &instansiID, batch.SourceHeaders.V, cols)
		canViewSens := user != nil && user.CanViewSensitive
		mappingConflicts = actions.DetectMappingHeaderConflicts(detections, cols, rows, canViewSens)
	}

	var curMapping map[string]string
	if batch.ColumnMapping != nil {
		curMapping = batch.ColumnMapping.V
	}
	for i := range rows {
		actions.MaskSubmissionRowWithColumns(&rows[i], user, cols, curMapping)
	}

	cancelWin := SubmissionCancelWindow()
	var cancelDeadline *time.Time
	canCancel := false
	cancelDisabledReason := ""
	if batch.SubmittedAt != nil {
		dl := batch.SubmittedAt.Add(cancelWin)
		cancelDeadline = &dl
		now := date.Now(r)
		switch {
		case batch.Status == models.BatchPublished || batch.Status == models.BatchPartiallyPublished || batch.PublishedRows > 0:
			cancelDisabledReason = "Pengajuan yang sudah terbit sebagian atau seluruhnya tidak dapat dibatalkan."
		case batch.Status != models.BatchSubmitted:
			cancelDisabledReason = "Hanya pengajuan berstatus Menunggu Pemeriksaan yang dapat dibatalkan."
		case batch.ReviewStartedAt != nil:
			cancelDisabledReason = "Pemeriksaan sudah dimulai oleh PIC Master sehingga pembatalan terkunci."
		case now.After(dl):
			cancelDisabledReason = fmt.Sprintf("Batas waktu pembatalan (%d menit setelah pengiriman) telah berakhir.", int(cancelWin.Minutes()))
		default:
			hasDecision := false
			for _, row := range rows {
				if row.PublishedAt != nil ||
					row.ReconciliationStatus == models.ReconcilePublished ||
					row.ReconciliationStatus == models.ReconcileApproved ||
					row.ReconciliationStatus == models.ReconcileRejected ||
					row.ReconciliationStatus == models.ReconcileNeedsEvidence ||
					(row.ReviewerNote != nil && strings.TrimSpace(*row.ReviewerNote) != "") {
					hasDecision = true
					break
				}
			}
			if hasDecision {
				cancelDisabledReason = "Sudah terdapat keputusan pemeriksaan atau permintaan bukti pada baris pengajuan."
			} else {
				canCancel = true
			}
		}
	}

	instansiID := batch.InstansiID
	refOptions, err := loadTemplateRefOptionsByColumnKey(r, &instansiID, cols)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Submissions/Show", inertia.Props{
		"batch":                batch,
		"columns":              cols,
		"rows":                 rows,
		"columnDetections":     detections,
		"mappingConflicts":     mappingConflicts,
		"mapping_warnings":     mappingWarnings,
		"template_mismatch":    templateMismatch,
		"refOptions":           refOptions,
		"cancelWindowMinutes":  int(cancelWin.Minutes()),
		"cancelDeadline":       cancelDeadline,
		"canCancel":            canCancel,
		"cancelDisabledReason": cancelDisabledReason,
	})
}

func UpdateMapping(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateMappingForm{batch: batch}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	if batch.Status != models.BatchDraft {
		return web.Invalid("column_mapping", "Hanya batch berstatus draf yang dapat diubah pemetaannya.")
	}

	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}
	if len(cols) == 0 {
		return web.Invalid("column_mapping", "Templat tidak memiliki definisi kolom.")
	}

	cleaned := make(map[string]string, len(form.ColumnMapping))
	targetToSources := make(map[string][]string)
	for src, target := range form.ColumnMapping {
		t := strings.TrimSpace(target)
		if t == "" || t == "__ignore__" {
			continue
		}
		cleaned[src] = t
		targetToSources[t] = append(targetToSources[t], src)
	}
	if len(cleaned) == 0 {
		return web.Invalid("column_mapping", "Minimal satu kolom sumber harus dipetakan ke kolom templat.")
	}

	colLabelByKey := make(map[string]string, len(cols))
	for _, col := range cols {
		colLabelByKey[col.ColumnKey] = col.DisplayLabel
	}
	for target, srcs := range targetToSources {
		if len(srcs) > 1 {
			slices.Sort(srcs)
			label := colLabelByKey[target]
			if label == "" {
				label = target
			}
			return web.Invalid(
				"column_mapping",
				fmt.Sprintf("Dua kolom (%s) mengarah ke %s. Pilih salah satu kolom yang akan digunakan.", strings.Join(srcs, ", "), label),
			)
		}
	}

	// Also enforce resolution when multiple headers in the file auto-match the same column with differing values.
	if batch.SourceHeaders != nil && len(batch.SourceHeaders.V) > 0 {
		rows, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).OrderBy("row_number").Get(r)
		if err == nil {
			instansiID := batch.InstansiID
			detections := actions.DetectColumns(r, batch.EntityType, &instansiID, batch.SourceHeaders.V, cols)
			conflicts := actions.DetectMappingHeaderConflicts(detections, cols, rows, true)
			for _, c := range conflicts {
				if c.ConflictKind != "differs" {
					continue
				}
				chosenCount := 0
				for _, h := range c.Headers {
					if cleaned[h] == c.ColumnKey {
						chosenCount++
					}
				}
				if chosenCount == 0 {
					return web.Invalid("column_mapping", c.Description)
				}
			}
		}
	}

	// Handle explicit merge_targets for partial_empty complementary columns.
	if len(form.MergeTargets) > 0 {
		actor := models.CurrentUser(r)
		for targetKey, mergeHdrs := range form.MergeTargets {
			if len(mergeHdrs) < 2 {
				continue
			}
			primaryHdr := ""
			for _, h := range mergeHdrs {
				if cleaned[h] == targetKey {
					primaryHdr = h
					break
				}
			}
			if primaryHdr == "" {
				primaryHdr = mergeHdrs[0]
				cleaned[primaryHdr] = targetKey
				for _, h := range mergeHdrs[1:] {
					delete(cleaned, h)
				}
			}
			lbl := colLabelByKey[targetKey]
			if lbl == "" {
				lbl = targetKey
			}
			if err := actions.MergeConflictingHeadersIntoBatch(r, actor, &batch, targetKey, lbl, primaryHdr, mergeHdrs); err != nil {
				return web.Invalid("column_mapping", err.Error())
			}
		}
	}

	mappingJSON := db.NewJSON(cleaned)
	if err := model.Update(r, &batch, db.Values{
		"column_mapping": &mappingJSON,
	}); err != nil {
		return web.Fail(err)
	}

	proposed := 0
	if form.SaveSuggestions {
		if proposed, err = proposeKamusEntries(r, batch, cleaned, cols); err != nil {
			return web.Fail(err)
		}
	}

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	if err := actions.SuggestRowValues(r, &batch); err != nil {
		return web.Fail(err)
	}

	if err := model.Update(r, &batch, db.Values{"wizard_step": 3}); err != nil {
		return web.Fail(err)
	}

	toast := "Pemetaan kolom berhasil disimpan. Lanjut ke tahap konfirmasi nilai."
	if proposed > 0 {
		toast += fmt.Sprintf(" %d usulan Kamus menunggu persetujuan admin.", proposed)
	}
	inertia.Flash(r, "toast", toast)

	return web.Back()
}

func ConfirmValues(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}

	form := ConfirmValuesForm{batch: batch}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}
	if batch.Status != models.BatchDraft {
		return web.Invalid("status", "Hanya batch berstatus draf yang dapat dikonfirmasi.")
	}

	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}

	type learnedRowPair struct {
		before map[string]any
		after  map[string]any
	}
	var learnedPairs []learnedRowPair

	actor := models.CurrentUser(r)
	colLabelByKey := make(map[string]string, len(cols))
	colSensByKey := make(map[string]bool, len(cols))
	for _, c := range cols {
		colLabelByKey[c.ColumnKey] = c.DisplayLabel
		colSensByKey[c.ColumnKey] = c.IsSensitive
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		for _, item := range form.Rows {
			row, findErr := model.Query[models.SubmissionRow]().
				WhereEq("id", item.ID).
				WhereEq("batch_id", batch.ID).
				First(ctx)
			if findErr != nil {
				continue
			}

			beforeRaw := maps.Clone(row.RawData.V)
			raw := maps.Clone(row.RawData.V)
			if raw == nil {
				raw = make(map[string]any)
			}
			payload := item.Data
			if len(payload) == 0 && len(item.RawData) > 0 {
				payload = item.RawData
			}
			var fieldChanges []map[string]any
			for k, v := range payload {
				oldVal := raw[k]
				if fmt.Sprint(oldVal) != fmt.Sprint(v) {
					lbl := colLabelByKey[k]
					if lbl == "" {
						lbl = k
					}
					fieldChanges = append(fieldChanges, map[string]any{
						"column_key":   k,
						"label":        lbl,
						"old_value":    oldVal,
						"new_value":    v,
						"is_sensitive": colSensByKey[k],
					})
				}
				raw[k] = v
			}
			rawJSON := db.NewJSON(raw)
			if err := model.Update(ctx, &row, db.Values{
				"raw_data":        rawJSON,
				"value_confirmed": true,
			}); err != nil {
				return err
			}
			learnedPairs = append(learnedPairs, learnedRowPair{before: beforeRaw, after: raw})
			if len(fieldChanges) > 0 {
				note := "Penyesuaian nilai oleh PIC Divisi pada tahap draf"
				if err := actions.RecordAudit(ctx, actor, "submission_row.division_updated", "submission_row", &row.ID, nil, map[string]any{
					"field_changes": fieldChanges,
					"stage":         "Penyesuaian PIC Divisi (Draf)",
				}, &note); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return web.Fail(err)
	}

	for _, pair := range learnedPairs {
		_ = actions.LearnValueSuggestions(r, actor, batch, pair.before, pair.after, cols)
	}

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	nextStep := 3
	toastMsg := "Nilai baris disimpan, tetapi masih ada baris yang perlu diperbaiki sebelum diajukan."
	if batch.FlaggedRows == 0 {
		nextStep = 4
		toastMsg = "Nilai baris berhasil dikonfirmasi. Siap untuk diajukan."
	}
	if err := model.Update(r, &batch, db.Values{"wizard_step": nextStep}); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", toastMsg)
	return web.Back()
}

func AISuggest(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.SubmitData()); err != nil {
		return web.Fail(err)
	}
	if batch.Status != models.BatchDraft {
		return web.Invalid("status", "Hanya batch berstatus draf yang dapat menggunakan saran mapping AI.")
	}

	existingMapping := make(map[string]string)
	if batch.ColumnMapping != nil {
		maps.Copy(existingMapping, batch.ColumnMapping.V)
	}

	var unmapped []string
	if batch.SourceHeaders != nil {
		for _, h := range batch.SourceHeaders.V {
			if strings.TrimSpace(h) == "" {
				continue
			}
			if strings.TrimSpace(existingMapping[h]) == "" {
				unmapped = append(unmapped, h)
			}
		}
	}

	if len(unmapped) == 0 {
		inertia.Flash(r, "toast", "Semua kolom sumber sudah terpetakan.")
		return web.Back()
	}

	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}

	usedTargets := make(map[string]bool, len(existingMapping))
	for _, target := range existingMapping {
		t := strings.TrimSpace(target)
		if t != "" && t != "__ignore__" {
			usedTargets[t] = true
		}
	}
	availableCols := make([]models.DataDictionaryColumn, 0, len(cols))
	for _, col := range cols {
		if !usedTargets[col.ColumnKey] {
			availableCols = append(availableCols, col)
		}
	}

	suggestions, err := services.From(r).AI.SuggestMappings(r, batch.EntityType, unmapped, availableCols)
	if err != nil {
		return web.Fail(err)
	}
	if len(suggestions) == 0 {
		inertia.Flash(r, "toast", "AI tidak menemukan saran mapping tambahan untuk kolom yang belum terpetakan.")
		return web.Back()
	}

	var totalConf float64
	reasonParts := make([]string, 0, len(suggestions))

	for _, s := range suggestions {
		existingMapping[s.SourceHeader] = s.TargetColumnKey
		totalConf += s.Confidence
		reasonParts = append(reasonParts, fmt.Sprintf("%s -> %s (%.0f%%: %s)", s.SourceHeader, s.TargetColumnKey, s.Confidence*100, s.Reason))

		term := actions.NormalizeTerm(s.SourceHeader)
		if term == "" {
			continue
		}
		count, countErr := model.Query[models.SuggestionDictionary]().
			WhereEq("entity_type", batch.EntityType).
			WhereEq("source_term", term).
			WhereEq("target_column_key", s.TargetColumnKey).
			Count(r)
		if countErr == nil && count == 0 {
			instansiID := batch.InstansiID
			_ = model.Create(r, &models.SuggestionDictionary{
				EntityType:      batch.EntityType,
				SourceTerm:      term,
				TargetColumnKey: s.TargetColumnKey,
				InstansiID:      &instansiID,
				Status:          models.SuggestionPending,
			})
		}
	}

	mappingJSON := db.NewJSON(existingMapping)
	if err := model.Update(r, &batch, db.Values{
		"column_mapping": &mappingJSON,
	}); err != nil {
		return web.Fail(err)
	}

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	avgConf := math.Round((totalConf/float64(len(suggestions)))*100) / 100
	summaryReason := strings.Join(reasonParts, "; ")
	if _, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		Update(r, db.Values{
			"ai_confidence": avgConf,
			"ai_reason":     summaryReason,
		}); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", fmt.Sprintf("AI menyarankan %d mapping kolom dan memvalidasi ulang baris.", len(suggestions)))

	return web.Back()
}

func UpdateRow(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}

	row, err := model.FromRoute[models.SubmissionRow](r, "row")
	if err != nil {
		return web.Fail(err)
	}
	if row.BatchID != batch.ID {
		return web.Abort(http.StatusNotFound)
	}

	form := UpdateRowForm{batch: batch}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	if batch.Status != models.BatchDraft {
		return web.Invalid("raw_data", "Hanya batch berstatus draf yang barisnya dapat diubah.")
	}

	beforeRaw := maps.Clone(row.RawData.V)

	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}

	var fieldChanges []map[string]any
	colLabelByKey := make(map[string]string, len(cols))
	colSensByKey := make(map[string]bool, len(cols))
	for _, c := range cols {
		colLabelByKey[c.ColumnKey] = c.DisplayLabel
		colSensByKey[c.ColumnKey] = c.IsSensitive
	}
	for k, newV := range form.RawData {
		oldV := row.RawData.V[k]
		if fmt.Sprint(oldV) != fmt.Sprint(newV) {
			lbl := colLabelByKey[k]
			if lbl == "" {
				lbl = k
			}
			fieldChanges = append(fieldChanges, map[string]any{
				"column_key":   k,
				"label":        lbl,
				"old_value":    oldV,
				"new_value":    newV,
				"is_sensitive": colSensByKey[k],
			})
		}
	}
	if err := model.Update(r, &row, db.Values{
		"raw_data": db.NewJSON(maps.Clone(form.RawData)),
	}); err != nil {
		return web.Fail(err)
	}
	if len(fieldChanges) > 0 {
		note := "Penyesuaian baris oleh PIC Divisi pada tahap draf"
		_ = actions.RecordAudit(r, models.CurrentUser(r), "submission_row.division_updated", "submission_row", &row.ID, nil, map[string]any{
			"field_changes": fieldChanges,
			"stage":         "Penyesuaian PIC Divisi (Draf)",
		}, &note)
	}

	_ = actions.LearnValueSuggestions(r, models.CurrentUser(r), batch, beforeRaw, form.RawData, cols)

	if err := actions.ValidateBatchRows(r, &batch, cols); err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", "Baris data berhasil diperbarui dan divalidasi ulang.")

	return web.Back()
}

func Submit(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.SubmitData()); err != nil {
		return web.Fail(err)
	}

	if batch.Status != models.BatchDraft {
		return web.Invalid("status", "Batch ini sudah dikirim sebelumnya.")
	}
	if batch.TotalRows == 0 {
		return web.Invalid("status", "Batch tidak memiliki baris data untuk dikirim.")
	}
	if batch.FlaggedRows > 0 {
		return web.Invalid("status", "Perbaiki semua baris yang ditandai sebelum mengirim ke rekonsiliasi.")
	}
	cols, err := loadTemplateColumns(r, batch.TemplateID)
	if err != nil {
		return web.Fail(err)
	}
	if len(cols) == 0 {
		return web.Invalid("status", "Templat tidak memiliki definisi kolom.")
	}
	if batch.ColumnMapping == nil || len(batch.ColumnMapping.V) == 0 {
		return web.Invalid("status", "Minimal satu kolom harus dipetakan sebelum pengajuan dikirim.")
	}

	now := date.Now(r)
	if err := model.Update(r, &batch, db.Values{
		"status":       models.BatchSubmitted,
		"submitted_at": &now,
	}); err != nil {
		return web.Fail(err)
	}

	if err := actions.ReconcileBatch(r, &batch); err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	if cols, colErr := loadTemplateColumns(r, batch.TemplateID); colErr == nil && len(cols) > 0 {
		if rows, rowErr := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).Get(r); rowErr == nil {
			for _, row := range rows {
				afterData := make(map[string]any)
				if row.NormalizedData != nil {
					maps.Copy(afterData, row.NormalizedData.V)
				}
				if row.SensitiveData != nil {
					maps.Copy(afterData, row.SensitiveData.V)
				}
				if len(afterData) > 0 {
					_ = actions.LearnValueSuggestions(r, actor, batch, row.RawData.V, afterData, cols)
				}
			}
		}
	}
	_ = actions.RecordAudit(r, actor, "import_batch.submitted", "import_batch", &batch.ID, nil, map[string]any{
		"entity_type":  batch.EntityType,
		"period_month": batch.PeriodMonth,
		"total_rows":   batch.TotalRows,
	}, nil)

	inertia.Flash(r, "toast", "Batch berhasil dikirim ke antrean rekonsiliasi.")

	return web.Back()
}

func SubmissionCancelWindow() time.Duration {
	if raw := strings.TrimSpace(os.Getenv("SUBMISSION_CANCEL_WINDOW_MINUTES")); raw != "" {
		if mins, err := strconv.Atoi(raw); err == nil && mins > 0 {
			return time.Duration(mins) * time.Minute
		}
	}
	return 15 * time.Minute
}

type CancelForm struct {
	Reason string `json:"reason"`
}

func Cancel(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.SubmitData()); err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	var form CancelForm
	_ = r.BindInto(&form)
	reason := strings.TrimSpace(form.Reason)
	actor := models.CurrentUser(r)
	window := SubmissionCancelWindow()

	err = db.Transaction(r, func(ctx context.Context) error {
		lockedBatch, err := model.Query[models.ImportBatch]().
			WhereEq("id", batch.ID).
			LockForUpdate().
			First(ctx)
		if err != nil {
			return err
		}
		if lockedBatch.Status == models.BatchPublished || lockedBatch.Status == models.BatchPartiallyPublished || lockedBatch.PublishedRows > 0 {
			return errors.New("pengajuan yang sudah diterbitkan sebagian atau seluruhnya tidak dapat dibatalkan")
		}
		if lockedBatch.Status != models.BatchSubmitted {
			return errors.New("hanya pengajuan berstatus Menunggu Pemeriksaan yang dapat dibatalkan")
		}
		if lockedBatch.ReviewStartedAt != nil {
			return errors.New("pemeriksaan sudah dimulai oleh PIC Master sehingga pengajuan tidak dapat dibatalkan")
		}
		if lockedBatch.SubmittedAt == nil || date.Now(ctx).Sub(*lockedBatch.SubmittedAt) > window {
			return fmt.Errorf("batas waktu pembatalan (%d menit setelah pengiriman) telah berakhir", int(window.Minutes()))
		}

		rows, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", lockedBatch.ID).Get(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			if row.PublishedAt != nil ||
				row.ReconciliationStatus == models.ReconcilePublished ||
				row.ReconciliationStatus == models.ReconcileApproved ||
				row.ReconciliationStatus == models.ReconcileRejected ||
				row.ReconciliationStatus == models.ReconcileNeedsEvidence ||
				(row.ReviewerNote != nil && strings.TrimSpace(*row.ReviewerNote) != "") {
				return errors.New("pembatalan terkunci karena sudah ada keputusan pemeriksaan, permintaan bukti, koreksi, atau penerbitan")
			}
		}

		now := date.Now(ctx)
		var actorID *int64
		if actor != nil {
			actorID = &actor.ID
		}
		var reasonPtr *string
		if reason != "" {
			reasonPtr = &reason
		}

		if err := model.Update(ctx, &lockedBatch, db.Values{
			"status":        models.BatchDraft,
			"cancelled_at":  &now,
			"cancelled_by":  actorID,
			"cancel_reason": reasonPtr,
		}); err != nil {
			return err
		}

		return actions.RecordAudit(ctx, actor, "import_batch.cancelled", "import_batch", &lockedBatch.ID, map[string]any{
			"status":       models.BatchSubmitted,
			"submitted_at": lockedBatch.SubmittedAt,
		}, map[string]any{
			"status":       models.BatchDraft,
			"cancelled_at": now,
			"reason":       reason,
		}, reasonPtr)
	})
	if err != nil {
		return web.Invalid("status", err.Error())
	}

	inertia.Flash(r, "toast", "Pengajuan berhasil dibatalkan dan dikembalikan ke Draf.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.SubmitData()); err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	if batch.PublishedRows > 0 || (batch.Status != models.BatchDraft && batch.Status != models.BatchRejected) {
		return web.Invalid("batch", "Hanya pengajuan berstatus draf atau ditolak yang belum terbit yang dapat dihapus.")
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		if _, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).Delete(ctx); err != nil {
			return err
		}
		return model.Delete(ctx, &batch)
	})
	if err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "import_batch.deleted", "import_batch", &batch.ID, nil, map[string]any{
		"entity_type":  batch.EntityType,
		"period_month": batch.PeriodMonth,
		"status":       batch.Status,
	}, nil)

	inertia.Flash(r, "toast", "Draf pengajuan berhasil dihapus.")

	return web.Redirect("/submissions/status")
}

func resolveActorScope(ctx context.Context, user *models.User, reqInstansiID, reqDivisiID *int64) (int64, int64, error) {
	if user != nil && !user.IsAdminOrTI() {
		if user.InstansiID == nil || user.DivisiID == nil {
			return 0, 0, fmt.Errorf("akun pengguna belum terhubung ke instansi dan divisi")
		}
		div, err := model.Find[models.Divisi](ctx, *user.DivisiID)
		if err != nil {
			return 0, 0, fmt.Errorf("divisi akun tidak ditemukan")
		}
		if !div.IsActive {
			return 0, 0, fmt.Errorf("divisi Anda sedang diarsipkan dan tidak dapat membuat pengajuan baru")
		}
		return *user.InstansiID, *user.DivisiID, nil
	}

	if reqDivisiID != nil && *reqDivisiID > 0 {
		div, err := model.Find[models.Divisi](ctx, *reqDivisiID)
		if err != nil {
			return 0, 0, fmt.Errorf("divisi tidak ditemukan")
		}
		if !div.IsActive {
			return 0, 0, fmt.Errorf("divisi yang diarsipkan tidak dapat dipilih untuk pengajuan baru")
		}
		return div.InstansiID, div.ID, nil
	}

	if user != nil && user.InstansiID != nil && user.DivisiID != nil {
		if div, err := model.Find[models.Divisi](ctx, *user.DivisiID); err == nil && div.IsActive {
			return *user.InstansiID, *user.DivisiID, nil
		}
	}

	q := model.Query[models.Divisi]().WhereEq("is_active", true).OrderBy("id")
	if reqInstansiID != nil && *reqInstansiID > 0 {
		q = q.WhereEq("instansi_id", *reqInstansiID)
	}
	div, err := q.First(ctx)
	if err != nil {
		return 0, 0, fmt.Errorf("belum ada data divisi untuk menampung pengajuan")
	}
	return div.InstansiID, div.ID, nil
}

func resolveActiveTemplateForSubmission(ctx context.Context, instansiID int64, headers []string) (models.DataDictionaryTemplate, []models.DataDictionaryColumn, error) {
	templates, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("is_active", true).
		OrderByDesc("version").
		OrderByDesc("id").
		Get(ctx)
	if err != nil || len(templates) == 0 {
		return models.DataDictionaryTemplate{}, nil, fmt.Errorf("template aktif tidak ditemukan")
	}

	var instansiTemplates, globalTemplates []models.DataDictionaryTemplate
	for _, t := range templates {
		if t.InstansiID != nil && *t.InstansiID == instansiID {
			instansiTemplates = append(instansiTemplates, t)
		} else if t.InstansiID == nil {
			globalTemplates = append(globalTemplates, t)
		}
	}

	candidates := templates
	if len(instansiTemplates) > 0 {
		candidates = instansiTemplates
	} else if len(globalTemplates) > 0 {
		candidates = globalTemplates
	}

	if len(candidates) == 1 || len(headers) == 0 {
		selected := candidates[0]
		cols, err := loadTemplateColumns(ctx, selected.ID)
		if err != nil {
			return models.DataDictionaryTemplate{}, nil, err
		}
		if len(cols) == 0 {
			return models.DataDictionaryTemplate{}, nil, fmt.Errorf("templat aktif belum memiliki definisi kolom")
		}
		return selected, cols, nil
	}

	bestTemplate := candidates[0]
	var bestCols []models.DataDictionaryColumn
	bestScore := -1

	for _, t := range candidates {
		cols, err := loadTemplateColumns(ctx, t.ID)
		if err != nil || len(cols) == 0 {
			continue
		}
		score := len(actions.SuggestColumnMappingUnique(ctx, t.EntityType, &instansiID, headers, cols))
		if score > bestScore {
			bestScore = score
			bestTemplate = t
			bestCols = cols
		}
	}

	if bestCols == nil {
		cols, err := loadTemplateColumns(ctx, bestTemplate.ID)
		if err != nil {
			return models.DataDictionaryTemplate{}, nil, err
		}
		bestCols = cols
	}
	if len(bestCols) == 0 {
		return models.DataDictionaryTemplate{}, nil, fmt.Errorf("templat aktif belum memiliki definisi kolom")
	}

	return bestTemplate, bestCols, nil
}

func collectRowHeaders(rows []map[string]any) []string {
	seen := make(map[string]bool)
	headers := make([]string, 0)
	for _, row := range rows {
		for k := range row {
			if !seen[k] {
				seen[k] = true
				headers = append(headers, k)
			}
		}
	}
	return headers
}

func extractOCRHeaderHints(text string) []string {
	seen := make(map[string]bool)
	var headers []string
	for _, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		for _, sep := range []string{":", "="} {
			if idx := strings.Index(line, sep); idx > 0 {
				key := strings.TrimSpace(line[:idx])
				if key != "" && len(key) <= 64 && !seen[key] {
					seen[key] = true
					headers = append(headers, key)
				}
				break
			}
		}
	}
	return headers
}

func lockTemplatePermanently(ctx context.Context, templateID int64) error {
	_, err := db.Exec(ctx, "UPDATE data_dictionary_templates SET locked_at = COALESCE(locked_at, NOW()) WHERE id = ?", templateID)
	return err
}

func loadTemplateColumns(ctx context.Context, templateID int64) ([]models.DataDictionaryColumn, error) {
	return model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", templateID).
		OrderBy("sort_order").
		OrderBy("id").
		Get(ctx)
}

func sortColumns(cols []models.DataDictionaryColumn) {
	slices.SortFunc(cols, func(a, b models.DataDictionaryColumn) int {
		if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
			return c
		}
		return cmp.Compare(a.ID, b.ID)
	})
}

// proposeKamusEntries records each header the user confirmed under a
// non-standard name as a pending Kamus entry. Only an admin approval makes it
// part of the Kamus, so until then the next upload still analyses the header.
func proposeKamusEntries(ctx context.Context, batch models.ImportBatch, mapping map[string]string, cols []models.DataDictionaryColumn) (int, error) {
	standardNames := make(map[string]bool, len(cols)*2)
	validCols := make(map[string]bool, len(cols))
	for _, col := range cols {
		validCols[col.ColumnKey] = true
		standardNames[actions.NormalizeTerm(col.ColumnKey)] = true
		standardNames[actions.NormalizeTerm(col.DisplayLabel)] = true
	}

	proposed := 0
	err := db.Transaction(ctx, func(ctx context.Context) error {
		for src, target := range mapping {
			term := actions.NormalizeTerm(src)
			if term == "" || !validCols[target] || standardNames[term] {
				continue
			}

			existingRules, err := model.Query[models.SuggestionDictionary]().
				WhereEq("entity_type", batch.EntityType).
				WhereEq("target_column_key", target).
				WhereEq("scope", models.SuggestionScopeColumn).
				WhereGroup(func(b *model.Builder[models.SuggestionDictionary]) *model.Builder[models.SuggestionDictionary] {
					return b.WhereEq("instansi_id", batch.InstansiID).OrWhereRaw("instansi_id IS NULL")
				}).
				Get(ctx)
			if err != nil {
				return err
			}
			alreadyCovered := false
			for _, ex := range existingRules {
				if actions.NormalizeTerm(ex.SourceTerm) == term {
					alreadyCovered = true
					break
				}
				for _, rt := range ex.EffectiveRawTerms() {
					if actions.NormalizeTerm(rt) == term {
						alreadyCovered = true
						break
					}
				}
				if alreadyCovered {
					break
				}
			}
			if alreadyCovered {
				continue
			}

			instansiID := batch.InstansiID
			rawTerms := db.NewJSON([]string{strings.TrimSpace(src)})
			if err := model.Create(ctx, &models.SuggestionDictionary{
				EntityType:      batch.EntityType,
				SourceTerm:      term,
				RawTerms:        &rawTerms,
				TargetColumnKey: target,
				InstansiID:      &instansiID,
				Scope:           models.SuggestionScopeColumn,
				Status:          models.SuggestionPending,
			}); err != nil {
				return err
			}
			proposed++
		}
		return nil
	})
	return proposed, err
}

func persistSubmissionFile(r *web.Request, periodMonth, fileName, contentType string, content []byte) (*string, *string) {
	if len(content) == 0 {
		return nil, nil
	}
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(fileName)))
	if len(ext) > 12 {
		ext = ""
	}
	mime := strings.TrimSpace(contentType)
	switch ext {
	case ".pdf":
		mime = "application/pdf"
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".png":
		mime = "image/png"
	case ".webp":
		mime = "image/webp"
	case ".xlsx":
		mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	case ".csv":
		mime = "text/csv"
	default:
		if mime == "" || mime == "application/octet-stream" {
			mime = http.DetectContentType(content)
		}
	}

	safePeriod := strings.TrimSpace(periodMonth)
	if safePeriod == "" {
		safePeriod = "general"
	}
	relPath := fmt.Sprintf("submissions/%s/%d%s", safePeriod, time.Now().UnixNano(), ext)
	if err := storage.Put(r, relPath, content); err != nil {
		return nil, &mime
	}
	return &relPath, &mime
}

func filterNonEmptyRows(rows []map[string]any) []map[string]any {
	out := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		hasValue := false
		for _, v := range row {
			if v == nil {
				continue
			}
			if strings.TrimSpace(fmt.Sprint(v)) != "" {
				hasValue = true
				break
			}
		}
		if hasValue {
			out = append(out, row)
		}
	}
	return out
}

func computeMappingWarnings(batch models.ImportBatch, cols []models.DataDictionaryColumn) ([]string, bool) {
	if batch.SourceHeaders == nil || len(batch.SourceHeaders.V) == 0 {
		return nil, false
	}

	mapping := map[string]string{}
	if batch.ColumnMapping != nil {
		mapping = batch.ColumnMapping.V
	}

	nonEmptyHeaders := 0
	mappedCount := 0
	mappedTargets := make(map[string]bool, len(mapping))
	for _, h := range batch.SourceHeaders.V {
		if strings.TrimSpace(h) == "" {
			continue
		}
		nonEmptyHeaders++
		target := strings.TrimSpace(mapping[h])
		if target != "" && target != "__ignore__" {
			mappedCount++
			mappedTargets[target] = true
		}
	}

	var warnings []string
	templateMismatch := false
	if nonEmptyHeaders > 0 && mappedCount*2 < nonEmptyHeaders {
		templateMismatch = true
		warnings = append(warnings, fmt.Sprintf("Hanya %d dari %d kolom sumber yang terpetakan (< 50%%). Periksa kesesuaian berkas dengan templat aktif.", mappedCount, nonEmptyHeaders))
	}

	var unmappedRequired []string
	for _, col := range cols {
		if col.IsRequired && !mappedTargets[col.ColumnKey] {
			label := strings.TrimSpace(col.DisplayLabel)
			if label == "" {
				label = col.ColumnKey
			}
			unmappedRequired = append(unmappedRequired, label)
		}
	}
	if len(unmappedRequired) > 0 {
		warnings = append(warnings, fmt.Sprintf("Kolom wajib belum terpetakan: %s.", strings.Join(unmappedRequired, ", ")))
	}

	return warnings, templateMismatch
}
