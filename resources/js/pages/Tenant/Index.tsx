import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Checkbox as HaluvaCheckbox,
    DataGrid as HaluvaDataGrid,
    DataGridColumnVisibility,
    DataGridEmptyRow,
    DataGridPagination,
    DataGridRowActions,
    DataGridSearch,
    DataGridSort,
    DataGridSortHeader,
    DataGridTitle,
    DataGridToolbar,
    DataGridToolbarSeparator,
    Input as HaluvaInput,
    type DataGridColumnOption,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router, useForm } from '@inertiajs/react';
import { Archive, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { DoubleConfirmDialog } from '@/components/DoubleConfirmDialog';
import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
import type { Paginator, Tenant } from '@/types';

const TENANT_COLUMNS: DataGridColumnOption[] = [
    { id: 'code', label: 'Kode', hideable: true },
    { id: 'name', label: 'Nama tenant', hideable: false },
    { id: 'status', label: 'Status', hideable: true },
];
const TENANT_DEFAULT_COLS = TENANT_COLUMNS.map((c) => c.id);
const TENANT_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'code', label: 'Kode', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'name', label: 'Nama tenant', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'status', label: 'Status', ascLabel: 'Aktif dulu', descLabel: 'Nonaktif dulu' },
];

interface TenantIndexProps {
    tenants: Paginator<Tenant>;
    usageMap?: Record<number, number>;
    filters?: {
        search?: string;
        status?: string;
        sort?: string;
        dir?: string;
    };
}

export default function Index({ tenants, usageMap = {}, filters }: TenantIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [statusFilter, setStatusFilter] = useState(filters?.status || 'all');
    const [sort, setSort] = useState<DataGridSortState | null>(() =>
        filters?.sort ? { key: filters.sort, direction: filters.dir === 'desc' ? 'desc' : 'asc' } : null,
    );
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:tenant:cols', TENANT_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Tenant | null>(null);
    const [archiving, setArchiving] = useState<Tenant | null>(null);
    const [deleting, setDeleting] = useState<Tenant | null>(null);
    const [confirmBusy, setConfirmBusy] = useState(false);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasSearch = Boolean(filters?.search || (filters?.status && filters.status !== 'all'));

    const sortedRows = useMemo(() => {
        if (!sort) return tenants.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...tenants.data].sort((a, b) => {
            if (sort.key === 'code') return (a.code ?? '').localeCompare(b.code ?? '', 'id') * mul;
            if (sort.key === 'status') return ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0)) * mul;
            return a.name.localeCompare(b.name, 'id') * mul;
        });
    }, [tenants.data, sort]);

    const form = useForm({
        code: '',
        name: '',
        is_active: true,
    });

    const applySearch = (
        nextSearch: string,
        nextStatus: string,
        nextPage?: number,
        nextSort: DataGridSortState | null = sort,
    ) => {
        router.get(
            '/tenants',
            {
                search: nextSearch || undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
                sort: nextSort?.key || undefined,
                dir: nextSort?.direction || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSortChange = (nextSort: DataGridSortState | null) => {
        setSort(nextSort);
        applySearch(search, statusFilter, 1, nextSort);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({ code: '', name: '', is_active: true });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Tenant) => {
        setEditing(item);
        form.setData({ code: item.code ?? '', name: item.name, is_active: item.is_active });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        form.transform((data) => ({
            code: data.code.trim() || null,
            name: data.name.trim(),
            is_active: data.is_active,
        }));

        if (editing) {
            form.put(`/tenants/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        } else {
            form.post('/tenants', {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        }
    };

    const confirmArchive = (payload: { confirm_understood?: boolean }) => {
        if (!archiving) return;
        setConfirmBusy(true);
        router.post(`/tenants/${archiving.id}/archive`, payload, {
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setArchiving(null),
        });
    };

    const handleActivate = (item: Tenant) => {
        router.post(`/tenants/${item.id}/activate`, {}, { preserveScroll: true });
    };

    const confirmDelete = (payload: { confirm_code?: string }) => {
        if (!deleting) return;
        setConfirmBusy(true);
        router.delete(`/tenants/${deleting.id}`, {
            data: payload,
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Tenant">
            <Head title="Tenant" />

            <HaluvaPageHeader
                title="Data Referensi Tenant"
                description="Kelola daftar perusahaan penyewa sebagai acuan pemeriksaan data."
            />

            <div className="mb-4 flex flex-wrap items-center gap-2">
                {[
                    { key: 'all', label: 'Semua' },
                    { key: 'active', label: 'Aktif' },
                    { key: 'archived', label: 'Diarsipkan' },
                ].map((tab) => (
                    <HaluvaButton
                        key={tab.key}
                        size="sm"
                        variant={statusFilter === tab.key ? 'primary' : 'secondary'}
                        onClick={() => {
                            setStatusFilter(tab.key);
                            applySearch(search, tab.key);
                        }}
                    >
                        {tab.label}
                    </HaluvaButton>
                ))}
            </div>

            <HaluvaDataGrid
                label="Daftar Tenant"
                toolbar={
                    <DataGridToolbar
                        left={<DataGridTitle title="Daftar tenant" count={`${formatNumber(tenants.total)} tenant`} />}
                        right={
                            <>
                                <DataGridColumnVisibility
                                    columns={TENANT_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={TENANT_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={TENANT_SORT_OPTIONS}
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
                                        applySearch(val, statusFilter);
                                    }}
                                    debounceMs={300}
                                    placeholder="Cari kode atau nama tenant..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Tenant
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                footer={
                    <DataGridPagination
                        page={tenants.current_page}
                        pageSize={tenants.per_page || 15}
                        totalItems={tenants.total}
                        onPageChange={(p) => applySearch(search, statusFilter, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 tenant'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} tenant`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman tenant',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('code') && (
                            <DataGridSortHeader
                                sortKey="code"
                                sort={sort}
                                onSortChange={handleSortChange}
                                className="w-36"
                            >
                                Kode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={handleSortChange}>
                                Nama tenant
                            </DataGridSortHeader>
                        )}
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
                    {sortedRows.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={visibleCols.length + 1}
                            title={hasSearch ? 'Tenant tidak ditemukan' : 'Belum ada data tenant'}
                            description={
                                hasSearch
                                    ? `Tidak ada tenant yang cocok dengan kata kunci "${filters?.search}".`
                                    : 'Daftarkan tenant resmi pertama untuk acuan validasi laporan divisi.'
                            }
                            action={
                                hasSearch ? (
                                    <HaluvaButton
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setSearch('');
                                            applySearch('', 'all');
                                        }}
                                    >
                                        Hapus filter
                                    </HaluvaButton>
                                ) : (
                                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                        <Plus className="size-3.5" />
                                        Tambah Tenant
                                    </HaluvaButton>
                                )
                            }
                        />
                    ) : (
                        sortedRows.map((item) => (
                            <tr key={item.id}>
                                {visibleSet.has('code') && (
                                    <td className="font-mono text-xs text-[var(--haluva-muted-text)]">
                                        {item.code || '—'}
                                    </td>
                                )}
                                {visibleSet.has('name') && <td className="font-medium">{item.name}</td>}
                                {visibleSet.has('status') && (
                                    <td>
                                        <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                            {item.is_active ? 'Aktif' : 'Diarsipkan'}
                                        </HaluvaBadge>
                                    </td>
                                )}
                                <td className="haluva-data-grid__actions">
                                    <DataGridRowActions
                                        label="Aksi"
                                        ariaLabel={`Aksi tenant ${item.name}`}
                                        items={[
                                            {
                                                key: 'edit',
                                                label: 'Edit tenant',
                                                icon: <Pencil className="size-3.5" />,
                                                onSelect: () => openEdit(item),
                                            },
                                            item.is_active
                                                ? {
                                                      key: 'archive',
                                                      label: 'Arsipkan tenant',
                                                      icon: <Archive className="size-3.5" />,
                                                      separatorBefore: true,
                                                      onSelect: () => setArchiving(item),
                                                  }
                                                : {
                                                      key: 'activate',
                                                      label: 'Aktifkan kembali',
                                                      icon: <RotateCcw className="size-3.5" />,
                                                      separatorBefore: true,
                                                      onSelect: () => handleActivate(item),
                                                  },
                                            ...((usageMap[item.id] ?? 0) === 0
                                                ? [
                                                      {
                                                          key: 'delete',
                                                          label: 'Hapus permanen',
                                                          icon: <Trash2 className="size-3.5" />,
                                                          destructive: true,
                                                          onSelect: () => setDeleting(item),
                                                      },
                                                  ]
                                                : []),
                                        ]}
                                    />
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </HaluvaDataGrid>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Tenant' : 'Tambah Tenant'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui data perusahaan penyewa (tenant).'
                                : 'Daftarkan tenant baru sebagai referensi data organisasi SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="tenant-code"
                            label="Kode Tenant (Opsional)"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value)}
                            placeholder="Contoh: TEN-001"
                            error={form.errors.code}
                        />
                        <HaluvaInput
                            id="tenant-name"
                            label="Nama Tenant"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Contoh: PT Maju Bersama"
                            error={form.errors.name}
                            required
                        />
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Tenant aktif"
                        />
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

            <DoubleConfirmDialog
                open={Boolean(archiving)}
                onOpenChange={(open) => !open && setArchiving(null)}
                mode="archive"
                title={`Arsipkan Tenant ${archiving?.name ?? ''}?`}
                itemLabel={archiving ? `${archiving.name}${archiving.code ? ` (${archiving.code})` : ''}` : ''}
                warningMessage="Tenant ini tidak akan muncul pada pilihan data baru. Data historis dan data terbit yang sudah merujuk ke tenant ini tetap tersimpan dan dapat ditelusuri."
                usageCount={archiving ? (usageMap[archiving.id] ?? 0) : 0}
                confirmLabel="Arsipkan Tenant"
                processing={confirmBusy}
                onConfirm={confirmArchive}
            />

            <DoubleConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(open) => !open && setDeleting(null)}
                mode="delete"
                title="Hapus Tenant Secara Permanen?"
                itemLabel={deleting ? `${deleting.name}${deleting.code ? ` (${deleting.code})` : ''}` : ''}
                warningMessage="Tindakan ini tidak dapat dibatalkan. Ketik kode atau nama tenant untuk mengonfirmasi penghapusan."
                expectedText={deleting ? deleting.code || deleting.name : ''}
                confirmLabel="Hapus Permanen"
                processing={confirmBusy}
                onConfirm={confirmDelete}
            />
        </AppLayout>
    );
}
