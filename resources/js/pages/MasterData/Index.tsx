import { Head, router, usePage } from '@inertiajs/react';
import { Eye, Lock, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { ENTITY_TYPE_LABELS, type EntityType, type MasterRecord, type Paginator, type SharedProps } from '@/types';

interface MasterDataIndexProps {
    records: Paginator<MasterRecord>;
    filters?: {
        entity_type?: EntityType;
        search?: string;
    };
}

const ENTITY_TYPES: EntityType[] = ['tenant', 'aset', 'lokasi', 'utilitas'];

export default function Index({ records, filters }: MasterDataIndexProps) {
    const { props } = usePage<SharedProps>();
    const canViewSensitive = Boolean(props.auth?.user?.can_view_sensitive);

    const [entityType, setEntityType] = useState<string>(filters?.entity_type ?? 'tenant');
    const [search, setSearch] = useState(filters?.search ?? '');
    const [selected, setSelected] = useState<MasterRecord | null>(null);

    const applyFilter = (nextEntity: string, nextSearch: string) => {
        router.get(
            '/master-data',
            {
                entity_type: nextEntity,
                search: nextSearch || undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilter(entityType, search);
    };

    return (
        <AppLayout title="Master Data Kanonikal">
            <Head title="Master Data Kanonikal" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2">
                        <CardTitle>Daftar Master Data</CardTitle>
                        <div className="flex flex-wrap gap-2">
                            {ENTITY_TYPES.map((type) => (
                                <Button
                                    key={type}
                                    variant={entityType === type ? 'default' : 'outline'}
                                    size="sm"
                                    onClick={() => {
                                        setEntityType(type);
                                        applyFilter(type, search);
                                    }}
                                >
                                    {ENTITY_TYPE_LABELS[type]}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <form onSubmit={handleSearch} className="flex items-center gap-2">
                        <div className="relative">
                            <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cari kode atau nama..."
                                className="w-56 pl-8"
                            />
                        </div>
                        <Button type="submit" variant="outline" size="sm">
                            Cari
                        </Button>
                    </form>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kode Master</TableHead>
                                <TableHead>Nama</TableHead>
                                <TableHead>Divisi Pemilik</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Atribut Sensitif</TableHead>
                                <TableHead className="text-right">Detail</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {records.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Belum ada master data terpublikasi untuk kategori ini.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                records.data.map((rec) => (
                                    <TableRow key={rec.id}>
                                        <TableCell className="font-mono text-xs">{rec.master_code}</TableCell>
                                        <TableCell className="font-medium">{rec.name}</TableCell>
                                        <TableCell className="text-sm text-muted-foreground">
                                            {rec.owner_divisi
                                                ? `${rec.owner_divisi.code} — ${rec.owner_divisi.name}`
                                                : '—'}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={rec.status === 'published' ? 'success' : 'secondary'}>
                                                {rec.status === 'published' ? 'Terpublikasi' : 'Diarsipkan'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            {rec.has_sensitive || rec.sensitive_attributes ? (
                                                canViewSensitive ? (
                                                    <Badge variant="warning">Terbuka</Badge>
                                                ) : (
                                                    <Badge variant="outline" className="gap-1">
                                                        <Lock className="size-3" />
                                                        Tersamar
                                                    </Badge>
                                                )
                                            ) : (
                                                <span className="text-xs text-muted-foreground">—</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() => setSelected(rec)}
                                                aria-label={`Lihat detail ${rec.name}`}
                                            >
                                                <Eye className="size-4" />
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={records} />
                </CardContent>
            </Card>

            <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{selected?.name}</DialogTitle>
                        <DialogDescription>
                            Kode: <span className="font-mono">{selected?.master_code}</span> • Entitas:{' '}
                            {selected ? ENTITY_TYPE_LABELS[selected.entity_type] : ''}
                        </DialogDescription>
                    </DialogHeader>

                    {selected && (
                        <div className="space-y-4 text-sm">
                            <div className="rounded-lg border p-3">
                                <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                    Atribut Standar
                                </p>
                                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                    {Object.entries(selected.attributes ?? {}).map(([key, val]) => (
                                        <div key={key}>
                                            <dt className="text-xs text-muted-foreground">{key}</dt>
                                            <dd className="font-medium break-words">{String(val ?? '—')}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </div>

                            {(selected.has_sensitive || selected.sensitive_attributes) && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                                    <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-amber-800 uppercase">
                                        <Lock className="size-3.5" />
                                        Atribut Sensitif
                                    </p>
                                    {canViewSensitive && selected.sensitive_attributes ? (
                                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                            {Object.entries(selected.sensitive_attributes).map(([key, val]) => (
                                                <div key={key}>
                                                    <dt className="text-xs text-amber-800/80">{key}</dt>
                                                    <dd className="font-medium text-amber-950 break-words">
                                                        {String(val ?? '—')}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    ) : (
                                        <p className="text-xs text-amber-900">[Sensitif - perlu pemeriksaan]</p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setSelected(null)}>
                            Tutup
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
