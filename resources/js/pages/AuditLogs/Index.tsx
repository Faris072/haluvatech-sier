import { Head, router } from '@inertiajs/react';
import { Eye, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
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
        <AppLayout title="Audit Log">
            <Head title="Audit Log" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <CardTitle>Riwayat Audit Sistem</CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={targetType}
                            onValueChange={(value) => {
                                setTargetType(value);
                                applyFilters(search, value);
                            }}
                        >
                            <SelectTrigger className="w-44">
                                <SelectValue placeholder="Semua Target" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Target</SelectItem>
                                {TARGET_TYPES.map((type) => (
                                    <SelectItem key={type} value={type}>
                                        {type}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari aksi atau alasan..."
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
                                <TableHead>Aktor</TableHead>
                                <TableHead>Aksi</TableHead>
                                <TableHead>Target</TableHead>
                                <TableHead>Alasan</TableHead>
                                <TableHead className="text-right">Detail</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {audit_logs.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Belum ada data audit log.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                audit_logs.data.map((log) => (
                                    <TableRow key={log.id}>
                                        <TableCell className="text-xs text-muted-foreground">
                                            {new Date(log.created_at).toLocaleString('id-ID')}
                                        </TableCell>
                                        <TableCell>
                                            <div className="font-medium">{log.actor?.name ?? 'Sistem'}</div>
                                            {log.actor?.email && (
                                                <div className="text-xs text-muted-foreground">{log.actor.email}</div>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline">{log.action}</Badge>
                                        </TableCell>
                                        <TableCell className="font-mono text-xs">
                                            {log.target_type}
                                            {log.target_id ? ` #${log.target_id}` : ''}
                                        </TableCell>
                                        <TableCell className="max-w-xs truncate text-sm text-muted-foreground">
                                            {log.reason ?? '—'}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => setSelected(log)}
                                                aria-label={`Lihat detail audit ${log.id}`}
                                            >
                                                <Eye className="size-4" />
                                            </Button>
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
                        <DialogTitle>Detail Audit Log #{selected?.id}</DialogTitle>
                        <DialogDescription>
                            {selected?.action} pada {selected?.target_type}
                            {selected?.target_id ? ` #${selected.target_id}` : ''} oleh{' '}
                            {selected?.actor?.name ?? 'Sistem'}
                        </DialogDescription>
                    </DialogHeader>

                    {selected?.reason && (
                        <div className="rounded-md border bg-muted/40 p-3 text-sm">
                            <span className="font-medium">Alasan: </span>
                            {selected.reason}
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                Nilai Lama (old_values)
                            </p>
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                                {selected?.old_values ? JSON.stringify(selected.old_values, null, 2) : '—'}
                            </pre>
                        </div>
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                Nilai Baru (new_values)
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
