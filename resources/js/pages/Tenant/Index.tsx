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
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
    filters?: {
        search?: string;
    };
}

export default function Index({ tenants, filters }: TenantIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:tenant:cols', TENANT_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Tenant | null>(null);
    const [deleting, setDeleting] = useState<Tenant | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasSearch = Boolean(filters?.search);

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

    const applySearch = (nextSearch: string, nextPage?: number) => {
        router.get(
            '/tenants',
            {
                search: nextSearch || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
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

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/tenants/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Tenant">
            <Head title="Tenant" />

            <HaluvaPageHeader
                title="Data Referensi Tenant"
                description="Kelola daftar perusahaan penyewa (tenant) resmi di kawasan SIER sebagai acuan validasi laporan divisi."
            />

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
                                    onChange={setSort}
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
                                        applySearch(val);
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
                        onPageChange={(p) => applySearch(search, p)}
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
                            <DataGridSortHeader sortKey="code" sort={sort} onSortChange={setSort} className="w-36">
                                Kode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={setSort}>
                                Nama tenant
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('status') && (
                            <DataGridSortHeader sortKey="status" sort={sort} onSortChange={setSort} className="w-28">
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
                                            applySearch('');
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
                                            {item.is_active ? 'Aktif' : 'Nonaktif'}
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
                                            {
                                                key: 'delete',
                                                label: 'Hapus tenant',
                                                icon: <Trash2 className="size-3.5" />,
                                                destructive: true,
                                                separatorBefore: true,
                                                onSelect: () => setDeleting(item),
                                            },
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

            <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Hapus Tenant</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus tenant <strong>{deleting?.name}</strong>?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setDeleting(null)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="destructive" onClick={confirmDelete}>
                            Hapus
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
