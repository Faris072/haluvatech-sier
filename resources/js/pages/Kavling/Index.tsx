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
import type { Kavling, Paginator } from '@/types';

const KAVLING_COLUMNS: DataGridColumnOption[] = [
    { id: 'code', label: 'Kode kavling', hideable: false },
    { id: 'name', label: 'Nama / lokasi', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
];
const KAVLING_DEFAULT_COLS = KAVLING_COLUMNS.map((c) => c.id);
const KAVLING_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'code', label: 'Kode kavling', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'name', label: 'Nama / lokasi', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'status', label: 'Status', ascLabel: 'Aktif dulu', descLabel: 'Nonaktif dulu' },
];

interface KavlingIndexProps {
    kavlings: Paginator<Kavling>;
    usageMap?: Record<number, number>;
    filters?: {
        search?: string;
        status?: string;
        sort?: string;
        dir?: string;
    };
}

export default function Index({ kavlings, usageMap = {}, filters }: KavlingIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [statusFilter, setStatusFilter] = useState(filters?.status || 'all');
    const [sort, setSort] = useState<DataGridSortState | null>(() =>
        filters?.sort ? { key: filters.sort, direction: filters.dir === 'desc' ? 'desc' : 'asc' } : null,
    );
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:kavling:cols', KAVLING_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Kavling | null>(null);
    const [archiving, setArchiving] = useState<Kavling | null>(null);
    const [deleting, setDeleting] = useState<Kavling | null>(null);
    const [confirmBusy, setConfirmBusy] = useState(false);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasSearch = Boolean(filters?.search || (filters?.status && filters.status !== 'all'));

    const sortedRows = useMemo(() => {
        if (!sort) return kavlings.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...kavlings.data].sort((a, b) => {
            if (sort.key === 'name') return (a.name ?? '').localeCompare(b.name ?? '', 'id') * mul;
            if (sort.key === 'status') return ((b.is_active ? 1 : 0) - (a.is_active ? 1 : 0)) * mul;
            return a.code.localeCompare(b.code, 'id') * mul;
        });
    }, [kavlings.data, sort]);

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
            '/kavlings',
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

    const openEdit = (item: Kavling) => {
        setEditing(item);
        form.setData({ code: item.code, name: item.name ?? '', is_active: item.is_active });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        form.transform((data) => ({
            code: data.code.trim(),
            name: data.name.trim() || null,
            is_active: data.is_active,
        }));

        if (editing) {
            form.put(`/kavlings/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        } else {
            form.post('/kavlings', {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        }
    };

    const confirmArchive = (payload: { confirm_understood?: boolean }) => {
        if (!archiving) return;
        setConfirmBusy(true);
        router.post(`/kavlings/${archiving.id}/archive`, payload, {
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setArchiving(null),
        });
    };

    const handleActivate = (item: Kavling) => {
        router.post(`/kavlings/${item.id}/activate`, {}, { preserveScroll: true });
    };

    const confirmDelete = (payload: { confirm_code?: string }) => {
        if (!deleting) return;
        setConfirmBusy(true);
        router.delete(`/kavlings/${deleting.id}`, {
            data: payload,
            preserveScroll: true,
            onFinish: () => setConfirmBusy(false),
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Kavling">
            <Head title="Kavling" />

            <HaluvaPageHeader
                title="Data Referensi Kavling"
                description="Kelola daftar kavling dan lokasi sebagai acuan pemeriksaan data."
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
                label="Daftar Kavling"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTitle title="Daftar kavling" count={`${formatNumber(kavlings.total)} kavling`} />
                        }
                        right={
                            <>
                                <DataGridColumnVisibility
                                    columns={KAVLING_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={KAVLING_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={KAVLING_SORT_OPTIONS}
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
                                    placeholder="Cari kode atau nama kavling..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Kavling
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                footer={
                    <DataGridPagination
                        page={kavlings.current_page}
                        pageSize={kavlings.per_page || 15}
                        totalItems={kavlings.total}
                        onPageChange={(p) => applySearch(search, statusFilter, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 kavling'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} kavling`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman kavling',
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
                                Kode kavling
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={handleSortChange}>
                                Nama / lokasi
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
                            title={hasSearch ? 'Kavling tidak ditemukan' : 'Belum ada data kavling'}
                            description={
                                hasSearch
                                    ? `Tidak ada kavling yang cocok dengan kata kunci "${filters?.search}".`
                                    : 'Daftarkan kavling pertama untuk acuan validasi laporan divisi.'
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
                                        Tambah Kavling
                                    </HaluvaButton>
                                )
                            }
                        />
                    ) : (
                        sortedRows.map((item) => (
                            <tr key={item.id}>
                                {visibleSet.has('code') && (
                                    <td className="font-semibold text-[var(--haluva-text-color)]">{item.code}</td>
                                )}
                                {visibleSet.has('name') && <td className="font-medium">{item.name || '—'}</td>}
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
                                        ariaLabel={`Aksi kavling ${item.code}`}
                                        items={[
                                            {
                                                key: 'edit',
                                                label: 'Edit kavling',
                                                icon: <Pencil className="size-3.5" />,
                                                onSelect: () => openEdit(item),
                                            },
                                            item.is_active
                                                ? {
                                                      key: 'archive',
                                                      label: 'Arsipkan kavling',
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
                        <DialogTitle>{editing ? 'Edit Kavling' : 'Tambah Kavling'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui informasi kavling dan lokasi.'
                                : 'Daftarkan kavling baru pada kawasan SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="kavling-code"
                            label="Kode Kavling"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value)}
                            placeholder="Contoh: K-08"
                            error={form.errors.code}
                            required
                        />
                        <HaluvaInput
                            id="kavling-name"
                            label="Nama / Lokasi Kavling (Opsional)"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Contoh: Kavling Industri K-08"
                            error={form.errors.name}
                        />
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Kavling aktif"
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
                title={`Arsipkan Kavling ${archiving?.code ?? ''}?`}
                itemLabel={archiving ? `${archiving.code}${archiving.name ? ` — ${archiving.name}` : ''}` : ''}
                warningMessage="Kavling ini tidak akan muncul pada pilihan data baru. Data historis dan data terbit yang sudah merujuk ke kavling ini tetap tersimpan dan dapat ditelusuri."
                usageCount={archiving ? (usageMap[archiving.id] ?? 0) : 0}
                confirmLabel="Arsipkan Kavling"
                processing={confirmBusy}
                onConfirm={confirmArchive}
            />

            <DoubleConfirmDialog
                open={Boolean(deleting)}
                onOpenChange={(open) => !open && setDeleting(null)}
                mode="delete"
                title="Hapus Kavling Secara Permanen?"
                itemLabel={deleting ? `${deleting.code}${deleting.name ? ` — ${deleting.name}` : ''}` : ''}
                warningMessage="Tindakan ini tidak dapat dibatalkan. Ketik kode kavling untuk mengonfirmasi penghapusan."
                expectedText={deleting?.code ?? ''}
                confirmLabel="Hapus Permanen"
                processing={confirmBusy}
                onConfirm={confirmDelete}
            />
        </AppLayout>
    );
}
