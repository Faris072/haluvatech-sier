package adminviews

import (
	"strconv"
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
	"app/policies"
)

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
