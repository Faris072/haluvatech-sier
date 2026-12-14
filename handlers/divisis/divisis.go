package divisis

import (
	"fmt"
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type DivisiFilters struct {
	Search     string `json:"search"`
	InstansiID *int64 `json:"instansi_id"`
	Status     string `json:"status"`
	Sort       string `json:"sort"`
	Dir        string `json:"dir"`
}

type DivisiWithUsage struct {
	models.Divisi
	UsageCount int64 `json:"usage_count"`
}

type StoreDivisi struct {
	InstansiID int64  `json:"instansi_id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	IsActive   bool   `json:"is_active"`
}

func (StoreDivisi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreDivisi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.Code, rule.Required, rule.Max(32)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type UpdateDivisi struct {
	InstansiID int64  `json:"instansi_id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	IsActive   bool   `json:"is_active"`

	divisi models.Divisi
}

func (UpdateDivisi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateDivisi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.InstansiID, rule.Required, model.Exists[models.Instansi]()),
		rule.Field(&f.Code, rule.Required, rule.Max(32)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type ArchiveConfirmForm struct {
	ConfirmUnderstood bool `json:"confirm_understood"`
}

func (ArchiveConfirmForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

type DeleteConfirmForm struct {
	ConfirmCode string `json:"confirm_code"`
}

func (DeleteConfirmForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func normalizeCodeKey(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}

func divisiUsageCount(r *web.Request, divisiID int64) (int64, error) {
	batches, err := model.Query[models.ImportBatch]().WhereEq("divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	users, err := model.Query[models.User]().WhereEq("divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	masters, err := model.Query[models.MasterRecord]().WhereEq("owner_divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	rows, err := model.Query[models.SubmissionRow]().WhereEq("divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	reminders, err := model.Query[models.PeriodReminder]().WhereEq("divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	cols, err := model.Query[models.DataDictionaryColumn]().WhereEq("owner_divisi_id", divisiID).Count(r)
	if err != nil {
		return 0, err
	}
	return int64(batches + users + masters + rows + reminders + cols), nil
}

func checkDuplicateDivisiCode(r *web.Request, instansiID int64, code string, ignoreID int64) *web.Response {
	norm := normalizeCodeKey(code)
	existingList, err := model.Query[models.Divisi]().WhereEq("instansi_id", instansiID).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	for _, existing := range existingList {
		if ignoreID > 0 && existing.ID == ignoreID {
			continue
		}
		if normalizeCodeKey(existing.Code) == norm {
			if !existing.IsActive {
				return web.Invalid("code", fmt.Sprintf("Kode '%s' sudah digunakan oleh divisi yang diarsipkan (%s). Aktifkan kembali divisi tersebut.", strings.TrimSpace(code), existing.Name))
			}
			return web.Invalid("code", "Kode divisi sudah digunakan pada instansi ini.")
		}
	}
	return nil
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[DivisiFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Divisi]().With("instansi")
	if filters.InstansiID != nil && *filters.InstansiID > 0 {
		query = query.WhereEq("instansi_id", *filters.InstansiID)
	}
	switch filters.Status {
	case "active":
		query = query.WhereEq("is_active", true)
	case "archived":
		query = query.WhereEq("is_active", false)
	}
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Divisi]) *model.Builder[models.Divisi] {
			return q.WhereLike("code", pattern, false).OrWhereLike("name", pattern, false)
		})
	}

	switch filters.Sort {
	case "code":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderByDesc("code")
		} else {
			query = query.OrderBy("code")
		}
	case "name":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderByDesc("name")
		} else {
			query = query.OrderBy("name")
		}
	case "status":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderBy("is_active")
		} else {
			query = query.OrderByDesc("is_active")
		}
	}

	divisis, err := query.OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	usageMap := make(map[int64]int64)
	for _, d := range divisis.Items() {
		if cnt, err := divisiUsageCount(r, d.ID); err == nil {
			usageMap[d.ID] = cnt
		}
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Divisi/Index", inertia.Props{
		"divisis":   divisis,
		"usageMap":  usageMap,
		"instansis": instansis,
		"filters":   filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreDivisi]()
	if err != nil {
		return web.Fail(err)
	}

	instansiID := form.InstansiID
	if instansiID <= 0 {
		defaultID, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.Invalid("instansi_id", err.Error())
		}
		instansiID = defaultID
	}

	code := strings.TrimSpace(form.Code)
	if resp := checkDuplicateDivisiCode(r, instansiID, code, 0); resp != nil {
		return resp
	}

	divisi := models.Divisi{
		InstansiID: instansiID,
		Code:       code,
		Name:       strings.TrimSpace(form.Name),
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &divisi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.created", "divisi", &divisi.ID, nil, map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Divisi berhasil ditambahkan.")

	return web.Back()
}

func Update(r *web.Request) *web.Response {
	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateDivisi{divisi: divisi}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	instansiID := form.InstansiID
	if instansiID <= 0 {
		instansiID = divisi.InstansiID
	}
	code := strings.TrimSpace(form.Code)
	if resp := checkDuplicateDivisiCode(r, instansiID, code, divisi.ID); resp != nil {
		return resp
	}

	oldValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}

	divisi.InstansiID = form.InstansiID
	divisi.Code = code
	divisi.Name = strings.TrimSpace(form.Name)
	divisi.IsActive = form.IsActive
	if err := model.Save(r, &divisi); err != nil {
		return web.Fail(err)
	}

	newValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}
	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.updated", "divisi", &divisi.ID, oldValues, newValues, nil)

	inertia.Flash(r, "toast", "Divisi berhasil diperbarui.")

	return web.Back()
}

func Archive(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	var form ArchiveConfirmForm
	_ = r.BindInto(&form)
	usageCount, err := divisiUsageCount(r, divisi.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 && !form.ConfirmUnderstood {
		return web.Invalid("confirm_understood", "Centang konfirmasi pemahaman konsekuensi pengarsipan terlebih dahulu.")
	}

	oldActive := divisi.IsActive
	if err := model.Update(r, &divisi, db.Values{"is_active": false}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.archived", "divisi", &divisi.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active":   false,
		"usage_count": usageCount,
	}, nil)

	inertia.Flash(r, "toast", "Divisi berhasil diarsipkan.")
	return web.Back()
}

func Activate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	oldActive := divisi.IsActive
	if err := model.Update(r, &divisi, db.Values{"is_active": true}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.activated", "divisi", &divisi.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active": true,
	}, nil)

	inertia.Flash(r, "toast", "Divisi berhasil diaktifkan kembali.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	usageCount, err := divisiUsageCount(r, divisi.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 {
		return web.Invalid("delete", "Divisi memiliki riwayat pengajuan, pengguna, atau data terkait dan tidak dapat dihapus permanen. Gunakan Arsipkan Divisi.")
	}

	var form DeleteConfirmForm
	_ = r.BindInto(&form)
	confirmCode := strings.TrimSpace(form.ConfirmCode)
	if confirmCode == "" && r.URL != nil {
		confirmCode = strings.TrimSpace(r.URL.Query().Get("confirm_code"))
	}
	if r.Header.Get("X-Inertia") != "" || confirmCode != "" {
		if confirmCode != divisi.Code {
			return web.Invalid("confirm_code", fmt.Sprintf("Ketik kode divisi '%s' dengan tepat untuk mengonfirmasi penghapusan permanen.", divisi.Code))
		}
	}

	oldValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}

	if err := model.Delete(r, &divisi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.deleted", "divisi", &divisi.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Divisi berhasil dihapus permanen.")

	return web.Back()
}
