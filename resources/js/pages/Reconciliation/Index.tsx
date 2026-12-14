import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    DataGrid as HaluvaDataGrid,
    DataGridEmptyRow,
    DataGridPagination,
    DataGridRowActions,
    DataGridSearch,
    DataGridTabs,
    DataGridToolbar,
    DataGridToolbarSeparator,
    type DataGridRowActionItem,
} from '@haluvatech/design-system/react';
import { Head, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Check,
    ChevronDown,
    Eye,
    FileQuestion,
    FileText,
    Lock,
    Pencil,
    Rocket,
    Send,
    X,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { DataTraceabilitySection } from '@/components/DataTraceabilitySection';
import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import SubmissionFlowTabs from '@/components/SubmissionFlowTabs';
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber, formatPeriodMonth } from '@/lib/format';
import { getReconciliationStatusMeta } from '@/lib/status';
import { cn } from '@/lib/utils';
import {
    type EntityTypeOption,
    formatEntityTypeLabel,
    type ImportBatch,
    type Paginator,
    type ReconciliationStatus,
    type SharedProps,
    type SubmissionRow,
} from '@/types';

interface ReconciliationIndexProps {
    rows: Paginator<SubmissionRow>;
    batches?: ImportBatch[];
    entityTypes?: EntityTypeOption[];
    filters?: {
        status?: string;
        batch_id?: string;
    };
}

const ANOMALY_BADGE: Record<string, { label: string; variant: 'warning' | 'destructive' }> = {
    intra_duplicate: { label: 'Duplikat Internal', variant: 'destructive' },
    inter_duplicate: { label: 'Duplikat Antar-Batch', variant: 'destructive' },
    master_conflict: { label: 'Konflik Master', variant: 'warning' },
    master_fuzzy: { label: 'Kemiripan Master', variant: 'warning' },
    value_anomaly: { label: 'Anomali Nilai', variant: 'destructive' },
    unregistered_ref: { label: 'Ketidaksesuaian Data Referensi', variant: 'destructive' },
};

function stringifyCellValue(val: unknown, fallback = ''): string {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean' || typeof val === 'bigint') {
        return String(val);
    }
    return JSON.stringify(val);
}

function hasComparisonTarget(row: SubmissionRow): boolean {
    return Boolean(row.conflict_master || row.conflict_row || (row.diff_summary && row.diff_summary.length > 0));
}

function getRowCellValue(row: SubmissionRow, columnKey: string): string {
    if (columnKey === '__master_code') return row.master_code ?? '—';
    if (columnKey === '__display_name') return row.display_name ?? '—';
    const raw = row.normalized_data?.[columnKey] ?? row.sensitive_data?.[columnKey] ?? row.raw_data?.[columnKey];
    const str = stringifyCellValue(raw, '—').trim();
    return str === '' ? '—' : str;
}

function getColumnLabelMap(row: SubmissionRow): Map<string, string> {
    const map = new Map<string, string>();
    for (const col of row.batch?.template?.columns ?? []) {
        if (col.column_key && col.display_label) {
            map.set(col.column_key, col.display_label);
        }
    }
    return map;
}

function getRowDataFields(row: SubmissionRow): { key: string; label: string; value: string }[] {
    const data = row.normalized_data ?? row.raw_data ?? {};
    const labelMap = getColumnLabelMap(row);
    const fields: { key: string; label: string; value: string }[] = [];

    for (const [key, rawVal] of Object.entries(data)) {
        const value = stringifyCellValue(rawVal).trim();
        if (value === '') continue;
        fields.push({
            key,
            label: labelMap.get(key) ?? key,
            value,
        });
    }

    return fields;
}

function getRowFallbackLabel(row: SubmissionRow): string {
    const parts = [row.display_name, row.master_code].filter((v) => v != null && String(v).trim() !== '');
    return parts.length > 0 ? parts.join(' · ') : '—';
}

function getRowBatchSource(row: SubmissionRow): { primary: string; secondary: string } {
    const primaryParts = [row.batch?.divisi?.name, row.batch?.file_name].filter(
        (v) => v != null && String(v).trim() !== '',
    );
    const period = row.batch?.period_month ? formatPeriodMonth(row.batch.period_month) : '';
    return {
        primary: primaryParts.length > 0 ? primaryParts.join(' · ') : '—',
        secondary: `Batch #${row.batch_id} · Baris #${row.row_number}${period ? ` · ${period}` : ''}`,
    };
}

function getSimilarityText(row: SubmissionRow): string | null {
    if (row.similarity_score == null || row.similarity_score <= 0) return null;
    const pct = Math.round(row.similarity_score * 100);
    if (pct <= 0) return null;
    const target =
        row.conflict_master?.master_code ?? (row.conflict_row ? `Baris #${row.conflict_row.row_number}` : 'data lain');
    return `Mirip ${pct}% dgn ${target}`;
}

function getAnomalyReason(row: SubmissionRow): string | null {
    if (row.conflict_master) {
        return `Konflik dgn ${row.conflict_master.master_code}${row.conflict_master.name ? ` (${row.conflict_master.name})` : ''}`;
    }
    if (row.conflict_row) {
        return `Konflik dgn Batch #${row.conflict_row.batch_id} Baris #${row.conflict_row.row_number}`;
    }
    return null;
}

const STATUS_OPTIONS: { value: ReconciliationStatus; label: string }[] = [
    { value: 'clean', label: 'Tanpa Konflik' },
    { value: 'conflict', label: 'Konflik' },
    { value: 'needs_evidence', label: 'Menunggu Bukti' },
    { value: 'approved', label: 'Disetujui' },
    { value: 'rejected', label: 'Ditolak' },
    { value: 'published', label: 'Terbit' },
];

type ActionType = 'request_evidence' | 'submit_evidence' | 'approve' | 'reject' | 'publish';

export default function Index({ rows, batches = [], entityTypes, filters }: ReconciliationIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canReconcile = Boolean(props.auth?.can?.reconcileData);
    const canSubmit = Boolean(props.auth?.can?.submitData);

    const [statusFilter, setStatusFilter] = useState(filters?.status ?? 'all');
    const [batchFilter, setBatchFilter] = useState(filters?.batch_id || 'all');
    const [adminSearch, setAdminSearch] = useState('');
    const [confirmPublishBatchId, setConfirmPublishBatchId] = useState<number | null>(null);
    const [diffRow, setDiffRow] = useState<SubmissionRow | null>(null);
    const [actionTarget, setActionTarget] = useState<{ row: SubmissionRow; type: ActionType } | null>(null);
    const [note, setNote] = useState('');
    const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
    const [processing, setProcessing] = useState(false);

    const [correctRow, setCorrectRow] = useState<SubmissionRow | null>(null);
    const [correctValues, setCorrectValues] = useState<Record<string, string>>({});
    const [correctReason, setCorrectReason] = useState('');
    const [correcting, setCorrecting] = useState(false);

    const openCorrectModal = (row: SubmissionRow) => {
        const source = row.normalized_data ?? row.raw_data ?? {};
        const next: Record<string, string> = {};
        Object.entries(source).forEach(([k, v]) => {
            next[k] = stringifyCellValue(v);
        });
        setCorrectValues(next);
        setCorrectReason('');
        setCorrectRow(row);
    };

    const submitCorrection = (e: FormEvent) => {
        e.preventDefault();
        if (!correctRow || !correctReason.trim()) return;
        setCorrecting(true);
        router.post(
            `/reconciliation/rows/${correctRow.id}/correct`,
            {
                values: correctValues,
                reason: correctReason.trim(),
            },
            {
                preserveScroll: true,
                onSuccess: () => setCorrectRow(null),
                onFinish: () => setCorrecting(false),
            },
        );
    };

    const applyFilters = (nextStatus: string, nextBatch: string) => {
        router.get(
            '/reconciliation',
            {
                status: nextStatus !== 'all' ? nextStatus : undefined,
                batch_id: nextBatch !== 'all' ? nextBatch : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const openAction = (row: SubmissionRow, type: ActionType) => {
        setActionTarget({ row, type });
        setNote('');
        setEvidenceFile(null);
    };

    const submitAction = (e: FormEvent) => {
        e.preventDefault();
        if (!actionTarget) return;

        const { row, type } = actionTarget;
        setProcessing(true);

        const endpointMap: Record<ActionType, string> = {
            request_evidence: `/reconciliation/rows/${row.id}/request-evidence`,
            submit_evidence: `/reconciliation/rows/${row.id}/evidence`,
            approve: `/reconciliation/rows/${row.id}/approve`,
            reject: `/reconciliation/rows/${row.id}/reject`,
            publish: `/reconciliation/rows/${row.id}/publish`,
        };

        const payload =
            type === 'submit_evidence'
                ? {
                      evidence_note: note,
                      ...(evidenceFile ? { evidence_file: evidenceFile } : {}),
                  }
                : type === 'publish'
                  ? {}
                  : { reviewer_note: note || undefined };

        router.post(endpointMap[type], payload, {
            forceFormData: type === 'submit_evidence',
            preserveScroll: true,
            onSuccess: () => setActionTarget(null),
            onFinish: () => setProcessing(false),
        });
    };

    const publishCleanBatch = (batchId: number) => {
        if (!batchId || batchId <= 0) return;
        router.post(
            `/reconciliation/batches/${batchId}/publish-clean`,
            {},
            {
                preserveScroll: true,
                onSuccess: () => setConfirmPublishBatchId(null),
            },
        );
    };

    const actionMeta: Record<ActionType, { title: string; desc: string; noteLabel?: string; required?: boolean }> = {
        request_evidence: {
            title: 'Minta Bukti ke PIC Divisi',
            desc: 'Tandai baris ini membutuhkan klarifikasi atau dokumen bukti tambahan.',
            noteLabel: 'Catatan Pemeriksa',
            required: true,
        },
        submit_evidence: {
            title: 'Kirim Bukti Klarifikasi',
            desc: 'Berikan penjelasan atau referensi bukti untuk menyelesaikan konflik.',
            noteLabel: 'Catatan Bukti',
            required: true,
        },
        approve: {
            title: 'Setujui Baris Data',
            desc: 'Setujui pembaruan atau entri baru ini agar siap dipublikasikan ke Master Data.',
            noteLabel: 'Catatan Persetujuan (Opsional)',
        },
        reject: {
            title: 'Tolak Baris Data',
            desc: 'Tolak baris ini agar tidak masuk ke Master Data kanonikal.',
            noteLabel: 'Alasan Penolakan',
            required: true,
        },
        publish: {
            title: 'Publikasikan ke Master Data',
            desc: 'Terapkan baris ini ke Data Terbit bersama.',
        },
    };

    const dataColumns = useMemo(() => {
        const seen = new Set<string>();
        const cols: { column_key: string; display_label: string }[] = [];

        for (const row of rows.data) {
            const tplCols = [...(row.batch?.template?.columns ?? [])].sort(
                (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.id - b.id,
            );
            for (const col of tplCols) {
                if (!seen.has(col.column_key)) {
                    seen.add(col.column_key);
                    cols.push({
                        column_key: col.column_key,
                        display_label: col.display_label || col.column_key,
                    });
                }
            }
        }

        for (const row of rows.data) {
            const data = row.normalized_data ?? row.raw_data ?? {};
            for (const key of Object.keys(data)) {
                if (!seen.has(key)) {
                    seen.add(key);
                    cols.push({ column_key: key, display_label: key });
                }
            }
        }

        if (cols.length === 0 && rows.data.some((r) => r.master_code || r.display_name)) {
            cols.push(
                { column_key: '__master_code', display_label: 'Kode Master' },
                { column_key: '__display_name', display_label: 'Nama' },
            );
        }

        return cols;
    }, [rows.data]);

    const adminFilteredRows = useMemo(() => {
        const q = adminSearch.trim().toLowerCase();
        if (!q) return rows.data;
        return rows.data.filter((row) => {
            const fieldsText = getRowDataFields(row)
                .map((f) => `${f.label} ${f.value}`)
                .join(' ');
            const hay =
                `${fieldsText} ${row.master_code ?? ''} ${row.display_name ?? ''} ${row.batch?.divisi?.code ?? ''} ${row.batch?.divisi?.name ?? ''} ${row.batch?.file_name ?? ''} ${row.batch?.template?.name ?? ''} #${row.batch_id}`.toLowerCase();
            return hay.includes(q);
        });
    }, [rows.data, adminSearch]);

    const mapReconcileBadgeVariant = (
        status: string,
    ): 'neutral' | 'info' | 'warning' | 'caution' | 'success' | 'danger' => {
        if (status === 'published' || status === 'approved' || status === 'clean') return 'success';
        if (status === 'conflict') return 'caution';
        if (status === 'needs_evidence') return 'warning';
        if (status === 'rejected') return 'danger';
        return 'info';
    };

    const buildAdminRowActions = (row: SubmissionRow): DataGridRowActionItem[] => {
        const items: DataGridRowActionItem[] = [];
        if (hasComparisonTarget(row)) {
            items.push({
                key: 'detail',
                label: 'Lihat rincian & perbandingan',
                icon: <Eye className="size-3.5" />,
                onSelect: () => setDiffRow(row),
            });
        }

        if (canReconcile && row.reconciliation_status !== 'published') {
            if (row.reconciliation_status !== 'needs_evidence') {
                items.push({
                    key: 'evidence',
                    label: 'Minta bukti ke PIC Divisi',
                    icon: <FileQuestion className="size-3.5" />,
                    onSelect: () => openAction(row, 'request_evidence'),
                });
            }
            items.push({
                key: 'correct',
                label: 'Koreksi nilai',
                icon: <Pencil className="size-3.5" />,
                onSelect: () => openCorrectModal(row),
            });
            if (row.reconciliation_status !== 'approved') {
                items.push({
                    key: 'approve',
                    label: 'Setujui baris',
                    icon: <Check className="size-3.5 text-emerald-700" />,
                    onSelect: () => openAction(row, 'approve'),
                });
            }
            if (row.reconciliation_status === 'approved' || row.reconciliation_status === 'clean') {
                items.push({
                    key: 'publish',
                    label: 'Terbitkan ke Data Terbit',
                    icon: <Rocket className="size-3.5 text-emerald-700" />,
                    onSelect: () => openAction(row, 'publish'),
                });
            }
            if (row.reconciliation_status !== 'rejected') {
                items.push({
                    key: 'reject',
                    label: 'Tolak baris',
                    icon: <X className="size-3.5" />,
                    destructive: true,
                    separatorBefore: true,
                    onSelect: () => openAction(row, 'reject'),
                });
            }
        }

        return items;
    };

    return (
        <AppLayout title={isAdminOrTI ? 'Pengajuan Data' : 'Rekonsiliasi Data'}>
            <Head title={isAdminOrTI ? 'Rekonsiliasi & Terbit' : 'Rekonsiliasi Data'} />

            {isAdminOrTI && (
                <HaluvaPageHeader
                    title="Pengajuan Data"
                    description={
                        canReconcile
                            ? 'Tinjau konflik, anomali referensi, permintaan bukti, dan penerbitan data ke Data Terbit.'
                            : 'Pantau antrean pemeriksaan, konflik, dan status penerbitan laporan yang telah diajukan divisi.'
                    }
                />
            )}

            <SubmissionFlowTabs active="reconciliation" />

            {isAdminOrTI ? (
                <HaluvaDataGrid
                    label="Antrean Rekonsiliasi & Penerbitan"
                    toolbar={
                        <DataGridToolbar
                            left={
                                <DataGridTabs
                                    ariaLabel="Pilih laporan diajukan"
                                    value={batchFilter}
                                    tabMaxWidth={180}
                                    maxWidth="min(100%, 520px)"
                                    labels={{
                                        scrollLeft: 'Geser daftar laporan ke kiri',
                                        scrollRight: 'Geser daftar laporan ke kanan',
                                    }}
                                    onChange={(val) => {
                                        setBatchFilter(val);
                                        applyFilters(statusFilter, val);
                                    }}
                                    tabs={[
                                        { value: 'all', label: 'Semua Laporan', count: batches.length },
                                        ...batches.slice(0, 8).map((b) => ({
                                            value: String(b.id),
                                            label: `#${b.id} ${b.template?.name ?? formatEntityTypeLabel(b.entity_type, entityTypes)} (${formatPeriodMonth(b.period_month)})`,
                                            count: b.total_rows,
                                        })),
                                    ]}
                                />
                            }
                            right={
                                <>
                                    <SearchableSelect
                                        value={statusFilter}
                                        onValueChange={(val) => {
                                            setStatusFilter(val);
                                            applyFilters(val, batchFilter);
                                        }}
                                        pinnedOptions={[{ value: 'all', label: 'Semua Status' }]}
                                        options={STATUS_OPTIONS}
                                        placeholder="Status"
                                        searchPlaceholder="Cari status..."
                                        className="w-40"
                                    />
                                    <DataGridSearch
                                        value={adminSearch}
                                        onChange={setAdminSearch}
                                        placeholder="Cari kode, nama, atau divisi..."
                                        tooltip="Cari baris rekonsiliasi"
                                        clearLabel="Hapus pencarian"
                                    />
                                    {canReconcile && Number(batchFilter) > 0 && (
                                        <>
                                            <DataGridToolbarSeparator />
                                            <HaluvaButton
                                                variant="primary"
                                                size="md"
                                                onClick={() => setConfirmPublishBatchId(Number(batchFilter))}
                                            >
                                                <Rocket className="size-3.5" />
                                                Terbitkan Data Tanpa Konflik
                                            </HaluvaButton>
                                        </>
                                    )}
                                </>
                            }
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={rows.current_page}
                            pageSize={rows.per_page || 15}
                            totalItems={rows.total}
                            onPageChange={(nextPage) =>
                                router.get(
                                    '/reconciliation',
                                    {
                                        status: statusFilter !== 'all' ? statusFilter : undefined,
                                        batch_id: batchFilter !== 'all' ? batchFilter : undefined,
                                        page: nextPage > 1 ? nextPage : undefined,
                                    },
                                    { preserveState: true, replace: true },
                                )
                            }
                            labels={{
                                summary: ({ from, to, total }) =>
                                    total === 0
                                        ? '0 baris'
                                        : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} baris`,
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman rekonsiliasi',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col" className="min-w-52">
                                Sumber / Batch
                            </th>
                            <th scope="col" className="w-40">
                                Templat
                            </th>
                            <th scope="col">Ringkasan Isi Data</th>
                            <th scope="col" className="min-w-44">
                                Status &amp; Deteksi
                            </th>
                            <th scope="col" className="w-36">
                                Status
                            </th>
                            <th scope="col" className="haluva-data-grid__actions w-24">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {adminFilteredRows.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={6}
                                title={
                                    rows.data.length === 0
                                        ? 'Belum ada data dalam antrean rekonsiliasi'
                                        : 'Baris tidak ditemukan'
                                }
                                description={
                                    rows.data.length === 0
                                        ? 'Laporan yang sudah dikirim oleh divisi akan masuk ke antrean ini.'
                                        : 'Coba ubah filter status atau kata kunci pencarian.'
                                }
                                action={
                                    statusFilter !== 'all' || batchFilter !== 'all' || adminSearch ? (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setAdminSearch('');
                                                setStatusFilter('all');
                                                setBatchFilter('all');
                                                applyFilters('all', 'all');
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    ) : undefined
                                }
                            />
                        ) : (
                            adminFilteredRows.map((row) => {
                                const statusMeta = getReconciliationStatusMeta(row.reconciliation_status);
                                const anomaly = row.anomaly_type ? ANOMALY_BADGE[row.anomaly_type] : undefined;
                                const batchSource = getRowBatchSource(row);
                                const fields = getRowDataFields(row);
                                const visibleFields = fields.slice(0, 3);
                                const extraCount = fields.length - visibleFields.length;
                                const similarityText = getSimilarityText(row);
                                const anomalyReason = getAnomalyReason(row);
                                return (
                                    <tr key={row.id}>
                                        <td>
                                            <div className="font-medium text-[var(--haluva-text-color)]">
                                                {batchSource.primary}
                                            </div>
                                            <span className="haluva-data-grid__cell-secondary font-mono">
                                                {batchSource.secondary}
                                            </span>
                                        </td>
                                        <td className="whitespace-nowrap">
                                            <span className="text-sm font-medium text-[var(--haluva-text-color)]">
                                                {row.batch?.template?.name ?? '—'}
                                            </span>
                                        </td>
                                        <td>
                                            <div className="flex items-start gap-1.5 text-sm text-[var(--haluva-text-color)]">
                                                {fields.length > 0 ? (
                                                    <span>
                                                        {visibleFields.map((f, idx) => (
                                                            <span key={f.key}>
                                                                {idx > 0 && (
                                                                    <span className="mx-1.5 text-[var(--haluva-muted-text)]">
                                                                        ·
                                                                    </span>
                                                                )}
                                                                <span className="text-[var(--haluva-muted-text)]">
                                                                    {f.label}:
                                                                </span>{' '}
                                                                <span className="font-medium">{f.value}</span>
                                                            </span>
                                                        ))}
                                                        {extraCount > 0 && (
                                                            <span className="ml-1.5 text-xs text-[var(--haluva-muted-text)]">
                                                                +{extraCount} kolom
                                                            </span>
                                                        )}
                                                    </span>
                                                ) : (
                                                    <span className="font-medium">{getRowFallbackLabel(row)}</span>
                                                )}
                                                {row.has_sensitive && (
                                                    <Lock className="mt-0.5 size-3 shrink-0 text-amber-600" />
                                                )}
                                            </div>
                                        </td>
                                        <td>
                                            <div className="flex flex-col gap-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <HaluvaBadge variant="neutral">
                                                        {row.operation_type === 'update' ? 'Pembaruan' : 'Data Baru'}
                                                    </HaluvaBadge>
                                                    {anomaly && (
                                                        <HaluvaBadge
                                                            variant={
                                                                anomaly.variant === 'destructive' ? 'danger' : 'warning'
                                                            }
                                                        >
                                                            {anomaly.label}
                                                        </HaluvaBadge>
                                                    )}
                                                    {similarityText && (
                                                        <span className="text-xs text-[var(--haluva-muted-text)]">
                                                            {similarityText}
                                                        </span>
                                                    )}
                                                    {row.evidence_note && (
                                                        <span className="text-xs text-[var(--haluva-muted-text)]">
                                                            · Ada bukti
                                                        </span>
                                                    )}
                                                </div>
                                                {anomaly && anomalyReason && (
                                                    <span className="text-xs text-[var(--haluva-muted-text)]">
                                                        {anomalyReason}
                                                    </span>
                                                )}
                                                {row.reviewer_note &&
                                                    (row.anomaly_type === 'unregistered_ref' ||
                                                        row.reconciliation_status === 'conflict') && (
                                                        <span className="text-xs font-medium text-destructive">
                                                            {row.anomaly_type === 'unregistered_ref'
                                                                ? row.reviewer_note
                                                                : `Pemeriksa: ${row.reviewer_note}`}
                                                        </span>
                                                    )}
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge variant={mapReconcileBadgeVariant(row.reconciliation_status)}>
                                                {statusMeta.label}
                                            </HaluvaBadge>
                                        </td>
                                        <td className="haluva-data-grid__actions">
                                            <DataGridRowActions
                                                label="Aksi"
                                                ariaLabel={`Aksi baris #${row.row_number}`}
                                                items={buildAdminRowActions(row)}
                                            />
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </HaluvaDataGrid>
            ) : (
                <>
                    {batches.length > 0 && (
                        <Card>
                            <CardHeader className="py-4">
                                <CardTitle className="text-base">Daftar Laporan Diajukan</CardTitle>
                                <CardDescription>
                                    Pilih laporan untuk meninjau per batch, atau tampilkan semua untuk review lintas
                                    batch.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="pt-0">
                                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                                    <Button
                                        size="sm"
                                        variant={batchFilter === 'all' ? 'default' : 'outline'}
                                        className="shrink-0"
                                        onClick={() => {
                                            setBatchFilter('all');
                                            applyFilters(statusFilter, 'all');
                                        }}
                                    >
                                        Semua Laporan ({batches.length})
                                    </Button>
                                    {batches.slice(0, 6).map((b) => (
                                        <Button
                                            key={b.id}
                                            size="sm"
                                            variant={batchFilter === String(b.id) ? 'default' : 'outline'}
                                            onClick={() => {
                                                const next = String(b.id);
                                                setBatchFilter(next);
                                                applyFilters(statusFilter, next);
                                            }}
                                            className="h-auto shrink-0 py-1.5 whitespace-nowrap"
                                        >
                                            <span className="font-mono">#{b.id}</span>
                                            <span className="mx-1">•</span>
                                            <span>
                                                {b.template?.name ?? formatEntityTypeLabel(b.entity_type, entityTypes)}
                                            </span>
                                            <span className="mx-1 text-xs opacity-75">
                                                ({formatPeriodMonth(b.period_month)})
                                            </span>
                                            <Badge variant="secondary" className="ml-1.5 text-[10px]">
                                                {b.total_rows} baris
                                            </Badge>
                                        </Button>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    <Card>
                        <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                                <CardTitle>Antrean Rekonsiliasi</CardTitle>
                                <CardDescription>
                                    Periksa duplikasi, anomali nilai, dan publikasikan baris yang telah disetujui ke
                                    Master Data.
                                </CardDescription>
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                                <SearchableSelect
                                    value={statusFilter}
                                    onValueChange={(val) => {
                                        setStatusFilter(val);
                                        applyFilters(val, batchFilter);
                                    }}
                                    pinnedOptions={[{ value: 'all', label: 'Semua Status' }]}
                                    options={STATUS_OPTIONS}
                                    placeholder="Semua Status"
                                    className="w-44"
                                />

                                {batches.length > 0 && (
                                    <SearchableSelect
                                        value={batchFilter}
                                        onValueChange={(val) => {
                                            setBatchFilter(val);
                                            applyFilters(statusFilter, val);
                                        }}
                                        pinnedOptions={[{ value: 'all', label: 'Semua Batch' }]}
                                        options={batches.map((b) => ({
                                            value: String(b.id),
                                            label: `#${b.id} • ${b.divisi?.name ? `${b.divisi.name} · ` : ''}${b.template?.name ?? formatEntityTypeLabel(b.entity_type, entityTypes)} (${formatPeriodMonth(b.period_month)})`,
                                        }))}
                                        searchEndpoint="/lookups/batches"
                                        placeholder="Semua Batch"
                                        className="w-56"
                                    />
                                )}

                                {canReconcile &&
                                    Number(batchFilter) > 0 &&
                                    (() => {
                                        const selectedB = batches.find((b) => String(b.id) === batchFilter);
                                        if (
                                            selectedB &&
                                            selectedB.status === 'submitted' &&
                                            !selectedB.review_started_at
                                        ) {
                                            return (
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() =>
                                                        router.post(
                                                            `/reconciliation/batches/${selectedB.id}/start-review`,
                                                            {},
                                                            { preserveScroll: true },
                                                        )
                                                    }
                                                >
                                                    Mulai Pemeriksaan
                                                </Button>
                                            );
                                        }
                                        return null;
                                    })()}
                                {canReconcile && Number(batchFilter) > 0 && (
                                    <Button size="sm" onClick={() => setConfirmPublishBatchId(Number(batchFilter))}>
                                        <Rocket className="size-4" />
                                        Terbitkan Semua Baris Tanpa Konflik
                                    </Button>
                                )}
                            </div>
                        </CardHeader>

                        <CardContent>
                            <div className="max-h-[70vh] overflow-auto rounded-lg border">
                                <table className="w-full caption-bottom text-sm">
                                    <TableHeader className="sticky top-0 z-20 bg-muted">
                                        <TableRow>
                                            <TableHead className="sticky left-0 top-0 z-30 w-[230px] min-w-[230px] max-w-[230px] bg-muted whitespace-nowrap">
                                                Sumber / Batch
                                            </TableHead>
                                            <TableHead className="sticky left-[230px] top-0 z-30 w-[260px] min-w-[260px] border-r bg-muted whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]">
                                                Status &amp; Rekonsiliasi
                                            </TableHead>
                                            {dataColumns.map((col) => (
                                                <TableHead key={col.column_key} className="min-w-36 whitespace-nowrap">
                                                    <div>{col.display_label}</div>
                                                    {col.display_label !== col.column_key && (
                                                        <div className="font-mono text-[10px] font-normal text-muted-foreground">
                                                            {col.column_key}
                                                        </div>
                                                    )}
                                                </TableHead>
                                            ))}
                                            <TableHead className="text-right whitespace-nowrap">Aksi</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {rows.data.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={dataColumns.length + 3}
                                                    className="py-8 text-center text-muted-foreground"
                                                >
                                                    Tidak ada baris pada antrean rekonsiliasi.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            rows.data.map((row) => {
                                                const badge = getReconciliationStatusMeta(row.reconciliation_status);
                                                const anomaly = row.anomaly_type
                                                    ? ANOMALY_BADGE[row.anomaly_type]
                                                    : undefined;
                                                const isHighlighted =
                                                    Boolean(anomaly) || row.reconciliation_status === 'conflict';
                                                const batchSource = getRowBatchSource(row);
                                                const similarityText = getSimilarityText(row);
                                                const anomalyReason = getAnomalyReason(row);
                                                const stickyRowBg = isHighlighted
                                                    ? anomaly?.variant === 'destructive'
                                                        ? 'bg-rose-50 dark:bg-rose-950'
                                                        : 'bg-amber-50 dark:bg-amber-950'
                                                    : 'bg-background';
                                                return (
                                                    <TableRow
                                                        key={row.id}
                                                        className={cn(
                                                            isHighlighted &&
                                                                (anomaly?.variant === 'destructive'
                                                                    ? 'border-l-4 border-l-destructive bg-destructive/10'
                                                                    : 'bg-amber-50/60 dark:bg-amber-950/20'),
                                                        )}
                                                    >
                                                        <TableCell
                                                            className={cn(
                                                                'sticky left-0 z-10 w-[230px] min-w-[230px] max-w-[230px] align-top text-xs',
                                                                stickyRowBg,
                                                            )}
                                                        >
                                                            <div className="truncate font-medium">
                                                                {batchSource.primary}
                                                            </div>
                                                            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                                                {batchSource.secondary}
                                                            </div>
                                                            {row.batch?.template?.name && (
                                                                <Badge variant="outline" className="mt-1 text-[10px]">
                                                                    {row.batch.template.name}
                                                                </Badge>
                                                            )}
                                                        </TableCell>
                                                        <TableCell
                                                            className={cn(
                                                                'sticky left-[230px] z-10 w-[260px] min-w-[260px] border-r align-top text-xs shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)]',
                                                                stickyRowBg,
                                                            )}
                                                        >
                                                            <div className="flex flex-col gap-1">
                                                                <div className="flex flex-wrap items-center gap-1">
                                                                    <Badge variant={badge.variant}>{badge.label}</Badge>
                                                                    <Badge variant="secondary">
                                                                        {row.operation_type === 'update'
                                                                            ? 'Pembaruan'
                                                                            : 'Data Baru'}
                                                                    </Badge>
                                                                    {row.has_sensitive && (
                                                                        <Lock className="size-3 shrink-0 text-amber-600" />
                                                                    )}
                                                                </div>
                                                                {anomaly && (
                                                                    <div className="flex flex-wrap items-center gap-1">
                                                                        <Badge
                                                                            variant={anomaly.variant}
                                                                            className="gap-1"
                                                                        >
                                                                            <AlertTriangle className="size-3" />
                                                                            {anomaly.label}
                                                                        </Badge>
                                                                        {similarityText && (
                                                                            <span className="text-[11px] text-muted-foreground">
                                                                                {similarityText}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                                {!anomaly && similarityText && (
                                                                    <span className="text-[11px] text-muted-foreground">
                                                                        {similarityText}
                                                                    </span>
                                                                )}
                                                                {anomaly && anomalyReason && (
                                                                    <span className="text-[11px] text-muted-foreground">
                                                                        {anomalyReason}
                                                                    </span>
                                                                )}
                                                                {row.reviewer_note && (
                                                                    <p
                                                                        className={cn(
                                                                            'text-[11px]',
                                                                            row.anomaly_type === 'unregistered_ref' ||
                                                                                row.reconciliation_status === 'conflict'
                                                                                ? 'font-medium text-destructive'
                                                                                : 'text-muted-foreground',
                                                                        )}
                                                                    >
                                                                        {row.anomaly_type === 'unregistered_ref'
                                                                            ? row.reviewer_note
                                                                            : `Pemeriksa: ${row.reviewer_note}`}
                                                                    </p>
                                                                )}
                                                                {row.evidence_note && (
                                                                    <p className="text-[11px] text-muted-foreground">
                                                                        Bukti: {row.evidence_note}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        {dataColumns.map((col) => (
                                                            <TableCell
                                                                key={col.column_key}
                                                                className="max-w-56 align-top text-xs break-words"
                                                            >
                                                                {getRowCellValue(row, col.column_key)}
                                                            </TableCell>
                                                        ))}
                                                        <TableCell className="align-top text-right whitespace-nowrap">
                                                            <div className="flex justify-end">
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger asChild>
                                                                        <Button
                                                                            variant="outline"
                                                                            size="sm"
                                                                            className="h-7 gap-1 px-2 text-xs"
                                                                        >
                                                                            Aksi
                                                                            <ChevronDown className="size-3.5" />
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent align="end">
                                                                        {hasComparisonTarget(row) && (
                                                                            <DropdownMenuItem
                                                                                onSelect={() => setDiffRow(row)}
                                                                            >
                                                                                <Eye className="size-3.5" />
                                                                                Bandingkan Data
                                                                            </DropdownMenuItem>
                                                                        )}

                                                                        {canReconcile &&
                                                                            row.reconciliation_status !== 'published' &&
                                                                            row.reconciliation_status !==
                                                                                'rejected' && (
                                                                                <DropdownMenuItem
                                                                                    onSelect={() =>
                                                                                        openCorrectModal(row)
                                                                                    }
                                                                                >
                                                                                    <Pencil className="size-3.5" />
                                                                                    Koreksi Nilai
                                                                                </DropdownMenuItem>
                                                                            )}

                                                                        {canSubmit &&
                                                                            row.reconciliation_status ===
                                                                                'needs_evidence' && (
                                                                                <DropdownMenuItem
                                                                                    onSelect={() =>
                                                                                        openAction(
                                                                                            row,
                                                                                            'submit_evidence',
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    <Send className="size-3.5" />
                                                                                    Kirim Bukti
                                                                                </DropdownMenuItem>
                                                                            )}

                                                                        {canReconcile &&
                                                                            (row.reconciliation_status === 'conflict' ||
                                                                                row.reconciliation_status ===
                                                                                    'needs_evidence') && (
                                                                                <>
                                                                                    <DropdownMenuItem
                                                                                        onSelect={() =>
                                                                                            openAction(
                                                                                                row,
                                                                                                'request_evidence',
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        <FileQuestion className="size-3.5" />
                                                                                        Minta Bukti
                                                                                    </DropdownMenuItem>
                                                                                    <DropdownMenuItem
                                                                                        onSelect={() =>
                                                                                            openAction(row, 'approve')
                                                                                        }
                                                                                    >
                                                                                        <Check className="size-3.5" />
                                                                                        Setujui
                                                                                    </DropdownMenuItem>
                                                                                    <DropdownMenuSeparator />
                                                                                    <DropdownMenuItem
                                                                                        variant="destructive"
                                                                                        onSelect={() =>
                                                                                            openAction(row, 'reject')
                                                                                        }
                                                                                    >
                                                                                        <X className="size-3.5" />
                                                                                        Tolak
                                                                                    </DropdownMenuItem>
                                                                                </>
                                                                            )}

                                                                        {canReconcile &&
                                                                            (row.reconciliation_status === 'clean' ||
                                                                                row.reconciliation_status ===
                                                                                    'approved') && (
                                                                                <>
                                                                                    <DropdownMenuSeparator />
                                                                                    <DropdownMenuItem
                                                                                        onSelect={() =>
                                                                                            openAction(row, 'publish')
                                                                                        }
                                                                                    >
                                                                                        <Rocket className="size-3.5" />
                                                                                        Terbitkan
                                                                                    </DropdownMenuItem>
                                                                                </>
                                                                            )}
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                </table>
                            </div>

                            <Pagination paginator={rows} />
                        </CardContent>
                    </Card>
                </>
            )}

            <Dialog open={Boolean(diffRow)} onOpenChange={(open) => !open && setDiffRow(null)}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <span>Perbandingan Data Baris #{diffRow?.row_number}</span>
                            {diffRow?.anomaly_type && ANOMALY_BADGE[diffRow.anomaly_type] && (
                                <Badge variant={ANOMALY_BADGE[diffRow.anomaly_type].variant}>
                                    {ANOMALY_BADGE[diffRow.anomaly_type].label}
                                </Badge>
                            )}
                        </DialogTitle>
                        <DialogDescription>
                            {diffRow?.conflict_master
                                ? `Konflik dengan Master: ${diffRow.conflict_master.master_code} (${diffRow.conflict_master.name})`
                                : diffRow?.conflict_row
                                  ? `Konflik dengan Batch #${diffRow.conflict_row.batch_id} Baris #${diffRow.conflict_row.row_number}`
                                  : 'Rincian nilai terpetakan untuk baris pengajuan ini.'}
                            {diffRow && getSimilarityText(diffRow) ? ` · ${getSimilarityText(diffRow)}` : ''}
                        </DialogDescription>
                    </DialogHeader>

                    {diffRow?.anomaly_type === 'unregistered_ref' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                            <span>
                                {diffRow.reviewer_note ||
                                    'Nilai pada kolom referensi belum terdaftar atau tidak sesuai dengan Data Referensi. Periksa kembali atau minta klarifikasi divisi pengirim.'}
                            </span>
                            {canReconcile && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                        router.post(
                                            `/reconciliation/rows/${diffRow.id}/reverify-references`,
                                            {},
                                            {
                                                preserveScroll: true,
                                                onSuccess: () => setDiffRow(null),
                                            },
                                        )
                                    }
                                >
                                    Periksa Ulang Referensi
                                </Button>
                            )}
                        </div>
                    )}

                    {diffRow && (
                        <div className="max-h-96 space-y-3 overflow-y-auto text-sm">
                            {diffRow.conflict_row ? (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Kolom</TableHead>
                                            <TableHead>
                                                Data Pembanding (Batch #{diffRow.conflict_row.batch_id} #
                                                {diffRow.conflict_row.row_number})
                                            </TableHead>
                                            <TableHead>
                                                Baris Ini (Batch #{diffRow.batch_id} #{diffRow.row_number})
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {Array.from(
                                            new Set([
                                                ...Object.keys(diffRow.normalized_data ?? diffRow.raw_data ?? {}),
                                                ...Object.keys(
                                                    diffRow.conflict_row.normalized_data ??
                                                        diffRow.conflict_row.raw_data ??
                                                        {},
                                                ),
                                            ]),
                                        ).map((key) => {
                                            const curVal = stringifyCellValue(
                                                (diffRow.normalized_data ?? diffRow.raw_data ?? {})[key],
                                                '—',
                                            );
                                            const refVal = stringifyCellValue(
                                                (
                                                    diffRow.conflict_row?.normalized_data ??
                                                    diffRow.conflict_row?.raw_data ??
                                                    {}
                                                )[key],
                                                '—',
                                            );
                                            const isDiff = curVal !== refVal;
                                            return (
                                                <TableRow
                                                    key={key}
                                                    className={cn(isDiff && 'bg-amber-50/70 dark:bg-amber-950/20')}
                                                >
                                                    <TableCell className="text-xs font-medium">
                                                        {getColumnLabelMap(diffRow).get(key) ?? key}
                                                    </TableCell>
                                                    <TableCell className="text-xs text-muted-foreground">
                                                        {refVal}
                                                    </TableCell>
                                                    <TableCell
                                                        className={cn(
                                                            'text-xs font-medium',
                                                            isDiff && 'text-destructive',
                                                        )}
                                                    >
                                                        {curVal}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            ) : (diffRow.diff_summary ?? []).length > 0 ? (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Kolom</TableHead>
                                            <TableHead>Nilai Master</TableHead>
                                            <TableHead>Nilai Baru</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {(diffRow.diff_summary ?? []).map((diff) => (
                                            <TableRow key={diff.column_key}>
                                                <TableCell className="font-medium">
                                                    {diff.label}
                                                    {diff.is_sensitive && (
                                                        <Lock className="ml-1 inline size-3 text-amber-600" />
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {stringifyCellValue(diff.old_value, '—')}
                                                </TableCell>
                                                <TableCell className="text-xs font-medium">
                                                    {stringifyCellValue(diff.new_value, '—')}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            ) : (
                                <div className="rounded-lg border p-3">
                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                        {Object.entries(diffRow.normalized_data ?? diffRow.raw_data ?? {}).map(
                                            ([k, v]) => (
                                                <div key={k}>
                                                    <dt className="text-xs text-muted-foreground">
                                                        {getColumnLabelMap(diffRow).get(k) ?? k}
                                                    </dt>
                                                    <dd className="font-medium">{stringifyCellValue(v, '—')}</dd>
                                                </div>
                                            ),
                                        )}
                                    </dl>
                                </div>
                            )}
                            {(diffRow.evidence_file_name || diffRow.ocr_extracted_text) && (
                                <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                                    {diffRow.evidence_file_name && (
                                        <div className="flex items-center gap-2 text-xs">
                                            <FileText className="size-3.5 text-primary" />
                                            <span className="text-muted-foreground">Lampiran Bukti:</span>
                                            <span className="font-medium">{diffRow.evidence_file_name}</span>
                                        </div>
                                    )}
                                    {diffRow.ocr_extracted_text && (
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                {diffRow.ocr_extracted_text === '[Sensitif - perlu pemeriksaan]' && (
                                                    <Lock className="size-3 text-amber-600" />
                                                )}
                                                <span>Hasil Ekstraksi OCR:</span>
                                            </div>
                                            <p className="whitespace-pre-wrap rounded border bg-background p-2 font-mono text-xs">
                                                {diffRow.ocr_extracted_text}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}
                            {diffRow && (
                                <DataTraceabilitySection
                                    endpoint={`/reconciliation/rows/${diffRow.id}/trace`}
                                    defaultTab="history"
                                />
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDiffRow(null)}>
                            Tutup
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(actionTarget)} onOpenChange={(open) => !open && setActionTarget(null)}>
                <DialogContent>
                    {actionTarget && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{actionMeta[actionTarget.type].title}</DialogTitle>
                                <DialogDescription>{actionMeta[actionTarget.type].desc}</DialogDescription>
                            </DialogHeader>
                            <form onSubmit={submitAction} className="space-y-4">
                                {actionMeta[actionTarget.type].noteLabel && (
                                    <div className="space-y-2">
                                        <Label htmlFor="recon-note">{actionMeta[actionTarget.type].noteLabel}</Label>
                                        <Input
                                            id="recon-note"
                                            value={note}
                                            onChange={(e) => setNote(e.target.value)}
                                            required={actionMeta[actionTarget.type].required}
                                        />
                                    </div>
                                )}
                                {actionTarget.type === 'submit_evidence' && (
                                    <div className="space-y-2">
                                        <Label htmlFor="recon-evidence-file">Lampiran Bukti (Opsional)</Label>
                                        <Input
                                            id="recon-evidence-file"
                                            type="file"
                                            accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
                                            onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            Format: PDF, PNG, JPG, TXT, atau CSV (maks. 5 MB).
                                        </p>
                                    </div>
                                )}
                                <DialogFooter>
                                    <Button type="button" variant="outline" onClick={() => setActionTarget(null)}>
                                        Batal
                                    </Button>
                                    <Button
                                        type="submit"
                                        variant={actionTarget.type === 'reject' ? 'destructive' : 'default'}
                                        disabled={processing}
                                    >
                                        {processing ? 'Memproses...' : 'Konfirmasi'}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(correctRow)} onOpenChange={(open) => !open && setCorrectRow(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Perbaiki data — Baris #{correctRow?.row_number}</DialogTitle>
                        <DialogDescription>
                            Perbaiki nilai berdasarkan hasil konfirmasi. Alasan perbaikan wajib diisi untuk riwayat
                            perubahan.
                        </DialogDescription>
                    </DialogHeader>
                    {correctRow &&
                        (() => {
                            const originalValues: Record<string, string> = {};
                            const base = {
                                ...correctRow.normalized_data,
                                ...correctRow.sensitive_data,
                            };
                            for (const [k, v] of Object.entries(base)) {
                                originalValues[k] = v === undefined || v === null ? '' : String(v);
                            }
                            const changedFields = Object.entries(correctValues).filter(
                                ([k, v]) => v.trim() !== (originalValues[k] ?? '').trim(),
                            );

                            return (
                                <form onSubmit={submitCorrection} className="space-y-4">
                                    <div className="max-h-60 space-y-3 overflow-y-auto pr-1">
                                        {Object.entries(correctValues).map(([key, val]) => {
                                            const prevVal = originalValues[key] ?? '';
                                            const isChanged = val.trim() !== prevVal.trim();
                                            return (
                                                <div key={key} className="space-y-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <Label
                                                            htmlFor={`correct-${key}`}
                                                            className="text-xs font-medium"
                                                        >
                                                            {key.replace(/_/g, ' ')}
                                                        </Label>
                                                        <span className="text-[11px] text-muted-foreground">
                                                            Nilai sebelumnya: <strong>{prevVal || '—'}</strong>
                                                        </span>
                                                    </div>
                                                    <Input
                                                        id={`correct-${key}`}
                                                        value={val}
                                                        onChange={(e) =>
                                                            setCorrectValues((prev) => ({
                                                                ...prev,
                                                                [key]: e.target.value,
                                                            }))
                                                        }
                                                        className={
                                                            isChanged
                                                                ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                                                                : undefined
                                                        }
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {changedFields.length > 0 && (
                                        <div className="space-y-1.5 rounded-md border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs">
                                            <p className="font-semibold text-emerald-900">
                                                Ringkasan perubahan ({changedFields.length} kolom)
                                            </p>
                                            {changedFields.map(([k, nextVal]) => (
                                                <div
                                                    key={k}
                                                    className="flex flex-wrap items-center gap-1.5 text-[11.5px]"
                                                >
                                                    <span className="font-medium">{k.replace(/_/g, ' ')}:</span>
                                                    <span className="text-rose-700 line-through">
                                                        {originalValues[k] || '—'}
                                                    </span>
                                                    <span>→</span>
                                                    <span className="font-semibold text-emerald-800">
                                                        {nextVal || '—'}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    <div className="space-y-1.5">
                                        <Label htmlFor="correct-reason">
                                            Alasan perbaikan <span className="text-destructive">*</span>
                                        </Label>
                                        <Input
                                            id="correct-reason"
                                            value={correctReason}
                                            onChange={(e) => setCorrectReason(e.target.value)}
                                            placeholder="Contoh: Nominal telah dikonfirmasi kepada Divisi Keuangan..."
                                            required
                                        />
                                    </div>
                                    <DialogFooter>
                                        <Button type="button" variant="outline" onClick={() => setCorrectRow(null)}>
                                            Batal
                                        </Button>
                                        <Button
                                            type="submit"
                                            disabled={correcting || !correctReason.trim() || changedFields.length === 0}
                                        >
                                            {correcting ? 'Menyimpan...' : 'Simpan perbaikan'}
                                        </Button>
                                    </DialogFooter>
                                </form>
                            );
                        })()}
                </DialogContent>
            </Dialog>

            <Dialog
                open={confirmPublishBatchId !== null}
                onOpenChange={(open) => !open && setConfirmPublishBatchId(null)}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Konfirmasi Terbitkan Semua Baris Tanpa Konflik</DialogTitle>
                        <DialogDescription>
                            Seluruh baris berstatus <strong>Tanpa Konflik</strong> pada pengajuan{' '}
                            <span className="font-mono font-semibold">#{confirmPublishBatchId}</span> akan langsung
                            diterbitkan ke Data Bersama dan dapat diakses oleh seluruh unit terkait.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setConfirmPublishBatchId(null)}>
                            Batal
                        </Button>
                        <Button
                            type="button"
                            onClick={() => confirmPublishBatchId !== null && publishCleanBatch(confirmPublishBatchId)}
                        >
                            <Rocket className="size-4" />
                            Ya, Terbitkan Sekarang
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
