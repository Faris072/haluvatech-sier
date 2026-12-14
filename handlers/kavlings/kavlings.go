package kavlings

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

type KavlingFilters struct {
	Search string `json:"search"`
	Status string `json:"status"`
	Sort   string `json:"sort"`
	Dir    string `json:"dir"`
}

type StoreKavling struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       string  `json:"code"`
	Name       *string `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (StoreKavling) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreKavling) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(64)),
		rule.Field(&f.Name, rule.Max(255)),
	)
}

type UpdateKavling struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       string  `json:"code"`
	Name       *string `json:"name"`
	IsActive   bool    `json:"is_active"`

	kavling models.Kavling
}

func (UpdateKavling) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateKavling) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(64)),
		rule.Field(&f.Name, rule.Max(255)),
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

func kavlingUsageCount(r *web.Request, kavlingID int64) (int64, error) {
	rows, err := model.Query[models.SubmissionRow]().WhereEq("kavling_id", kavlingID).Count(r)
	if err != nil {
		return 0, err
	}
	masters, err := model.Query[models.MasterRecord]().WhereEq("kavling_id", kavlingID).Count(r)
	if err != nil {
		return 0, err
	}
	return int64(rows + masters), nil
}

func checkDuplicateKavlingCode(r *web.Request, code string, ignoreID int64) *web.Response {
	norm := normalizeCodeKey(code)
	allKavlings, err := model.Query[models.Kavling]().Get(r)
	if err != nil {
		return web.Fail(err)
	}
	for _, existing := range allKavlings {
		if ignoreID > 0 && existing.ID == ignoreID {
			continue
		}
		if normalizeCodeKey(existing.Code) == norm {
			if !existing.IsActive {
				return web.Invalid("code", fmt.Sprintf("Kode '%s' sudah digunakan oleh kavling yang diarsipkan. Aktifkan kembali data tersebut.", strings.TrimSpace(code)))
			}
			return web.Invalid("code", "Kode kavling sudah digunakan.")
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

	filters, err := r.Query[KavlingFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Kavling]().With("instansi")
	switch filters.Status {
	case "active":
		query = query.WhereEq("is_active", true)
	case "archived":
		query = query.WhereEq("is_active", false)
	}
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Kavling]) *model.Builder[models.Kavling] {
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

	kavlings, err := query.OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	usageMap := make(map[int64]int64)
	for _, k := range kavlings.Items() {
		if cnt, err := kavlingUsageCount(r, k.ID); err == nil {
			usageMap[k.ID] = cnt
		}
	}

	return inertia.Render("Kavling/Index", inertia.Props{
		"kavlings": kavlings,
		"usageMap": usageMap,
		"filters":  filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreKavling]()
	if err != nil {
		return web.Fail(err)
	}

	code := strings.TrimSpace(form.Code)
	if resp := checkDuplicateKavlingCode(r, code, 0); resp != nil {
		return resp
	}

	if form.InstansiID == nil || *form.InstansiID == 0 {
		id, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.Invalid("instansi_id", err.Error())
		}
		form.InstansiID = &id
	}

	var namePtr *string
	if form.Name != nil && strings.TrimSpace(*form.Name) != "" {
		trimmed := strings.TrimSpace(*form.Name)
		namePtr = &trimmed
	}

	kavling := models.Kavling{
		InstansiID: form.InstansiID,
		Code:       code,
		Name:       namePtr,
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &kavling); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.created", "kavling", &kavling.ID, nil, map[string]any{
		"code":      kavling.Code,
		"name":      kavling.Name,
		"is_active": kavling.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil ditambahkan.")
	return web.Back()
}

func Update(r *web.Request) *web.Response {
	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateKavling{kavling: kavling}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	code := strings.TrimSpace(form.Code)
	if resp := checkDuplicateKavlingCode(r, code, kavling.ID); resp != nil {
		return resp
	}

	instID := form.InstansiID
	if instID == nil || *instID == 0 {
		instID = kavling.InstansiID
	}

	var namePtr *string
	if form.Name != nil && strings.TrimSpace(*form.Name) != "" {
		trimmed := strings.TrimSpace(*form.Name)
		namePtr = &trimmed
	}

	oldValues := map[string]any{
		"code":      kavling.Code,
		"name":      kavling.Name,
		"is_active": kavling.IsActive,
	}

	if err := model.Update(r, &kavling, db.Values{
		"instansi_id": instID,
		"code":        code,
		"name":        namePtr,
		"is_active":   form.IsActive,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.updated", "kavling", &kavling.ID, oldValues, map[string]any{
		"code":      code,
		"name":      namePtr,
		"is_active": form.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil diperbarui.")
	return web.Back()
}

func Archive(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	var form ArchiveConfirmForm
	_ = r.BindInto(&form)
	usageCount, err := kavlingUsageCount(r, kavling.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 && !form.ConfirmUnderstood {
		return web.Invalid("confirm_understood", "Centang konfirmasi pemahaman konsekuensi pengarsipan terlebih dahulu.")
	}

	oldActive := kavling.IsActive
	if err := model.Update(r, &kavling, db.Values{"is_active": false}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.archived", "kavling", &kavling.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active":   false,
		"usage_count": usageCount,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil diarsipkan.")
	return web.Back()
}

func Activate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	oldActive := kavling.IsActive
	if err := model.Update(r, &kavling, db.Values{"is_active": true}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.activated", "kavling", &kavling.ID, map[string]any{
		"is_active": oldActive,
	}, map[string]any{
		"is_active": true,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil diaktifkan kembali.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	usageCount, err := kavlingUsageCount(r, kavling.ID)
	if err != nil {
		return web.Fail(err)
	}
	if usageCount > 0 {
		return web.Invalid("delete", "Kavling sudah digunakan dalam pengajuan atau data terbit dan tidak dapat dihapus permanen. Gunakan Arsipkan Kavling.")
	}

	var form DeleteConfirmForm
	_ = r.BindInto(&form)
	confirmCode := strings.TrimSpace(form.ConfirmCode)
	if confirmCode == "" && r.URL != nil {
		confirmCode = strings.TrimSpace(r.URL.Query().Get("confirm_code"))
	}
	if r.Header.Get("X-Inertia") != "" || confirmCode != "" {
		if confirmCode != kavling.Code {
			return web.Invalid("confirm_code", fmt.Sprintf("Ketik kode kavling '%s' dengan tepat untuk mengonfirmasi penghapusan permanen.", kavling.Code))
		}
	}

	oldValues := map[string]any{
		"code": kavling.Code,
		"name": kavling.Name,
	}

	if err := model.Delete(r, &kavling); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.deleted", "kavling", &kavling.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil dihapus permanen.")
	return web.Back()
}
