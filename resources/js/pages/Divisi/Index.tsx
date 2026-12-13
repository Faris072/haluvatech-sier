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
    DataGridTitle,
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
import type { Divisi, Instansi, Paginator } from '@/types';

const DIVISI_COLUMNS: DataGridColumnOption[] = [
    { id: 'instansi', label: 'Kawasan / Instansi', hideable: true },
    { id: 'code', label: 'Kode', hideable: false },
    { id: 'name', label: 'Nama divisi', hideable: false },
    { id: 'status', label: 'Status', hideable: true },
];
const DIVISI_DEFAULT_COLS = DIVISI_COLUMNS.map((c) => c.id);

const DIVISI_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'code', label: 'Kode', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'name', label: 'Nama divisi', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'status', label: 'Status', ascLabel: 'Aktif dulu', descLabel: 'Nonaktif dulu' },
];

interface DivisiIndexProps {
    divisis: Paginator<Divisi>;
    instansis: Instansi[];
    filters?: {
        search?: string;
        instansi_id?: string;
    };
}

export default function Index({ divisis, instansis, filters }: DivisiIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id || 'all');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:divisi:cols', DIVISI_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Divisi | null>(null);
    const [deleting, setDeleting] = useState<Divisi | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasActiveFilters = Boolean(filters?.search || (filters?.instansi_id && filters.instansi_id !== 'all'));

    const filterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'instansi_id',
                label: 'Kawasan / Instansi',
                searchable: instansis.length > 6,
                options: instansis.map((ins) => ({
                    value: String(ins.id),
                    label: `${ins.code} — ${ins.name}`,
                })),
            },
        ],
        [instansis],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        if (!instansiFilter || instansiFilter === 'all') return [];
        const ins = instansis.find((i) => String(i.id) === instansiFilter);
        return [
            {
                key: `instansi:${instansiFilter}`,
                groupKey: 'instansi_id',
                groupLabel: 'Kawasan',
                label: ins ? `${ins.code} — ${ins.name}` : `#${instansiFilter}`,
            },
        ];
    }, [instansiFilter, instansis]);

    const sortedRows = useMemo(() => {
        if (!sort) return divisis.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...divisis.data].sort((a, b) => {
            if (sort.key === 'code') return a.code.localeCompare(b.code, 'id') * mul;
            if (sort.key === 'status') return ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0)) * mul;
            return a.name.localeCompare(b.name, 'id') * mul;
        });
    }, [divisis.data, sort]);

    const form = useForm({
        instansi_id: instansis[0] ? String(instansis[0].id) : '',
        code: '',
        name: '',
        is_active: true,
    });

    const applyFilters = (nextSearch: string, nextInstansi: string, nextPage?: number) => {
        router.get(
            '/divisis',
            {
                search: nextSearch || undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            instansi_id: instansis[0] ? String(instansis[0].id) : '',
            code: '',
            name: '',
            is_active: true,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Divisi) => {
        setEditing(item);
        form.setData({
            instansi_id: String(item.instansi_id),
            code: item.code,
            name: item.name,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        const payload = {
            ...form.data,
            instansi_id: Number(form.data.instansi_id),
        };
        if (editing) {
            router.put(`/divisis/${editing.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
                onError: (errs) => form.setError(errs as Record<string, string>),
            });
            return;
        }
        router.post('/divisis', payload, {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
            onError: (errs) => form.setError(errs as Record<string, string>),
        });
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/divisis/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Divisi">
            <Head title="Divisi" />

            <HaluvaPageHeader
                title="Data Referensi Divisi"
                description="Kelola daftar divisi resmi di bawah kawasan atau instansi sebagai acuan pengajuan dan hak akses."
            />

            <HaluvaDataGrid
                label="Daftar Divisi"
                toolbar={
                    <DataGridToolbar
                        left={<DataGridTitle title="Daftar divisi" count={`${formatNumber(divisis.total)} divisi`} />}
                        right={
                            <>
                                {instansis.length > 0 && (
                                    <DataGridFilter
                                        groups={filterGroups}
                                        value={{ instansi_id: instansiFilter === 'all' ? '' : instansiFilter }}
                                        onChange={(next) => {
                                            const v =
                                                typeof next.instansi_id === 'string' && next.instansi_id
                                                    ? next.instansi_id
                                                    : 'all';
                                            setInstansiFilter(v);
                                            applyFilters(search, v);
                                        }}
                                        onReset={() => {
                                            setInstansiFilter('all');
                                            applyFilters(search, 'all');
                                        }}
                                        labels={{
                                            tooltip: 'Filter data',
                                            title: 'Filter divisi',
                                            all: 'Semua',
                                            reset: 'Atur ulang',
                                        }}
                                    />
                                )}
                                <DataGridColumnVisibility
                                    columns={DIVISI_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={DIVISI_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={DIVISI_SORT_OPTIONS}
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
                                        applyFilters(val, instansiFilter);
                                    }}
                                    debounceMs={300}
                                    placeholder="Cari kode atau nama divisi..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Divisi
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={() => {
                            setInstansiFilter('all');
                            applyFilters(search, 'all');
                        }}
                        onReset={() => {
                            setInstansiFilter('all');
                            applyFilters(search, 'all');
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={divisis.current_page}
                        pageSize={divisis.per_page || 15}
                        totalItems={divisis.total}
                        onPageChange={(p) => applyFilters(search, instansiFilter, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 divisi'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} divisi`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman divisi',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('instansi') && <th scope="col">Kawasan / Instansi</th>}
                        {visibleSet.has('code') && (
                            <DataGridSortHeader sortKey="code" sort={sort} onSortChange={setSort} className="w-28">
                                Kode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={setSort}>
                                Nama divisi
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
                            title={hasActiveFilters ? 'Divisi tidak ditemukan' : 'Belum ada data divisi'}
                            description={
                                hasActiveFilters
                                    ? 'Coba gunakan kata kunci lain atau ubah filter.'
                                    : 'Tambahkan divisi pertama untuk mulai mengelola unit kerja.'
                            }
                            action={
                                hasActiveFilters ? (
                                    <HaluvaButton
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setSearch('');
                                            setInstansiFilter('all');
                                            applyFilters('', 'all');
                                        }}
                                    >
                                        Hapus filter
                                    </HaluvaButton>
                                ) : (
                                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                        <Plus className="size-3.5" />
                                        Tambah Divisi
                                    </HaluvaButton>
                                )
                            }
                        />
                    ) : (
                        sortedRows.map((item) => (
                            <tr key={item.id}>
                                {visibleSet.has('instansi') && (
                                    <td>
                                        <HaluvaBadge variant="neutral">
                                            {item.instansi?.code ?? `#${item.instansi_id}`}
                                        </HaluvaBadge>
                                    </td>
                                )}
                                {visibleSet.has('code') && <td className="font-semibold">{item.code}</td>}
                                {visibleSet.has('name') && <td>{item.name}</td>}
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
                                        ariaLabel={`Aksi divisi ${item.name}`}
                                        items={[
                                            {
                                                key: 'edit',
                                                label: 'Edit divisi',
                                                icon: <Pencil className="size-3.5" />,
                                                onSelect: () => openEdit(item),
                                            },
                                            {
                                                key: 'delete',
                                                label: 'Hapus divisi',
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
                        <DialogTitle>{editing ? 'Edit Divisi' : 'Tambah Divisi'}</DialogTitle>
                        <DialogDescription>
                            Pilih kawasan atau instansi induk dan masukkan kode serta nama divisi.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label>Kawasan / Instansi</Label>
                            <SearchableSelect
                                value={form.data.instansi_id}
                                onValueChange={(value) => form.setData('instansi_id', value)}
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

                        <HaluvaInput
                            id="divisi-code"
                            label="Kode Divisi"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                            placeholder="TI"
                            error={form.errors.code}
                            required
                        />

                        <HaluvaInput
                            id="divisi-name"
                            label="Nama Divisi"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Teknologi Informasi"
                            error={form.errors.name}
                            required
                        />

                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Divisi aktif"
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
                        <DialogTitle>Hapus Divisi</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus divisi <span className="font-semibold">{deleting?.name}</span> (
                            <span className="font-mono">{deleting?.code}</span>)?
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
