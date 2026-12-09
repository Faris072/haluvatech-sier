import { Head, Link, usePage } from '@inertiajs/react';
import { Building2, Eye, FileClock, Layers, Shield, Users } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import AppLayout from '@/layouts/AppLayout';
import { type AuditLog, ROLE_LABELS, type SharedProps } from '@/types';

interface DashboardProps {
    stats?: {
        instansi_count?: number;
        divisi_count?: number;
        active_users_count?: number;
    };
    recent_audit_logs?: AuditLog[];
}

export default function Dashboard({ stats, recent_audit_logs = [] }: DashboardProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const can = props.auth?.can;

    return (
        <AppLayout title="Dashboard">
            <Head title="Dashboard" />

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <CardDescription>Total Instansi</CardDescription>
                        <Building2 className="size-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <p className="text-2xl font-bold">{stats?.instansi_count ?? '—'}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Instansi terdaftar</p>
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
                            <span className="text-muted-foreground">Instansi</span>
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
