package actions

import (
	"cmp"
	"context"
	"maps"
	"slices"
	"strings"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

type TraceFieldComparison struct {
	ColumnKey     string `json:"column_key"`
	RawHeader     string `json:"raw_header"`
	StandardLabel string `json:"standard_label"`
	RawValue      any    `json:"raw_value"`
	FinalValue    any    `json:"final_value"`
	IsSensitive   bool   `json:"is_sensitive"`
}

type TraceSourceInfo struct {
	RowID                int64                  `json:"row_id"`
	BatchID              int64                  `json:"batch_id"`
	FileName             string                 `json:"file_name"`
	SourceType           string                 `json:"source_type"`
	PeriodMonth          string                 `json:"period_month"`
	DivisiCode           string                 `json:"divisi_code"`
	DivisiName           string                 `json:"divisi_name"`
	UploaderName         string                 `json:"uploader_name"`
	UploadedAt           time.Time              `json:"uploaded_at"`
	PublishedAt          *time.Time             `json:"published_at,omitempty"`
	RowNumber            int                    `json:"row_number"`
	TemplateName         string                 `json:"template_name"`
	TemplateVersion      int                    `json:"template_version"`
	OriginalIsBackfilled bool                   `json:"original_is_backfilled"`
	RawFields            []TraceFieldComparison `json:"raw_fields"`
}

type TraceFieldChange struct {
	ColumnKey   string `json:"column_key"`
	Label       string `json:"label"`
	OldValue    any    `json:"old_value"`
	NewValue    any    `json:"new_value"`
	IsSensitive bool   `json:"is_sensitive"`
}

type TraceHistoryEntry struct {
	ID          int64              `json:"id"`
	Action      string             `json:"action"`
	Stage       string             `json:"stage,omitempty"`
	ActorName   string             `json:"actor_name"`
	ActorRole   string             `json:"actor_role"`
	DivisiCode  string             `json:"divisi_code,omitempty"`
	DivisiName  string             `json:"divisi_name,omitempty"`
	RowID       *int64             `json:"row_id,omitempty"`
	BatchID     *int64             `json:"batch_id,omitempty"`
	Reason      string             `json:"reason,omitempty"`
	CreatedAt   time.Time          `json:"created_at"`
	Changes     []TraceFieldChange `json:"changes,omitempty"`
}

type RowTraceResponse struct {
	RowID          int64               `json:"row_id"`
	Source         TraceSourceInfo     `json:"source"`
	ChangeHistory  []TraceHistoryEntry `json:"change_history"`
}

type MasterTraceResponse struct {
	MasterID      int64               `json:"master_id"`
	MasterCode    string              `json:"master_code"`
	MasterName    string              `json:"master_name"`
	Sources       []TraceSourceInfo   `json:"sources"`
	ChangeHistory []TraceHistoryEntry `json:"change_history"`
}

func BuildSubmissionRowTrace(ctx context.Context, rowID int64, viewer *models.User) (*RowTraceResponse, error) {
	row, err := model.Find[models.SubmissionRow](ctx, rowID)
	if err != nil {
		return nil, err
	}

	source, err := buildSourceInfoForRow(ctx, row, viewer)
	if err != nil {
		return nil, err
	}

	history, err := loadChangeHistoryForRows(ctx, []int64{row.ID}, map[int64]TraceSourceInfo{row.ID: source}, viewer)
	if err != nil {
		return nil, err
	}

	return &RowTraceResponse{
		RowID:         row.ID,
		Source:        source,
		ChangeHistory: history,
	}, nil
}

func BuildMasterRecordTrace(ctx context.Context, master models.MasterRecord, viewer *models.User) (*MasterTraceResponse, error) {
	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("published_master_id", master.ID).
		OrderBy("published_at").
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return nil, err
	}

	// Backward compatibility: if legacy published record only has SourceSubmissionID.
	if len(rows) == 0 && master.SourceSubmissionID != nil {
		if fallbackRow, fErr := model.Find[models.SubmissionRow](ctx, *master.SourceSubmissionID); fErr == nil {
			rows = append(rows, fallbackRow)
		}
	}

	sources := make([]TraceSourceInfo, 0, len(rows))
	sourceByRowID := make(map[int64]TraceSourceInfo, len(rows))
	rowIDs := make([]int64, 0, len(rows))
	for _, r := range rows {
		src, sErr := buildSourceInfoForRow(ctx, r, viewer)
		if sErr != nil {
			return nil, sErr
		}
		sources = append(sources, src)
		sourceByRowID[r.ID] = src
		rowIDs = append(rowIDs, r.ID)
	}

	history, err := loadChangeHistoryForRows(ctx, rowIDs, sourceByRowID, viewer)
	if err != nil {
		return nil, err
	}

	return &MasterTraceResponse{
		MasterID:      master.ID,
		MasterCode:    master.MasterCode,
		MasterName:    master.Name,
		Sources:       sources,
		ChangeHistory: history,
	}, nil
}

func buildSourceInfoForRow(ctx context.Context, row models.SubmissionRow, viewer *models.User) (TraceSourceInfo, error) {
	batch, err := model.Query[models.ImportBatch]().
		With("divisi", "uploader", "template", "template.columns").
		WhereEq("id", row.BatchID).
		First(ctx)
	if err != nil {
		return TraceSourceInfo{}, err
	}

	canViewSensitive := viewer != nil && viewer.CanViewSensitive

	fileName := "Input Form Standar"
	if batch.FileName != nil && strings.TrimSpace(*batch.FileName) != "" {
		fileName = *batch.FileName
	}

	src := TraceSourceInfo{
		RowID:                row.ID,
		BatchID:              batch.ID,
		FileName:             fileName,
		SourceType:           batch.SourceType,
		PeriodMonth:          batch.PeriodMonth,
		UploadedAt:           batch.CreatedAt,
		PublishedAt:          row.PublishedAt,
		RowNumber:            row.RowNumber,
		OriginalIsBackfilled: row.OriginalIsBackfilled,
	}
	if batch.Divisi != nil {
		src.DivisiCode = batch.Divisi.Code
		src.DivisiName = batch.Divisi.Name
	}
	if batch.Uploader != nil {
		src.UploaderName = batch.Uploader.Name
	}
	if batch.Template != nil {
		src.TemplateName = batch.Template.Name
		src.TemplateVersion = batch.Template.Version
	}

	// Build reverse map from target_column_key -> raw header name
	rawHeaderByTarget := make(map[string]string)
	if batch.ColumnMapping != nil {
		for rawH, targetK := range batch.ColumnMapping.V {
			if targetK != "" {
				rawHeaderByTarget[targetK] = rawH
			}
		}
	}

	rawMap := row.RawData.V
	if row.OriginalRawData != nil && len(row.OriginalRawData.V) > 0 {
		rawMap = row.OriginalRawData.V
	}
	var normMap, sensMap map[string]any
	if row.NormalizedData != nil {
		normMap = row.NormalizedData.V
	}
	if row.SensitiveData != nil {
		sensMap = row.SensitiveData.V
	}

	var cols []models.DataDictionaryColumn
	if batch.Template != nil {
		cols = append(cols, batch.Template.Columns...)
		slices.SortFunc(cols, func(a, b models.DataDictionaryColumn) int {
			if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
				return c
			}
			return cmp.Compare(a.ID, b.ID)
		})
	}

	seenRaw := make(map[string]bool)
	fields := make([]TraceFieldComparison, 0, len(cols))
	for _, col := range cols {
		rawHeader := rawHeaderByTarget[col.ColumnKey]
		if rawHeader == "" {
			if _, ok := rawMap[col.ColumnKey]; ok {
				rawHeader = col.ColumnKey
			} else if _, ok := rawMap[col.DisplayLabel]; ok {
				rawHeader = col.DisplayLabel
			}
		}

		var rawVal any
		if rawHeader != "" {
			rawVal = rawMap[rawHeader]
			seenRaw[rawHeader] = true
		}
		if col.IsSensitive && !canViewSensitive && !isEmptyAttrValue(rawVal) {
			rawVal = sensitiveMaskLabel
		}

		var finalVal any
		if col.IsSensitive {
			finalVal = sensMap[col.ColumnKey]
		} else {
			finalVal = normMap[col.ColumnKey]
		}

		// Skip columns that are completely empty in both raw and final data for this partial division row
		if isEmptyAttrValue(rawVal) && isEmptyAttrValue(finalVal) {
			continue
		}

		if col.IsSensitive && !canViewSensitive {
			if !isEmptyAttrValue(rawVal) {
				rawVal = sensitiveMaskLabel
			}
			if !isEmptyAttrValue(finalVal) {
				finalVal = sensitiveMaskLabel
			}
		}

		if rawHeader == "" {
			rawHeader = col.DisplayLabel
		}

		fields = append(fields, TraceFieldComparison{
			ColumnKey:     col.ColumnKey,
			RawHeader:     rawHeader,
			StandardLabel: col.DisplayLabel,
			RawValue:      rawVal,
			FinalValue:    finalVal,
			IsSensitive:   col.IsSensitive,
		})
	}

	// Include any unmapped raw columns from the uploaded file (non-sensitive)
	for rawH, rawV := range rawMap {
		if seenRaw[rawH] || isEmptyAttrValue(rawV) {
			continue
		}
		fields = append(fields, TraceFieldComparison{
			ColumnKey:     rawH,
			RawHeader:     rawH,
			StandardLabel: rawH,
			RawValue:      rawV,
			FinalValue:    rawV,
			IsSensitive:   false,
		})
	}

	src.RawFields = fields
	return src, nil
}

func loadChangeHistoryForRows(
	ctx context.Context,
	rowIDs []int64,
	sourceByRowID map[int64]TraceSourceInfo,
	viewer *models.User,
) ([]TraceHistoryEntry, error) {
	if len(rowIDs) == 0 {
		return []TraceHistoryEntry{}, nil
	}

	anyIDs := make([]any, len(rowIDs))
	for i, id := range rowIDs {
		anyIDs[i] = id
	}

	logs, err := model.Query[models.AuditLog]().
		With("actor").
		WhereEq("target_type", "submission_row").
		WhereIn("target_id", anyIDs).
		OrderBy("created_at").
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return nil, err
	}

	canViewSensitive := viewer != nil && viewer.CanViewSensitive
	entries := make([]TraceHistoryEntry, 0, len(logs))
	for _, log := range logs {
		entry := TraceHistoryEntry{
			ID:        log.ID,
			Action:    log.Action,
			Stage:     stageLabelForAction(log.Action),
			RowID:     log.TargetID,
			CreatedAt: log.CreatedAt,
		}
		if log.Actor != nil {
			entry.ActorName = log.Actor.Name
			entry.ActorRole = string(log.Actor.Role)
		} else {
			entry.ActorName = "Sistem"
		}
		if log.Reason != nil {
			entry.Reason = strings.TrimSpace(*log.Reason)
		}
		if log.TargetID != nil {
			if src, ok := sourceByRowID[*log.TargetID]; ok {
				entry.DivisiCode = src.DivisiCode
				entry.DivisiName = src.DivisiName
				bid := src.BatchID
				entry.BatchID = &bid
			}
		}

		// Extract structured field_changes if recorded in NewValues
		if log.NewValues != nil {
			if rawChanges, ok := log.NewValues.V["field_changes"]; ok {
				if sliceChanges, ok := rawChanges.([]any); ok {
					for _, item := range sliceChanges {
						m, ok := item.(map[string]any)
						if !ok {
							continue
						}
						isSens, _ := m["is_sensitive"].(bool)
						oldV := m["old_value"]
						newV := m["new_value"]
						if isSens && !canViewSensitive {
							if !isEmptyAttrValue(oldV) {
								oldV = sensitiveMaskLabel
							}
							if !isEmptyAttrValue(newV) {
								newV = sensitiveMaskLabel
							}
						}
						colKey, _ := m["column_key"].(string)
						label, _ := m["label"].(string)
						if label == "" {
							label = colKey
						}
						entry.Changes = append(entry.Changes, TraceFieldChange{
							ColumnKey:   colKey,
							Label:       label,
							OldValue:    oldV,
							NewValue:    newV,
							IsSensitive: isSens,
						})
					}
				}
			}
		}

		entries = append(entries, entry)
	}

	return entries, nil
}

func stageLabelForAction(action string) string {
	switch action {
	case "submission_row.auto_standardized":
		return "Standardisasi Otomatis"
	case "submission_row.division_updated":
		return "Penyesuaian PIC Divisi (Draf)"
	case "submission_row.corrected":
		return "Koreksi PIC Master"
	case "submission_row.approved", "submission_row.rejected", "submission_row.request_evidence", "submission_row.evidence_submitted":
		return "Keputusan Pemeriksaan"
	case "submission_row.published":
		return "Penerbitan Master Data"
	case "submission_row.references_reverified":
		return "Pemeriksaan Ulang Referensi"
	default:
		return action
	}
}

// MaskAuditLogForUser redacts sensitive_data, sensitive_attributes, and sensitive field_changes
// from audit_logs JSON payloads when the viewer lacks CanViewSensitive permission.
func MaskAuditLogForUser(log *models.AuditLog, viewer *models.User) {
	if log == nil || (viewer != nil && viewer.CanViewSensitive) {
		return
	}
	maskAuditMap := func(src map[string]any) map[string]any {
		if len(src) == 0 {
			return src
		}
		cloned := maps.Clone(src)
		if _, ok := cloned["sensitive_data"]; ok && cloned["sensitive_data"] != nil {
			cloned["sensitive_data"] = sensitiveMaskLabel
		}
		if _, ok := cloned["sensitive_attributes"]; ok && cloned["sensitive_attributes"] != nil {
			cloned["sensitive_attributes"] = sensitiveMaskLabel
		}
		if rawChanges, ok := cloned["field_changes"].([]any); ok {
			maskedChanges := make([]any, len(rawChanges))
			for i, item := range rawChanges {
				m, ok := item.(map[string]any)
				if !ok {
					maskedChanges[i] = item
					continue
				}
				mc := maps.Clone(m)
				if isSens, _ := mc["is_sensitive"].(bool); isSens {
					if !isEmptyAttrValue(mc["old_value"]) {
						mc["old_value"] = sensitiveMaskLabel
					}
					if !isEmptyAttrValue(mc["new_value"]) {
						mc["new_value"] = sensitiveMaskLabel
					}
				}
				maskedChanges[i] = mc
			}
			cloned["field_changes"] = maskedChanges
		}
		return cloned
	}

	if log.OldValues != nil {
		w := db.NewJSON(maskAuditMap(log.OldValues.V))
		log.OldValues = &w
	}
	if log.NewValues != nil {
		w := db.NewJSON(maskAuditMap(log.NewValues.V))
		log.NewValues = &w
	}
}
