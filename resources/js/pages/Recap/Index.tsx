import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router, usePage } from '@inertiajs/react';
import { BellRing, Building, CheckCircle2, Download, FileSpreadsheet, Layers, MapPin, Zap } from 'lucide-react';
import { useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber, formatPeriodMonth } from '@/lib/format';
import { ENTITY_TYPE_LABELS, type EntityType, type Instansi, type RecapSummary, type SharedProps } from '@/types';

interface RecapIndexProps {
    summary: RecapSummary;
    instansis: Instansi[];
    filters?: {
        period_month?: string;
        instansi_id?: string;
    };
}

const CARD_META: { key: EntityType; icon: typeof Building }[] = [
    { key: 'tenant', icon: Building },
    { key: 'aset', icon: Layers },
    { key: 'lokasi', icon: MapPin },
    { key: 'utilitas', icon: Zap },
];

export default function Index({ summary, instansis, filters }: RecapIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canReconcile = Boolean(props.auth?.can?.reconcileData);

    const [periodMonth, setPeriodMonth] = useState(filters?.period_month ?? summary.period_month);
    const [instansiId, setInstansiId] = useState(
        filters?.instansi_id ?? (summary.instansi_id ? String(summary.instansi_id) : 'all'),
    );
    const [sendingRemind, setSendingRemind] = useState(false);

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
                            {canReconcile && (
                                <HaluvaButton
                                    variant="secondary"
                                    size="md"
                                    onClick={sendReminders}
                                    disabled={sendingRemind}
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
                <div className="space-y-2.5">
                    <HaluvaText as="h3" variant="label" className="font-semibold">
                        Kelengkapan Pengajuan Setiap Divisi
                    </HaluvaText>

                    {summary.divisions.length === 0 ? (
                        <HaluvaCard>
                            <HaluvaEmptyState
                                title="Belum ada data divisi"
                                description={`Belum ada divisi aktif yang tercatat untuk periode ${formattedPeriod}.`}
                            />
                        </HaluvaCard>
                    ) : (
                        <HaluvaDataGrid
                            label="Kelengkapan Pengajuan Setiap Divisi"
                            footer={
                                <HaluvaText as="span" variant="caption" muted>
                                    Menampilkan {formatNumber(summary.divisions.length)} divisi untuk periode{' '}
                                    {formattedPeriod}
                                </HaluvaText>
                            }
                        >
                            <thead>
                                <tr>
                                    <th scope="col">Divisi</th>
                                    <th scope="col" className="haluva-data-grid__number">
                                        Pengajuan Dikirim
                                    </th>
                                    <th scope="col" className="haluva-data-grid__number">
                                        Total Baris
                                    </th>
                                    <th scope="col" className="haluva-data-grid__number">
                                        Terbit
                                    </th>
                                    <th scope="col" className="haluva-data-grid__number">
                                        Konflik
                                    </th>
                                    <th scope="col">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {summary.divisions.map((div) => {
                                    const hasSubmitted = div.submitted_batches > 0;
                                    const statusBadge = !hasSubmitted
                                        ? {
                                              label: div.total_rows > 0 ? 'Draf' : 'Belum Mengirim',
                                              variant: 'neutral' as const,
                                          }
                                        : div.conflict_rows > 0
                                          ? {
                                                label: 'Konflik',
                                                variant: 'caution' as const,
                                            }
                                          : (div.needs_evidence_rows ?? 0) > 0
                                            ? {
                                                  label: 'Menunggu Bukti',
                                                  variant: 'warning' as const,
                                              }
                                            : div.is_complete
                                              ? { label: 'Selesai', variant: 'success' as const }
                                              : { label: 'Dalam Proses', variant: 'info' as const };
                                    return (
                                        <tr key={div.divisi_id}>
                                            <td className="font-medium">
                                                <span className="font-semibold text-[var(--haluva-text-color)]">
                                                    {div.divisi_code}
                                                </span>{' '}
                                                <span className="text-[var(--haluva-muted-text)]">
                                                    — {div.divisi_name}
                                                </span>
                                            </td>
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.submitted_batches)}
                                            </td>
                                            <td className="haluva-data-grid__number">{formatNumber(div.total_rows)}</td>
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.published_rows)}
                                            </td>
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(div.conflict_rows)}
                                            </td>
                                            <td>
                                                <HaluvaBadge variant={statusBadge.variant}>
                                                    {statusBadge.label}
                                                </HaluvaBadge>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </HaluvaDataGrid>
                    )}
                </div>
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
