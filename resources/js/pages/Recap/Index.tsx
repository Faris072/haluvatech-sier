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
    DataGridSearch,
    DataGridSort,
    DataGridSortHeader,
    DataGridTitle,
    DataGridToolbar,
    Input as HaluvaInput,
    Text as HaluvaText,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router, usePage } from '@inertiajs/react';
import { BellRing, Building, CheckCircle2, Download, FileSpreadsheet, Layers, MapPin, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber, formatPeriodMonth } from '@/lib/format';
import {
    ENTITY_TYPE_LABELS,
    type EntityType,
    type Instansi,
    type PeriodReminder,
    type RecapSummary,
    type SharedProps,
} from '@/types';

interface RecapIndexProps {
    summary: RecapSummary;
    instansis: Instansi[];
    filters?: {
        period_month?: string;
        instansi_id?: string;
    };
    reminder_history?: PeriodReminder[];
}

const CARD_META: { key: EntityType; icon: typeof Building }[] = [
    { key: 'tenant', icon: Building },
    { key: 'aset', icon: Layers },
    { key: 'lokasi', icon: MapPin },
    { key: 'utilitas', icon: Zap },
];

const RECAP_COLUMNS: DataGridColumnOption[] = [
    { id: 'divisi', label: 'Divisi', hideable: false },
    { id: 'submitted', label: 'Pengajuan dikirim', hideable: true },
    { id: 'total_rows', label: 'Total baris', hideable: true },
    { id: 'published', label: 'Terbit', hideable: true },
    { id: 'conflicts', label: 'Konflik', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
];
const RECAP_DEFAULT_COLS = RECAP_COLUMNS.map((c) => c.id);

const RECAP_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'divisi', label: 'Divisi', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'submitted', label: 'Pengajuan dikirim', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'total_rows', label: 'Total baris', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'published', label: 'Terbit', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'conflicts', label: 'Konflik', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
];

function getRecapStatus(div: RecapSummary['divisions'][number]) {
    const hasSubmitted = div.submitted_batches > 0;
    if (!hasSubmitted) {
        return div.total_rows > 0
            ? { key: 'draft', label: 'Draf', variant: 'neutral' as const }
            : { key: 'not_submitted', label: 'Belum Mengirim', variant: 'neutral' as const };
    }
    if (div.conflict_rows > 0) return { key: 'conflict', label: 'Konflik', variant: 'caution' as const };
    if ((div.needs_evidence_rows ?? 0) > 0)
        return { key: 'needs_evidence', label: 'Menunggu Bukti', variant: 'warning' as const };
    if (div.is_complete) return { key: 'complete', label: 'Selesai', variant: 'success' as const };
    return { key: 'in_progress', label: 'Dalam Proses', variant: 'info' as const };
}

export default function Index({ summary, instansis, filters, reminder_history = [] }: RecapIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canReconcile = Boolean(props.auth?.can?.reconcileData);
    const canSendReminders = Boolean(props.auth?.can?.sendReminders || props.auth?.can?.reconcileData);

    const [periodMonth, setPeriodMonth] = useState(filters?.period_month ?? summary.period_month);
    const [instansiId, setInstansiId] = useState(
        filters?.instansi_id ?? (summary.instansi_id ? String(summary.instansi_id) : 'all'),
    );
    const [sendingRemind, setSendingRemind] = useState(false);
    const [bulkRemindOpen, setBulkRemindOpen] = useState(false);
    const [selectedRemindDivisis, setSelectedRemindDivisis] = useState<number[]>([]);
    const [remindReason, setRemindReason] = useState('');

    const eligibleRemindDivisions = useMemo(
        () =>
            summary.divisions.filter(
                (d) => !d.is_complete || d.submitted_batches === 0 || (d.needs_evidence_rows ?? 0) > 0,
            ),
        [summary.divisions],
    );

    const openBulkRemindDialog = () => {
        setSelectedRemindDivisis(eligibleRemindDivisions.map((d) => d.divisi_id));
        setRemindReason('');
        setBulkRemindOpen(true);
    };

    const toggleRemindDivisi = (divId: number) => {
        setSelectedRemindDivisis((prev) =>
            prev.includes(divId) ? prev.filter((id) => id !== divId) : [...prev, divId],
        );
    };

    const submitBulkReminders = () => {
        if (selectedRemindDivisis.length === 0) return;
        setSendingRemind(true);
        router.post(
            '/recap/remind',
            {
                period_month: periodMonth,
                instansi_id: instansiId !== 'all' ? Number(instansiId) : undefined,
                divisi_ids: selectedRemindDivisis,
                reason: remindReason.trim() || undefined,
            },
            {
                preserveScroll: true,
                onSuccess: () => setBulkRemindOpen(false),
                onFinish: () => setSendingRemind(false),
            },
        );
    };
    const [divSearch, setDivSearch] = useState('');
    const [divFilters, setDivFilters] = useState<Record<string, string | string[]>>({ status: '' });
    const [divSort, setDivSort] = useState<DataGridSortState | null>({ key: 'divisi', direction: 'asc' });
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:recap:columns', RECAP_DEFAULT_COLS);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);

    const statusFilterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'status',
                label: 'Status divisi',
                options: [
                    { value: 'complete', label: 'Selesai' },
                    { value: 'in_progress', label: 'Dalam Proses' },
                    { value: 'conflict', label: 'Konflik' },
                    { value: 'needs_evidence', label: 'Menunggu Bukti' },
                    { value: 'draft', label: 'Draf' },
                    { value: 'not_submitted', label: 'Belum Mengirim' },
                ],
            },
        ],
        [],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const s = typeof divFilters.status === 'string' ? divFilters.status : '';
        if (!s) return [];
        const opt = statusFilterGroups[0].options.find((o) => o.value === s);
        return opt ? [{ key: `status:${s}`, groupKey: 'status', groupLabel: 'Status', label: opt.label }] : [];
    }, [divFilters, statusFilterGroups]);

    const filteredDivisions = useMemo(() => {
        const q = divSearch.trim().toLowerCase();
        const st = typeof divFilters.status === 'string' ? divFilters.status : '';
        const list = summary.divisions.filter((div) => {
            if (st && getRecapStatus(div).key !== st) return false;
            if (q && !`${div.divisi_code} ${div.divisi_name}`.toLowerCase().includes(q)) return false;
            return true;
        });
        if (!divSort) return list;
        const mul = divSort.direction === 'asc' ? 1 : -1;
        return [...list].sort((a, b) => {
            if (divSort.key === 'submitted') return (a.submitted_batches - b.submitted_batches) * mul;
            if (divSort.key === 'total_rows') return (a.total_rows - b.total_rows) * mul;
            if (divSort.key === 'published') return (a.published_rows - b.published_rows) * mul;
            if (divSort.key === 'conflicts') return (a.conflict_rows - b.conflict_rows) * mul;
            return `${a.divisi_code} ${a.divisi_name}`.localeCompare(`${b.divisi_code} ${b.divisi_name}`, 'id') * mul;
        });
    }, [summary.divisions, divSearch, divFilters, divSort]);

    const totalPages = Math.max(1, Math.ceil(filteredDivisions.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedDivisions = useMemo(
        () => filteredDivisions.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredDivisions, safePage, pageSize],
    );

    const applyFilter = (nextPeriod: string, nextInstansi: string) => {
        router.get(
            '/recap',
            {
                period_month: nextPeriod || undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const sendReminders = () => {
        setSendingRemind(true);
        router.post(
            '/recap/remind',
            {
                period_month: periodMonth,
                instansi_id: instansiId !== 'all' ? Number(instansiId) : undefined,
            },
            {
                preserveScroll: true,
                onFinish: () => setSendingRemind(false),
            },
        );
    };

    const exportHref = `/recap/export?period_month=${encodeURIComponent(periodMonth)}${
        instansiId !== 'all' ? `&instansi_id=${encodeURIComponent(instansiId)}` : ''
    }`;
    const exportXlsxHref = `${exportHref}&format=xlsx`;
    const formattedPeriod = formatPeriodMonth(summary.period_month);

    if (isAdminOrTI) {
        return (
            <AppLayout title="Rekapitulasi">
                <Head title="Rekapitulasi" />

                <HaluvaPageHeader
                    title={`Rekapitulasi ${formattedPeriod}`}
                    description="Ringkasan data terbit dan kelengkapan pengajuan setiap divisi."
                    actions={
                        <>
                            <a href={exportHref} className="no-underline">
                                <HaluvaButton variant="secondary" size="md">
                                    <Download className="size-3.5" />
                                    Unduh CSV
                                </HaluvaButton>
                            </a>
                            <a href={exportXlsxHref} className="no-underline">
                                <HaluvaButton variant="primary" size="md">
                                    <FileSpreadsheet className="size-3.5" />
                                    Unduh Excel
                                </HaluvaButton>
                            </a>
                            {canSendReminders && (
                                <HaluvaButton
                                    variant="secondary"
                                    size="md"
                                    onClick={openBulkRemindDialog}
                                    disabled={sendingRemind || eligibleRemindDivisions.length === 0}
                                >
                                    <BellRing className="size-3.5" />
                                    {sendingRemind ? 'Mengirim...' : 'Kirim Pengingat'}
                                </HaluvaButton>
                            )}
                        </>
                    }
                />

                {/* Toolbar Filter */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <HaluvaInput
                            type="month"
                            value={periodMonth}
                            onChange={(e) => {
                                setPeriodMonth(e.target.value);
                                applyFilter(e.target.value, instansiId);
                            }}
                            fieldClassName="w-44"
                            aria-label="Pilih periode bulan"
                        />

                        {instansis.length > 0 && (
                            <SearchableSelect
                                value={instansiId}
                                onValueChange={(val) => {
                                    setInstansiId(val);
                                    applyFilter(periodMonth, val);
                                }}
                                pinnedOptions={[{ value: 'all', label: 'Semua Kawasan / Instansi' }]}
                                options={instansis.map((ins) => ({
                                    value: String(ins.id),
                                    label: `${ins.code} — ${ins.name}`,
                                }))}
                                searchEndpoint="/lookups/instansis"
                                placeholder="Semua Kawasan / Instansi"
                                className="w-56"
                            />
                        )}
                    </div>

                    <HaluvaBadge variant={summary.is_complete ? 'success' : 'neutral'}>
                        {summary.is_complete ? 'Selesai Seluruhnya' : 'Belum Lengkap'}
                    </HaluvaBadge>
                </div>

                {/* Single KPI Strip with vertical dividers */}
                <HaluvaCard className="overflow-hidden [&_.haluva-card__body]:p-0">
                    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--haluva-border)] lg:grid-cols-4 lg:divide-y-0">
                        {CARD_META.map(({ key, icon: Icon }) => (
                            <div key={key} className="p-4">
                                <div className="flex items-center justify-between gap-2">
                                    <HaluvaText as="span" variant="caption" muted className="font-medium">
                                        {ENTITY_TYPE_LABELS[key]}
                                    </HaluvaText>
                                    <Icon className="size-4 text-[var(--haluva-action)]" />
                                </div>
                                <HaluvaText as="p" variant="display" className="mt-2 font-semibold">
                                    {formatNumber(summary.counts?.[key] ?? 0)}
                                </HaluvaText>
                                <HaluvaText as="p" variant="caption" muted className="mt-0.5">
                                    Data terbit
                                </HaluvaText>
                            </div>
                        ))}
                    </div>
                </HaluvaCard>

                {/* Division Completeness DataGrid */}
                <HaluvaDataGrid
                    label="Kelengkapan Pengajuan Setiap Divisi"
                    toolbar={
                        <DataGridToolbar
                            left={
                                <DataGridTitle
                                    title="Kelengkapan pengajuan setiap divisi"
                                    count={`${formatNumber(summary.divisions.length)} divisi`}
                                />
                            }
                            right={
                                <>
                                    <DataGridFilter
                                        groups={statusFilterGroups}
                                        value={divFilters}
                                        onChange={(next) => {
                                            setDivFilters(next);
                                            setPage(1);
                                        }}
                                        onReset={() => {
                                            setDivFilters({ status: '' });
                                            setPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Filter data',
                                            title: 'Filter data',
                                            all: 'Semua',
                                            reset: 'Atur ulang',
                                        }}
                                    />
                                    <DataGridColumnVisibility
                                        columns={RECAP_COLUMNS}
                                        visibleColumns={visibleCols}
                                        onChange={setVisibleCols}
                                        defaultVisibleColumns={RECAP_DEFAULT_COLS}
                                        labels={{
                                            tooltip: 'Atur kolom',
                                            title: 'Atur kolom',
                                            showAll: 'Tampilkan semua',
                                            reset: 'Kembali ke bawaan',
                                        }}
                                    />
                                    <DataGridSort
                                        options={RECAP_SORT_OPTIONS}
                                        value={divSort}
                                        onChange={(next) => {
                                            setDivSort(next);
                                            setPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Urutkan data',
                                            title: 'Urutkan berdasarkan',
                                            reset: 'Kembalikan bawaan',
                                        }}
                                    />
                                    <DataGridSearch
                                        value={divSearch}
                                        onChange={(val) => {
                                            setDivSearch(val);
                                            setPage(1);
                                        }}
                                        placeholder="Cari kode atau nama divisi..."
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
                            onRemove={() => {
                                setDivFilters({ status: '' });
                                setPage(1);
                            }}
                            onReset={() => {
                                setDivFilters({ status: '' });
                                setPage(1);
                            }}
                            resetLabel="Hapus filter"
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={safePage}
                            pageSize={pageSize}
                            totalItems={filteredDivisions.length}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setPage}
                            onPageSizeChange={(n) => {
                                setPageSize(n);
                                setPage(1);
                            }}
                            labels={{
                                summary: ({ from, to, total }) =>
                                    total === 0
                                        ? '0 divisi'
                                        : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} divisi`,
                                rowsPerPage: 'Baris per halaman',
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman rekapitulasi',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            {visibleSet.has('divisi') && (
                                <DataGridSortHeader sortKey="divisi" sort={divSort} onSortChange={setDivSort}>
                                    Divisi
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('submitted') && (
                                <DataGridSortHeader
                                    sortKey="submitted"
                                    sort={divSort}
                                    onSortChange={setDivSort}
                                    align="number"
                                >
                                    Pengajuan dikirim
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('total_rows') && (
                                <DataGridSortHeader
                                    sortKey="total_rows"
                                    sort={divSort}
                                    onSortChange={setDivSort}
                                    align="number"
                                >
                                    Total baris
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('published') && (
                                <DataGridSortHeader
                                    sortKey="published"
                                    sort={divSort}
                                    onSortChange={setDivSort}
                                    align="number"
                                >
                                    Terbit
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('conflicts') && (
                                <DataGridSortHeader
                                    sortKey="conflicts"
                                    sort={divSort}
                                    onSortChange={setDivSort}
                                    align="number"
                                >
                                    Konflik
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('status') && <th scope="col">Status</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedDivisions.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={Math.max(1, visibleCols.length)}
                                title={
                                    summary.divisions.length === 0 ? 'Belum ada data divisi' : 'Divisi tidak ditemukan'
                                }
                                description={
                                    summary.divisions.length === 0
                                        ? `Belum ada divisi aktif yang tercatat untuk periode ${formattedPeriod}.`
                                        : 'Coba gunakan kata kunci lain atau ubah filter status.'
                                }
                                action={
                                    summary.divisions.length > 0 ? (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setDivSearch('');
                                                setDivFilters({ status: '' });
                                                setPage(1);
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    ) : undefined
                                }
                            />
                        ) : (
                            paginatedDivisions.map((div) => {
                                const statusBadge = getRecapStatus(div);
                                return (
                                    <tr key={div.divisi_id}>
                                        {visibleSet.has('divisi') && (
                                            <td className="font-medium">
                                                <span className="font-semibold text-[var(--haluva-text-color)]">
                                                    {div.divisi_code}
                                                </span>{' '}
                                                <span className="text-[var(--haluva-muted-text)]">
                                                    — {div.divisi_name}
                                                </span>
                                            </td>
                                        )}
                                        {visibleSet.has('submitted') && (
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.submitted_batches)}
                                            </td>
                                        )}
                                        {visibleSet.has('total_rows') && (
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.total_rows)}
                                            </td>
                                        )}
                                        {visibleSet.has('published') && (
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.published_rows)}
                                            </td>
                                        )}
                                        {visibleSet.has('conflicts') && (
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.conflict_rows)}
                                            </td>
                                        )}
                                        {visibleSet.has('status') && (
                                            <td>
                                                <HaluvaBadge variant={statusBadge.variant}>
                                                    {statusBadge.label}
                                                </HaluvaBadge>
                                            </td>
                                        )}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </HaluvaDataGrid>

                {reminder_history.length > 0 && (
                    <HaluvaCard
                        header={
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Riwayat Pengingat Periode {formattedPeriod}
                                </HaluvaText>
                                <HaluvaBadge variant="neutral">{reminder_history.length} pengingat</HaluvaBadge>
                            </div>
                        }
                        className="[&_.haluva-card__body]:p-0"
                    >
                        <div className="divide-y divide-[var(--haluva-border)]">
                            {reminder_history.slice(0, 8).map((rem) => (
                                <div
                                    key={rem.id}
                                    className="flex flex-col gap-1 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                                >
                                    <div className="min-w-0">
                                        <span className="font-medium text-[var(--haluva-text-color)]">
                                            {rem.divisi ? `${rem.divisi.code} — ${rem.divisi.name}` : `Divisi #${rem.divisi_id}`}
                                        </span>
                                        <p className="mt-0.5 text-[var(--haluva-muted-text)]">{rem.message}</p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2 text-[var(--haluva-muted-text)]">
                                        <span>{formatDateTime(rem.created_at)}</span>
                                        <HaluvaBadge variant={rem.read_at ? 'success' : 'warning'}>
                                            {rem.read_at ? 'Sudah Dibaca' : 'Belum Dibaca'}
                                        </HaluvaBadge>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </HaluvaCard>
                )}

                <Dialog open={bulkRemindOpen} onOpenChange={setBulkRemindOpen}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>Kirim Pengingat Periode {formattedPeriod}</DialogTitle>
                            <DialogDescription>
                                Pilih divisi yang akan menerima pengingat pelaporan. Pengingat yang sama dan belum
                                dibaca tidak akan dikirim ulang secara duplikat.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-3">
                            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--haluva-border)] p-2.5">
                                {eligibleRemindDivisions.map((div) => {
                                    const st = getRecapStatus(div);
                                    return (
                                        <HaluvaCheckbox
                                            key={div.divisi_id}
                                            checked={selectedRemindDivisis.includes(div.divisi_id)}
                                            onChange={() => toggleRemindDivisi(div.divisi_id)}
                                            label={`${div.divisi_code} — ${div.divisi_name}`}
                                            description={`Status: ${st.label} · ${formatNumber(div.submitted_batches)} pengajuan terkirim`}
                                        />
                                    );
                                })}
                            </div>
                            <HaluvaInput
                                id="bulk-remind-reason"
                                label="Catatan Pengingat (Opsional)"
                                value={remindReason}
                                onChange={(e) => setRemindReason(e.target.value)}
                                placeholder={`Contoh: Mohon lengkapi laporan periode ${formattedPeriod} sebelum batas waktu.`}
                            />
                        </div>
                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setBulkRemindOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton
                                variant="primary"
                                disabled={sendingRemind || selectedRemindDivisis.length === 0}
                                onClick={submitBulkReminders}
                            >
                                <BellRing className="size-3.5" />
                                {sendingRemind
                                    ? 'Mengirim...'
                                    : `Kirim ke ${selectedRemindDivisis.length} Divisi`}
                            </HaluvaButton>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </AppLayout>
        );
    }

    // Preserved untouched view for PIC Master / Viewer
    return (
        <AppLayout title="Rekap Bulanan & Ekspor">
            <Head title="Rekap Bulanan & Ekspor" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <CardTitle>Rekapitulasi Periode {summary.period_month}</CardTitle>
                            <Badge variant={summary.is_complete ? 'success' : 'warning'}>
                                {summary.is_complete ? (
                                    <span className="flex items-center gap-1">
                                        <CheckCircle2 className="size-3" /> Lengkap
                                    </span>
                                ) : (
                                    'Belum lengkap'
                                )}
                            </Badge>
                        </div>
                        <CardDescription>
                            Ringkasan data master kanonikal dan kelengkapan pengajuan per divisi.
                        </CardDescription>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Input
                            type="month"
                            value={periodMonth}
                            onChange={(e) => {
                                setPeriodMonth(e.target.value);
                                applyFilter(e.target.value, instansiId);
                            }}
                            className="w-40"
                        />

                        {instansis.length > 0 && (
                            <SearchableSelect
                                value={instansiId}
                                onValueChange={(val) => {
                                    setInstansiId(val);
                                    applyFilter(periodMonth, val);
                                }}
                                pinnedOptions={[{ value: 'all', label: 'Semua Kawasan / Instansi' }]}
                                options={instansis.map((ins) => ({
                                    value: String(ins.id),
                                    label: `${ins.code} — ${ins.name}`,
                                }))}
                                searchEndpoint="/lookups/instansis"
                                placeholder="Semua Kawasan / Instansi"
                                className="w-52"
                            />
                        )}

                        <Button asChild size="sm" variant="outline">
                            <a href={exportHref}>
                                <Download className="size-4" />
                                Export CSV
                            </a>
                        </Button>

                        <Button asChild size="sm">
                            <a href={exportXlsxHref}>
                                <FileSpreadsheet className="size-4" />
                                Export XLSX
                            </a>
                        </Button>

                        {canReconcile && (
                            <Button size="sm" variant="secondary" onClick={sendReminders} disabled={sendingRemind}>
                                <BellRing className="size-4" />
                                {sendingRemind ? 'Mengirim...' : 'Kirim Pengingat Divisi'}
                            </Button>
                        )}
                    </div>
                </CardHeader>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {CARD_META.map(({ key, icon: Icon }) => (
                    <Card key={key}>
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardTitle className="text-sm font-medium text-muted-foreground">
                                Master {ENTITY_TYPE_LABELS[key]}
                            </CardTitle>
                            <Icon className="size-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-bold">{summary.counts?.[key] ?? 0}</p>
                            <p className="text-xs text-muted-foreground">Rekaman kanonikal terpublikasi</p>
                        </CardContent>
                    </Card>
                ))}
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Kelengkapan Pengajuan per Divisi</CardTitle>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Divisi</TableHead>
                                <TableHead className="text-right">Batch Dikirim</TableHead>
                                <TableHead className="text-right">Total Baris</TableHead>
                                <TableHead className="text-right">Terpublikasi</TableHead>
                                <TableHead className="text-right">Konflik</TableHead>
                                <TableHead>Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {summary.divisions.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Belum ada data divisi untuk periode ini.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                summary.divisions.map((div) => (
                                    <TableRow key={div.divisi_id}>
                                        <TableCell className="font-medium">
                                            {div.divisi_code} — {div.divisi_name}
                                        </TableCell>
                                        <TableCell className="text-right">{div.submitted_batches}</TableCell>
                                        <TableCell className="text-right">{div.total_rows}</TableCell>
                                        <TableCell className="text-right">{div.published_rows}</TableCell>
                                        <TableCell className="text-right">{div.conflict_rows}</TableCell>
                                        <TableCell>
                                            <Badge variant={div.is_complete ? 'success' : 'warning'}>
                                                {div.is_complete ? 'Lengkap' : 'Belum lengkap'}
                                            </Badge>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>
        </AppLayout>
    );
}
