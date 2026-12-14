import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Checkbox as HaluvaCheckbox,
    DataGrid as HaluvaDataGrid,
    DataGridActiveFilters,
    DataGridColumnVisibility,
    DataGridEmptyRow,
    DataGridFilter,
    DataGridPagination,
    DataGridRowActions,
    DataGridSearch,
    DataGridSort,
    DataGridSortHeader,
    DataGridTabs,
    DataGridToolbar,
    DataGridToolbarSeparator,
    Input as HaluvaInput,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Pencil, Plus, UserX } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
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

const USER_COLUMNS: DataGridColumnOption[] = [
    { id: 'name', label: 'Nama & email', hideable: false },
    { id: 'role', label: 'Peran', hideable: true },
    { id: 'org', label: 'Divisi', hideable: true },
    { id: 'sensitive', label: 'Data sensitif', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
];
const USER_DEFAULT_COLS = USER_COLUMNS.map((c) => c.id);
const USER_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'name', label: 'Nama', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'role', label: 'Peran', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'status', label: 'Status', ascLabel: 'Aktif dulu', descLabel: 'Nonaktif dulu' },
];

const ROLE_DESCRIPTIONS: Record<Role, string> = {
    pic_divisi: 'Mengunggah laporan divisi, melengkapi wizard pemetaan kolom, serta mengirim bukti klarifikasi.',
    pic_master: 'Memeriksa pengajuan divisi, menangani konflik rekonsiliasi, dan menerbitkan data ke data bersama.',
    admin: 'Mengelola organisasi, templat dokumen, kamus data, pengguna, serta memantau laporan tanpa aksi mutasi pengajuan.',
    ti: 'Akses penuh seluruh fitur sistem termasuk konfigurasi templat, manajemen pengguna TI, pengajuan, dan rekonsiliasi.',
};

interface UserStats {
    all: number;
    admin: number;
    ti: number;
    pic_divisi: number;
    pic_master: number;
    active: number;
    inactive: number;
}

interface UsersIndexProps {
    users: Paginator<User>;
    stats?: UserStats;
    instansis: Instansi[];
    divisis: Divisi[];
    filters?: {
        search?: string;
        role?: string;
        instansi_id?: string;
        sort?: string;
        dir?: string;
    };
}

const ALL_ROLES: Role[] = ['pic_divisi', 'pic_master', 'admin', 'ti'];

export default function Index({ users, stats, instansis, divisis, filters }: UsersIndexProps) {
    const { props } = usePage<SharedProps>();
    const currentUser = props.auth?.user;
    const isTI = currentUser?.role === 'ti';

    const [search, setSearch] = useState(filters?.search ?? '');
    const [roleFilter, setRoleFilter] = useState(filters?.role || 'all');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id || 'all');
    const [viewTab, setViewTab] = useState<'all' | 'admin'>('all');
    const [sort, setSort] = useState<DataGridSortState | null>(() =>
        filters?.sort ? { key: filters.sort, direction: filters.dir === 'desc' ? 'desc' : 'asc' } : null,
    );
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:users:cols', USER_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<User | null>(null);
    const [deactivating, setDeactivating] = useState<User | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);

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
        divisi_id: '',
        can_view_sensitive: false,
        is_active: true,
    });

    const applyFilters = (
        nextSearch: string,
        nextRole: string,
        nextInstansi: string,
        nextPage?: number,
        nextSort: DataGridSortState | null = sort,
    ) => {
        router.get(
            '/users',
            {
                search: nextSearch || undefined,
                role: nextRole !== 'all' ? nextRole : undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
                sort: nextSort?.key || undefined,
                dir: nextSort?.direction || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSortChange = (nextSort: DataGridSortState | null) => {
        setSort(nextSort);
        applyFilters(search, roleFilter, instansiFilter, 1, nextSort);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            name: '',
            email: '',
            password: '',
            role: 'pic_divisi',
            divisi_id: '',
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
            divisi_id: item.divisi_id ? String(item.divisi_id) : '',
            can_view_sensitive: item.can_view_sensitive,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        const isPicDivisi = form.data.role === 'pic_divisi';
        if (isPicDivisi && (!form.data.divisi_id || form.data.divisi_id === 'none')) {
            form.setError('divisi_id', 'Divisi wajib dipilih.');
            return;
        }
        const selectedDivisi = isPicDivisi ? divisis.find((d) => String(d.id) === form.data.divisi_id) : undefined;
        const payload = {
            name: form.data.name,
            email: form.data.email,
            password: form.data.password || undefined,
            role: form.data.role,
            instansi_id: selectedDivisi ? selectedDivisi.instansi_id : (instansis[0]?.id ?? null),
            divisi_id: isPicDivisi && form.data.divisi_id ? Number(form.data.divisi_id) : null,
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
    const adminCount = useMemo(
        () => (stats ? stats.admin + stats.ti : users.data.filter((u) => u.role === 'admin' || u.role === 'ti').length),
        [stats, users.data],
    );

    const displayedUsers = useMemo(() => {
        const base = viewTab === 'admin' ? users.data.filter((u) => u.role === 'admin' || u.role === 'ti') : users.data;
        if (!sort) return base;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...base].sort((a, b) => {
            if (sort.key === 'role')
                return (ROLE_LABELS[a.role] ?? a.role).localeCompare(ROLE_LABELS[b.role] ?? b.role, 'id') * mul;
            if (sort.key === 'status') return ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0)) * mul;
            return a.name.localeCompare(b.name, 'id') * mul;
        });
    }, [users.data, viewTab, sort]);

    const filterGroups = useMemo<DataGridFilterGroup[]>(() => {
        const groups: DataGridFilterGroup[] = [
            {
                key: 'role',
                label: 'Peran',
                options: ALL_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
            },
        ];
        if (instansis.length > 1) {
            groups.push({
                key: 'instansi_id',
                label: 'Kawasan / Instansi',
                searchable: instansis.length > 6,
                options: instansis.map((ins) => ({ value: String(ins.id), label: `${ins.code} — ${ins.name}` })),
            });
        }
        return groups;
    }, [instansis]);

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        if (roleFilter !== 'all') {
            chips.push({
                key: `role:${roleFilter}`,
                groupKey: 'role',
                groupLabel: 'Peran',
                label: ROLE_LABELS[roleFilter as Role] ?? roleFilter,
            });
        }
        if (instansiFilter !== 'all') {
            const ins = instansis.find((i) => String(i.id) === instansiFilter);
            chips.push({
                key: `ins:${instansiFilter}`,
                groupKey: 'instansi_id',
                groupLabel: 'Kawasan',
                label: ins ? `${ins.code} — ${ins.name}` : `#${instansiFilter}`,
            });
        }
        return chips;
    }, [roleFilter, instansiFilter, instansis]);

    return (
        <AppLayout title="Manajemen Pengguna">
            <Head title="Manajemen Pengguna" />

            <HaluvaPageHeader
                title="Manajemen Pengguna"
                description="Kelola akun pengguna, peran, dan hak akses sesuai tanggung jawab masing-masing."
            />

            <HaluvaDataGrid
                label="Daftar Pengguna"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTabs
                                ariaLabel="Filter tampilan pengguna"
                                value={viewTab}
                                onChange={(val) => {
                                    const next = val as 'all' | 'admin';
                                    setViewTab(next);
                                    if (
                                        next === 'admin' &&
                                        roleFilter !== 'all' &&
                                        roleFilter !== 'admin' &&
                                        roleFilter !== 'ti'
                                    ) {
                                        setRoleFilter('all');
                                        applyFilters(search, 'all', instansiFilter);
                                    }
                                }}
                                tabs={[
                                    { value: 'all', label: 'Semua Pengguna', count: stats ? stats.all : users.total },
                                    { value: 'admin', label: 'Admin & TI', count: adminCount },
                                ]}
                            />
                        }
                        right={
                            <>
                                <DataGridFilter
                                    groups={filterGroups}
                                    value={{
                                        role: roleFilter === 'all' ? '' : roleFilter,
                                        instansi_id: instansiFilter === 'all' ? '' : instansiFilter,
                                    }}
                                    onChange={(next) => {
                                        const nr = typeof next.role === 'string' && next.role ? next.role : 'all';
                                        const ni =
                                            typeof next.instansi_id === 'string' && next.instansi_id
                                                ? next.instansi_id
                                                : 'all';
                                        setRoleFilter(nr);
                                        setInstansiFilter(ni);
                                        applyFilters(search, nr, ni);
                                    }}
                                    onReset={() => {
                                        setRoleFilter('all');
                                        setInstansiFilter('all');
                                        applyFilters(search, 'all', 'all');
                                    }}
                                    labels={{
                                        tooltip: 'Filter data',
                                        title: 'Filter pengguna',
                                        all: 'Semua',
                                        reset: 'Atur ulang',
                                    }}
                                />
                                <DataGridColumnVisibility
                                    columns={USER_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={USER_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={USER_SORT_OPTIONS}
                                    value={sort}
                                    onChange={handleSortChange}
                                    labels={{
                                        tooltip: 'Urutkan data',
                                        title: 'Urutkan berdasarkan',
                                        reset: 'Kembalikan bawaan',
                                    }}
                                />
                                <DataGridSearch
                                    value={search}
                                    onChange={(val) => {
                                        setSearch(val);
                                        applyFilters(val, roleFilter, instansiFilter);
                                    }}
                                    debounceMs={300}
                                    placeholder="Cari nama atau email..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Pengguna
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={(chip) => {
                            if (chip.groupKey === 'role') {
                                setRoleFilter('all');
                                applyFilters(search, 'all', instansiFilter);
                            } else if (chip.groupKey === 'instansi_id') {
                                setInstansiFilter('all');
                                applyFilters(search, roleFilter, 'all');
                            }
                        }}
                        onReset={() => {
                            setRoleFilter('all');
                            setInstansiFilter('all');
                            applyFilters(search, 'all', 'all');
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={users.current_page}
                        pageSize={users.per_page || 15}
                        totalItems={viewTab === 'admin' ? displayedUsers.length : users.total}
                        onPageChange={(p) => applyFilters(search, roleFilter, instansiFilter, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 pengguna'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} pengguna`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman pengguna',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={handleSortChange}>
                                Nama &amp; email
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('role') && (
                            <DataGridSortHeader sortKey="role" sort={sort} onSortChange={handleSortChange}>
                                Peran
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('org') && <th scope="col">Kawasan &amp; divisi</th>}
                        {visibleSet.has('sensitive') && <th scope="col">Data sensitif</th>}
                        {visibleSet.has('status') && (
                            <DataGridSortHeader
                                sortKey="status"
                                sort={sort}
                                onSortChange={handleSortChange}
                                className="w-28"
                            >
                                Status
                            </DataGridSortHeader>
                        )}
                        <th scope="col" className="haluva-data-grid__actions w-24">
                            Aksi
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {displayedUsers.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={visibleCols.length + 1}
                            title={hasActiveFilters ? 'Pengguna tidak ditemukan' : 'Belum ada pengguna'}
                            description={
                                hasActiveFilters
                                    ? 'Coba gunakan kata kunci lain atau ubah filter.'
                                    : 'Tambahkan pengguna pertama untuk memberikan akses ke Sertemu by Haluvatech.'
                            }
                            action={
                                hasActiveFilters ? (
                                    <HaluvaButton
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setSearch('');
                                            setRoleFilter('all');
                                            setInstansiFilter('all');
                                            setViewTab('all');
                                            applyFilters('', 'all', 'all');
                                        }}
                                    >
                                        Hapus filter
                                    </HaluvaButton>
                                ) : (
                                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                        <Plus className="size-3.5" />
                                        Tambah Pengguna
                                    </HaluvaButton>
                                )
                            }
                        />
                    ) : (
                        displayedUsers.map((item) => {
                            const canModify = isTI || item.role !== 'ti';
                            const isSelf = item.id === currentUser?.id;
                            const disableDeactivate = !canModify || isSelf || !item.is_active;
                            const deactivateReason = isSelf
                                ? 'Tidak dapat menonaktifkan akun sendiri'
                                : !item.is_active
                                  ? 'Akun sudah nonaktif'
                                  : !canModify
                                    ? 'Tidak dapat mengubah akun TI'
                                    : undefined;

                            return (
                                <tr key={item.id}>
                                    {visibleSet.has('name') && (
                                        <td>
                                            <span className="haluva-data-grid__cell-primary">{item.name}</span>
                                            <span className="haluva-data-grid__cell-secondary">{item.email}</span>
                                        </td>
                                    )}
                                    {visibleSet.has('role') && (
                                        <td>
                                            <HaluvaBadge variant={item.role === 'ti' ? 'info' : 'neutral'}>
                                                {ROLE_LABELS[item.role] ?? item.role}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('org') && (
                                        <td className="text-xs">
                                            <div className="font-medium">{item.instansi?.code ?? '—'}</div>
                                            <div className="text-[var(--haluva-muted-text)]">
                                                {item.divisi ? `${item.divisi.code} — ${item.divisi.name}` : '—'}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('sensitive') && (
                                        <td>
                                            <HaluvaBadge variant={item.can_view_sensitive ? 'warning' : 'neutral'}>
                                                {item.can_view_sensitive ? 'Diizinkan' : 'Standar'}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('status') && (
                                        <td>
                                            <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                                {item.is_active ? 'Aktif' : 'Nonaktif'}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    <td className="haluva-data-grid__actions">
                                        <DataGridRowActions
                                            label="Aksi"
                                            ariaLabel={`Aksi pengguna ${item.name}`}
                                            items={[
                                                {
                                                    key: 'edit',
                                                    label: 'Edit pengguna',
                                                    icon: <Pencil className="size-3.5" />,
                                                    disabled: !canModify,
                                                    disabledReason: !canModify
                                                        ? 'Tidak dapat mengubah akun TI'
                                                        : undefined,
                                                    onSelect: () => openEdit(item),
                                                },
                                                {
                                                    key: 'deactivate',
                                                    label: 'Nonaktifkan pengguna',
                                                    icon: <UserX className="size-3.5" />,
                                                    destructive: true,
                                                    separatorBefore: true,
                                                    disabled: disableDeactivate,
                                                    disabledReason: deactivateReason,
                                                    onSelect: () => setDeactivating(item),
                                                },
                                            ]}
                                        />
                                    </td>
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </HaluvaDataGrid>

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
                                <Label htmlFor="user-password" required={!editing}>
                                    {editing ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi'}
                                </Label>
                                <PasswordInput
                                    id="user-password"
                                    autoComplete="new-password"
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
                                <Label required>Peran dan Hak Akses</Label>
                                <SearchableSelect
                                    value={form.data.role}
                                    onValueChange={(value) => {
                                        const nextRole = value as Role;
                                        form.setData((prev) => ({
                                            ...prev,
                                            role: nextRole,
                                            divisi_id: nextRole === 'pic_divisi' ? prev.divisi_id : '',
                                        }));
                                        if (nextRole !== 'pic_divisi') {
                                            form.clearErrors('divisi_id');
                                        }
                                    }}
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

                        {form.data.role === 'pic_divisi' && (
                            <div className="space-y-1.5">
                                <Label required>Divisi</Label>
                                <SearchableSelect
                                    value={form.data.divisi_id}
                                    onValueChange={(value) => {
                                        form.setData('divisi_id', value);
                                        form.clearErrors('divisi_id');
                                    }}
                                    options={divisis.map((div) => ({
                                        value: String(div.id),
                                        label: `${div.code} — ${div.name}`,
                                    }))}
                                    searchEndpoint="/lookups/divisis"
                                    placeholder="Pilih divisi dari Master Data Divisi"
                                />
                                {form.errors.divisi_id && (
                                    <p className="text-xs text-destructive">{form.errors.divisi_id}</p>
                                )}
                            </div>
                        )}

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
