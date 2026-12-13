import { Head, router } from '@inertiajs/react';
import { FileSpreadsheet, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber, formatPeriodMonth } from '@/lib/format';
import { getBatchStatusMeta } from '@/lib/status';
import { type Divisi, formatEntityTypeLabel, type ImportBatch, type Instansi, type Paginator } from '@/types';

interface DivisionUploadsProps {
    batches: Paginator<ImportBatch>;
    instansis?: Instansi[];
    divisis?: Divisi[];
    filters?: {
        instansi_id?: string;
        divisi_id?: string;
        status?: string;
        search?: string;
    };
}

const STATUS_OPTIONS = [
    { value: 'draft', label: 'Draf' },
    { value: 'submitted', label: 'Menunggu Pemeriksaan' },
    { value: 'partially_published', label: 'Dalam Pemeriksaan' },
    { value: 'published', label: 'Terbit' },
];

export default function DivisionUploads({ batches, instansis = [], divisis = [], filters }: DivisionUploadsProps) {
    const [instansiId, setInstansiId] = useState(filters?.instansi_id ?? 'all');
    const [divisiId, setDivisiId] = useState(filters?.divisi_id ?? 'all');
    const [status, setStatus] = useState(filters?.status ?? 'all');
    const [search, setSearch] = useState(filters?.search ?? '');

    const applyFilters = (nextInstansi: string, nextDivisi: string, nextStatus: string, nextSearch: string) => {
        router.get(
            '/division-uploads',
            {
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
                divisi_id: nextDivisi !== 'all' ? nextDivisi : undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
                search: nextSearch || undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilters(instansiId, divisiId, status, search);
    };

    const filteredDivisis =
        instansiId !== 'all' ? divisis.filter((d) => String(d.instansi_id) === instansiId) : divisis;

    const hasActiveFilters = Boolean(instansiId !== 'all' || divisiId !== 'all' || status !== 'all' || search);

    return (
        <AppLayout title="Riwayat Unggahan Divisi">
            <Head title="Riwayat Unggahan Divisi" />

            <Card>
                <CardHeader className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    <div>
                        <CardTitle>Riwayat Unggahan Divisi</CardTitle>
                        <CardDescription>
                            Pantau seluruh riwayat pengajuan dan unggahan data dari setiap divisi.
                        </CardDescription>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <SearchableSelect
                            value={instansiId}
                            onValueChange={(val) => {
                                setInstansiId(val);
                                setDivisiId('all');
                                applyFilters(val, 'all', status, search);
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

                        <SearchableSelect
                            value={divisiId}
                            onValueChange={(val) => {
                                setDivisiId(val);
                                applyFilters(instansiId, val, status, search);
                            }}
                            pinnedOptions={[{ value: 'all', label: 'Semua Divisi' }]}
                            options={filteredDivisis.map((div) => ({
                                value: String(div.id),
                                label: `${div.code} — ${div.name}`,
                            }))}
                            searchEndpoint="/lookups/divisis"
                            searchParams={{ instansi_id: instansiId !== 'all' ? instansiId : undefined }}
                            placeholder="Semua Divisi"
                            className="w-44"
                        />

                        <SearchableSelect
                            value={status}
                            onValueChange={(val) => {
                                setStatus(val);
                                applyFilters(instansiId, divisiId, val, search);
                            }}
                            pinnedOptions={[{ value: 'all', label: 'Semua Status' }]}
                            options={STATUS_OPTIONS}
                            placeholder="Semua Status"
                            className="w-40"
                        />

                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari berkas atau periode..."
                                    className="w-48 pl-8"
                                />
                            </div>
                            <Button type="submit" variant="outline" size="sm">
                                Cari
                            </Button>
                        </form>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="whitespace-nowrap">Periode</TableHead>
                                <TableHead>Kawasan / Instansi &amp; Divisi</TableHead>
                                <TableHead>Templat</TableHead>
                                <TableHead>Sumber / Berkas</TableHead>
                                <TableHead>Pengunggah</TableHead>
                                <TableHead className="whitespace-nowrap">Ringkasan Baris</TableHead>
                                <TableHead className="whitespace-nowrap">Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {batches.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                                        {hasActiveFilters
                                            ? 'Tidak ada riwayat unggahan yang cocok dengan pencarian atau filter.'
                                            : 'Belum ada riwayat unggahan divisi.'}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                batches.data.map((batch) => {
                                    const badge = getBatchStatusMeta(batch.status);
                                    return (
                                        <TableRow key={batch.id}>
                                            <TableCell className="text-xs whitespace-nowrap">
                                                {formatPeriodMonth(batch.period_month)}
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                <div className="font-medium">
                                                    {batch.instansi
                                                        ? `${batch.instansi.code} — ${batch.instansi.name}`
                                                        : '—'}
                                                </div>
                                                <div className="text-muted-foreground">
                                                    {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge variant="outline">
                                                    {batch.template?.name ?? formatEntityTypeLabel(batch.entity_type)}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                <div className="flex items-center gap-1.5 font-medium">
                                                    <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" />
                                                    <span className="max-w-xs truncate">
                                                        {batch.file_name || 'Input Form Standar'}
                                                    </span>
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground">
                                                {batch.uploader?.name ?? '—'}
                                            </TableCell>
                                            <TableCell className="text-xs whitespace-nowrap">
                                                <span className="font-medium">{formatNumber(batch.total_rows)}</span>{' '}
                                                total ·{' '}
                                                <span className="text-emerald-700">
                                                    {formatNumber(batch.valid_rows)} lolos validasi
                                                </span>{' '}
                                                ·{' '}
                                                <span className="text-destructive">
                                                    {formatNumber(batch.flagged_rows)} perlu diperbaiki
                                                </span>{' '}
                                                ·{' '}
                                                <span className="text-emerald-800">
                                                    {formatNumber(batch.published_rows)} terbit
                                                </span>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge variant={badge.variant}>{badge.label}</Badge>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={batches} />
                </CardContent>
            </Card>
        </AppLayout>
    );
}
