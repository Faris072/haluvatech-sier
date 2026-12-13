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
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
import type { Instansi, Paginator } from '@/types';

const CATEGORY_OPTIONS = ['Kawasan Industri', 'Instansi', 'Unit Pengelola', 'Organisasi', 'Lainnya'] as const;

const INSTANSI_COLUMNS: DataGridColumnOption[] = [
    { id: 'code', label: 'Kode', hideable: false },
    { id: 'name', label: 'Nama kawasan / instansi', hideable: false },
    { id: 'category', label: 'Kategori', hideable: true },
    { id: 'divisis_count', label: 'Jumlah divisi', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
];
const INSTANSI_DEFAULT_COLS = INSTANSI_COLUMNS.map((c) => c.id);
const INSTANSI_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'code', label: 'Kode', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'name', label: 'Nama', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'divisis_count', label: 'Jumlah divisi', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
];

interface InstansiIndexProps {
    instansis: Paginator<Instansi>;
    filters?: {
        search?: string;
    };
}

export default function Index({ instansis, filters }: InstansiIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:instansi:cols', INSTANSI_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Instansi | null>(null);
    const [deleting, setDeleting] = useState<Instansi | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasSearch = Boolean(filters?.search);

    const sortedRows = useMemo(() => {
        if (!sort) return instansis.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...instansis.data].sort((a, b) => {
            if (sort.key === 'code') return a.code.localeCompare(b.code, 'id') * mul;
            if (sort.key === 'divisis_count') return ((a.divisis_count ?? 0) - (b.divisis_count ?? 0)) * mul;
            return a.name.localeCompare(b.name, 'id') * mul;
        });
    }, [instansis.data, sort]);

    const form = useForm({
        code: '',
        name: '',
        category: 'Kawasan Industri',
        is_active: true,
    });

    const applySearch = (nextSearch: string, nextPage?: number) => {
        router.get(
            '/instansis',
            {
                search: nextSearch || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({ code: '', name: '', category: 'Kawasan Industri', is_active: true });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Instansi) => {
        setEditing(item);
        form.setData({
            code: item.code,
            name: item.name,
            category: item.category || 'Kawasan Industri',
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        if (editing) {
            form.put(`/instansis/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
            return;
        }
        form.post('/instansis', {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
        });
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/instansis/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Kawasan & Instansi">
            <Head title="Kawasan & Instansi" />

            <HaluvaPageHeader
                title="Daftar Kawasan & Instansi"
                description="Kelola daftar kawasan industri, instansi, atau unit pengelola yang terdaftar."
            />

            <HaluvaDataGrid
                label="Daftar Kawasan dan Instansi"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTitle
                                title="Daftar kawasan & instansi"
                                count={`${formatNumber(instansis.total)} entitas`}
                            />
                        }
                        right={
                            <>
                                <DataGridColumnVisibility
                                    columns={INSTANSI_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={INSTANSI_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={INSTANSI_SORT_OPTIONS}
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
                                    placeholder="Cari kode atau nama..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Kawasan
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                footer={
                    <DataGridPagination
                        page={instansis.current_page}
                        pageSize={instansis.per_page || 15}
                        totalItems={instansis.total}
                        onPageChange={(p) => applySearch(search, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 kawasan / instansi'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} kawasan / instansi`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman kawasan',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('code') && (
                            <DataGridSortHeader sortKey="code" sort={sort} onSortChange={setSort} className="w-28">
                                Kode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={setSort}>
                                Nama kawasan / instansi
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('category') && <th scope="col">Kategori</th>}
                        {visibleSet.has('divisis_count') && (
                            <DataGridSortHeader
                                sortKey="divisis_count"
                                sort={sort}
                                onSortChange={setSort}
                                align="number"
                                className="w-32"
                            >
                                Jumlah divisi
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('status') && (
                            <th scope="col" className="w-28">
                                Status
                            </th>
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
                            title={hasSearch ? 'Kawasan tidak ditemukan' : 'Belum ada kawasan atau instansi'}
                            description={
                                hasSearch
                                    ? `Tidak ada kawasan atau instansi yang cocok dengan kata kunci "${filters?.search}".`
                                    : 'Tambahkan kawasan atau instansi pertama untuk mengelola unit organisasi.'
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
                                        Tambah Kawasan
                                    </HaluvaButton>
                                )
                            }
                        />
                    ) : (
                        sortedRows.map((item) => (
                            <tr key={item.id}>
                                {visibleSet.has('code') && <td className="font-semibold">{item.code}</td>}
                                {visibleSet.has('name') && <td>{item.name}</td>}
                                {visibleSet.has('category') && (
                                    <td>
                                        <HaluvaBadge variant="neutral">
                                            {item.category || 'Kawasan Industri'}
                                        </HaluvaBadge>
                                    </td>
                                )}
                                {visibleSet.has('divisis_count') && (
                                    <td className="haluva-data-grid__number">
                                        {formatNumber(item.divisis_count ?? 0)}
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
                                        ariaLabel={`Aksi ${item.name}`}
                                        items={[
                                            {
                                                key: 'edit',
                                                label: 'Edit kawasan / instansi',
                                                icon: <Pencil className="size-3.5" />,
                                                onSelect: () => openEdit(item),
                                            },
                                            {
                                                key: 'delete',
                                                label: 'Hapus kawasan / instansi',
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Kawasan / Instansi' : 'Tambah Kawasan / Instansi'}</DialogTitle>
                        <DialogDescription>
                            Lengkapi kode unik, nama, dan kategori kawasan atau instansi.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="instansi-code"
                            label="Kode"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                            placeholder="SIER"
                            error={form.errors.code}
                            required
                        />
                        <HaluvaInput
                            id="instansi-name"
                            label="Nama Kawasan / Instansi"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="PT Surabaya Industrial Estate Rungkut"
                            error={form.errors.name}
                            required
                        />
                        <div className="space-y-1.5">
                            <Label>Kategori</Label>
                            <SearchableSelect
                                value={form.data.category}
                                onValueChange={(v) => form.setData('category', v)}
                                options={CATEGORY_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                                placeholder="Pilih kategori"
                            />
                            {form.errors.category && <p className="text-xs text-destructive">{form.errors.category}</p>}
                        </div>
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Kawasan / instansi aktif"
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Kawasan / Instansi</DialogTitle>
                        <DialogDescription>
                            Apakah Anda yakin ingin menghapus kawasan / instansi{' '}
                            <span className="font-semibold text-foreground">{deleting?.name}</span>?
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
