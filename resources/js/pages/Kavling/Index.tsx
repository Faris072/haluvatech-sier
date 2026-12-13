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
    filters?: {
        search?: string;
    };
}

export default function Index({ kavlings, filters }: KavlingIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:kavling:cols', KAVLING_DEFAULT_COLS);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Kavling | null>(null);
    const [deleting, setDeleting] = useState<Kavling | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasSearch = Boolean(filters?.search);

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

    const applySearch = (nextSearch: string, nextPage?: number) => {
        router.get(
            '/kavlings',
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

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/kavlings/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Kavling">
            <Head title="Kavling" />

            <HaluvaPageHeader
                title="Data Referensi Kavling"
                description="Kelola daftar kavling dan lokasi di kawasan SIER sebagai acuan validasi laporan divisi."
            />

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
                        onPageChange={(p) => applySearch(search, p)}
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
                            <DataGridSortHeader sortKey="code" sort={sort} onSortChange={setSort} className="w-36">
                                Kode kavling
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader sortKey="name" sort={sort} onSortChange={setSort}>
                                Nama / lokasi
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
                                            applySearch('');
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
                                            {item.is_active ? 'Aktif' : 'Nonaktif'}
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
                                            {
                                                key: 'delete',
                                                label: 'Hapus kavling',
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

            <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Hapus Kavling</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus kavling <strong>{deleting?.code}</strong>?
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
