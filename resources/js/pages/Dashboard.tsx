import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    EmptyState as HaluvaEmptyState,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowUpRight,
    Bell,
    Calendar,
    Check,
    CheckCircle2,
    Database,
    FileClock,
    FileSpreadsheet,
    Layers,
} from 'lucide-react';
import { useMemo, useState } from 'react';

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
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber, formatPeriodMonth } from '@/lib/format';
import { formatAuditActionLabel, formatAuditTargetLabel, getReconciliationStatusMeta } from '@/lib/status';
import {
    type AuditLog,
    type DashboardStats,
    ENTITY_TYPE_LABELS,
    type EntityType,
    type PeriodReminder,
    type RecapDivisionSummary,
    type SharedProps,
} from '@/types';

interface DashboardProps {
    stats?: DashboardStats;
    master_counts?: Partial<Record<EntityType, number>>;
    reconciliation_counts?: DashboardStats['reconciliation_counts'];
    period_status?: DashboardStats['period_status'];
    selected_period?: string;
    available_periods?: string[];
    divisions?: RecapDivisionSummary[];
    reminders?: PeriodReminder[];
    recent_audit_logs?: AuditLog[];
    pending_suggestions_count?: number;
}

const ENTITY_TYPES: EntityType[] = ['tenant', 'aset', 'lokasi', 'utilitas'];

const RECONCILIATION_KEYS: (keyof NonNullable<DashboardStats['reconciliation_counts']>)[] = [
    'clean',
    'conflict',
    'needs_evidence',
    'approved',
];

const MAX_VISIBLE_DIVISIONS = 6;

function divisionPriority(d: RecapDivisionSummary): number {
    if (d.submitted_batches > 0 && d.conflict_rows > 0) return 0; // Konflik tertinggi
    if (d.submitted_batches === 0 && d.total_rows > 0) return 1; // Draf belum dikirim
    if (d.submitted_batches === 0) return 2; // Belum mengirim
    if (!d.is_complete) return 3; // Dalam proses
    return 4; // Selesai
}

export default function Dashboard({
    stats,
    master_counts,
    reconciliation_counts,
    period_status,
    selected_period,
    available_periods = [],
    divisions = [],
    reminders = [],
    recent_audit_logs = [],
    pending_suggestions_count = 0,
}: DashboardProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const can = props.auth?.can;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const [showAllDivisions, setShowAllDivisions] = useState(false);
    const [remindTarget, setRemindTarget] = useState<RecapDivisionSummary | null>(null);
    const [remindReason, setRemindReason] = useState('');
    const [remindSubmitting, setRemindSubmitting] = useState(false);

    const masterCounts = master_counts ?? stats?.master_counts;
    const reconciliationCounts = reconciliation_counts ?? stats?.reconciliation_counts;
    const periodStatus = period_status ?? stats?.period_status;
    const activePeriod = selected_period ?? periodStatus?.period_month ?? '';
    const formattedPeriod = formatPeriodMonth(activePeriod);

    const periodOptions = useMemo(() => {
        const set = new Set<string>(available_periods);
        if (activePeriod) set.add(activePeriod);
        return Array.from(set).sort((a, b) => b.localeCompare(a));
    }, [available_periods, activePeriod]);

    const sortedDivisions = useMemo(
        () =>
            [...divisions].sort((a, b) => {
                const diff = divisionPriority(a) - divisionPriority(b);
                return diff !== 0 ? diff : a.divisi_code.localeCompare(b.divisi_code);
            }),
        [divisions],
    );

    const visibleDivisions = showAllDivisions ? sortedDivisions : sortedDivisions.slice(0, MAX_VISIBLE_DIVISIONS);

    const totalDivisions = divisions.length > 0 ? divisions.length : (stats?.divisi_count ?? 0);
    const submittedDivisions = divisions.filter((d) => d.submitted_batches > 0);
    const missingDivisions = divisions.filter((d) => d.submitted_batches === 0);
    const completedDivisions = divisions.filter((d) => d.is_complete);

    const totalPublishedMasters =
        stats?.total_published_masters ?? ENTITY_TYPES.reduce((sum, type) => sum + (masterCounts?.[type] ?? 0), 0);

    const conflictOnly = reconciliationCounts?.conflict ?? 0;
    const needsEvidenceOnly = reconciliationCounts?.needs_evidence ?? 0;
    const conflictCount = conflictOnly + needsEvidenceOnly;

    const submissionsHref = can?.viewSubmissionFlow ? '/submissions/status' : '/division-uploads';
    const recapHref = activePeriod ? `/recap?period_month=${encodeURIComponent(activePeriod)}` : '/recap';
    const reconciliationPeriodQuery = activePeriod ? `period_month=${encodeURIComponent(activePeriod)}` : '';
    const reconciliationBaseHref = reconciliationPeriodQuery
        ? `/reconciliation?${reconciliationPeriodQuery}`
        : '/reconciliation';
    const reconciliationActionHref =
        conflictOnly > 0
            ? reconciliationPeriodQuery
                ? `/reconciliation?status=conflict&${reconciliationPeriodQuery}`
                : '/reconciliation?status=conflict'
            : needsEvidenceOnly > 0
              ? reconciliationPeriodQuery
                  ? `/reconciliation?status=needs_evidence&${reconciliationPeriodQuery}`
                  : '/reconciliation?status=needs_evidence'
              : reconciliationBaseHref;

    const sendIndividualReminder = () => {
        if (!remindTarget) return;
        setRemindSubmitting(true);
        router.post(
            '/recap/remind',
            {
                period_month: activePeriod,
                divisi_id: remindTarget.divisi_id,
                reason: remindReason.trim() || undefined,
            },
            {
                preserveScroll: true,
                onFinish: () => setRemindSubmitting(false),
                onSuccess: () => {
                    setRemindTarget(null);
                    setRemindReason('');
                },
            },
        );
    };

    const handlePeriodChange = (nextPeriod: string) => {
        router.get(
            '/dashboard',
            { period_month: nextPeriod || undefined },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    };

    const markReminderRead = (id: number) => {
        router.post(`/reminders/${id}/read`, {}, { preserveScroll: true });
    };

    // Build actionable follow-up items (without duplicating the full division list)
    const actionItems = useMemo(() => {
        const items: {
            key: string;
            title: string;
            meta: string;
            badgeLabel: string;
            badgeVariant: 'neutral' | 'info' | 'warning' | 'caution' | 'success' | 'danger';
            href?: string;
            actionLabel: string;
            onAction?: () => void;
        }[] = [];

        if (pending_suggestions_count > 0 && can?.manageDictionary) {
            items.push({
                key: 'pending-dictionary',
                title: `${formatNumber(pending_suggestions_count)} usulan Kamus Data menunggu persetujuan`,
                meta: 'Tinjau usulan penyamaan istilah sebelum diterapkan secara resmi',
                badgeLabel: 'Kamus Data',
                badgeVariant: 'warning',
                href: '/dictionary?tab=pending',
                actionLabel: 'Tinjau Usulan',
            });
        }

        if (conflictOnly > 0) {
            items.push({
                key: 'conflicts',
                title: `${formatNumber(conflictOnly)} baris mengalami konflik data`,
                meta: 'Membutuhkan keputusan pada antrean rekonsiliasi',
                badgeLabel: 'Konflik',
                badgeVariant: 'caution',
                href: reconciliationPeriodQuery
                    ? `/reconciliation?status=conflict&${reconciliationPeriodQuery}`
                    : '/reconciliation?status=conflict',
                actionLabel: can?.reconcileData ? 'Tinjau Konflik' : 'Lihat Konflik',
            });
        }

        if (needsEvidenceOnly > 0) {
            items.push({
                key: 'evidence',
                title: `${formatNumber(needsEvidenceOnly)} baris menunggu dokumen bukti`,
                meta: 'Klarifikasi atau lampiran bukti dari PIC Divisi',
                badgeLabel: 'Menunggu Bukti',
                badgeVariant: 'warning',
                href: reconciliationPeriodQuery
                    ? `/reconciliation?status=needs_evidence&${reconciliationPeriodQuery}`
                    : '/reconciliation?status=needs_evidence',
                actionLabel: 'Lihat Antrean',
            });
        }

        for (const div of sortedDivisions) {
            if (items.length >= 6) break;
            const hasDraft = div.submitted_batches === 0 && ((div.draft_batches ?? 0) > 0 || div.total_rows > 0);
            if (hasDraft) {
                const flagged = div.validation_flagged_rows ?? 0;
                const draftHref =
                    div.draft_batch_id && can?.viewSubmissionFlow
                        ? `/submissions/${div.draft_batch_id}`
                        : submissionsHref;
                items.push({
                    key: `draft-${div.divisi_id}`,
                    title: `${div.divisi_code} — ${div.divisi_name}`,
                    meta:
                        flagged > 0
                            ? `${formatNumber(flagged)} baris perlu diperbaiki pada draf belum dikirim`
                            : 'Memiliki draf yang belum dikirim ke pemeriksaan',
                    badgeLabel: 'Draf',
                    badgeVariant: 'neutral',
                    href: draftHref,
                    actionLabel: div.draft_batch_id && can?.viewSubmissionFlow ? 'Lihat Draf' : 'Lihat Pengajuan',
                });
            } else if (div.submitted_batches === 0) {
                items.push({
                    key: `missing-${div.divisi_id}`,
                    title: `${div.divisi_code} — ${div.divisi_name}`,
                    meta: `Belum mengirim data periode ${formattedPeriod}`,
                    badgeLabel: 'Belum Mengirim',
                    badgeVariant: 'neutral',
                    href: can?.sendReminders ? undefined : recapHref,
                    actionLabel: can?.sendReminders ? 'Kirim Pengingat' : 'Lihat Rekapitulasi',
                    onAction: can?.sendReminders
                        ? () => {
                              setRemindReason('');
                              setRemindTarget(div);
                          }
                        : undefined,
                });
            }
        }

        return items;
    }, [
        pending_suggestions_count,
        conflictOnly,
        needsEvidenceOnly,
        sortedDivisions,
        can,
        submissionsHref,
        recapHref,
        reconciliationPeriodQuery,
        formattedPeriod,
    ]);

    if (isAdminOrTI) {
        return (
            <AppLayout title="Dashboard">
                <Head title="Dashboard" />

                {/* Top Header + Period Filter */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0">
                        <HaluvaText as="h2" variant="title" className="font-semibold">
                            Ringkasan Data
                        </HaluvaText>
                        <HaluvaText as="p" variant="body" muted className="mt-0.5">
                            Pantau kelengkapan pengajuan, progres pemeriksaan, dan penerbitan data setiap divisi.
                        </HaluvaText>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <label
                            htmlFor="dashboard-period"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--haluva-muted-text)]"
                        >
                            <Calendar className="size-3.5" />
                            <span>Periode</span>
                        </label>
                        <SearchableSelect
                            value={activePeriod}
                            onValueChange={handlePeriodChange}
                            options={periodOptions.map((period) => ({
                                value: period,
                                label: formatPeriodMonth(period),
                            }))}
                            placeholder="Pilih periode"
                            searchPlaceholder="Cari periode..."
                            className="w-44"
                        />
                        {periodStatus && (
                            <HaluvaBadge variant={periodStatus.is_complete ? 'success' : 'neutral'}>
                                {periodStatus.is_complete ? 'Selesai' : periodStatus.status_label || 'Belum lengkap'}
                            </HaluvaBadge>
                        )}
                    </div>
                </div>

                {/* Single Unified KPI Strip with Vertical Dividers */}
                <HaluvaCard className="overflow-hidden [&_.haluva-card__body]:p-0">
                    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--haluva-border)] lg:grid-cols-4 lg:divide-y-0">
                        <Link
                            href={recapHref}
                            className="group block min-w-0 p-4 transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--haluva-focus)]"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="span" variant="caption" muted className="font-medium">
                                    Divisi yang Sudah Mengirim
                                </HaluvaText>
                                <Layers className="size-4 shrink-0 text-[var(--haluva-muted-text)] group-hover:text-[var(--haluva-action)]" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                                <HaluvaText as="p" variant="display" className="font-semibold">
                                    {formatNumber(submittedDivisions.length)} / {formatNumber(totalDivisions)}
                                </HaluvaText>
                                <ArrowUpRight className="size-4 shrink-0 text-[var(--haluva-muted-text)] opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <HaluvaText as="p" variant="caption" muted className="mt-1">
                                {missingDivisions.length > 0
                                    ? `${formatNumber(missingDivisions.length)} divisi belum mengirim`
                                    : `${formatNumber(completedDivisions.length)} divisi selesai`}
                            </HaluvaText>
                        </Link>

                        <Link
                            href={submissionsHref}
                            className="group block min-w-0 border-[var(--haluva-border)] p-4 transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--haluva-focus)] sm:border-l lg:border-l-0"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="span" variant="caption" muted className="font-medium">
                                    Total Pengajuan
                                </HaluvaText>
                                <FileSpreadsheet className="size-4 shrink-0 text-[var(--haluva-muted-text)] group-hover:text-[var(--haluva-action)]" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                                <HaluvaText as="p" variant="display" className="font-semibold">
                                    {formatNumber(stats?.total_batches ?? 0)}
                                </HaluvaText>
                                <ArrowUpRight className="size-4 shrink-0 text-[var(--haluva-muted-text)] opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <HaluvaText as="p" variant="caption" muted className="mt-1">
                                {formatNumber(stats?.submitted_batches ?? 0)} dikirim ·{' '}
                                {formatNumber(stats?.draft_batches ?? 0)} draf
                            </HaluvaText>
                        </Link>

                        <Link
                            href={reconciliationActionHref}
                            className="group block min-w-0 border-[var(--haluva-border)] p-4 transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--haluva-focus)] sm:border-t lg:border-t-0"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="span" variant="caption" muted className="font-medium">
                                    Konflik dan Menunggu Bukti
                                </HaluvaText>
                                <AlertTriangle
                                    className={`size-4 shrink-0 ${conflictCount > 0 ? 'text-orange-600' : 'text-[var(--haluva-muted-text)]'}`}
                                />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                                <HaluvaText as="p" variant="display" className="font-semibold">
                                    {formatNumber(conflictCount)}
                                </HaluvaText>
                                <ArrowUpRight className="size-4 shrink-0 text-[var(--haluva-muted-text)] opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <HaluvaText as="p" variant="caption" muted className="mt-1">
                                {conflictCount === 0
                                    ? 'Tidak ada konflik aktif'
                                    : `${formatNumber(conflictOnly)} konflik · ${formatNumber(needsEvidenceOnly)} menunggu bukti`}
                            </HaluvaText>
                        </Link>

                        <Link
                            href="/master-data"
                            className="group block min-w-0 border-[var(--haluva-border)] p-4 transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--haluva-focus)] sm:border-t sm:border-l lg:border-t-0 lg:border-l-0"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="span" variant="caption" muted className="font-medium">
                                    Data Terbit
                                </HaluvaText>
                                <Database className="size-4 shrink-0 text-[var(--haluva-action)]" />
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                                <HaluvaText as="p" variant="display" className="font-semibold">
                                    {formatNumber(totalPublishedMasters)}
                                </HaluvaText>
                                <ArrowUpRight className="size-4 shrink-0 text-[var(--haluva-muted-text)] opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <HaluvaText as="p" variant="caption" muted className="mt-1">
                                Data siap digunakan
                            </HaluvaText>
                        </Link>
                    </div>
                </HaluvaCard>

                {/* Progres Setiap Divisi & Perlu Ditindaklanjuti */}
                <div className="grid items-start gap-4 lg:grid-cols-3">
                    <HaluvaCard
                        className="min-w-0 lg:col-span-2"
                        header={
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Progres Setiap Divisi
                                </HaluvaText>
                                <Link
                                    href={recapHref}
                                    className="text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                >
                                    Lihat Rekapitulasi
                                </Link>
                            </div>
                        }
                        footer={
                            sortedDivisions.length > MAX_VISIBLE_DIVISIONS ? (
                                <div className="flex items-center justify-between gap-2">
                                    <HaluvaText as="span" variant="caption" muted>
                                        Menampilkan {visibleDivisions.length} dari {sortedDivisions.length} divisi
                                    </HaluvaText>
                                    <HaluvaButton
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setShowAllDivisions((prev) => !prev)}
                                    >
                                        {showAllDivisions
                                            ? 'Tampilkan ringkas'
                                            : `Lihat semua (${sortedDivisions.length})`}
                                    </HaluvaButton>
                                </div>
                            ) : undefined
                        }
                    >
                        {sortedDivisions.length === 0 ? (
                            <HaluvaEmptyState
                                title="Belum ada divisi aktif"
                                description={`Belum ada divisi yang tercatat untuk periode ${formattedPeriod}.`}
                            />
                        ) : (
                            <div>
                                <div className="divide-y divide-[var(--haluva-border)]">
                                    {visibleDivisions.map((div) => {
                                        const hasSubmitted = div.submitted_batches > 0;
                                        const hasDraft = !hasSubmitted && div.total_rows > 0;
                                        const rowTotal = hasSubmitted ? div.total_rows : 0;
                                        const conflictRows = hasSubmitted ? div.conflict_rows : 0;
                                        const publishedRows = hasSubmitted ? div.published_rows : 0;
                                        const pendingRows = Math.max(0, rowTotal - publishedRows - conflictRows);

                                        const publishedWidth = rowTotal > 0 ? (publishedRows / rowTotal) * 100 : 0;
                                        const pendingWidth = rowTotal > 0 ? (pendingRows / rowTotal) * 100 : 0;
                                        const conflictWidth = rowTotal > 0 ? (conflictRows / rowTotal) * 100 : 0;

                                        const divStatus = !hasSubmitted
                                            ? {
                                                  label: hasDraft ? 'Draf' : 'Belum Mengirim',
                                                  variant: 'neutral' as const,
                                              }
                                            : conflictRows > 0
                                              ? {
                                                    label: 'Konflik',
                                                    variant: 'caution' as const,
                                                }
                                              : div.is_complete
                                                ? {
                                                      label: 'Selesai',
                                                      variant: 'success' as const,
                                                  }
                                                : {
                                                      label: 'Dalam Proses',
                                                      variant: 'info' as const,
                                                  };

                                        return (
                                            <div
                                                key={div.divisi_id}
                                                className="min-w-0 space-y-1.5 py-3 first:pt-0 last:pb-0"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                                                    <div className="flex min-w-0 items-center gap-2">
                                                        <span className="shrink-0 font-semibold text-[var(--haluva-text-color)]">
                                                            {div.divisi_code}
                                                        </span>
                                                        <span className="truncate text-[var(--haluva-muted-text)]">
                                                            {div.divisi_name}
                                                        </span>
                                                    </div>
                                                    <div className="flex shrink-0 items-center gap-2">
                                                        <span className="text-xs text-[var(--haluva-muted-text)]">
                                                            {hasSubmitted
                                                                ? `${formatNumber(publishedRows)}/${formatNumber(rowTotal)} baris terbit`
                                                                : hasDraft
                                                                  ? `${formatNumber(div.total_rows)} baris draf`
                                                                  : 'Belum ada pengajuan'}
                                                        </span>
                                                        <HaluvaBadge
                                                            variant={divStatus.variant}
                                                            className="whitespace-nowrap"
                                                        >
                                                            {divStatus.label}
                                                        </HaluvaBadge>
                                                    </div>
                                                </div>

                                                {/* Only show progress bar when verifiable submitted rows exist */}
                                                {rowTotal > 0 && (
                                                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--haluva-shell-surface)]">
                                                        <div
                                                            className="bg-emerald-700 transition-all"
                                                            style={{ width: `${publishedWidth}%` }}
                                                            title={`Terbit: ${publishedRows}`}
                                                        />
                                                        <div
                                                            className="bg-blue-500 transition-all"
                                                            style={{ width: `${pendingWidth}%` }}
                                                            title={`Dalam proses: ${pendingRows}`}
                                                        />
                                                        <div
                                                            className="bg-orange-500 transition-all"
                                                            style={{ width: `${conflictWidth}%` }}
                                                            title={`Konflik: ${conflictRows}`}
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                {submittedDivisions.length > 0 && (
                                    <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[var(--haluva-border)] pt-3 text-xs text-[var(--haluva-muted-text)]">
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="size-2 rounded-full bg-emerald-700" />
                                            Terbit
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="size-2 rounded-full bg-blue-500" />
                                            Dalam Proses
                                        </span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="size-2 rounded-full bg-orange-500" />
                                            Konflik
                                        </span>
                                    </div>
                                )}
                            </div>
                        )}
                    </HaluvaCard>

                    <HaluvaCard
                        className="min-w-0"
                        header={
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Perlu Ditindaklanjuti
                                </HaluvaText>
                                <HaluvaBadge variant={actionItems.length > 0 ? 'neutral' : 'success'}>
                                    {actionItems.length > 0
                                        ? `${formatNumber(actionItems.length)} hal perlu ditindaklanjuti`
                                        : 'Semua selesai'}
                                </HaluvaBadge>
                            </div>
                        }
                        footer={
                            <Link href={recapHref} className="block w-full">
                                <HaluvaButton variant="secondary" size="md" block>
                                    Lihat Rekapitulasi
                                </HaluvaButton>
                            </Link>
                        }
                    >
                        {actionItems.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 py-6 text-center">
                                <CheckCircle2 className="size-6 text-[var(--haluva-action)]" />
                                <HaluvaText as="p" variant="label" className="font-medium">
                                    Semua divisi telah selesai
                                </HaluvaText>
                                <HaluvaText as="p" variant="caption" muted>
                                    Tidak ada pengajuan tertunda atau konflik pada periode {formattedPeriod}.
                                </HaluvaText>
                            </div>
                        ) : (
                            <div className="divide-y divide-[var(--haluva-border)]">
                                {actionItems.map((item) => (
                                    <div
                                        key={item.key}
                                        className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <HaluvaBadge variant={item.badgeVariant} className="whitespace-nowrap">
                                                    {item.badgeLabel}
                                                </HaluvaBadge>
                                            </div>
                                            <p className="text-sm leading-snug font-medium text-[var(--haluva-text-color)]">
                                                {item.title}
                                            </p>
                                            <p className="text-xs text-[var(--haluva-muted-text)]">{item.meta}</p>
                                        </div>
                                        {item.onAction ? (
                                            <button
                                                type="button"
                                                onClick={item.onAction}
                                                className="shrink-0 pt-0.5 text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                            >
                                                {item.actionLabel}
                                            </button>
                                        ) : (
                                            <Link
                                                href={item.href ?? recapHref}
                                                className="shrink-0 pt-0.5 text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                            >
                                                {item.actionLabel}
                                            </Link>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </HaluvaCard>
                </div>

                {/* Ringkasan Data Terbit & Antrean Rekonsiliasi (single-format summary, no technical categories) */}
                <div className="grid gap-4 lg:grid-cols-2">
                    <HaluvaCard
                        className="min-w-0 overflow-hidden [&_.haluva-card__body]:p-0"
                        header={
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Ringkasan Data Terbit
                                </HaluvaText>
                                <Link
                                    href="/master-data"
                                    className="shrink-0 text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                >
                                    Buka Data Terbit
                                </Link>
                            </div>
                        }
                    >
                        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--haluva-border)] sm:grid-cols-4 sm:divide-y-0">
                            <Link
                                href="/master-data"
                                className="block min-w-0 px-3.5 py-3.5 transition-colors hover:bg-[var(--haluva-hover-surface)]"
                            >
                                <HaluvaText as="p" variant="caption" muted className="truncate">
                                    Total Terbit
                                </HaluvaText>
                                <HaluvaText as="p" variant="title" className="mt-1 font-semibold">
                                    {formatNumber(totalPublishedMasters)}
                                </HaluvaText>
                            </Link>
                            <Link
                                href={recapHref}
                                className="block min-w-0 px-3.5 py-3.5 transition-colors hover:bg-[var(--haluva-hover-surface)]"
                            >
                                <HaluvaText as="p" variant="caption" muted className="truncate">
                                    Divisi Selesai
                                </HaluvaText>
                                <HaluvaText as="p" variant="title" className="mt-1 font-semibold">
                                    {formatNumber(completedDivisions.length)} / {formatNumber(totalDivisions)}
                                </HaluvaText>
                            </Link>
                            <Link
                                href="/dictionary?tab=pending"
                                className="block min-w-0 px-3.5 py-3.5 transition-colors hover:bg-[var(--haluva-hover-surface)]"
                            >
                                <HaluvaText as="p" variant="caption" muted className="truncate">
                                    Usulan Kamus
                                </HaluvaText>
                                <HaluvaText as="p" variant="title" className="mt-1 font-semibold">
                                    {formatNumber(pending_suggestions_count)}
                                </HaluvaText>
                            </Link>
                            <Link
                                href="/users"
                                className="block min-w-0 px-3.5 py-3.5 transition-colors hover:bg-[var(--haluva-hover-surface)]"
                            >
                                <HaluvaText as="p" variant="caption" muted className="truncate">
                                    Pengguna Aktif
                                </HaluvaText>
                                <HaluvaText as="p" variant="title" className="mt-1 font-semibold">
                                    {formatNumber(stats?.active_users_count ?? 0)}
                                </HaluvaText>
                            </Link>
                        </div>
                    </HaluvaCard>

                    <HaluvaCard
                        className="min-w-0 overflow-hidden [&_.haluva-card__body]:p-0"
                        header={
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Antrean Rekonsiliasi
                                </HaluvaText>
                                <Link
                                    href={reconciliationBaseHref}
                                    className="shrink-0 text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                >
                                    Buka Rekonsiliasi
                                </Link>
                            </div>
                        }
                    >
                        <div className="grid grid-cols-2 divide-x divide-y divide-[var(--haluva-border)] 2xl:grid-cols-4 2xl:divide-y-0">
                            {RECONCILIATION_KEYS.map((key) => {
                                const count = reconciliationCounts?.[key] ?? 0;
                                const label =
                                    key === 'clean'
                                        ? 'Tanpa Konflik'
                                        : key === 'conflict'
                                          ? 'Konflik'
                                          : key === 'needs_evidence'
                                            ? 'Menunggu Bukti'
                                            : 'Disetujui';
                                const badgeVariant: 'neutral' | 'success' | 'warning' | 'caution' =
                                    count === 0
                                        ? 'neutral'
                                        : key === 'conflict'
                                          ? 'caution'
                                          : key === 'needs_evidence'
                                            ? 'warning'
                                            : 'success';
                                const statusHref = reconciliationPeriodQuery
                                    ? `/reconciliation?status=${key}&${reconciliationPeriodQuery}`
                                    : `/reconciliation?status=${key}`;
                                return (
                                    <Link
                                        key={key}
                                        href={statusHref}
                                        className="block min-w-0 px-3 py-3.5 transition-colors hover:bg-[var(--haluva-hover-surface)]"
                                    >
                                        <HaluvaBadge variant={badgeVariant} className="whitespace-nowrap">
                                            {label}
                                        </HaluvaBadge>
                                        <HaluvaText as="p" variant="title" className="mt-2 font-semibold">
                                            {formatNumber(count)}
                                        </HaluvaText>
                                    </Link>
                                );
                            })}
                        </div>
                    </HaluvaCard>
                </div>

                {/* Pengingat & Aktivitas Terbaru */}
                <div className="grid items-start gap-4 lg:grid-cols-2">
                    <HaluvaCard
                        className="min-w-0"
                        header={
                            <div className="flex items-center justify-between gap-2">
                                <HaluvaText as="h3" variant="label" className="flex items-center gap-2 font-semibold">
                                    <Bell className="size-4 shrink-0 text-[var(--haluva-action)]" />
                                    Pengingat
                                </HaluvaText>
                                <HaluvaBadge
                                    variant={reminders.length > 0 ? 'warning' : 'neutral'}
                                    className="whitespace-nowrap"
                                >
                                    {formatNumber(reminders.length)} Belum dibaca
                                </HaluvaBadge>
                            </div>
                        }
                    >
                        {reminders.length === 0 ? (
                            <HaluvaEmptyState
                                title="Tidak ada pengingat baru"
                                description="Seluruh pengingat periode dan permintaan bukti telah dibaca."
                            />
                        ) : (
                            <div className="divide-y divide-[var(--haluva-border)]">
                                {reminders.map((reminder) => (
                                    <div
                                        key={reminder.id}
                                        className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <HaluvaBadge variant="neutral">
                                                    {formatPeriodMonth(reminder.period_month)}
                                                </HaluvaBadge>
                                                <HaluvaBadge
                                                    variant={
                                                        reminder.reminder_type === 'needs_evidence'
                                                            ? 'warning'
                                                            : 'neutral'
                                                    }
                                                >
                                                    {reminder.reminder_type === 'needs_evidence'
                                                        ? 'Menunggu Bukti'
                                                        : 'Periode Belum Lengkap'}
                                                </HaluvaBadge>
                                                {reminder.divisi && (
                                                    <span className="truncate text-xs font-medium text-[var(--haluva-muted-text)]">
                                                        {reminder.divisi.code} — {reminder.divisi.name}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-sm break-words text-[var(--haluva-text-color)]">
                                                {reminder.message}
                                            </p>
                                        </div>
                                        <HaluvaButton
                                            size="sm"
                                            variant="secondary"
                                            className="shrink-0"
                                            onClick={() => markReminderRead(reminder.id)}
                                        >
                                            <Check className="size-3.5" />
                                            Tandai Dibaca
                                        </HaluvaButton>
                                    </div>
                                ))}
                            </div>
                        )}
                    </HaluvaCard>

                    {can?.viewAuditLogs && (
                        <HaluvaCard
                            className="min-w-0"
                            header={
                                <div className="flex items-center justify-between gap-2">
                                    <HaluvaText
                                        as="h3"
                                        variant="label"
                                        className="flex items-center gap-2 font-semibold"
                                    >
                                        <FileClock className="size-4 shrink-0 text-[var(--haluva-action)]" />
                                        Aktivitas Terbaru
                                    </HaluvaText>
                                    <Link
                                        href="/audit-logs"
                                        className="shrink-0 text-xs font-medium text-[var(--haluva-action)] hover:underline"
                                    >
                                        Lihat semua
                                    </Link>
                                </div>
                            }
                        >
                            {recent_audit_logs.length === 0 ? (
                                <HaluvaEmptyState
                                    title="Belum ada catatan aktivitas"
                                    description="Aktivitas terbaru pengguna dan sistem akan tampil di sini."
                                />
                            ) : (
                                <div className="divide-y divide-[var(--haluva-border)]">
                                    {recent_audit_logs.map((log) => (
                                        <div
                                            key={log.id}
                                            className="flex flex-col gap-1 py-2.5 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate font-medium text-[var(--haluva-text-color)]">
                                                    {formatAuditActionLabel(log.action)}
                                                </p>
                                                <p className="mt-0.5 truncate text-xs text-[var(--haluva-muted-text)]">
                                                    {log.actor?.name ?? 'Sistem'} ·{' '}
                                                    {formatAuditTargetLabel(log.target_type, log.target_id)}
                                                </p>
                                            </div>
                                            <span className="shrink-0 text-xs text-[var(--haluva-muted-text)]">
                                                {formatDateTime(log.created_at)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </HaluvaCard>
                    )}
                </div>

                {/* Individual Reminder Confirmation Modal */}
                <Dialog
                    open={Boolean(remindTarget)}
                    onOpenChange={(open) => {
                        if (!open) {
                            setRemindTarget(null);
                            setRemindReason('');
                        }
                    }}
                >
                    <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                            <DialogTitle>Kirim Pengingat Pengajuan Data</DialogTitle>
                            <DialogDescription>
                                Kirim pengingat kepada divisi{' '}
                                <span className="font-semibold text-foreground">
                                    {remindTarget ? `${remindTarget.divisi_code} — ${remindTarget.divisi_name}` : ''}
                                </span>{' '}
                                untuk segera mengirimkan data periode {formattedPeriod}.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-3">
                            <HaluvaInput
                                id="dashboard-remind-reason"
                                label="Catatan tambahan (opsional)"
                                value={remindReason}
                                onChange={(e) => setRemindReason(e.target.value)}
                                placeholder="Contoh: Mohon kirim sebelum penutupan laporan bulanan."
                            />
                        </div>
                        <DialogFooter>
                            <HaluvaButton
                                variant="secondary"
                                onClick={() => {
                                    setRemindTarget(null);
                                    setRemindReason('');
                                }}
                            >
                                Batal
                            </HaluvaButton>
                            <HaluvaButton
                                variant="primary"
                                disabled={remindSubmitting}
                                onClick={sendIndividualReminder}
                            >
                                {remindSubmitting ? 'Mengirim...' : 'Kirim Pengingat'}
                            </HaluvaButton>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </AppLayout>
        );
    }

    // Preserved untouched layout for PIC Divisi, PIC Master, and Viewer
    return (
        <AppLayout title="Dashboard">
            <Head title="Dashboard" />

            <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight">Ringkasan Kelengkapan &amp; Pengawasan Data</h2>
                <p className="text-sm text-muted-foreground">
                    Pantau kepatuhan pengiriman divisi, status konflik rekonsiliasi, dan data bersama yang telah terbit
                    {formattedPeriod !== '—' ? ` pada periode ${formattedPeriod}` : ''}.
                </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Link
                    href={recapHref}
                    className="group block min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <Card className="h-full transition-colors group-hover:border-primary/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardDescription>Kelengkapan Divisi</CardDescription>
                            <Layers className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-baseline justify-between gap-2">
                                <p className="text-2xl font-bold">
                                    {formatNumber(submittedDivisions.length)} / {formatNumber(totalDivisions)}
                                </p>
                                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {missingDivisions.length > 0
                                    ? `${formatNumber(missingDivisions.length)} divisi belum mengirim`
                                    : `${formatNumber(completedDivisions.length)} divisi selesai seluruhnya`}
                            </p>
                        </CardContent>
                    </Card>
                </Link>

                <Link
                    href={submissionsHref}
                    className="group block min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <Card className="h-full transition-colors group-hover:border-primary/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardDescription>Total Pengajuan</CardDescription>
                            <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-baseline justify-between gap-2">
                                <p className="text-2xl font-bold">{formatNumber(stats?.total_batches ?? 0)}</p>
                                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {formatNumber(stats?.submitted_batches ?? 0)} dikirim ·{' '}
                                {formatNumber(stats?.draft_batches ?? 0)} draf
                            </p>
                        </CardContent>
                    </Card>
                </Link>

                <Link
                    href="/reconciliation?status=conflict"
                    className="group block min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <Card className="h-full transition-colors group-hover:border-primary/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardDescription>Konflik &amp; Menunggu Bukti</CardDescription>
                            <AlertTriangle className="size-4 shrink-0 text-orange-600" />
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-baseline justify-between gap-2">
                                <p className="text-2xl font-bold">{formatNumber(conflictCount)}</p>
                                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                                {formatNumber(conflictOnly)} konflik · {formatNumber(needsEvidenceOnly)} menunggu bukti
                            </p>
                        </CardContent>
                    </Card>
                </Link>

                <Link
                    href="/master-data"
                    className="group block min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <Card className="h-full transition-colors group-hover:border-primary/50">
                        <CardHeader className="flex flex-row items-center justify-between pb-2">
                            <CardDescription>Data Bersama Terbit</CardDescription>
                            <Database className="size-4 shrink-0 text-emerald-700" />
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-baseline justify-between gap-2">
                                <p className="text-2xl font-bold">{formatNumber(totalPublishedMasters)}</p>
                                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Rekaman terpublikasi &amp; siap digunakan
                            </p>
                        </CardContent>
                    </Card>
                </Link>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <Card className="min-w-0">
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Ringkasan Data Bersama</CardTitle>
                            <CardDescription>Jumlah rekaman terbit per kategori entitas</CardDescription>
                        </div>
                        <Link href="/master-data" className="shrink-0 text-xs font-medium text-primary hover:underline">
                            Buka Data Bersama
                        </Link>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {ENTITY_TYPES.map((type) => (
                                <Link
                                    key={type}
                                    href={`/master-data?entity_type=${type}`}
                                    className="rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/30"
                                >
                                    <p className="truncate text-xs text-muted-foreground">{ENTITY_TYPE_LABELS[type]}</p>
                                    <p className="mt-1 text-xl font-bold">{formatNumber(masterCounts?.[type] ?? 0)}</p>
                                </Link>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                <Card className="min-w-0">
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Status Antrean Rekonsiliasi</CardTitle>
                            <CardDescription>Klik status untuk membuka daftar baris terkait</CardDescription>
                        </div>
                        <Link
                            href="/reconciliation"
                            className="shrink-0 text-xs font-medium text-primary hover:underline"
                        >
                            Buka Rekonsiliasi
                        </Link>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {RECONCILIATION_KEYS.map((key) => {
                                const meta = getReconciliationStatusMeta(key);
                                return (
                                    <Link
                                        key={key}
                                        href={`/reconciliation?status=${key}`}
                                        className="rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/30"
                                    >
                                        <Badge variant={meta.variant} className="mb-1.5 max-w-full truncate">
                                            {meta.label}
                                        </Badge>
                                        <p className="text-xl font-bold">
                                            {formatNumber(reconciliationCounts?.[key] ?? 0)}
                                        </p>
                                    </Link>
                                );
                            })}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card className="min-w-0">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <div className="min-w-0">
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Bell className="size-4 shrink-0 text-primary" />
                            Pengingat Periode Belum Dibaca
                        </CardTitle>
                        <CardDescription>Notifikasi kelengkapan periode dan permintaan bukti</CardDescription>
                    </div>
                    <Badge variant={reminders.length > 0 ? 'warning' : 'secondary'} className="shrink-0">
                        {formatNumber(reminders.length)} Belum dibaca
                    </Badge>
                </CardHeader>
                <CardContent>
                    {reminders.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                            Tidak ada pengingat yang belum dibaca.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {reminders.map((reminder) => (
                                <div
                                    key={reminder.id}
                                    className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge variant="outline">{formatPeriodMonth(reminder.period_month)}</Badge>
                                            <Badge
                                                variant={
                                                    reminder.reminder_type === 'needs_evidence'
                                                        ? 'warning'
                                                        : 'secondary'
                                                }
                                            >
                                                {reminder.reminder_type === 'needs_evidence'
                                                    ? 'Menunggu Bukti'
                                                    : 'Periode Belum Lengkap'}
                                            </Badge>
                                            {reminder.divisi && (
                                                <span className="truncate text-xs font-medium text-muted-foreground">
                                                    {reminder.divisi.code} — {reminder.divisi.name}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-sm break-words">{reminder.message}</p>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="shrink-0"
                                        onClick={() => markReminderRead(reminder.id)}
                                    >
                                        <Check className="size-4" />
                                        Tandai Dibaca
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>
        </AppLayout>
    );
}
