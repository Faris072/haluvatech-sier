import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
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
    Text as HaluvaText,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridRowActionItem,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    CheckCircle2,
    Columns3,
    Eye,
    FileSpreadsheet,
    Pencil,
    Plus,
    Power,
    SlidersHorizontal,
    Trash2,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
import { type DataDictionaryTemplate } from '@/types';

interface TemplatesIndexProps {
    templates: DataDictionaryTemplate[];
}

const TEMPLATE_COLUMNS: DataGridColumnOption[] = [
    { id: 'version', label: 'Versi', hideable: false },
    { id: 'name', label: 'Nama templat', hideable: false },
    { id: 'columns', label: 'Jumlah kolom', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
    { id: 'updated_at', label: 'Terakhir diperbarui', hideable: true },
];

const DEFAULT_COLUMN_IDS = TEMPLATE_COLUMNS.map((c) => c.id);

const SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'version', label: 'Versi', ascLabel: 'Terlama (v1 → terbaru)', descLabel: 'Terbaru (terbaru → v1)' },
    { key: 'name', label: 'Nama templat', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'columns', label: 'Jumlah kolom', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'updated_at', label: 'Terakhir diperbarui', ascLabel: 'Terlama', descLabel: 'Terbaru' },
];

export default function Index({ templates }: TemplatesIndexProps) {
    const [statusTab, setStatusTab] = useState<'all' | 'active' | 'archived'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [filters, setFilters] = useState<Record<string, string | string[]>>({ columnState: '' });
    const [sort, setSort] = useState<DataGridSortState | null>({ key: 'version', direction: 'desc' });
    const [visibleColumns, setVisibleColumns] = useDataGridColumnVisibility(
        'sier:templates:visible-columns',
        DEFAULT_COLUMN_IDS,
    );
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [deletingTemplate, setDeletingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [activatingTemplate, setActivatingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [activateConfirmed, setActivateConfirmed] = useState(false);

    const templateForm = useForm({
        name: '',
        description: '',
        source_template_id: 'none',
    });

    const visibleSet = useMemo(() => new Set(visibleColumns), [visibleColumns]);
    const totalRenderedCols = visibleColumns.length + 1; // +1 for Aksi column

    const sourceTemplateOptions = useMemo<SearchableSelectOption[]>(
        () =>
            templates.map((t) => ({
                value: String(t.id),
                label: `v${t.version} — ${t.name} (${t.columns?.length ?? 0} kolom)`,
            })),
        [templates],
    );

    const stats = useMemo(() => {
        const activeCount = templates.filter((t) => t.is_active).length;
        const withColumns = templates.filter((t) => (t.columns?.length ?? 0) > 0).length;
        return {
            total: templates.length,
            active: activeCount,
            archived: templates.length - activeCount,
            withColumns,
            withoutColumns: templates.length - withColumns,
        };
    }, [templates]);

    const filterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'columnState',
                label: 'Kelengkapan kolom',
                options: [
                    { value: 'has_columns', label: 'Sudah memiliki kolom', count: stats.withColumns },
                    { value: 'empty_columns', label: 'Belum memiliki kolom', count: stats.withoutColumns },
                ],
            },
        ],
        [stats.withColumns, stats.withoutColumns],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        const colState = filters.columnState;
        if (colState === 'has_columns') {
            chips.push({
                key: 'columnState:has_columns',
                groupKey: 'columnState',
                groupLabel: 'Kelengkapan kolom',
                label: 'Sudah memiliki kolom',
            });
        } else if (colState === 'empty_columns') {
            chips.push({
                key: 'columnState:empty_columns',
                groupKey: 'columnState',
                groupLabel: 'Kelengkapan kolom',
                label: 'Belum memiliki kolom',
            });
        }
        return chips;
    }, [filters]);

    const filteredAndSorted = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const colState = typeof filters.columnState === 'string' ? filters.columnState : '';

        const filtered = templates.filter((t) => {
            if (statusTab === 'active' && !t.is_active) return false;
            if (statusTab === 'archived' && t.is_active) return false;
            const colCount = t.columns?.length ?? 0;
            if (colState === 'has_columns' && colCount === 0) return false;
            if (colState === 'empty_columns' && colCount > 0) return false;
            if (q) {
                const hay = `${t.name} ${t.description ?? ''} v${t.version}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (!sort) return filtered;

        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => {
            if (sort.key === 'version') {
                return (a.version - b.version) * mul;
            }
            if (sort.key === 'columns') {
                return ((a.columns?.length ?? 0) - (b.columns?.length ?? 0)) * mul;
            }
            if (sort.key === 'updated_at') {
                const ta = new Date(a.updated_at || a.created_at || 0).getTime();
                const tb = new Date(b.updated_at || b.created_at || 0).getTime();
                return (ta - tb) * mul;
            }
            return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }) * mul;
        });
    }, [templates, statusTab, filters, searchQuery, sort]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedTemplates = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filteredAndSorted.slice(start, start + pageSize);
    }, [filteredAndSorted, safePage, pageSize]);

    const hasActiveCriteria =
        statusTab !== 'all' || Boolean(searchQuery.trim()) || activeFilterChips.length > 0;

    const resetAllCriteria = () => {
        setStatusTab('all');
        setSearchQuery('');
        setFilters({ columnState: '' });
        setPage(1);
    };

    const openCreateTemplate = () => {
        setEditingTemplate(null);
        templateForm.setData({
            name: '',
            description: '',
            source_template_id: 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const openEditTemplate = (tpl: DataDictionaryTemplate) => {
        setEditingTemplate(tpl);
        templateForm.setData({
            name: tpl.name,
            description: tpl.description ?? '',
            source_template_id: 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const submitTemplate = (e: FormEvent) => {
        e.preventDefault();
        const basePayload = {
            entity_type: editingTemplate ? editingTemplate.entity_type : 'master',
            name: templateForm.data.name,
            description: templateForm.data.description || null,
            instansi_id: editingTemplate ? (editingTemplate.instansi_id ?? null) : null,
        };

        if (editingTemplate) {
            router.put(`/templates/${editingTemplate.id}`, basePayload, {
                preserveScroll: true,
                onSuccess: () => {
                    setTemplateDialogOpen(false);
                    setEditingTemplate(null);
                },
                onError: (errs) => templateForm.setError(errs as Record<string, string>),
            });
            return;
        }

        const createPayload =
            templateForm.data.source_template_id !== 'none'
                ? { ...basePayload, source_template_id: Number(templateForm.data.source_template_id) }
                : basePayload;

        router.post('/templates', createPayload, {
            preserveScroll: true,
            onSuccess: () => {
                setTemplateDialogOpen(false);
                templateForm.reset();
            },
            onError: (errs) => templateForm.setError(errs as Record<string, string>),
        });
    };

    const confirmDeleteTemplate = () => {
        if (!deletingTemplate) return;
        router.delete(`/templates/${deletingTemplate.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeletingTemplate(null),
        });
    };

    const openActivateTemplate = (template: DataDictionaryTemplate) => {
        setActivateConfirmed(false);
        setActivatingTemplate(template);
    };

    const confirmActivateTemplate = () => {
        if (!activatingTemplate || !activateConfirmed) return;
        router.post(
            `/templates/${activatingTemplate.id}/activate`,
            {},
            {
                preserveScroll: true,
                onSuccess: () => {
                    setActivatingTemplate(null);
                    setActivateConfirmed(false);
                },
            },
        );
    };

    const buildRowActions = (tpl: DataDictionaryTemplate): DataGridRowActionItem[] => {
        const items: DataGridRowActionItem[] = [
            {
                key: 'detail',
                label: 'Lihat detail',
                icon: <Eye className="size-3.5" />,
                href: `/templates/${tpl.id}`,
                onSelect: () => router.visit(`/templates/${tpl.id}`),
            },
            {
                key: 'columns',
                label: 'Atur kolom templat',
                icon: <SlidersHorizontal className="size-3.5" />,
                href: `/templates/${tpl.id}`,
                onSelect: () => router.visit(`/templates/${tpl.id}`),
            },
            {
                key: 'edit',
                label: 'Edit templat',
                icon: <Pencil className="size-3.5" />,
                onSelect: () => openEditTemplate(tpl),
            },
        ];

        if (!tpl.is_active) {
            items.push({
                key: 'activate',
                label: 'Aktifkan templat',
                icon: <Power className="size-3.5" />,
                onSelect: () => openActivateTemplate(tpl),
            });
        }

        items.push({
            key: 'delete',
            label: 'Hapus templat',
            icon: <Trash2 className="size-3.5" />,
            destructive: true,
            separatorBefore: true,
            disabled: tpl.is_active,
            disabledReason: tpl.is_active ? 'Versi aktif tidak dapat dihapus' : undefined,
            onSelect: () => setDeletingTemplate(tpl),
        });

        return items;
    };

    return (
        <AppLayout title="Templat Dokumen">
            <Head title="Templat Dokumen" />

            <HaluvaPageHeader
                title="Versi Templat Dokumen"
                description="Kelola struktur dan versi templat yang digunakan untuk pengajuan data."
            />

            {/* Compact KPI summary strip */}
            <HaluvaCard className="overflow-hidden [&_.haluva-card__body]:p-0">
                <div className="grid divide-y divide-[var(--haluva-border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="flex items-center gap-3 px-4 py-3">
                        <FileSpreadsheet className="size-4 shrink-0 text-[var(--haluva-action)]" />
                        <div className="min-w-0">
                            <HaluvaText as="p" variant="caption" muted>
                                Total versi templat
                            </HaluvaText>
                            <HaluvaText as="p" variant="body" className="text-lg font-semibold tabular-nums">
                                {formatNumber(stats.total)}
                            </HaluvaText>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 px-4 py-3">
                        <CheckCircle2 className="size-4 shrink-0 text-emerald-700" />
                        <div className="min-w-0">
                            <HaluvaText as="p" variant="caption" muted>
                                Versi aktif
                            </HaluvaText>
                            <HaluvaText as="p" variant="body" className="text-lg font-semibold tabular-nums">
                                {formatNumber(stats.active)}
                            </HaluvaText>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 px-4 py-3">
                        <Columns3 className="size-4 shrink-0 text-[var(--haluva-muted-text)]" />
                        <div className="min-w-0">
                            <HaluvaText as="p" variant="caption" muted>
                                Versi arsip
                            </HaluvaText>
                            <HaluvaText as="p" variant="body" className="text-lg font-semibold tabular-nums">
                                {formatNumber(stats.archived)}
                            </HaluvaText>
                        </div>
                    </div>
                </div>
            </HaluvaCard>

            <HaluvaDataGrid
                label="Daftar Versi Templat Dokumen"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTabs
                                ariaLabel="Filter status templat"
                                value={statusTab}
                                onChange={(val) => {
                                    setStatusTab(val as 'all' | 'active' | 'archived');
                                    setPage(1);
                                }}
                                tabs={[
                                    { value: 'all', label: 'Semua', count: stats.total },
                                    { value: 'active', label: 'Aktif', count: stats.active },
                                    { value: 'archived', label: 'Arsip', count: stats.archived },
                                ]}
                            />
                        }
                        right={
                            <>
                                <DataGridFilter
                                    groups={filterGroups}
                                    value={filters}
                                    onChange={(next) => {
                                        setFilters(next);
                                        setPage(1);
                                    }}
                                    onReset={() => {
                                        setFilters({ columnState: '' });
                                        setPage(1);
                                    }}
                                    labels={{
                                        tooltip: 'Filter data',
                                        title: 'Filter data',
                                        all: 'Semua',
                                        reset: 'Atur ulang',
                                        apply: 'Terapkan',
                                        searchPlaceholder: 'Cari opsi...',
                                        emptySearch: 'Opsi tidak ditemukan',
                                    }}
                                />
                                <DataGridColumnVisibility
                                    columns={TEMPLATE_COLUMNS}
                                    visibleColumns={visibleColumns}
                                    onChange={setVisibleColumns}
                                    defaultVisibleColumns={DEFAULT_COLUMN_IDS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                        searchPlaceholder: 'Cari kolom...',
                                    }}
                                />
                                <DataGridSort
                                    options={SORT_OPTIONS}
                                    value={sort}
                                    onChange={(next) => {
                                        setSort(next);
                                        setPage(1);
                                    }}
                                    labels={{
                                        tooltip: 'Urutkan data',
                                        title: 'Urutkan berdasarkan',
                                        reset: 'Kembalikan bawaan',
                                        asc: 'Menaik',
                                        desc: 'Menurun',
                                    }}
                                />
                                <DataGridSearch
                                    value={searchQuery}
                                    onChange={(val) => {
                                        setSearchQuery(val);
                                        setPage(1);
                                    }}
                                    placeholder="Cari nama templat atau catatan..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton variant="primary" size="lg" onClick={openCreateTemplate}>
                                    <Plus className="size-3.5" />
                                    Buat Versi Baru
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={() => {
                            setFilters({ columnState: '' });
                            setPage(1);
                        }}
                        onReset={() => {
                            setFilters({ columnState: '' });
                            setPage(1);
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={safePage}
                        pageSize={pageSize}
                        totalItems={filteredAndSorted.length}
                        pageSizeOptions={[10, 25, 50, 100]}
                        onPageChange={setPage}
                        onPageSizeChange={(nextSize) => {
                            setPageSize(nextSize);
                            setPage(1);
                        }}
                        labels={{
                            summary: ({ from, to, total }) =>
                                `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} data`,
                            rowsPerPage: 'Baris per halaman',
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman templat',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('version') && (
                            <DataGridSortHeader
                                sortKey="version"
                                sort={sort}
                                onSortChange={(next) => {
                                    setSort(next);
                                    setPage(1);
                                }}
                                className="w-24"
                            >
                                Versi
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('name') && (
                            <DataGridSortHeader
                                sortKey="name"
                                sort={sort}
                                onSortChange={(next) => {
                                    setSort(next);
                                    setPage(1);
                                }}
                            >
                                Nama templat
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('columns') && (
                            <DataGridSortHeader
                                sortKey="columns"
                                sort={sort}
                                onSortChange={(next) => {
                                    setSort(next);
                                    setPage(1);
                                }}
                                align="number"
                                className="w-36"
                            >
                                Jumlah kolom
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('status') && (
                            <th scope="col" className="w-28">
                                Status
                            </th>
                        )}
                        {visibleSet.has('updated_at') && (
                            <DataGridSortHeader
                                sortKey="updated_at"
                                sort={sort}
                                onSortChange={(next) => {
                                    setSort(next);
                                    setPage(1);
                                }}
                                className="w-44"
                            >
                                Terakhir diperbarui
                            </DataGridSortHeader>
                        )}
                        <th scope="col" className="haluva-data-grid__actions w-24">
                            Aksi
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {paginatedTemplates.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={totalRenderedCols}
                            title={templates.length === 0 ? 'Belum ada templat' : 'Templat tidak ditemukan'}
                            description={
                                templates.length === 0
                                    ? 'Buat templat pertama untuk menentukan struktur kolom standar.'
                                    : 'Coba gunakan kata kunci lain atau ubah filter.'
                            }
                            action={
                                templates.length === 0 ? (
                                    <HaluvaButton variant="primary" size="md" onClick={openCreateTemplate}>
                                        <Plus className="size-3.5" />
                                        Buat Versi Baru
                                    </HaluvaButton>
                                ) : hasActiveCriteria ? (
                                    <HaluvaButton variant="secondary" size="sm" onClick={resetAllCriteria}>
                                        Hapus filter
                                    </HaluvaButton>
                                ) : undefined
                            }
                        />
                    ) : (
                        paginatedTemplates.map((tpl) => {
                            const description = tpl.description?.trim();
                            const colCount = tpl.columns?.length ?? 0;
                            return (
                                <tr key={tpl.id}>
                                    {visibleSet.has('version') && (
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge variant="neutral" className="font-mono">
                                                v{tpl.version}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('name') && (
                                        <td>
                                            <Link
                                                href={`/templates/${tpl.id}`}
                                                className="haluva-data-grid__cell-primary hover:text-[var(--haluva-action)] hover:underline"
                                            >
                                                {tpl.name}
                                            </Link>
                                            {description && (
                                                <span className="haluva-data-grid__cell-secondary line-clamp-1">
                                                    {description}
                                                </span>
                                            )}
                                        </td>
                                    )}
                                    {visibleSet.has('columns') && (
                                        <td className="haluva-data-grid__number">
                                            <Link
                                                href={`/templates/${tpl.id}`}
                                                className="text-[var(--haluva-text-color)] hover:text-[var(--haluva-action)] hover:underline"
                                            >
                                                {formatNumber(colCount)} kolom
                                            </Link>
                                        </td>
                                    )}
                                    {visibleSet.has('status') && (
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge variant={tpl.is_active ? 'success' : 'neutral'}>
                                                {tpl.is_active ? 'Aktif' : 'Arsip'}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('updated_at') && (
                                        <td className="whitespace-nowrap text-[var(--haluva-muted-text)] tabular-nums">
                                            {formatDateTime(tpl.updated_at || tpl.created_at)}
                                        </td>
                                    )}
                                    <td className="haluva-data-grid__actions">
                                        <DataGridRowActions
                                            label="Aksi"
                                            ariaLabel={`Aksi untuk ${tpl.name}`}
                                            items={buildRowActions(tpl)}
                                        />
                                    </td>
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </HaluvaDataGrid>

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editingTemplate ? 'Edit Versi Templat' : 'Buat Versi Templat Baru'}</DialogTitle>
                        <DialogDescription>
                            {editingTemplate
                                ? 'Perbarui informasi versi templat dokumen.'
                                : 'Buat versi baru templat dokumen. Pengaturan kolom dilakukan di halaman detail versi.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitTemplate} className="space-y-4">
                        <HaluvaInput
                            id="tpl-name"
                            label="Nama Versi Templat"
                            value={templateForm.data.name}
                            onChange={(e) => templateForm.setData('name', e.target.value)}
                            placeholder="Contoh: Templat Dokumen v1"
                            error={templateForm.errors.name}
                            required
                        />
                        <HaluvaInput
                            id="tpl-desc"
                            label="Catatan Perubahan (Opsional)"
                            value={templateForm.data.description}
                            onChange={(e) => templateForm.setData('description', e.target.value)}
                            placeholder="Ringkasan perubahan atau cakupan versi templat"
                        />
                        {!editingTemplate && templates.length > 0 && (
                            <div className="space-y-1.5">
                                <Label>Salin Kolom dari Versi Sebelumnya (Opsional)</Label>
                                <SearchableSelect
                                    value={templateForm.data.source_template_id}
                                    onValueChange={(v) => templateForm.setData('source_template_id', v)}
                                    pinnedOptions={[
                                        {
                                            value: 'none',
                                            label: 'Mulai dengan 3 kolom bawaan (Divisi, Kavling, Tenant)',
                                        },
                                    ]}
                                    options={sourceTemplateOptions}
                                    placeholder="Pilih versi sumber..."
                                    searchPlaceholder="Cari versi templat..."
                                />
                            </div>
                        )}
                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setTemplateDialogOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton type="submit" variant="primary">
                                {editingTemplate ? 'Simpan Perubahan' : 'Simpan Versi'}
                            </HaluvaButton>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deletingTemplate)} onOpenChange={(open) => !open && setDeletingTemplate(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Versi Templat</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus versi{' '}
                            <span className="font-semibold text-foreground">{deletingTemplate?.name}</span> (v
                            {deletingTemplate?.version})? Semua pengaturan kolom pada versi ini akan ikut terhapus.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setDeletingTemplate(null)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="destructive" onClick={confirmDeleteTemplate}>
                            Hapus Versi
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog
                open={Boolean(activatingTemplate)}
                onOpenChange={(open) => {
                    if (!open) {
                        setActivatingTemplate(null);
                        setActivateConfirmed(false);
                    }
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Konfirmasi Aktivasi Versi Templat</DialogTitle>
                        <DialogDescription>
                            Anda akan mengaktifkan{' '}
                            <span className="font-semibold text-foreground">{activatingTemplate?.name}</span> (v
                            {activatingTemplate?.version}). Versi templat aktif saat ini akan otomatis diarsipkan,
                            sedangkan data pengajuan dan data terbit terdahulu tetap tersimpan dan dapat diakses.
                        </DialogDescription>
                    </DialogHeader>
                    {(activatingTemplate?.columns?.length ?? 0) === 0 && (
                        <Alert variant="destructive">
                            <AlertDescription>
                                <p className="leading-relaxed">
                                    <strong>Peringatan:</strong> Templat ini belum memiliki kolom. Mengaktifkan templat
                                    kosong akan membuat divisi tidak memiliki struktur kolom standar saat mengunggah
                                    laporan.
                                </p>
                            </AlertDescription>
                        </Alert>
                    )}
                    <HaluvaCheckbox
                        variant="card"
                        checked={activateConfirmed}
                        onChange={(e) => setActivateConfirmed(e.target.checked)}
                        label="Konfirmasi pergantian versi aktif"
                        description="Saya memahami bahwa versi templat aktif sebelumnya akan diarsipkan dan versi ini digunakan sebagai standar aktif untuk pengajuan berikutnya."
                    />
                    <DialogFooter>
                        <HaluvaButton
                            variant="secondary"
                            onClick={() => {
                                setActivatingTemplate(null);
                                setActivateConfirmed(false);
                            }}
                        >
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="primary" disabled={!activateConfirmed} onClick={confirmActivateTemplate}>
                            Ya, Aktifkan Versi Ini
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
