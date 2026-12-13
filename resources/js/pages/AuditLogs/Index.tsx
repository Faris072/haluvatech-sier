import { Head, router } from '@inertiajs/react';
import { Eye, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime } from '@/lib/format';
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

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                        <CardTitle>Log Aktivitas Sistem</CardTitle>
                        <CardDescription>
                            Telusuri jejak perubahan data, persetujuan, dan aktivitas pengguna pada sistem.
                        </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchableSelect
                            value={targetType}
                            onValueChange={(value) => {
                                setTargetType(value);
                                applyFilters(search, value);
                            }}
                            pinnedOptions={[{ value: 'all', label: 'Semua Target' }]}
                            options={TARGET_TYPES.map((type) => ({
                                value: type,
                                label: formatAuditTargetLabel(type),
                            }))}
                            searchEndpoint="/lookups/audit-targets"
                            placeholder="Semua Target"
                            className="w-44"
                        />

                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari aktivitas atau alasan..."
                                    className="w-52 pl-8"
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
                                <TableHead>Waktu</TableHead>
                                <TableHead>Pengguna</TableHead>
                                <TableHead>Aktivitas</TableHead>
                                <TableHead>Objek Terkait</TableHead>
                                <TableHead>Catatan / Alasan</TableHead>
                                <TableHead className="text-right">Detail</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {audit_logs.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        {hasActiveFilters
                                            ? 'Tidak ada log aktivitas yang cocok dengan pencarian atau filter.'
                                            : 'Belum ada catatan aktivitas pada sistem.'}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                audit_logs.data.map((log) => (
                                    <TableRow key={log.id}>
                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                            {formatDateTime(log.created_at)}
                                        </TableCell>
                                        <TableCell>
                                            <div className="font-medium">{log.actor?.name ?? 'Sistem'}</div>
                                            {log.actor?.email && (
                                                <div className="text-xs text-muted-foreground">{log.actor.email}</div>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-sm font-medium">
                                            {formatAuditActionLabel(log.action)}
                                        </TableCell>
                                        <TableCell className="text-xs text-muted-foreground">
                                            {formatAuditTargetLabel(log.target_type, log.target_id)}
                                        </TableCell>
                                        <TableCell className="max-w-[130px] truncate text-sm text-muted-foreground">
                                            {log.reason ?? '—'}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <IconTooltip label="Lihat detail & kode teknis">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => setSelected(log)}
                                                    aria-label={`Lihat detail aktivitas ${log.id}`}
                                                >
                                                    <Eye className="size-4" />
                                                </Button>
                                            </IconTooltip>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={audit_logs} />
                </CardContent>
            </Card>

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
                        <Badge variant="outline" className="font-mono">
                            {selected?.action}
                        </Badge>
                        <Badge variant="secondary" className="font-mono">
                            {selected?.target_type}
                            {selected?.target_id ? ` #${selected.target_id}` : ''}
                        </Badge>
                    </div>

                    {selected?.reason && (
                        <div className="rounded-md border bg-muted/40 p-3 text-sm">
                            <span className="font-medium">Alasan: </span>
                            {selected.reason}
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                Nilai Sebelumnya
                            </p>
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                                {selected?.old_values ? JSON.stringify(selected.old_values, null, 2) : '—'}
                            </pre>
                        </div>
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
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
