import { Head } from '@inertiajs/react';
import { Check, KeyRound, Minus, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { ROLE_LABELS, type Role } from '@/types';

interface RoleSummaryItem {
    role: Role;
    label: string;
    description: string;
    routes?: string[];
    permissions?: string[];
    user_count?: number;
}

interface RolesPageProps {
    roles?: RoleSummaryItem[];
}

const DEFAULT_ROLE_SUMMARIES: RoleSummaryItem[] = [
    {
        role: 'ti',
        label: ROLE_LABELS.ti,
        description:
            'Superadmin sistem dengan akses penuh terhadap pengguna TI, organisasi, kamus data, template, dan audit log.',
        routes: [
            '/dashboard',
            '/dictionary',
            '/templates',
            '/master-data',
            '/division-uploads',
            '/instansis',
            '/divisis',
            '/users',
            '/roles',
            '/audit-logs',
        ],
    },
    {
        role: 'admin',
        label: ROLE_LABELS.admin,
        description:
            'Administrator tata kelola data: mengelola kamus data, template, organisasi, pengguna non-TI, dan pemantauan upload divisi.',
        routes: [
            '/dashboard',
            '/dictionary',
            '/templates',
            '/master-data',
            '/division-uploads',
            '/instansis',
            '/divisis',
            '/users',
            '/roles',
            '/audit-logs',
        ],
    },
    {
        role: 'pic_master',
        label: ROLE_LABELS.pic_master,
        description: 'Penanggung jawab rekonsiliasi & publikasi Master Data di tingkat Kawasan / Instansi.',
        routes: ['/reconciliation', '/master-data', '/recap', '/profile'],
    },
    {
        role: 'pic_divisi',
        label: ROLE_LABELS.pic_divisi,
        description: 'Pengunggah laporan berkala (CSV/XLSX/Form Standar) serta klarifikasi bukti pada lingkup divisi.',
        routes: ['/submissions', '/submissions/status', '/submissions/{batch}', '/profile'],
    },
];

interface CapabilityRow {
    key: string;
    label: string;
    scope: string;
    roles: Record<Role, boolean>;
}

const CAPABILITY_MATRIX: CapabilityRow[] = [
    {
        key: 'manageDictionary',
        label: 'Kelola Kamus Data & Saran',
        scope: '/dictionary',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'manageTemplates',
        label: 'Kelola Templat Dokumen',
        scope: '/templates',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'viewDivisionUploads',
        label: 'Pantau Riwayat Upload Divisi',
        scope: '/division-uploads',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'manageOrgs',
        label: 'Kelola Kawasan / Instansi & Divisi',
        scope: '/instansis, /divisis',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'manageUsers',
        label: 'Kelola Pengguna & Role',
        scope: '/users, /roles',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'manageTIUsers',
        label: 'Kelola Akun TI (Superadmin)',
        scope: '/users (role: ti)',
        roles: { ti: true, admin: false, pic_master: false, pic_divisi: false },
    },
    {
        key: 'viewAuditLogs',
        label: 'Lihat Audit Log Sistem',
        scope: '/audit-logs',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'submitData',
        label: 'Upload & Ajukan Laporan Divisi',
        scope: '/submissions, /submissions/status',
        roles: { ti: false, admin: false, pic_master: false, pic_divisi: true },
    },
    {
        key: 'reconcileData',
        label: 'Rekonsiliasi, Koreksi & Publikasi Master',
        scope: '/reconciliation',
        roles: { ti: false, admin: false, pic_master: true, pic_divisi: false },
    },
    {
        key: 'viewMasterData',
        label: 'Lihat Master Data Kanonikal',
        scope: '/master-data',
        roles: { ti: true, admin: true, pic_master: true, pic_divisi: false },
    },
    {
        key: 'viewRecap',
        label: 'Lihat & Ekspor Rekap Bulanan',
        scope: '/recap, /recap/export',
        roles: { ti: true, admin: true, pic_master: true, pic_divisi: false },
    },
];

const ROLE_ORDER: Role[] = ['ti', 'admin', 'pic_master', 'pic_divisi'];

export default function Roles({ roles }: RolesPageProps) {
    const roleList = roles && roles.length > 0 ? roles : DEFAULT_ROLE_SUMMARIES;

    return (
        <AppLayout title="Manajemen Role">
            <Head title="Manajemen Role" />

            <div className="grid gap-4 md:grid-cols-2">
                {roleList.map((item) => {
                    const fallback = DEFAULT_ROLE_SUMMARIES.find((d) => d.role === item.role);
                    const routes = item.routes && item.routes.length > 0 ? item.routes : (fallback?.routes ?? []);
                    const permissions = item.permissions ?? [];

                    return (
                        <Card key={item.role}>
                            <CardHeader className="pb-3">
                                <div className="flex items-center justify-between gap-2">
                                    <CardTitle className="flex items-center gap-2 text-base">
                                        <ShieldCheck className="size-4 text-primary" />
                                        {item.label}
                                    </CardTitle>
                                    <div className="flex items-center gap-2">
                                        {typeof item.user_count === 'number' && (
                                            <Badge variant="secondary">{item.user_count} pengguna</Badge>
                                        )}
                                        <Badge variant="outline" className="font-mono text-xs">
                                            {item.role}
                                        </Badge>
                                    </div>
                                </div>
                                <CardDescription>{item.description}</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                {routes.length > 0 && (
                                    <div>
                                        <p className="mb-2 text-xs font-medium text-muted-foreground">
                                            Cakupan Rute Utama:
                                        </p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {routes.map((route) => (
                                                <Badge
                                                    key={route}
                                                    variant="secondary"
                                                    className="font-mono text-[11px]"
                                                >
                                                    {route}
                                                </Badge>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {permissions.length > 0 && (
                                    <div>
                                        <p className="mb-2 text-xs font-medium text-muted-foreground">Hak Akses:</p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {permissions.map((perm) => (
                                                <Badge key={perm} variant="outline" className="font-mono text-[11px]">
                                                    {perm}
                                                </Badge>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <KeyRound className="size-5 text-primary" />
                        Matriks Peran &amp; Hak Akses (RBAC)
                    </CardTitle>
                    <CardDescription>
                        Rincian kapabilitas dan batasan akses setiap peran pada Platform Data Bersama SIER.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kapabilitas</TableHead>
                                <TableHead>Cakupan Rute</TableHead>
                                {ROLE_ORDER.map((r) => (
                                    <TableHead key={r} className="text-center whitespace-nowrap">
                                        {ROLE_LABELS[r]}
                                    </TableHead>
                                ))}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {CAPABILITY_MATRIX.map((cap) => (
                                <TableRow key={cap.key}>
                                    <TableCell className="font-medium">{cap.label}</TableCell>
                                    <TableCell className="font-mono text-xs text-muted-foreground">
                                        {cap.scope}
                                    </TableCell>
                                    {ROLE_ORDER.map((r) => (
                                        <TableCell key={r} className="text-center">
                                            {cap.roles[r] ? (
                                                <span className="inline-flex size-6 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700">
                                                    <Check className="size-3.5" />
                                                </span>
                                            ) : (
                                                <span className="inline-flex size-6 items-center justify-center text-muted-foreground/50">
                                                    <Minus className="size-3.5" />
                                                </span>
                                            )}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>
        </AppLayout>
    );
}
