import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    DataGridEmptyRow,
    DataGridSearch,
    DataGridTitle,
    DataGridToolbar,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head } from '@inertiajs/react';
import { Check, Minus, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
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
            'Superadmin sistem dengan akses penuh terhadap pengguna TI, organisasi, kamus data, templat, dan log aktivitas.',
        routes: [
            '/dashboard',
            '/dictionary',
            '/templates',
            '/master-data',
            '/division-uploads',
            '/instansis',
            '/divisis',
            '/users',
            '/audit-logs',
        ],
    },
    {
        role: 'admin',
        label: ROLE_LABELS.admin,
        description:
            'Administrator tata kelola data: mengelola kamus data, templat, organisasi, pengguna non-TI, dan pemantauan unggahan divisi.',
        routes: [
            '/dashboard',
            '/dictionary',
            '/templates',
            '/master-data',
            '/division-uploads',
            '/instansis',
            '/divisis',
            '/users',
            '/audit-logs',
        ],
    },
    {
        role: 'pic_master',
        label: ROLE_LABELS.pic_master,
        description: 'Penanggung jawab rekonsiliasi & penerbitan data bersama di tingkat Kawasan / Instansi.',
        routes: ['/reconciliation', '/master-data', '/recap', '/profile'],
    },
    {
        role: 'pic_divisi',
        label: ROLE_LABELS.pic_divisi,
        description: 'Pengunggah laporan berkala serta klarifikasi bukti pada lingkup divisi.',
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
        label: 'Pantau Riwayat Unggahan Divisi',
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
        label: 'Kelola Pengguna & Peran',
        scope: '/users',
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
        label: 'Lihat Log Aktivitas Sistem',
        scope: '/audit-logs',
        roles: { ti: true, admin: true, pic_master: false, pic_divisi: false },
    },
    {
        key: 'submitData',
        label: 'Unggah & Ajukan Laporan Divisi',
        scope: '/submissions, /submissions/status',
        roles: { ti: true, admin: false, pic_master: false, pic_divisi: true },
    },
    {
        key: 'reconcileData',
        label: 'Rekonsiliasi, Koreksi & Penerbitan Data',
        scope: '/reconciliation',
        roles: { ti: true, admin: false, pic_master: true, pic_divisi: false },
    },
    {
        key: 'viewMasterData',
        label: 'Lihat Data Terbit',
        scope: '/master-data',
        roles: { ti: true, admin: true, pic_master: true, pic_divisi: true },
    },
    {
        key: 'viewRecap',
        label: 'Lihat & Unduh Rekapitulasi',
        scope: '/recap, /recap/export',
        roles: { ti: true, admin: true, pic_master: true, pic_divisi: true },
    },
];

const ROLE_ORDER: Role[] = ['ti', 'admin', 'pic_master', 'pic_divisi'];

export default function Roles({ roles }: RolesPageProps) {
    const roleList = roles && roles.length > 0 ? roles : DEFAULT_ROLE_SUMMARIES;
    const [search, setSearch] = useState('');

    const filteredMatrix = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return CAPABILITY_MATRIX;
        return CAPABILITY_MATRIX.filter(
            (r) => r.label.toLowerCase().includes(q) || r.scope.toLowerCase().includes(q),
        );
    }, [search]);

    return (
        <AppLayout title="Peran dan Hak Akses">
            <Head title="Peran dan Hak Akses" />

            <HaluvaPageHeader
                title="Peran dan Hak Akses"
                description="Matriks kewenangan setiap peran pengguna pada Sertemu by Haluvatech."
            />

            <div className="grid gap-4 md:grid-cols-2">
                {roleList.map((item) => {
                    const fallback = DEFAULT_ROLE_SUMMARIES.find((d) => d.role === item.role);
                    const routes = item.routes && item.routes.length > 0 ? item.routes : (fallback?.routes ?? []);

                    return (
                        <HaluvaCard
                            key={item.role}
                            header={
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <HaluvaText
                                            as="h3"
                                            variant="label"
                                            className="flex items-center gap-2 font-semibold"
                                        >
                                            <ShieldCheck className="size-4 text-[var(--haluva-action)]" />
                                            {item.label}
                                        </HaluvaText>
                                        <div className="flex items-center gap-1.5">
                                            {typeof item.user_count === 'number' && (
                                                <HaluvaBadge variant="neutral">{item.user_count} pengguna</HaluvaBadge>
                                            )}
                                            <HaluvaBadge variant="info" className="font-mono text-[11px]">
                                                {item.role}
                                            </HaluvaBadge>
                                        </div>
                                    </div>
                                    <HaluvaText as="p" variant="caption" muted>
                                        {item.description}
                                    </HaluvaText>
                                </div>
                            }
                        >
                            {routes.length > 0 && (
                                <div className="space-y-1.5">
                                    <HaluvaText as="p" variant="caption" muted className="font-medium">
                                        Cakupan Halaman Utama
                                    </HaluvaText>
                                    <div className="flex flex-wrap gap-1.5">
                                        {routes.map((route) => (
                                            <HaluvaBadge
                                                key={route}
                                                variant="neutral"
                                                className="font-mono text-[11px]"
                                            >
                                                {route}
                                            </HaluvaBadge>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </HaluvaCard>
                    );
                })}
            </div>

            <HaluvaDataGrid
                label="Matriks Kewenangan Peran"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTitle
                                title="Matriks kewenangan"
                                count={`${filteredMatrix.length} fitur`}
                            />
                        }
                        right={
                            <DataGridSearch
                                value={search}
                                onChange={setSearch}
                                placeholder="Cari fitur atau rute..."
                                tooltip="Cari data"
                                clearLabel="Hapus pencarian"
                            />
                        }
                    />
                }
            >
                <thead>
                    <tr>
                        <th scope="col">Fitur / kewenangan</th>
                        {ROLE_ORDER.map((r) => (
                            <th key={r} scope="col" className="haluva-data-grid__center">
                                {ROLE_LABELS[r]}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {filteredMatrix.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={1 + ROLE_ORDER.length}
                            title="Fitur tidak ditemukan"
                            description="Coba gunakan kata kunci lain."
                            action={
                                <HaluvaButton variant="secondary" size="sm" onClick={() => setSearch('')}>
                                    Hapus filter
                                </HaluvaButton>
                            }
                        />
                    ) : (
                        filteredMatrix.map((row) => (
                            <tr key={row.key}>
                                <td>
                                    <span className="haluva-data-grid__cell-primary">{row.label}</span>
                                    <span className="haluva-data-grid__cell-secondary font-mono">{row.scope}</span>
                                </td>
                                {ROLE_ORDER.map((r) => (
                                    <td key={r} className="haluva-data-grid__center">
                                        {row.roles[r] ? (
                                            <Check className="mx-auto size-4 text-emerald-700" aria-label="Diizinkan" />
                                        ) : (
                                            <Minus
                                                className="mx-auto size-4 text-[var(--haluva-muted-text)]/40"
                                                aria-label="Tidak diizinkan"
                                            />
                                        )}
                                    </td>
                                ))}
                            </tr>
                        ))
                    )}
                </tbody>
            </HaluvaDataGrid>
        </AppLayout>
    );
}
