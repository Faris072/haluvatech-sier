package recap

import (
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
	"app/policies"
)

type RecapFilters struct {
	PeriodMonth string `json:"period_month"`
	InstansiID  *int64 `json:"instansi_id"`
}

type RecapDivisionSummary struct {
	DivisiID         int64  `json:"divisi_id"`
	DivisiCode       string `json:"divisi_code"`
	DivisiName       string `json:"divisi_name"`
	SubmittedBatches int    `json:"submitted_batches"`
	TotalRows        int    `json:"total_rows"`
	PublishedRows    int    `json:"published_rows"`
	ConflictRows     int    `json:"conflict_rows"`
	IsComplete       bool   `json:"is_complete"`
}

type RecapSummary struct {
	PeriodMonth  string                 `json:"period_month"`
	InstansiID   *int64                 `json:"instansi_id"`
	InstansiName *string                `json:"instansi_name"`
	IsComplete   bool                   `json:"is_complete"`
	StatusLabel  string                 `json:"status_label"`
	Counts       map[string]int         `json:"counts"`
	Divisions    []RecapDivisionSummary `json:"divisions"`
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewRecap()); err != nil {
		return web.Fail(err)
	}

	filters, instansiID, err := resolveFilters(r)
	if err != nil {
		return web.Fail(err)
	}

	summary, err := buildRecapSummary(r, filters.PeriodMonth, instansiID)
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := loadAccessibleInstansis(r, models.CurrentUser(r))
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Recap/Index", inertia.Props{
		"summary":   summary,
		"instansis": instansis,
		"filters":   filters,
	})
}

func Export(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewRecap()); err != nil {
		return web.Fail(err)
	}

	filters, instansiID, err := resolveFilters(r)
	if err != nil {
		return web.Fail(err)
	}

	summary, err := buildRecapSummary(r, filters.PeriodMonth, instansiID)
	if err != nil {
		return web.Fail(err)
	}

	masterQuery := model.Query[models.MasterRecord]().
		With("instansi", "owner_divisi").
		WhereEq("status", models.MasterPublished)
	if instansiID != nil && *instansiID > 0 {
		masterQuery = masterQuery.WhereEq("instansi_id", *instansiID)
	}
	records, err := masterQuery.OrderBy("entity_type").OrderBy("master_code").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	instansiLabel := "Semua Instansi"
	if summary.InstansiName != nil {
		instansiLabel = *summary.InstansiName
	}

	filename := fmt.Sprintf("rekap-master-%s.csv", filters.PeriodMonth)
	return web.StreamDownload(filename, func(w io.Writer) error {
		if _, err := w.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil {
			return err
		}

		cw := csv.NewWriter(w)
		headerRows := [][]string{
			{"Rekap Data Master SIER", filters.PeriodMonth},
			{"Instansi", instansiLabel},
			{"Status Kelengkapan", summary.StatusLabel},
			{"Tenant Resmi", strconv.Itoa(summary.Counts[models.EntityTenant])},
			{"Aset Resmi", strconv.Itoa(summary.Counts[models.EntityAset])},
			{"Lokasi Resmi", strconv.Itoa(summary.Counts[models.EntityLokasi])},
			{"Utilitas Resmi", strconv.Itoa(summary.Counts[models.EntityUtilitas])},
			{},
			{"ID", "Instansi", "Divisi Pemilik", "Tipe Entitas", "Kode Master", "Nama", "Status", "Dipublikasikan Pada"},
		}
		for _, row := range headerRows {
			if err := cw.Write(row); err != nil {
				return err
			}
		}

		for _, rec := range records {
			instName := ""
			if rec.Instansi != nil {
				instName = rec.Instansi.Name
			}
			divName := ""
			if rec.OwnerDivisi != nil {
				divName = rec.OwnerDivisi.Name
			}
			publishedAt := ""
			if rec.PublishedAt != nil {
				publishedAt = rec.PublishedAt.Format(time.RFC3339)
			}

			if err := cw.Write([]string{
				strconv.FormatInt(rec.ID, 10),
				instName,
				divName,
				rec.EntityType,
				rec.MasterCode,
				rec.Name,
				rec.Status,
				publishedAt,
			}); err != nil {
				return err
			}
		}

		cw.Flush()
		return cw.Error()
	})
}

func resolveFilters(r *web.Request) (RecapFilters, *int64, error) {
	filters, err := r.Query[RecapFilters]()
	if err != nil {
		return filters, nil, err
	}

	if _, parseErr := time.Parse("2006-01", filters.PeriodMonth); parseErr != nil {
		filters.PeriodMonth = date.Now(r).Format("2006-01")
	}

	user := models.CurrentUser(r)
	var instansiID *int64
	if user != nil && !user.IsAdminOrTI() {
		instansiID = user.InstansiID
		filters.InstansiID = user.InstansiID
	} else if filters.InstansiID != nil && *filters.InstansiID > 0 {
		instansiID = filters.InstansiID
	} else {
		filters.InstansiID = nil
	}

	return filters, instansiID, nil
}

func loadAccessibleInstansis(r *web.Request, user *models.User) ([]models.Instansi, error) {
	q := model.Query[models.Instansi]().OrderBy("code").OrderBy("id")
	if user != nil && !user.IsAdminOrTI() {
		if user.InstansiID == nil {
			return []models.Instansi{}, nil
		}
		q = q.WhereEq("id", *user.InstansiID)
	}
	return q.Get(r)
}

func buildRecapSummary(r *web.Request, periodMonth string, instansiID *int64) (RecapSummary, error) {
	counts := map[string]int{
		models.EntityTenant:   0,
		models.EntityAset:     0,
		models.EntityLokasi:   0,
		models.EntityUtilitas: 0,
	}

	masterQuery := model.Query[models.MasterRecord]().WhereEq("status", models.MasterPublished)
	if instansiID != nil {
		masterQuery = masterQuery.WhereEq("instansi_id", *instansiID)
	}
	masters, err := masterQuery.Get(r)
	if err != nil {
		return RecapSummary{}, err
	}
	for _, m := range masters {
		if _, ok := counts[m.EntityType]; ok {
			counts[m.EntityType]++
		}
	}

	var instansiName *string
	if instansiID != nil {
		inst, err := model.Find[models.Instansi](r, *instansiID)
		if err == nil {
			instansiName = &inst.Name
		}
	}

	divQuery := model.Query[models.Divisi]().WhereEq("is_active", true).OrderBy("code").OrderBy("id")
	if instansiID != nil {
		divQuery = divQuery.WhereEq("instansi_id", *instansiID)
	}
	divisis, err := divQuery.Get(r)
	if err != nil {
		return RecapSummary{}, err
	}

	batchQuery := model.Query[models.ImportBatch]().WhereEq("period_month", periodMonth)
	if instansiID != nil {
		batchQuery = batchQuery.WhereEq("instansi_id", *instansiID)
	}
	batches, err := batchQuery.Get(r)
	if err != nil {
		return RecapSummary{}, err
	}

	batchDivisi := make(map[int64]int64, len(batches))
	batchIDs := make([]any, 0, len(batches))
	submittedBatchesByDivisi := make(map[int64]int)
	for _, b := range batches {
		batchDivisi[b.ID] = b.DivisiID
		batchIDs = append(batchIDs, b.ID)
		if b.Status != models.BatchDraft {
			submittedBatchesByDivisi[b.DivisiID]++
		}
	}

	totalRowsByDivisi := make(map[int64]int)
	publishedRowsByDivisi := make(map[int64]int)
	pendingOrDisputedByDivisi := make(map[int64]int)

	if len(batchIDs) > 0 {
		rows, err := model.Query[models.SubmissionRow]().WhereIn("batch_id", batchIDs).Get(r)
		if err != nil {
			return RecapSummary{}, err
		}
		for _, row := range rows {
			divID := batchDivisi[row.BatchID]
			totalRowsByDivisi[divID]++
			switch row.ReconciliationStatus {
			case models.ReconcilePublished:
				publishedRowsByDivisi[divID]++
			case models.ReconcileRejected:
				// Rejected rows do not block period completion.
			default:
				pendingOrDisputedByDivisi[divID]++
			}
		}
	}

	divisions := make([]RecapDivisionSummary, 0, len(divisis))
	overallComplete := len(divisis) > 0
	for _, d := range divisis {
		submitted := submittedBatchesByDivisi[d.ID]
		pending := pendingOrDisputedByDivisi[d.ID]
		complete := submitted > 0 && pending == 0
		if !complete {
			overallComplete = false
		}
		divisions = append(divisions, RecapDivisionSummary{
			DivisiID:         d.ID,
			DivisiCode:       d.Code,
			DivisiName:       d.Name,
			SubmittedBatches: submitted,
			TotalRows:        totalRowsByDivisi[d.ID],
			PublishedRows:    publishedRowsByDivisi[d.ID],
			ConflictRows:     pending,
			IsComplete:       complete,
		})
	}

	statusLabel := "Belum lengkap"
	if overallComplete {
		statusLabel = "Lengkap"
	}

	return RecapSummary{
		PeriodMonth:  periodMonth,
		InstansiID:   instansiID,
		InstansiName: instansiName,
		IsComplete:   overallComplete,
		StatusLabel:  statusLabel,
		Counts:       counts,
		Divisions:    divisions,
	}, nil
}
