import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router } from '@inertiajs/react';
import { FileSpreadsheet, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import { SearchableSelect } from '@/components/ui/searchable-select';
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

function mapBatchBadgeVariant(status: string): {
    variant: 'neutral' | 'info' | 'success' | 'danger';
    className?: string;
} {
    if (status === 'published') return { variant: 'success', className: 'haluva-badge--published' };
    if (status === 'submitted' || status === 'partially_published') return { variant: 'info' };
    if (status === 'rejected') return { variant: 'danger' };
    return { variant: 'neutral' };
}

export default function DivisionUploads({ batches, instansis = [], divisis = [], filters }: DivisionUploadsProps) {
    const [instansiId, setInstansiId] = useState(filters?.instansi_id ?? 'all');
    const [divisiId, setDivisiId] = useState(filters?.divisi_id ?? 'all');
    const [status, setStatus] = useState(filters?.status ?? 'all');
    const [search, setSearch] = useState(filters?.search ?? '');

    const hasActiveFilters = Boolean(instansiId !== 'all' || divisiId !== 'all' || status !== 'all' || search);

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

    return (
        <AppLayout title="Riwayat Unggahan Divisi">
            <Head title="Riwayat Unggahan Divisi" />

            <HaluvaPageHeader
                title="Riwayat Unggahan Divisi"
                description="Pantau seluruh riwayat pengajuan dan unggahan berkas dari setiap divisi lintas periode."
            />

            {/* Filter & Search Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                {instansis.length > 0 && (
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
                )}

                {filteredDivisis.length > 0 && (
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
                        className="w-48"
                    />
                )}

                <SearchableSelect
                    value={status}
                    onValueChange={(val) => {
                        setStatus(val);
                        applyFilters(instansiId, divisiId, val, search);
                    }}
                    pinnedOptions={[{ value: 'all', label: 'Semua Status' }]}
                    options={STATUS_OPTIONS}
                    placeholder="Semua Status"
                    className="w-44"
                />

                <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari berkas atau periode..."
                            className="haluva-control w-48 pl-8"
                        />
                    </div>
                    <HaluvaButton type="submit" variant="secondary" size="md">
                        Cari
                    </HaluvaButton>
                </form>

                {hasActiveFilters && (
                    <HaluvaButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setInstansiId('all');
                            setDivisiId('all');
                            setStatus('all');
                            setSearch('');
                            applyFilters('all', 'all', 'all', '');
                        }}
                    >
                        Reset Filter
                    </HaluvaButton>
                )}
            </div>

            {batches.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasActiveFilters ? 'Pencarian tidak ditemukan' : 'Belum ada riwayat unggahan'}
                        description={
                            hasActiveFilters
                                ? 'Tidak ada riwayat unggahan yang cocok dengan pencarian atau filter yang dipilih.'
                                : 'Riwayat unggahan dari setiap divisi akan tampil di sini.'
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Riwayat Unggahan Divisi"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(batches.data.length)} dari {formatNumber(batches.total)}{' '}
                                unggahan
                            </HaluvaText>
                            <Pagination paginator={batches} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Periode</th>
                            <th scope="col">Kawasan &amp; Divisi</th>
                            <th scope="col">Templat</th>
                            <th scope="col">Berkas</th>
                            <th scope="col">Pengunggah</th>
                            <th scope="col">Ringkasan Baris</th>
                            <th scope="col">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {batches.data.map((batch) => {
                            const meta = getBatchStatusMeta(batch.status);
                            const badgeStyle = mapBatchBadgeVariant(batch.status);
                            return (
                                <tr key={batch.id}>
                                    <td className="text-xs whitespace-nowrap">
                                        {formatPeriodMonth(batch.period_month)}
                                    </td>
                                    <td className="text-xs">
                                        <div className="font-medium">
                                            {batch.instansi ? `${batch.instansi.code} — ${batch.instansi.name}` : '—'}
                                        </div>
                                        <div className="text-[var(--haluva-muted-text)]">
                                            {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                        </div>
                                    </td>
                                    <td className="whitespace-nowrap">
                                        <HaluvaBadge variant="neutral">
                                            {batch.template?.name ?? formatEntityTypeLabel(batch.entity_type)}
                                        </HaluvaBadge>
                                    </td>
                                    <td>
                                        <div className="flex items-center gap-1.5 font-medium">
                                            <FileSpreadsheet className="size-3.5 shrink-0 text-[var(--haluva-muted-text)]" />
                                            <span className="max-w-xs truncate">
                                                {batch.file_name || 'Input Form Standar'}
                                            </span>
                                        </div>
                                    </td>
                                    <td className="text-xs text-[var(--haluva-muted-text)]">
                                        {batch.uploader?.name ?? '—'}
                                    </td>
                                    <td className="text-xs">
                                        <div>
                                            <span className="font-medium">{formatNumber(batch.total_rows)}</span> total ·{' '}
                                            <span className="text-emerald-800">
                                                {formatNumber(batch.published_rows)} terbit
                                            </span>
                                        </div>
                                        <div className="text-[11px] text-[var(--haluva-muted-text)]">
                                            <span className="text-emerald-700">
                                                {formatNumber(batch.valid_rows)} lolos
                                            </span>{' '}
                                            ·{' '}
                                            <span className="text-[var(--haluva-danger-text)]">
                                                {formatNumber(batch.flagged_rows)} perbaikan
                                            </span>
                                        </div>
                                    </td>
                                    <td className="whitespace-nowrap">
                                        <HaluvaBadge variant={badgeStyle.variant} className={badgeStyle.className}>
                                            {meta.label}
                                        </HaluvaBadge>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </HaluvaDataGrid>
            )}
        </AppLayout>
    );
}
