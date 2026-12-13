import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    DataGrid as HaluvaDataGrid,
    DataGridActiveFilters,
    DataGridColumnVisibility,
    DataGridEmptyRow,
    DataGridFilter,
    DataGridPagination,
    DataGridSearch,
    DataGridSort,
    DataGridSortHeader,
    DataGridTitle,
    DataGridToolbar,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router } from '@inertiajs/react';
import { FileSpreadsheet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { DocumentPreviewPanel } from '@/components/DocumentPreviewPanel';
import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber, formatPeriodMonth } from '@/lib/format';
import { getBatchStatusMeta } from '@/lib/status';
import { cn } from '@/lib/utils';
import { type Divisi, formatEntityTypeLabel, type ImportBatch, type Instansi, type Paginator } from '@/types';

const UPLOAD_COLUMNS: DataGridColumnOption[] = [
    { id: 'period', label: 'Periode', hideable: false },
    { id: 'org', label: 'Kawasan & divisi', hideable: false },
    { id: 'template', label: 'Templat', hideable: true },
    { id: 'file', label: 'Berkas', hideable: true },
    { id: 'uploader', label: 'Pengunggah', hideable: true },
    { id: 'rows', label: 'Ringkasan baris', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
];
const UPLOAD_DEFAULT_COLS = UPLOAD_COLUMNS.map((c) => c.id);
const UPLOAD_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'period', label: 'Periode', ascLabel: 'Terlama', descLabel: 'Terbaru' },
    { key: 'rows', label: 'Total baris', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'status', label: 'Status', ascLabel: 'A–Z', descLabel: 'Z–A' },
];

interface DivisionUploadsProps {
    batches: Paginator<ImportBatch>;
    instansis?: Instansi[];
    divisis?: Divisi[];
    filters?: {
        instansi_id?: string;
        divisi_id?: string;
        status?: string;
        search?: string;
    };
}

const STATUS_OPTIONS = [
    { value: 'draft', label: 'Draf' },
    { value: 'submitted', label: 'Menunggu Pemeriksaan' },
    { value: 'partially_published', label: 'Dalam Pemeriksaan' },
    { value: 'published', label: 'Terbit' },
];

function mapBatchBadgeVariant(status: string): {
    variant: 'neutral' | 'info' | 'success' | 'danger';
    appearance?: 'soft' | 'solid' | 'outline';
} {
    if (status === 'published') return { variant: 'success', appearance: 'solid' };
    if (status === 'submitted' || status === 'partially_published') return { variant: 'info' };
    if (status === 'rejected') return { variant: 'danger' };
    return { variant: 'neutral' };
}

export default function DivisionUploads({ batches, instansis = [], divisis = [], filters }: DivisionUploadsProps) {
    const [instansiId, setInstansiId] = useState(filters?.instansi_id || 'all');
    const [divisiId, setDivisiId] = useState(filters?.divisi_id || 'all');
    const [status, setStatus] = useState(filters?.status || 'all');
    const [search, setSearch] = useState(filters?.search ?? '');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:uploads:cols', UPLOAD_DEFAULT_COLS);
    const [selectedBatch, setSelectedBatch] = useState<ImportBatch | null>(null);

    useEffect(() => {
        if (!selectedBatch) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedBatch(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedBatch]);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasActiveFilters = Boolean(instansiId !== 'all' || divisiId !== 'all' || status !== 'all' || search);

    const applyFilters = (
        nextInstansi: string,
        nextDivisi: string,
        nextStatus: string,
        nextSearch: string,
        nextPage?: number,
    ) => {
        router.get(
            '/division-uploads',
            {
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
                divisi_id: nextDivisi !== 'all' ? nextDivisi : undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
                search: nextSearch || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const filteredDivisis = useMemo(
        () => (instansiId !== 'all' ? divisis.filter((d) => String(d.instansi_id) === instansiId) : divisis),
        [divisis, instansiId],
    );

    const filterGroups = useMemo<DataGridFilterGroup[]>(() => {
        const groups: DataGridFilterGroup[] = [];
        if (instansis.length > 0) {
            groups.push({
                key: 'instansi_id',
                label: 'Kawasan / Instansi',
                searchable: instansis.length > 6,
                options: instansis.map((ins) => ({ value: String(ins.id), label: `${ins.code} — ${ins.name}` })),
            });
        }
        if (filteredDivisis.length > 0) {
            groups.push({
                key: 'divisi_id',
                label: 'Divisi',
                searchable: filteredDivisis.length > 6,
                options: filteredDivisis.map((d) => ({ value: String(d.id), label: `${d.code} — ${d.name}` })),
            });
        }
        groups.push({
            key: 'status',
            label: 'Status',
            options: STATUS_OPTIONS,
        });
        return groups;
    }, [instansis, filteredDivisis]);

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        if (instansiId !== 'all') {
            const ins = instansis.find((i) => String(i.id) === instansiId);
            chips.push({
                key: `ins:${instansiId}`,
                groupKey: 'instansi_id',
                groupLabel: 'Kawasan',
                label: ins ? `${ins.code} — ${ins.name}` : `#${instansiId}`,
            });
        }
        if (divisiId !== 'all') {
            const d = divisis.find((x) => String(x.id) === divisiId);
            chips.push({
                key: `div:${divisiId}`,
                groupKey: 'divisi_id',
                groupLabel: 'Divisi',
                label: d ? `${d.code} — ${d.name}` : `#${divisiId}`,
            });
        }
        if (status !== 'all') {
            const st = STATUS_OPTIONS.find((s) => s.value === status);
            chips.push({
                key: `st:${status}`,
                groupKey: 'status',
                groupLabel: 'Status',
                label: st?.label ?? status,
            });
        }
        return chips;
    }, [instansiId, divisiId, status, instansis, divisis]);

    const sortedRows = useMemo(() => {
        if (!sort) return batches.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...batches.data].sort((a, b) => {
            if (sort.key === 'rows') return (a.total_rows - b.total_rows) * mul;
            if (sort.key === 'status') return a.status.localeCompare(b.status) * mul;
            return a.period_month.localeCompare(b.period_month) * mul;
        });
    }, [batches.data, sort]);

    const workAreaNode = selectedBatch ? (
        <DocumentPreviewPanel batch={selectedBatch} onClose={() => setSelectedBatch(null)} />
    ) : undefined;

    return (
        <AppLayout
            title="Riwayat Unggahan Divisi"
            workArea={workAreaNode}
            workAreaLabel="Pratinjau dokumen unggahan"
            workAreaResizable
            workAreaDefaultWidth={540}
            workAreaMinWidth={320}
            workAreaMaxWidth={920}
        >
            <Head title="Riwayat Unggahan Divisi" />

            <HaluvaPageHeader
                title="Riwayat Unggahan Divisi"
                description="Pantau seluruh riwayat pengajuan dan unggahan berkas dari setiap divisi lintas periode. Klik berkas untuk membuka isinya di panel samping."
            />

            <HaluvaDataGrid
                label="Daftar Riwayat Unggahan Divisi"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTitle title="Daftar unggahan" count={`${formatNumber(batches.total)} unggahan`} />
                        }
                        right={
                            <>
                                <DataGridFilter
                                    groups={filterGroups}
                                    value={{
                                        instansi_id: instansiId === 'all' ? '' : instansiId,
                                        divisi_id: divisiId === 'all' ? '' : divisiId,
                                        status: status === 'all' ? '' : status,
                                    }}
                                    onChange={(next) => {
                                        const ni =
                                            typeof next.instansi_id === 'string' && next.instansi_id
                                                ? next.instansi_id
                                                : 'all';
                                        const nd =
                                            ni !== instansiId
                                                ? 'all'
                                                : typeof next.divisi_id === 'string' && next.divisi_id
                                                  ? next.divisi_id
                                                  : 'all';
                                        const ns = typeof next.status === 'string' && next.status ? next.status : 'all';
                                        setInstansiId(ni);
                                        setDivisiId(nd);
                                        setStatus(ns);
                                        applyFilters(ni, nd, ns, search);
                                    }}
                                    onReset={() => {
                                        setInstansiId('all');
                                        setDivisiId('all');
                                        setStatus('all');
                                        applyFilters('all', 'all', 'all', search);
                                    }}
                                    labels={{
                                        tooltip: 'Filter data',
                                        title: 'Filter unggahan',
                                        all: 'Semua',
                                        reset: 'Atur ulang',
                                    }}
                                />
                                <DataGridColumnVisibility
                                    columns={UPLOAD_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={UPLOAD_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={UPLOAD_SORT_OPTIONS}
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
                                        applyFilters(instansiId, divisiId, status, val);
                                    }}
                                    debounceMs={300}
                                    placeholder="Cari berkas atau periode..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={(chip) => {
                            if (chip.groupKey === 'instansi_id') {
                                setInstansiId('all');
                                setDivisiId('all');
                                applyFilters('all', 'all', status, search);
                            } else if (chip.groupKey === 'divisi_id') {
                                setDivisiId('all');
                                applyFilters(instansiId, 'all', status, search);
                            } else if (chip.groupKey === 'status') {
                                setStatus('all');
                                applyFilters(instansiId, divisiId, 'all', search);
                            }
                        }}
                        onReset={() => {
                            setInstansiId('all');
                            setDivisiId('all');
                            setStatus('all');
                            applyFilters('all', 'all', 'all', search);
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={batches.current_page}
                        pageSize={batches.per_page || 15}
                        totalItems={batches.total}
                        onPageChange={(p) => applyFilters(instansiId, divisiId, status, search, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 unggahan'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} unggahan`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman unggahan',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('period') && (
                            <DataGridSortHeader sortKey="period" sort={sort} onSortChange={setSort}>
                                Periode
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('org') && <th scope="col">Kawasan &amp; divisi</th>}
                        {visibleSet.has('template') && <th scope="col">Templat</th>}
                        {visibleSet.has('file') && <th scope="col">Berkas</th>}
                        {visibleSet.has('uploader') && <th scope="col">Pengunggah</th>}
                        {visibleSet.has('rows') && (
                            <DataGridSortHeader sortKey="rows" sort={sort} onSortChange={setSort}>
                                Ringkasan baris
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('status') && (
                            <DataGridSortHeader sortKey="status" sort={sort} onSortChange={setSort}>
                                Status
                            </DataGridSortHeader>
                        )}
                    </tr>
                </thead>
                <tbody>
                    {sortedRows.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={Math.max(1, visibleCols.length)}
                            title={hasActiveFilters ? 'Unggahan tidak ditemukan' : 'Belum ada riwayat unggahan'}
                            description={
                                hasActiveFilters
                                    ? 'Coba gunakan kata kunci lain atau ubah filter.'
                                    : 'Riwayat unggahan dari setiap divisi akan tampil di sini.'
                            }
                            action={
                                hasActiveFilters ? (
                                    <HaluvaButton
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setInstansiId('all');
                                            setDivisiId('all');
                                            setStatus('all');
                                            setSearch('');
                                            applyFilters('all', 'all', 'all', '');
                                        }}
                                    >
                                        Hapus filter
                                    </HaluvaButton>
                                ) : undefined
                            }
                        />
                    ) : (
                        sortedRows.map((batch) => {
                            const meta = getBatchStatusMeta(batch.status);
                            const badgeStyle = mapBatchBadgeVariant(batch.status);
                            const isSelected = selectedBatch?.id === batch.id;
                            return (
                                <tr
                                    key={batch.id}
                                    onClick={() => setSelectedBatch(isSelected ? null : batch)}
                                    className={cn(
                                        'cursor-pointer transition-colors',
                                        isSelected && 'bg-[var(--haluva-hover-surface)]',
                                    )}
                                >
                                    {visibleSet.has('period') && (
                                        <td className="text-xs whitespace-nowrap">
                                            {formatPeriodMonth(batch.period_month)}
                                        </td>
                                    )}
                                    {visibleSet.has('org') && (
                                        <td className="text-xs">
                                            <div className="font-medium">
                                                {batch.instansi
                                                    ? `${batch.instansi.code} — ${batch.instansi.name}`
                                                    : '—'}
                                            </div>
                                            <div className="text-[var(--haluva-muted-text)]">
                                                {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('template') && (
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge variant="neutral">
                                                {batch.template?.name ?? formatEntityTypeLabel(batch.entity_type)}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('file') && (
                                        <td>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setSelectedBatch(isSelected ? null : batch);
                                                }}
                                                className="group flex items-center gap-1.5 text-left font-medium text-[var(--haluva-text-color)] hover:text-[var(--haluva-action)]"
                                            >
                                                <FileSpreadsheet className="size-3.5 shrink-0 text-[var(--haluva-muted-text)] group-hover:text-[var(--haluva-action)]" />
                                                <span className="max-w-xs truncate underline-offset-2 group-hover:underline">
                                                    {batch.file_name || 'Input Form Standar'}
                                                </span>
                                            </button>
                                        </td>
                                    )}
                                    {visibleSet.has('uploader') && (
                                        <td className="text-xs text-[var(--haluva-muted-text)]">
                                            {batch.uploader?.name ?? '—'}
                                        </td>
                                    )}
                                    {visibleSet.has('rows') && (
                                        <td className="text-xs tabular-nums">
                                            <div>
                                                <span className="font-medium">{formatNumber(batch.total_rows)}</span>{' '}
                                                total ·{' '}
                                                <span className="text-emerald-800">
                                                    {formatNumber(batch.published_rows)} terbit
                                                </span>
                                            </div>
                                            <div className="text-[11px] text-[var(--haluva-muted-text)]">
                                                <span className="text-emerald-700">
                                                    {formatNumber(batch.valid_rows)} lolos
                                                </span>{' '}
                                                ·{' '}
                                                <span className="text-[var(--haluva-danger-text)]">
                                                    {formatNumber(batch.flagged_rows)} perbaikan
                                                </span>
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('status') && (
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge
                                                variant={badgeStyle.variant}
                                                appearance={badgeStyle.appearance}
                                            >
                                                {meta.label}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </HaluvaDataGrid>
        </AppLayout>
    );
}
