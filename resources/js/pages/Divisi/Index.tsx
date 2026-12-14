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
    usageMap?: Record<number, number>;
    filters?: {
        search?: string;
        instansi_id?: string;
        status?: string;
        sort?: string;
        dir?: string;
    };
}

export default function Index({ divisis, instansis, usageMap = {}, filters }: DivisiIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id || 'all');
    const [statusFilter, setStatusFilter] = useState(filters?.status || 'all');
    const [sort, setSort] = useState<DataGridSortState | null>(() =>
        filters?.sort ? { key: filters.sort, direction: filters.dir === 'desc' ? 'desc' : 'asc' } : null,
    );
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:divisi:cols', DIVISI_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Divisi | null>(null);
    const [archiving, setArchiving] = useState<Divisi | null>(null);
    const [deleting, setDeleting] = useState<Divisi | null>(null);
    const [confirmBusy, setConfirmBusy] = useState(false);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasActiveFilters = Boolean(
        filters?.search ||
        (filters?.instansi_id && filters.instansi_id !== 'all') ||
        (filters?.status && filters.status !== 'all'),
    );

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

    const defaultInstansiId = useMemo(() => {
        const sier = instansis.find((i) => i.code.toUpperCase() === 'SIER') ?? instansis[0];
        return sier ? String(sier.id) : '';
    }, [instansis]);

    const form = useForm({
        instansi_id: defaultInstansiId,
        code: '',
        name: '',
        is_active: true,
    });

    const applyFilters = (
        nextSearch: string,
        nextInstansi: string,
        nextStatus: string,
        nextPage?: number,
        nextSort: DataGridSortState | null = sort,
    ) => {
        router.get(
            '/divisis',
            {
                search: nextSearch || undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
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
        applyFilters(search, instansiFilter, statusFilter, 1, nextSort);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            instansi_id: defaultInstansiId,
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

    const confirmArchive = (payload: { confirm_understood?: boolean }) => {
        if (!archiving) return;
        setConfirmBusy(true);
        router.post(`/divisis/${archiving.id}/archive`, payload, {
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setArchiving(null),
        });
    };

    const handleActivate = (item: Divisi) => {
        router.post(`/divisis/${item.id}/activate`, {}, { preserveScroll: true });
    };

    const confirmDelete = (payload: { confirm_code?: string }) => {
        if (!deleting) return;
        setConfirmBusy(true);
        router.delete(`/divisis/${deleting.id}`, {
            data: payload,
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Divisi">
            <Head title="Divisi" />

            <HaluvaPageHeader
                title="Data Referensi Divisi"
                description="Kelola daftar divisi yang bertanggung jawab atas pengajuan data."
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
                            applyFilters(search, instansiFilter, tab.key);
                        }}
                    >
                        {tab.label}
                    </HaluvaButton>
                ))}
            </div>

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
                                            applyFilters(search, v, statusFilter);
                                        }}
                                        onReset={() => {
                                            setInstansiFilter('all');
                                            applyFilters(search, 'all', statusFilter);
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
                                        applyFilters(val, instansiFilter, statusFilter);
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
                            applyFilters(search, 'all', statusFilter);
                        }}
                        onReset={() => {
                            setInstansiFilter('all');
                            applyFilters(search, 'all', statusFilter);
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={divisis.current_page}
                        pageSize={divisis.per_page || 15}
                        totalItems={divisis.total}
                        onPageChange={(p) => applyFilters(search, instansiFilter, statusFilter, p)}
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
                            <DataGridSortHeader
                                sortKey="code"
                                sort={sort}
                                onSortChange={handleSortChange}
                                className="w-28"
                            >
                                Kode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={handleSortChange}>
                                Nama divisi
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
                                            applyFilters('', 'all', 'all');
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
                                            {item.is_active ? 'Aktif' : 'Diarsipkan'}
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
                                            item.is_active
                                                ? {
                                                      key: 'archive',
                                                      label: 'Arsipkan divisi',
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Divisi' : 'Tambah Divisi'}</DialogTitle>
                        <DialogDescription>
                            Masukkan kode serta nama divisi yang bertanggung jawab atas pengajuan data.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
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

            <DoubleConfirmDialog
                open={Boolean(archiving)}
                onOpenChange={(open) => !open && setArchiving(null)}
                mode="archive"
                title={`Arsipkan Divisi ${archiving?.name ?? ''}?`}
                itemLabel={archiving ? `${archiving.name} (${archiving.code})` : ''}
                warningMessage="Divisi ini tidak akan tersedia untuk pengajuan dan penugasan pengguna baru. Seluruh riwayat pengajuan dan data yang telah diterbitkan tetap tersimpan."
                usageCount={archiving ? (usageMap[archiving.id] ?? 0) : 0}
                confirmLabel="Arsipkan Divisi"
                processing={confirmBusy}
                onConfirm={confirmArchive}
            />

            <DoubleConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(open) => !open && setDeleting(null)}
                mode="delete"
                title="Hapus Divisi Secara Permanen?"
                itemLabel={deleting ? `${deleting.name} (${deleting.code})` : ''}
                warningMessage="Tindakan ini tidak dapat dibatalkan. Ketik kode divisi untuk mengonfirmasi penghapusan."
                expectedText={deleting?.code ?? ''}
                confirmLabel="Hapus Permanen"
                processing={confirmBusy}
                onConfirm={confirmDelete}
            />
        </AppLayout>
    );
}
