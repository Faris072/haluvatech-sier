package adminviews

import (
	"bytes"
	"cmp"
	"encoding/csv"
	"fmt"
	"io"
	"maps"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/storage"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type DocumentPreviewColumn struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

type DocumentPreviewRow struct {
	ID                   int64          `json:"id"`
	RowNumber            int            `json:"row_number"`
	Cells                map[string]any `json:"cells"`
	ValidationStatus     string         `json:"validation_status"`
	ReconciliationStatus string         `json:"reconciliation_status"`
	ValidationErrors     []string       `json:"validation_errors,omitempty"`
}

type DocumentPreviewSheet struct {
	Name    string     `json:"name"`
	Headers []string   `json:"headers"`
	Rows    [][]string `json:"rows"`
}

type DocumentPreviewResponse struct {
	BatchID         int64                   `json:"batch_id"`
	FileName        string                  `json:"file_name"`
	FileMime        string                  `json:"file_mime"`
	ViewerType      string                  `json:"viewer_type"`
	HasOriginalFile bool                    `json:"has_original_file"`
	FileURL         string                  `json:"file_url"`
	DownloadURL     string                  `json:"download_url"`
	SourceType      string                  `json:"source_type"`
	PeriodMonth     string                  `json:"period_month"`
	Status          string                  `json:"status"`
	TotalRows       int                     `json:"total_rows"`
	PreviewRows     int                     `json:"preview_rows"`
	Columns         []DocumentPreviewColumn `json:"columns"`
	Rows            []DocumentPreviewRow    `json:"rows"`
	Sheets          []DocumentPreviewSheet  `json:"sheets,omitempty"`
}

type DivisionUploadFilters struct {
	InstansiID string `json:"instansi_id"`
	DivisiID   string `json:"divisi_id"`
	Status     string `json:"status"`
	Search     string `json:"search"`
}

type RolePermissionSpec struct {
	Role        string   `json:"role"`
	Label       string   `json:"label"`
	Description string   `json:"description"`
	Permissions []string `json:"permissions"`
}

func DivisionUploads(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[DivisionUploadFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.ImportBatch]().With("instansi", "divisi", "uploader", "template")
	if id, err := strconv.ParseInt(strings.TrimSpace(filters.InstansiID), 10, 64); err == nil && id > 0 {
		query = query.WhereEq("instansi_id", id)
	}
	if id, err := strconv.ParseInt(strings.TrimSpace(filters.DivisiID), 10, 64); err == nil && id > 0 {
		query = query.WhereEq("divisi_id", id)
	}
	if status := strings.TrimSpace(filters.Status); status != "" {
		query = query.WhereEq("status", status)
	}
	if search := strings.TrimSpace(filters.Search); search != "" {
		pattern := "%" + search + "%"
		query = query.WhereGroup(func(b *model.Builder[models.ImportBatch]) *model.Builder[models.ImportBatch] {
			return b.WhereLike("file_name", pattern, false).
				OrWhereLike("entity_type", pattern, false).
				OrWhereLike("period_month", pattern, false)
		})
	}

	batches, err := query.OrderByDesc("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}
	divisis, err := model.Query[models.Divisi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Admin/DivisionUploads", inertia.Props{
		"batches":   batches,
		"instansis": instansis,
		"divisis":   divisis,
		"filters":   filters,
	})
}

func PreviewBatchDocument(r *web.Request) *web.Response {
	routeBatch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(routeBatch)); err != nil {
		return web.Fail(err)
	}

	batch, err := model.Query[models.ImportBatch]().
		With("template", "template.columns").
		WhereEq("id", routeBatch.ID).
		First(r)
	if err != nil {
		return web.Fail(err)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		OrderBy("id").
		Limit(200).
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	tplLabelByKey := make(map[string]string)
	var tplCols []models.DataDictionaryColumn
	if batch.Template != nil {
		tplCols = append(tplCols, batch.Template.Columns...)
		slices.SortFunc(tplCols, func(a, b models.DataDictionaryColumn) int {
			if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
				return c
			}
			return cmp.Compare(a.ID, b.ID)
		})
		for _, c := range tplCols {
			tplLabelByKey[c.ColumnKey] = c.DisplayLabel
		}
	}

	colSeen := make(map[string]bool)
	columns := make([]DocumentPreviewColumn, 0)
	addCol := func(key, label string) {
		if key == "" || colSeen[key] {
			return
		}
		colSeen[key] = true
		if label == "" {
			if lbl, ok := tplLabelByKey[key]; ok {
				label = lbl
			} else {
				label = key
			}
		}
		columns = append(columns, DocumentPreviewColumn{Key: key, Label: label})
	}

	if batch.SourceHeaders != nil && len(batch.SourceHeaders.V) > 0 {
		for _, h := range batch.SourceHeaders.V {
			addCol(h, h)
		}
	} else if len(tplCols) > 0 {
		for _, c := range tplCols {
			addCol(c.ColumnKey, c.DisplayLabel)
		}
	}

	previewRows := make([]DocumentPreviewRow, 0, len(rows))
	for i := range rows {
		row := rows[i]
		actions.MaskSubmissionRowForUser(&row, user)

		cells := make(map[string]any)
		if row.RawData.V != nil && len(row.RawData.V) > 0 {
			maps.Copy(cells, row.RawData.V)
		} else if row.NormalizedData != nil && len(row.NormalizedData.V) > 0 {
			maps.Copy(cells, row.NormalizedData.V)
		}
		if row.SensitiveData != nil && len(row.SensitiveData.V) > 0 {
			for k, v := range row.SensitiveData.V {
				if _, exists := cells[k]; !exists {
					cells[k] = v
				}
			}
		}
		for k := range cells {
			addCol(k, "")
		}

		var errs []string
		if row.ValidationErrors != nil {
			errs = row.ValidationErrors.V
		}

		previewRows = append(previewRows, DocumentPreviewRow{
			ID:                   row.ID,
			RowNumber:            row.RowNumber,
			Cells:                cells,
			ValidationStatus:     row.ValidationStatus,
			ReconciliationStatus: row.ReconciliationStatus,
			ValidationErrors:     errs,
		})
	}

	fileName := "Input Form Standar"
	if batch.FileName != nil && strings.TrimSpace(*batch.FileName) != "" {
		fileName = *batch.FileName
	}

	fileMime := ""
	if batch.FileMime != nil {
		fileMime = strings.TrimSpace(*batch.FileMime)
	}
	hasOriginalFile := false
	if batch.FilePath != nil && strings.TrimSpace(*batch.FilePath) != "" {
		if exists, err := storage.Exists(r, *batch.FilePath); err == nil && exists {
			hasOriginalFile = true
		}
	}

	viewerType := detectViewerType(fileName, fileMime, hasOriginalFile)
	hasSensitiveData := batchHasSensitiveData(rows)

	var sheets []DocumentPreviewSheet
	if viewerType == "spreadsheet" && hasOriginalFile && (!hasSensitiveData || (user != nil && user.CanViewSensitive)) {
		ext := strings.ToLower(filepath.Ext(fileName))
		if ext == ".xlsx" {
			if rawBytes, err := storage.Get(r, *batch.FilePath); err == nil {
				sheets = extractExcelSheets(rawBytes, 200)
			}
		}
	}

	fileURL := fmt.Sprintf("/division-uploads/%d/file", batch.ID)
	downloadURL := fmt.Sprintf("/division-uploads/%d/file?download=1", batch.ID)

	return web.JSON(DocumentPreviewResponse{
		BatchID:         batch.ID,
		FileName:        fileName,
		FileMime:        fileMime,
		ViewerType:      viewerType,
		HasOriginalFile: hasOriginalFile,
		FileURL:         fileURL,
		DownloadURL:     downloadURL,
		SourceType:      batch.SourceType,
		PeriodMonth:     batch.PeriodMonth,
		Status:          batch.Status,
		TotalRows:       batch.TotalRows,
		PreviewRows:     len(previewRows),
		Columns:         columns,
		Rows:            previewRows,
		Sheets:          sheets,
	})
}

func ServeBatchDocumentFile(r *web.Request) *web.Response {
	routeBatch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(routeBatch)); err != nil {
		return web.Fail(err)
	}

	batch, err := model.Query[models.ImportBatch]().
		With("template", "template.columns").
		WhereEq("id", routeBatch.ID).
		First(r)
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	isDownload := strings.TrimSpace(r.URL.Query().Get("download")) == "1"

	baseName := fmt.Sprintf("dokumen-pengajuan-%d", batch.ID)
	if batch.FileName != nil && strings.TrimSpace(*batch.FileName) != "" {
		baseName = filepath.Base(strings.TrimSpace(*batch.FileName))
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		OrderBy("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	hasSensitiveData := batchHasSensitiveData(rows)
	canServeRaw := user != nil && user.CanViewSensitive || !hasSensitiveData

	if batch.FilePath != nil && strings.TrimSpace(*batch.FilePath) != "" && canServeRaw {
		if exists, err := storage.Exists(r, *batch.FilePath); err == nil && exists {
			if isDownload {
				return web.DiskDownload(storage.From(r), *batch.FilePath, baseName)
			}
			res := web.DiskFile(storage.From(r), *batch.FilePath).
				WithHeader("Content-Disposition", fmt.Sprintf("inline; filename=%q", baseName))
			if batch.FileMime != nil && strings.TrimSpace(*batch.FileMime) != "" {
				res = res.WithHeader("Content-Type", strings.TrimSpace(*batch.FileMime))
			}
			return res
		}
	}

	// Fallback: generate CSV or XLSX on-the-fly from stored submission rows (with sensitive masking applied)
	columns, rowMatrix := buildExportTable(&batch, rows, user)
	ext := strings.ToLower(filepath.Ext(baseName))
	if ext == ".csv" {
		return web.StreamDownload(baseName, func(w io.Writer) error {
			cw := csv.NewWriter(w)
			if err := cw.Write(columns); err != nil {
				return err
			}
			for _, rec := range rowMatrix {
				if err := cw.Write(rec); err != nil {
					return err
				}
			}
			cw.Flush()
			return cw.Error()
		}).WithHeader("Content-Type", "text/csv; charset=utf-8")
	}

	downloadName := baseName
	if ext != ".xlsx" {
		downloadName = strings.TrimSuffix(baseName, ext) + ".xlsx"
	}

	return web.StreamDownload(downloadName, func(w io.Writer) error {
		f := excelize.NewFile()
		defer f.Close()
		sheet := "Data"
		_ = f.SetSheetName("Sheet1", sheet)
		for cIdx, h := range columns {
			if cell, err := excelize.CoordinatesToCellName(cIdx+1, 1); err == nil {
				_ = f.SetCellValue(sheet, cell, h)
			}
		}
		for rIdx, rec := range rowMatrix {
			for cIdx, val := range rec {
				if cell, err := excelize.CoordinatesToCellName(cIdx+1, rIdx+2); err == nil {
					_ = f.SetCellValue(sheet, cell, val)
				}
			}
		}
		return f.Write(w)
	}).WithHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
}

func detectViewerType(fileName, fileMime string, hasOriginalFile bool) string {
	if !hasOriginalFile {
		return "spreadsheet"
	}
	lowerMime := strings.ToLower(fileMime)
	lowerExt := strings.ToLower(filepath.Ext(fileName))
	if lowerMime == "application/pdf" || lowerExt == ".pdf" {
		return "pdf"
	}
	if strings.HasPrefix(lowerMime, "image/") || lowerExt == ".jpg" || lowerExt == ".jpeg" || lowerExt == ".png" || lowerExt == ".webp" {
		return "image"
	}
	return "spreadsheet"
}

func batchHasSensitiveData(rows []models.SubmissionRow) bool {
	for i := range rows {
		if rows[i].SensitiveData != nil && len(rows[i].SensitiveData.V) > 0 {
			return true
		}
	}
	return false
}

func extractExcelSheets(raw []byte, maxRows int) []DocumentPreviewSheet {
	f, err := excelize.OpenReader(bytes.NewReader(raw))
	if err != nil {
		return nil
	}
	defer f.Close()

	sheetList := f.GetSheetList()
	out := make([]DocumentPreviewSheet, 0, len(sheetList))
	for _, name := range sheetList {
		allRows, err := f.GetRows(name)
		if err != nil || len(allRows) == 0 {
			continue
		}
		headers := allRows[0]
		body := make([][]string, 0)
		limit := min(len(allRows), maxRows+1)
		for i := 1; i < limit; i++ {
			body = append(body, allRows[i])
		}
		out = append(out, DocumentPreviewSheet{
			Name:    name,
			Headers: headers,
			Rows:    body,
		})
	}
	return out
}

func buildExportTable(batch *models.ImportBatch, rows []models.SubmissionRow, user *models.User) ([]string, [][]string) {
	colKeys := make([]string, 0)
	colLabels := make([]string, 0)
	seen := make(map[string]bool)
	tplLabelByKey := make(map[string]string)

	var tplCols []models.DataDictionaryColumn
	if batch.Template != nil {
		tplCols = append(tplCols, batch.Template.Columns...)
		slices.SortFunc(tplCols, func(a, b models.DataDictionaryColumn) int {
			if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
				return c
			}
			return cmp.Compare(a.ID, b.ID)
		})
		for _, c := range tplCols {
			tplLabelByKey[c.ColumnKey] = c.DisplayLabel
		}
	}

	addCol := func(key, label string) {
		if key == "" || seen[key] {
			return
		}
		seen[key] = true
		if label == "" {
			if lbl, ok := tplLabelByKey[key]; ok {
				label = lbl
			} else {
				label = key
			}
		}
		colKeys = append(colKeys, key)
		colLabels = append(colLabels, label)
	}

	if batch.SourceHeaders != nil && len(batch.SourceHeaders.V) > 0 {
		for _, h := range batch.SourceHeaders.V {
			addCol(h, h)
		}
	} else {
		for _, c := range tplCols {
			addCol(c.ColumnKey, c.DisplayLabel)
		}
	}

	maskedCells := make([]map[string]any, 0, len(rows))
	for i := range rows {
		row := rows[i]
		actions.MaskSubmissionRowForUser(&row, user)
		cells := make(map[string]any)
		if row.RawData.V != nil && len(row.RawData.V) > 0 {
			maps.Copy(cells, row.RawData.V)
		} else if row.NormalizedData != nil && len(row.NormalizedData.V) > 0 {
			maps.Copy(cells, row.NormalizedData.V)
		}
		if row.SensitiveData != nil && len(row.SensitiveData.V) > 0 {
			for k, v := range row.SensitiveData.V {
				if _, exists := cells[k]; !exists {
					cells[k] = v
				}
			}
		}
		for k := range cells {
			addCol(k, "")
		}
		maskedCells = append(maskedCells, cells)
	}

	matrix := make([][]string, 0, len(maskedCells))
	for _, cells := range maskedCells {
		rec := make([]string, len(colKeys))
		for i, k := range colKeys {
			if v, ok := cells[k]; ok && v != nil {
				rec[i] = fmt.Sprint(v)
			}
		}
		matrix = append(matrix, rec)
	}
	return colLabels, matrix
}

func Roles(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	roles := []RolePermissionSpec{
		{
			Role:        string(models.RoleTI),
			Label:       "Superadmin TI",
			Description: "Akses penuh manajemen sistem, user TI, organisasi, kamus, dan audit log.",
			Permissions: []string{"manageUsers", "manageOrgs", "manageDictionary", "manageTemplates", "viewAuditLogs", "viewMasterData", "viewRecap"},
		},
		{
			Role:        string(models.RoleAdmin),
			Label:       "Admin Sistem",
			Description: "Mengelola instansi/divisi, user non-TI, template format, kamus saran, dan memantau upload divisi.",
			Permissions: []string{"manageUsers", "manageOrgs", "manageDictionary", "manageTemplates", "viewAuditLogs", "viewMasterData", "viewRecap"},
		},
		{
			Role:        string(models.RolePicDivisi),
			Label:       "PIC Divisi",
			Description: "Mengunggah data (CSV/XLSX, manual, OCR, integrasi), memetakan kolom, konfirmasi nilai, dan mengirim bukti klarifikasi.",
			Permissions: []string{"submitData", "viewMasterData", "viewRecap"},
		},
		{
			Role:        string(models.RolePicMaster),
			Label:       "PIC Master Data",
			Description: "Melakukan rekonsiliasi konflik, koreksi nilai dengan audit log, menyetujui/menolak baris, dan publikasi ke Master Data.",
			Permissions: []string{"reconcileData", "viewMasterData", "viewRecap"},
		},
	}

	return inertia.Render("Admin/Roles", inertia.Props{
		"roles": roles,
	})
}
