import { Head, router, usePage } from '@inertiajs/react';
import { BellRing, Building, CheckCircle2, Download, FileSpreadsheet, Layers, MapPin, Zap } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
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

                    <div className="flex flex-wrap items-center gap-2">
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
                            <Select
                                value={instansiId}
                                onValueChange={(val) => {
                                    setInstansiId(val);
                                    applyFilter(periodMonth, val);
                                }}
                            >
                                <SelectTrigger className="w-48">
                                    <SelectValue placeholder="Semua Kawasan / Instansi" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Kawasan / Instansi</SelectItem>
                                    {instansis.map((ins) => (
                                        <SelectItem key={ins.id} value={String(ins.id)}>
                                            {ins.code} — {ins.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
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
