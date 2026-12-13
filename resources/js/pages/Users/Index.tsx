import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    Checkbox as HaluvaCheckbox,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Pencil, Plus, Search, UserX } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
import {
    type Divisi,
    type Instansi,
    type Paginator,
    ROLE_LABELS,
    type Role,
    type SharedProps,
    type User,
} from '@/types';

const ROLE_DESCRIPTIONS: Record<Role, string> = {
    pic_divisi: 'Mengunggah laporan divisi, melengkapi wizard pemetaan kolom, serta mengirim bukti klarifikasi.',
    pic_master: 'Memeriksa pengajuan divisi, menangani konflik rekonsiliasi, dan menerbitkan data ke data bersama.',
    admin: 'Mengelola organisasi, templat dokumen, kamus data, pengguna, serta memantau laporan tanpa aksi mutasi pengajuan.',
    ti: 'Akses penuh seluruh fitur sistem termasuk konfigurasi templat, manajemen pengguna TI, pengajuan, dan rekonsiliasi.',
};

interface UsersIndexProps {
    users: Paginator<User>;
    instansis: Instansi[];
    divisis: Divisi[];
    filters?: {
        search?: string;
        role?: string;
        instansi_id?: string;
    };
}

const ALL_ROLES: Role[] = ['pic_divisi', 'pic_master', 'admin', 'ti'];

export default function Index({ users, instansis, divisis, filters }: UsersIndexProps) {
    const { props } = usePage<SharedProps>();
    const currentUser = props.auth?.user;
    const isTI = currentUser?.role === 'ti';

    const [search, setSearch] = useState(filters?.search ?? '');
    const [roleFilter, setRoleFilter] = useState(filters?.role ?? 'all');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id ?? 'all');
    const [viewTab, setViewTab] = useState<'all' | 'admin'>('all');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<User | null>(null);
    const [deactivating, setDeactivating] = useState<User | null>(null);

    const hasActiveFilters = Boolean(
        filters?.search ||
        (filters?.role && filters.role !== 'all') ||
        (filters?.instansi_id && filters.instansi_id !== 'all') ||
        viewTab === 'admin',
    );

    const form = useForm({
        name: '',
        email: '',
        password: '',
        role: 'pic_divisi' as Role,
        instansi_id: 'none',
        divisi_id: 'none',
        can_view_sensitive: false,
        is_active: true,
    });

    const filteredDivisis =
        form.data.instansi_id === 'none' ? [] : divisis.filter((d) => String(d.instansi_id) === form.data.instansi_id);

    const applyFilters = (nextSearch: string, nextRole: string, nextInstansi: string) => {
        router.get(
            '/users',
            {
                search: nextSearch || undefined,
                role: nextRole !== 'all' ? nextRole : undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilters(search, roleFilter, instansiFilter);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            name: '',
            email: '',
            password: '',
            role: 'pic_divisi',
            instansi_id: 'none',
            divisi_id: 'none',
            can_view_sensitive: false,
            is_active: true,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: User) => {
        setEditing(item);
        form.setData({
            name: item.name,
            email: item.email,
            password: '',
            role: item.role,
            instansi_id: item.instansi_id ? String(item.instansi_id) : 'none',
            divisi_id: item.divisi_id ? String(item.divisi_id) : 'none',
            can_view_sensitive: item.can_view_sensitive,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const handleInstansiChange = (value: string) => {
        form.setData((prev) => ({
            ...prev,
            instansi_id: value,
            divisi_id: 'none',
        }));
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        const payload = {
            name: form.data.name,
            email: form.data.email,
            password: form.data.password || undefined,
            role: form.data.role,
            instansi_id: form.data.instansi_id === 'none' ? null : Number(form.data.instansi_id),
            divisi_id: form.data.divisi_id === 'none' ? null : Number(form.data.divisi_id),
            can_view_sensitive: form.data.can_view_sensitive,
            is_active: form.data.is_active,
        };

        if (editing) {
            router.put(`/users/${editing.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
                onError: (errs) => form.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post('/users', payload, {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
            onError: (errs) => form.setError(errs as Record<string, string>),
        });
    };

    const confirmDeactivate = () => {
        if (!deactivating) return;
        router.delete(`/users/${deactivating.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeactivating(null),
        });
    };

    const availableRoles = isTI ? ALL_ROLES : ALL_ROLES.filter((r) => r !== 'ti');
    const displayedUsers =
        viewTab === 'admin' ? users.data.filter((u) => u.role === 'admin' || u.role === 'ti') : users.data;

    return (
        <AppLayout title="Manajemen Pengguna">
            <Head title="Manajemen Pengguna" />

            <HaluvaPageHeader
                title="Manajemen Pengguna"
                description="Kelola akun pengguna, peran dan hak akses, izin data sensitif, serta unit organisasi."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                        <Plus className="size-3.5" />
                        Tambah Pengguna
                    </HaluvaButton>
                }
            />

            {/* Filter & Search Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                    <HaluvaButton
                        size="sm"
                        variant={viewTab === 'all' ? 'primary' : 'secondary'}
                        onClick={() => setViewTab('all')}
                    >
                        Semua Pengguna
                    </HaluvaButton>
                    <HaluvaButton
                        size="sm"
                        variant={viewTab === 'admin' ? 'primary' : 'secondary'}
                        onClick={() => {
                            setViewTab('admin');
                            if (roleFilter !== 'all' && roleFilter !== 'admin' && roleFilter !== 'ti') {
                                setRoleFilter('all');
                                applyFilters(search, 'all', instansiFilter);
                            }
                        }}
                    >
                        Admin &amp; TI
                    </HaluvaButton>
                </div>

                <SearchableSelect
                    value={roleFilter}
                    onValueChange={(value) => {
                        setRoleFilter(value);
                        applyFilters(search, value, instansiFilter);
                    }}
                    pinnedOptions={[{ value: 'all', label: 'Semua Peran' }]}
                    options={ALL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                    placeholder="Semua Peran"
                    className="w-40"
                />

                <SearchableSelect
                    value={instansiFilter}
                    onValueChange={(value) => {
                        setInstansiFilter(value);
                        applyFilters(search, roleFilter, value);
                    }}
                    pinnedOptions={[{ value: 'all', label: 'Semua Kawasan / Instansi' }]}
                    options={instansis.map((ins) => ({
                        value: String(ins.id),
                        label: `${ins.code} — ${ins.name}`,
                    }))}
                    searchEndpoint="/lookups/instansis"
                    placeholder="Semua Kawasan / Instansi"
                    className="w-52"
                />

                <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari nama atau email..."
                            className="haluva-control w-48 pl-8"
                        />
                    </div>
                    <HaluvaButton type="submit" variant="secondary" size="md">
                        Cari
                    </HaluvaButton>
                </form>

                {hasActiveFilters && (
                    <HaluvaButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setSearch('');
                            setRoleFilter('all');
                            setInstansiFilter('all');
                            setViewTab('all');
                            applyFilters('', 'all', 'all');
                        }}
                    >
                        Reset Filter
                    </HaluvaButton>
                )}
            </div>

            {displayedUsers.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasActiveFilters ? 'Pencarian tidak ditemukan' : 'Belum ada pengguna'}
                        description={
                            hasActiveFilters
                                ? 'Tidak ada pengguna yang cocok dengan pencarian atau filter yang dipilih.'
                                : 'Tambahkan pengguna pertama untuk memberikan akses ke SIER Data Hub.'
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Pengguna"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(displayedUsers.length)} dari {formatNumber(users.total)}{' '}
                                pengguna
                            </HaluvaText>
                            <Pagination paginator={users} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Nama &amp; Email</th>
                            <th scope="col">Peran</th>
                            <th scope="col">Kawasan &amp; Divisi</th>
                            <th scope="col">Data Sensitif</th>
                            <th scope="col">Status</th>
                            <th scope="col" className="text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {displayedUsers.map((item) => {
                            const canModify = isTI || item.role !== 'ti';
                            const isSelf = item.id === currentUser?.id;
                            return (
                                <tr key={item.id}>
                                    <td>
                                        <div className="font-medium">{item.name}</div>
                                        <div className="text-xs text-[var(--haluva-muted-text)]">{item.email}</div>
                                    </td>
                                    <td>
                                        <HaluvaBadge variant={item.role === 'ti' ? 'info' : 'neutral'}>
                                            {ROLE_LABELS[item.role] ?? item.role}
                                        </HaluvaBadge>
                                    </td>
                                    <td className="text-xs">
                                        <div className="font-medium">{item.instansi?.code ?? '—'}</div>
                                        <div className="text-[var(--haluva-muted-text)]">
                                            {item.divisi ? `${item.divisi.code} — ${item.divisi.name}` : '—'}
                                        </div>
                                    </td>
                                    <td>
                                        <HaluvaBadge variant={item.can_view_sensitive ? 'warning' : 'neutral'}>
                                            {item.can_view_sensitive ? 'Diizinkan' : 'Standar'}
                                        </HaluvaBadge>
                                    </td>
                                    <td>
                                        <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                            {item.is_active ? 'Aktif' : 'Nonaktif'}
                                        </HaluvaBadge>
                                    </td>
                                    <td className="text-right whitespace-nowrap">
                                        <div className="flex justify-end gap-1">
                                            <IconTooltip
                                                label={canModify ? 'Edit pengguna' : 'Tidak dapat mengubah akun TI'}
                                            >
                                                <HaluvaButton
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled={!canModify}
                                                    onClick={() => openEdit(item)}
                                                    aria-label={`Edit ${item.name}`}
                                                >
                                                    <Pencil className="size-3.5" />
                                                </HaluvaButton>
                                            </IconTooltip>
                                            <IconTooltip
                                                label={
                                                    isSelf
                                                        ? 'Tidak dapat menonaktifkan akun sendiri'
                                                        : !item.is_active
                                                          ? 'Akun sudah nonaktif'
                                                          : 'Nonaktifkan pengguna'
                                                }
                                            >
                                                <HaluvaButton
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled={!canModify || isSelf || !item.is_active}
                                                    onClick={() => setDeactivating(item)}
                                                    aria-label={`Nonaktifkan ${item.name}`}
                                                >
                                                    <UserX className="size-3.5 text-[var(--haluva-danger-text)]" />
                                                </HaluvaButton>
                                            </IconTooltip>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </HaluvaDataGrid>
            )}

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Pengguna' : 'Tambah Pengguna'}</DialogTitle>
                        <DialogDescription>
                            Atur identitas, peran dan hak akses, serta unit organisasi pengguna.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <HaluvaInput
                                id="user-name"
                                label="Nama Lengkap"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                error={form.errors.name}
                                required
                            />
                            <HaluvaInput
                                id="user-email"
                                label="Email"
                                type="email"
                                value={form.data.email}
                                onChange={(e) => form.setData('email', e.target.value)}
                                error={form.errors.email}
                                required
                            />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="user-password">
                                    {editing ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi'}
                                </Label>
                                <PasswordInput
                                    id="user-password"
                                    value={form.data.password}
                                    onChange={(e) => form.setData('password', e.target.value)}
                                    required={!editing}
                                    placeholder={editing ? 'Kosongkan jika tidak diubah' : 'Minimal 8 karakter'}
                                    aria-invalid={Boolean(form.errors.password)}
                                />
                                {form.errors.password && (
                                    <p className="text-xs text-destructive">{form.errors.password}</p>
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <Label>Peran dan Hak Akses</Label>
                                <SearchableSelect
                                    value={form.data.role}
                                    onValueChange={(value) => form.setData('role', value as Role)}
                                    options={availableRoles.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                                    placeholder="Pilih peran"
                                />
                                {form.errors.role && <p className="text-xs text-destructive">{form.errors.role}</p>}
                            </div>
                        </div>

                        {form.data.role && ROLE_DESCRIPTIONS[form.data.role] && (
                            <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                                <span className="font-semibold text-foreground">
                                    Hak akses {ROLE_LABELS[form.data.role]}:
                                </span>{' '}
                                {ROLE_DESCRIPTIONS[form.data.role]}
                            </div>
                        )}

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Kawasan / Instansi</Label>
                                <SearchableSelect
                                    value={form.data.instansi_id}
                                    onValueChange={handleInstansiChange}
                                    pinnedOptions={[{ value: 'none', label: 'Tidak terikat kawasan / instansi' }]}
                                    options={instansis.map((ins) => ({
                                        value: String(ins.id),
                                        label: `${ins.code} — ${ins.name}`,
                                    }))}
                                    searchEndpoint="/lookups/instansis"
                                    placeholder="Pilih kawasan / instansi"
                                />
                                {form.errors.instansi_id && (
                                    <p className="text-xs text-destructive">{form.errors.instansi_id}</p>
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <Label>Divisi</Label>
                                <SearchableSelect
                                    value={form.data.divisi_id}
                                    onValueChange={(value) => form.setData('divisi_id', value)}
                                    disabled={form.data.instansi_id === 'none'}
                                    pinnedOptions={[{ value: 'none', label: 'Tidak terikat divisi' }]}
                                    options={filteredDivisis.map((div) => ({
                                        value: String(div.id),
                                        label: `${div.code} — ${div.name}`,
                                    }))}
                                    searchEndpoint="/lookups/divisis"
                                    searchParams={{
                                        instansi_id:
                                            form.data.instansi_id !== 'none' ? form.data.instansi_id : undefined,
                                    }}
                                    placeholder="Pilih divisi"
                                />
                                {form.errors.divisi_id && (
                                    <p className="text-xs text-destructive">{form.errors.divisi_id}</p>
                                )}
                            </div>
                        </div>

                        <div className="space-y-2.5">
                            <HaluvaCheckbox
                                variant="card"
                                checked={form.data.can_view_sensitive}
                                onChange={(e) => form.setData('can_view_sensitive', e.target.checked)}
                                label="Izinkan melihat data sensitif"
                                description="Konsekuensi: pengguna dapat melihat nilai asli kolom sensitif (seperti nilai kontrak atau data rahasia) tanpa sensor pada halaman yang dapat diaksesnya."
                            />
                            <HaluvaCheckbox
                                checked={form.data.is_active}
                                onChange={(e) => form.setData('is_active', e.target.checked)}
                                label="Akun aktif (dapat masuk ke sistem)"
                            />
                        </div>

                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setDialogOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton type="submit" variant="primary" disabled={form.processing}>
                                {form.processing ? 'Menyimpan...' : 'Simpan'}
                            </HaluvaButton>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deactivating)} onOpenChange={(open) => !open && setDeactivating(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Nonaktifkan Pengguna</DialogTitle>
                        <DialogDescription>
                            Pengguna <span className="font-semibold text-foreground">{deactivating?.name}</span> tidak
                            akan dapat masuk ke sistem setelah dinonaktifkan.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setDeactivating(null)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="destructive" onClick={confirmDeactivate}>
                            Nonaktifkan
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
