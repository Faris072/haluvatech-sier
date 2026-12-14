package tenants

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

type TenantFilters struct {
	Search string `json:"search"`
	Status string `json:"status"`
	Sort   string `json:"sort"`
	Dir    string `json:"dir"`
}

type StoreTenant struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       *string `json:"code"`
	Name       string  `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (StoreTenant) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreTenant) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Max(64)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type UpdateTenant struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       *string `json:"code"`
	Name       string  `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (UpdateTenant) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateTenant) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Max(64)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type ArchiveConfirmForm struct {
	ConfirmUnderstood bool `json:"confirm_understood"`
}

type DeleteConfirmForm struct {
	ConfirmCode string `json:"confirm_code"`
}

func normalizeCodeKey(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}

func tenantUsageCount(r *web.Request, tenantID int64) (int64, error) {
	rows, err := model.Query[models.SubmissionRow]().WhereEq("tenant_id", tenantID).Count(r)
	if err != nil {
		return 0, err
	}
	masters, err := model.Query[models.MasterRecord]().WhereEq("tenant_id", tenantID).Count(r)
	if err != nil {
		return 0, err
	}
	return int64(rows + masters), nil
}

func checkDuplicateTenantCode(r *web.Request, codePtr *string, ignoreID int64) *web.Response {
	if codePtr == nil || strings.TrimSpace(*codePtr) == "" {
		return nil
	}
	norm := normalizeCodeKey(*codePtr)
	allTenants, err := model.Query[models.Tenant]().Get(r)
	if err != nil {
		return web.Fail(err)
	}
	for _, existing := range allTenants {
		if ignoreID > 0 && existing.ID == ignoreID {
			continue
		}
		if existing.Code != nil && normalizeCodeKey(*existing.Code) == norm {
			if !existing.IsActive {
				return web.Invalid("code", fmt.Sprintf("Kode '%s' sudah digunakan oleh tenant yang diarsipkan (%s). Aktifkan kembali data tersebut.", strings.TrimSpace(*codePtr), existing.Name))
			}
			return web.Invalid("code", "Kode tenant sudah digunakan.")
		}
	}
	return nil
}

func defaultInstansiID(r *web.Request) (*int64, error) {
	inst, err := model.Query[models.Instansi]().WhereEq("code", "SIER").First(r)
	if err == nil {
		id := inst.ID
		return &id, nil
	}
	first, err := model.Query[models.Instansi]().OrderBy("id").First(r)
	if err != nil {
		return nil, err
	}
	id := first.ID
	return &id, nil
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[TenantFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Tenant]().With("instansi")
	switch filters.Status {
	case "active":
		query = query.WhereEq("is_active", true)
	case "archived":
		query = query.WhereEq("is_active", false)
	}
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Tenant]) *model.Builder[models.Tenant] {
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

	tenants, err := query.OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	usageMap := make(map[int64]int64)
	for _, t := range tenants.Items() {
		if cnt, err := tenantUsageCount(r, t.ID); err == nil {
			usageMap[t.ID] = cnt
		}
	}

	return inertia.Render("Tenant/Index", inertia.Props{
		"tenants":  tenants,
		"usageMap": usageMap,
		"filters":  filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreTenant]()
	if err != nil {
		return web.Fail(err)
	}

	if form.InstansiID == nil || *form.InstansiID == 0 {
		id, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.Invalid("instansi_id", err.Error())
		}
		form.InstansiID = &id
	}

	var codePtr *string
	if form.Code != nil && strings.TrimSpace(*form.Code) != "" {
		trimmed := strings.TrimSpace(*form.Code)
		codePtr = &trimmed
	}
	if resp := checkDuplicateTenantCode(r, codePtr, 0); resp != nil {
		return resp
	}

	tenant := models.Tenant{
		InstansiID: form.InstansiID,
		Code:       codePtr,
		Name:       strings.TrimSpace(form.Name),
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &tenant); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.created", "tenant", &tenant.ID, nil, map[string]any{
		"code":      tenant.Code,
		"name":      tenant.Name,
		"is_active": tenant.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil ditambahkan.")
	return web.Back()
}

func Update(r *web.Request) *web.Response {
	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[UpdateTenant]()
	if err != nil {
		return web.Fail(err)
	}

	instID := form.InstansiID
	if instID == nil || *instID == 0 {
		instID = tenant.InstansiID
	}

	var codePtr *string
	if form.Code != nil && strings.TrimSpace(*form.Code) != "" {
		trimmed := strings.TrimSpace(*form.Code)
		codePtr = &trimmed
	}
	if resp := checkDuplicateTenantCode(r, codePtr, tenant.ID); resp != nil {
		return resp
	}

	oldValues := map[string]any{
		"code":      tenant.Code,
		"name":      tenant.Name,
		"is_active": tenant.IsActive,
	}

	if err := model.Update(r, &tenant, db.Values{
		"instansi_id": instID,
		"code":        codePtr,
		"name":        strings.TrimSpace(form.Name),
		"is_active":   form.IsActive,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.updated", "tenant", &tenant.ID, oldValues, map[string]any{
		"code":      codePtr,
		"name":      strings.TrimSpace(form.Name),
		"is_active": form.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil diperbarui.")
	return web.Back()
}

func Archive(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	var form ArchiveConfirmForm
	_ = r.BindInto(&form)
	usageCount, err := tenantUsageCount(r, tenant.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 && !form.ConfirmUnderstood {
		return web.Invalid("confirm_understood", "Centang konfirmasi pemahaman konsekuensi pengarsipan terlebih dahulu.")
	}

	oldActive := tenant.IsActive
	if err := model.Update(r, &tenant, db.Values{"is_active": false}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.archived", "tenant", &tenant.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active":   false,
		"usage_count": usageCount,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil diarsipkan.")
	return web.Back()
}

func Activate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	oldActive := tenant.IsActive
	if err := model.Update(r, &tenant, db.Values{"is_active": true}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.activated", "tenant", &tenant.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active": true,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil diaktifkan kembali.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	usageCount, err := tenantUsageCount(r, tenant.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 {
		return web.Invalid("delete", "Tenant sudah digunakan dalam pengajuan atau data terbit dan tidak dapat dihapus permanen. Gunakan Arsipkan Tenant.")
	}

	expectedConfirm := tenant.Name
	if tenant.Code != nil && strings.TrimSpace(*tenant.Code) != "" {
		expectedConfirm = strings.TrimSpace(*tenant.Code)
	}
	var form DeleteConfirmForm
	_ = r.BindInto(&form)
	confirmCode := strings.TrimSpace(form.ConfirmCode)
	if confirmCode == "" && r.URL != nil {
		confirmCode = strings.TrimSpace(r.URL.Query().Get("confirm_code"))
	}
	if r.Header.Get("X-Inertia") != "" || confirmCode != "" {
		if confirmCode != expectedConfirm {
			return web.Invalid("confirm_code", fmt.Sprintf("Ketik '%s' dengan tepat untuk mengonfirmasi penghapusan permanen.", expectedConfirm))
		}
	}

	oldValues := map[string]any{
		"code": tenant.Code,
		"name": tenant.Name,
	}

	if err := model.Delete(r, &tenant); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.deleted", "tenant", &tenant.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil dihapus permanen.")
	return web.Back()
}
