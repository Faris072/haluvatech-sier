import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowUpRight,
    Bell,
    Check,
    CheckCircle2,
    Database,
    FileClock,
    FileSpreadsheet,
    Layers,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime, formatNumber, formatPeriodMonth } from '@/lib/format';
import { formatAuditActionLabel, formatAuditTargetLabel, getReconciliationStatusMeta } from '@/lib/status';
import AppLayout from '@/layouts/AppLayout';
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
    divisions?: RecapDivisionSummary[];
    reminders?: PeriodReminder[];
    recent_audit_logs?: AuditLog[];
}

const ENTITY_TYPES: EntityType[] = ['tenant', 'aset', 'lokasi', 'utilitas'];

const RECONCILIATION_KEYS: (keyof NonNullable<DashboardStats['reconciliation_counts']>)[] = [
    'clean',
    'conflict',
    'needs_evidence',
    'approved',
];

export default function Dashboard({
    stats,
    master_counts,
    reconciliation_counts,
    period_status,
    divisions = [],
    reminders = [],
    recent_audit_logs = [],
}: DashboardProps) {
    const { props } = usePage<SharedProps>();
    const can = props.auth?.can;

    const masterCounts = master_counts ?? stats?.master_counts;
    const reconciliationCounts = reconciliation_counts ?? stats?.reconciliation_counts;
    const periodStatus = period_status ?? stats?.period_status;
    const formattedPeriod = formatPeriodMonth(periodStatus?.period_month);

    const totalDivisions = divisions.length > 0 ? divisions.length : (stats?.divisi_count ?? 0);
    const submittedDivisions = divisions.filter((d) => d.submitted_batches > 0);
    const missingDivisions = divisions.filter((d) => d.submitted_batches === 0);
    const completedDivisions = divisions.filter((d) => d.is_complete);

    const totalPublishedMasters =
        stats?.total_published_masters ?? ENTITY_TYPES.reduce((sum, type) => sum + (masterCounts?.[type] ?? 0), 0);

    const conflictCount = (reconciliationCounts?.conflict ?? 0) + (reconciliationCounts?.needs_evidence ?? 0);

    const markReminderRead = (id: number) => {
        router.post(`/reminders/${id}/read`, {}, { preserveScroll: true });
    };

    const submissionsHref = can?.viewSubmissionFlow ? '/submissions/status' : '/division-uploads';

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
                    href="/recap"
                    className="group block min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="group block min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                    className="group block min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                                {formatNumber(reconciliationCounts?.conflict ?? 0)} konflik ·{' '}
                                {formatNumber(reconciliationCounts?.needs_evidence ?? 0)} menunggu bukti
                            </p>
                        </CardContent>
                    </Card>
                </Link>

                <Link
                    href="/master-data"
                    className="group block min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

            {/* Division completeness & missing divisions */}
            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="min-w-0 lg:col-span-2">
                    <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Progres Kelengkapan Data per Divisi</CardTitle>
                            <CardDescription>
                                Status pengiriman dan penyelesaian baris pada periode {formattedPeriod}
                            </CardDescription>
                        </div>
                        {periodStatus && (
                            <Badge variant={periodStatus.is_complete ? 'published' : 'warning'} className="self-start">
                                {periodStatus.is_complete ? (
                                    <span className="flex items-center gap-1">
                                        <CheckCircle2 className="size-3" /> {periodStatus.status_label || 'Lengkap'}
                                    </span>
                                ) : (
                                    periodStatus.status_label || 'Belum lengkap'
                                )}
                            </Badge>
                        )}
                    </CardHeader>
                    <CardContent>
                        {divisions.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                                Belum ada data divisi aktif yang tercatat untuk periode ini.
                            </p>
                        ) : (
                            <div className="space-y-3.5">
                                {divisions.map((div) => {
                                    const hasSubmitted = div.submitted_batches > 0;
                                    const rowTotal = hasSubmitted ? div.total_rows : 0;
                                    const conflictRows = hasSubmitted ? div.conflict_rows : 0;
                                    const publishedRows = hasSubmitted ? div.published_rows : 0;
                                    const pendingRows = Math.max(0, rowTotal - publishedRows - conflictRows);

                                    const publishedWidth = rowTotal > 0 ? (publishedRows / rowTotal) * 100 : 0;
                                    const pendingWidth = rowTotal > 0 ? (pendingRows / rowTotal) * 100 : 0;
                                    const conflictWidth = rowTotal > 0 ? (conflictRows / rowTotal) * 100 : 0;

                                    const divStatus = !hasSubmitted
                                        ? { label: 'Belum Mengirim', variant: 'destructive' as const }
                                        : div.is_complete
                                          ? { label: 'Selesai', variant: 'published' as const }
                                          : { label: 'Dalam Proses', variant: 'info' as const };

                                    return (
                                        <div key={div.divisi_id} className="min-w-0 space-y-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <span className="font-mono font-semibold text-foreground">
                                                        {div.divisi_code}
                                                    </span>
                                                    <span className="truncate text-muted-foreground">
                                                        {div.divisi_name}
                                                    </span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-2">
                                                    <span className="text-muted-foreground">
                                                        {hasSubmitted
                                                            ? `${formatNumber(publishedRows)}/${formatNumber(rowTotal)} baris terbit`
                                                            : div.total_rows > 0
                                                              ? 'Draf belum dikirim'
                                                              : '0 pengajuan'}
                                                    </span>
                                                    <Badge variant={divStatus.variant}>{divStatus.label}</Badge>
                                                </div>
                                            </div>
                                            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                                                {rowTotal > 0 && (
                                                    <>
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
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}

                                <div className="flex flex-wrap items-center gap-4 border-t pt-3 text-xs text-muted-foreground">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="size-2.5 rounded-full bg-emerald-700" />
                                        Terbit
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="size-2.5 rounded-full bg-blue-500" />
                                        Dalam Proses
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        <span className="size-2.5 rounded-full bg-orange-500" />
                                        Konflik
                                    </span>
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card className="min-w-0">
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                        <div className="min-w-0">
                            <CardTitle className="text-base">Divisi Belum Mengirim</CardTitle>
                            <CardDescription>Periode {formattedPeriod}</CardDescription>
                        </div>
                        <Badge variant={missingDivisions.length > 0 ? 'destructive' : 'published'}>
                            {formatNumber(missingDivisions.length)} Divisi
                        </Badge>
                    </CardHeader>
                    <CardContent>
                        {divisions.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                                Belum ada daftar divisi untuk dievaluasi.
                            </p>
                        ) : missingDivisions.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 py-6 text-center">
                                <CheckCircle2 className="size-6 text-emerald-700" />
                                <p className="text-sm font-medium">Seluruh divisi telah mengirim data</p>
                                <p className="text-xs text-muted-foreground">
                                    Tidak ada divisi yang tertinggal pada periode {formattedPeriod}.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {missingDivisions.map((div) => (
                                    <div
                                        key={div.divisi_id}
                                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                                    >
                                        <div className="min-w-0">
                                            <p className="font-medium leading-snug">{div.divisi_name}</p>
                                            <p className="font-mono text-xs text-muted-foreground">{div.divisi_code}</p>
                                        </div>
                                        <Badge variant="destructive" className="shrink-0">
                                            Belum Mengirim
                                        </Badge>
                                    </div>
                                ))}
                                <Button variant="outline" size="sm" className="mt-2 w-full" asChild>
                                    <Link href="/recap">Lihat Rekapitulasi Lengkap</Link>
                                </Button>
                            </div>
                        )}
                    </CardContent>
                </Card>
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

            <div className="grid gap-6 lg:grid-cols-2">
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
                                                <Badge variant="outline">
                                                    {formatPeriodMonth(reminder.period_month)}
                                                </Badge>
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
                                            <p className="break-words text-sm">{reminder.message}</p>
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

                {can?.viewAuditLogs && (
                    <Card className="min-w-0">
                        <CardHeader className="flex flex-row items-center justify-between gap-2">
                            <div className="min-w-0">
                                <CardTitle className="flex items-center gap-2 text-base">
                                    <FileClock className="size-4 shrink-0 text-primary" />
                                    Aktivitas Terbaru
                                </CardTitle>
                                <CardDescription>Ringkasan aktivitas pengguna dan perubahan sistem</CardDescription>
                            </div>
                            <Link
                                href="/audit-logs"
                                className="shrink-0 text-sm font-medium text-primary hover:underline"
                            >
                                Lihat semua
                            </Link>
                        </CardHeader>
                        <CardContent>
                            {recent_audit_logs.length === 0 ? (
                                <p className="py-6 text-center text-sm text-muted-foreground">
                                    Belum ada catatan aktivitas.
                                </p>
                            ) : (
                                <div className="space-y-3">
                                    {recent_audit_logs.map((log) => (
                                        <div
                                            key={log.id}
                                            className="flex flex-col gap-1 border-b pb-2.5 text-sm last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                                        >
                                            <div className="min-w-0">
                                                <p className="truncate font-medium text-foreground">
                                                    {formatAuditActionLabel(log.action)}
                                                </p>
                                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                                    {log.actor?.name ?? 'Sistem'} ·{' '}
                                                    {formatAuditTargetLabel(log.target_type, log.target_id)}
                                                </p>
                                            </div>
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {formatDateTime(log.created_at)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}
            </div>
        </AppLayout>
    );
}
