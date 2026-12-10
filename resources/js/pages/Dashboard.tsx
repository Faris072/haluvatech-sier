import { Head, Link, router, usePage } from '@inertiajs/react';
import { Bell, Building2, Check, CheckCircle2, Eye, FileClock, Layers, Shield, Users } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import AppLayout from '@/layouts/AppLayout';
import {
    type AuditLog,
    type DashboardStats,
    ENTITY_TYPE_LABELS,
    type EntityType,
    type PeriodReminder,
    ROLE_LABELS,
    type SharedProps,
} from '@/types';

interface DashboardProps {
    stats?: DashboardStats;
    master_counts?: Partial<Record<EntityType, number>>;
    reconciliation_counts?: DashboardStats['reconciliation_counts'];
    period_status?: DashboardStats['period_status'];
    reminders?: PeriodReminder[];
    recent_audit_logs?: AuditLog[];
}

const ENTITY_TYPES: EntityType[] = ['tenant', 'aset', 'lokasi', 'utilitas'];

const RECONCILIATION_CARDS: {
    key: keyof NonNullable<DashboardStats['reconciliation_counts']>;
    label: string;
    variant: 'success' | 'warning' | 'secondary';
}[] = [
    { key: 'clean', label: 'Bersih (Clean)', variant: 'success' },
    { key: 'conflict', label: 'Konflik', variant: 'warning' },
    { key: 'needs_evidence', label: 'Butuh Bukti', variant: 'warning' },
    { key: 'approved', label: 'Disetujui', variant: 'secondary' },
];

export default function Dashboard({
    stats,
    master_counts,
    reconciliation_counts,
    period_status,
    reminders = [],
    recent_audit_logs = [],
}: DashboardProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const can = props.auth?.can;

    const masterCounts = master_counts ?? stats?.master_counts;
    const reconciliationCounts = reconciliation_counts ?? stats?.reconciliation_counts;
    const periodStatus = period_status ?? stats?.period_status;

    const markReminderRead = (id: number) => {
        router.post(`/reminders/${id}/read`, {}, { preserveScroll: true });
    };

    return (
        <AppLayout title="Dashboard">
            <Head title="Dashboard" />

            <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-tight">Ringkasan Platform Data</h2>
                <p className="text-sm text-muted-foreground">
                    Pantau statistik kawasan/instansi, kelengkapan master data, dan antrean rekonsiliasi terkini.
                </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardDescription>Total Kawasan / Instansi</CardDescription>
                        <Building2 className="size-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-2xl font-bold">{stats?.instansi_count ?? '—'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Kawasan / Instansi terdaftar</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardDescription>Total Divisi</CardDescription>
                        <Layers className="size-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-2xl font-bold">{stats?.divisi_count ?? '—'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Unit kerja aktif</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardDescription>Pengguna Aktif</CardDescription>
                        <Users className="size-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-2xl font-bold">{stats?.active_users_count ?? '—'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Akun dapat mengakses</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardDescription>Akses Data Sensitif</CardDescription>
                        <Eye className="size-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <Badge variant={user?.can_view_sensitive ? 'success' : 'secondary'}>
                            {user?.can_view_sensitive ? 'Diizinkan' : 'Terbatas'}
                        </Badge>
                        <p className="mt-2 text-xs text-muted-foreground">Hak lihat kolom sensitif</p>
                    </CardContent>
                </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                        <div>
                            <CardTitle className="text-base">Ringkasan Master Data</CardTitle>
                            <CardDescription>
                                Jumlah rekaman master terpublikasi
                                {periodStatus?.period_month ? ` • Periode ${periodStatus.period_month}` : ''}
                            </CardDescription>
                        </div>
                        {periodStatus && (
                            <Badge variant={periodStatus.is_complete ? 'success' : 'warning'}>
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
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {ENTITY_TYPES.map((type) => (
                                <div key={type} className="rounded-lg border p-3">
                                    <p className="text-xs text-muted-foreground">{ENTITY_TYPE_LABELS[type]}</p>
                                    <p className="mt-1 text-xl font-bold">{masterCounts?.[type] ?? 0}</p>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Status Antrean Rekonsiliasi</CardTitle>
                        <CardDescription>Distribusi baris pengajuan pada tahap rekonsiliasi</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {RECONCILIATION_CARDS.map((item) => (
                                <div key={item.key} className="rounded-lg border p-3">
                                    <Badge variant={item.variant} className="mb-1.5">
                                        {item.label}
                                    </Badge>
                                    <p className="text-xl font-bold">{reconciliationCounts?.[item.key] ?? 0}</p>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Bell className="size-4 text-primary" />
                            Pengingat Periode Belum Dibaca
                        </CardTitle>
                        <CardDescription>Notifikasi kelengkapan periode dan permintaan bukti</CardDescription>
                    </div>
                    <Badge variant={reminders.length > 0 ? 'warning' : 'secondary'}>
                        {reminders.length} Belum dibaca
                    </Badge>
                </CardHeader>
                <CardContent>
                    {reminders.length === 0 ? (
                        <p className="py-4 text-center text-sm text-muted-foreground">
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
                                            <Badge variant="outline">{reminder.period_month}</Badge>
                                            <Badge
                                                variant={
                                                    reminder.reminder_type === 'needs_evidence'
                                                        ? 'warning'
                                                        : 'secondary'
                                                }
                                            >
                                                {reminder.reminder_type === 'needs_evidence'
                                                    ? 'Butuh Bukti'
                                                    : 'Periode Belum Lengkap'}
                                            </Badge>
                                            {reminder.divisi && (
                                                <span className="text-xs font-medium text-muted-foreground">
                                                    {reminder.divisi.code} — {reminder.divisi.name}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-sm">{reminder.message}</p>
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

            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-1">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Shield className="size-4 text-primary" />
                            Identitas Akun
                        </CardTitle>
                        <CardDescription>Ringkasan peran dan unit organisasi Anda</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                        <div className="flex items-center justify-between border-b pb-2">
                            <span className="text-muted-foreground">Nama</span>
                            <span className="font-medium">{user?.name}</span>
                        </div>
                        <div className="flex items-center justify-between border-b pb-2">
                            <span className="text-muted-foreground">Email</span>
                            <span className="font-medium">{user?.email}</span>
                        </div>
                        <div className="flex items-center justify-between border-b pb-2">
                            <span className="text-muted-foreground">Peran</span>
                            <Badge>{user ? (ROLE_LABELS[user.role] ?? user.role) : '—'}</Badge>
                        </div>
                        <div className="flex items-center justify-between border-b pb-2">
                            <span className="text-muted-foreground">Kawasan / Instansi</span>
                            <span className="font-medium">
                                {user?.instansi
                                    ? `${user.instansi.code} — ${user.instansi.name}`
                                    : 'Semua / Tidak terikat'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">Divisi</span>
                            <span className="font-medium">
                                {user?.divisi ? `${user.divisi.code} — ${user.divisi.name}` : 'Semua / Tidak terikat'}
                            </span>
                        </div>
                    </CardContent>
                </Card>

                {can?.viewAuditLogs && (
                    <Card className="lg:col-span-2">
                        <CardHeader className="flex flex-row items-center justify-between">
                            <div>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    <FileClock className="size-4 text-primary" />
                                    Aktivitas Audit Terbaru
                                </CardTitle>
                                <CardDescription>Catatan perubahan terakhir pada sistem</CardDescription>
                            </div>
                            <Link href="/audit-logs" className="text-sm font-medium text-primary hover:underline">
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
                                            className="flex items-center justify-between gap-4 border-b pb-2.5 text-sm last:border-0 last:pb-0"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <Badge variant="outline">{log.action}</Badge>
                                                    <span className="truncate font-medium">
                                                        {log.target_type}
                                                        {log.target_id ? ` #${log.target_id}` : ''}
                                                    </span>
                                                </div>
                                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                                    Oleh: {log.actor?.name ?? 'Sistem'}
                                                </p>
                                            </div>
                                            <span className="shrink-0 text-xs text-muted-foreground">
                                                {new Date(log.created_at).toLocaleString('id-ID')}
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
