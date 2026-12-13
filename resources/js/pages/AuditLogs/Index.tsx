import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router } from '@inertiajs/react';
import { Eye, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
import { formatAuditActionLabel, formatAuditTargetLabel } from '@/lib/status';
import type { AuditLog, Paginator } from '@/types';

interface AuditLogsIndexProps {
    audit_logs: Paginator<AuditLog>;
    filters?: {
        search?: string;
        action?: string;
        target_type?: string;
    };
}

const TARGET_TYPES = ['user', 'instansi', 'divisi', 'auth', 'profile'];

export default function Index({ audit_logs, filters }: AuditLogsIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [targetType, setTargetType] = useState(filters?.target_type ?? 'all');
    const [selected, setSelected] = useState<AuditLog | null>(null);

    const hasActiveFilters = Boolean(filters?.search || (filters?.target_type && filters.target_type !== 'all'));

    const applyFilters = (nextSearch: string, nextTargetType: string) => {
        router.get(
            '/audit-logs',
            {
                search: nextSearch || undefined,
                target_type: nextTargetType !== 'all' ? nextTargetType : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilters(search, targetType);
    };

    return (
        <AppLayout title="Log Aktivitas">
            <Head title="Log Aktivitas" />

            <HaluvaPageHeader
                title="Log Aktivitas Sistem"
                description="Telusuri jejak perubahan data, persetujuan, dan aktivitas pengguna pada sistem."
            />

            {/* Filter & Search Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                <SearchableSelect
                    value={targetType}
                    onValueChange={(value) => {
                        setTargetType(value);
                        applyFilters(search, value);
                    }}
                    pinnedOptions={[{ value: 'all', label: 'Semua Objek' }]}
                    options={TARGET_TYPES.map((type) => ({
                        value: type,
                        label: formatAuditTargetLabel(type),
                    }))}
                    searchEndpoint="/lookups/audit-targets"
                    placeholder="Semua Objek"
                    className="w-48"
                />

                <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari aktivitas atau alasan..."
                            className="haluva-control w-56 pl-8"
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
                            setSearch('');
                            setTargetType('all');
                            applyFilters('', 'all');
                        }}
                    >
                        Reset Filter
                    </HaluvaButton>
                )}
            </div>

            {audit_logs.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasActiveFilters ? 'Pencarian tidak ditemukan' : 'Belum ada log aktivitas'}
                        description={
                            hasActiveFilters
                                ? 'Tidak ada log aktivitas yang cocok dengan pencarian atau filter yang dipilih.'
                                : 'Catatan aktivitas pengguna dan perubahan sistem akan tampil di sini.'
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Log Aktivitas Sistem"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(audit_logs.data.length)} dari {formatNumber(audit_logs.total)}{' '}
                                catatan aktivitas
                            </HaluvaText>
                            <Pagination paginator={audit_logs} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Waktu</th>
                            <th scope="col">Pengguna</th>
                            <th scope="col">Aktivitas</th>
                            <th scope="col">Objek Terkait</th>
                            <th scope="col">Catatan</th>
                            <th scope="col" className="text-right">
                                Detail
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {audit_logs.data.map((log) => (
                            <tr key={log.id}>
                                <td className="text-xs whitespace-nowrap text-[var(--haluva-muted-text)]">
                                    {formatDateTime(log.created_at)}
                                </td>
                                <td>
                                    <div className="font-medium">{log.actor?.name ?? 'Sistem'}</div>
                                    {log.actor?.email && (
                                        <div className="text-xs text-[var(--haluva-muted-text)]">{log.actor.email}</div>
                                    )}
                                </td>
                                <td className="font-medium">{formatAuditActionLabel(log.action)}</td>
                                <td className="text-xs text-[var(--haluva-muted-text)]">
                                    {formatAuditTargetLabel(log.target_type, log.target_id)}
                                </td>
                                <td className="max-w-[140px] truncate text-xs text-[var(--haluva-muted-text)]">
                                    {log.reason ?? '—'}
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <IconTooltip label="Lihat detail & kode teknis">
                                        <HaluvaButton
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => setSelected(log)}
                                            aria-label={`Lihat detail aktivitas ${log.id}`}
                                        >
                                            <Eye className="size-3.5" />
                                        </HaluvaButton>
                                    </IconTooltip>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </HaluvaDataGrid>
            )}

            <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Detail Aktivitas #{selected?.id}</DialogTitle>
                        <DialogDescription>
                            {selected ? formatAuditActionLabel(selected.action) : ''} pada{' '}
                            {selected ? formatAuditTargetLabel(selected.target_type, selected.target_id) : ''} oleh{' '}
                            {selected?.actor?.name ?? 'Sistem'} ({formatDateTime(selected?.created_at)})
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                        <span className="font-medium text-muted-foreground">Kode Teknis:</span>
                        <HaluvaBadge variant="neutral" className="font-mono">
                            {selected?.action}
                        </HaluvaBadge>
                        <HaluvaBadge variant="info" className="font-mono">
                            {selected?.target_type}
                            {selected?.target_id ? ` #${selected.target_id}` : ''}
                        </HaluvaBadge>
                    </div>

                    {selected?.reason && (
                        <div className="rounded-md border bg-muted/40 p-3 text-sm">
                            <span className="font-medium">Alasan: </span>
                            {selected.reason}
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                Nilai Sebelumnya
                            </p>
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                                {selected?.old_values ? JSON.stringify(selected.old_values, null, 2) : '—'}
                            </pre>
                        </div>
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                Nilai Baru
                            </p>
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                                {selected?.new_values ? JSON.stringify(selected.new_values, null, 2) : '—'}
                            </pre>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
