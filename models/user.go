package models

import (
	"context"
	"slices"
	"strconv"
	"time"

	"go.laravel.com/auth"
)

type Role string

const (
	RolePicDivisi Role = "pic_divisi"
	RolePicMaster Role = "pic_master"
	RoleAdmin     Role = "admin"
	RoleTI        Role = "ti"
)

type User struct {
	ID               int64      `json:"id"`
	Name             string     `json:"name"`
	Email            string     `json:"email"`
	EmailVerifiedAt  *time.Time `json:"email_verified_at"`
	Password         string     `json:"-"`
	RememberToken    *string    `json:"-"`
	Role             Role       `json:"role" db:",default"`
	InstansiID       *int64     `json:"instansi_id"`
	DivisiID         *int64     `json:"divisi_id"`
	CanViewSensitive bool       `json:"can_view_sensitive" db:",default"`
	IsActive         bool       `json:"is_active"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`

	Instansi *Instansi `json:"instansi,omitzero" model:"belongs_to"`
	Divisi   *Divisi   `json:"divisi,omitzero" model:"belongs_to"`
}

func (u User) IsTI() bool {
	return u.Role == RoleTI
}

func (u User) IsAdminOrTI() bool {
	return u.Role == RoleAdmin || u.Role == RoleTI
}

func (u User) HasRole(roles ...Role) bool {
	return slices.Contains(roles, u.Role)
}

func (u User) AuthIdentifier() string {
	return strconv.FormatInt(u.ID, 10)
}

func (u User) AuthPassword() string {
	return u.Password
}

func (u User) AuthRememberToken() string {
	if u.RememberToken == nil {
		return ""
	}

	return *u.RememberToken
}

func CurrentUser(ctx context.Context) *User {
	return auth.User[User](ctx)
}
