import { Head, router, usePage } from '@inertiajs/react';
import { Eye, Lock, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
    type EntityType,
    type EntityTypeOption,
    formatEntityTypeLabel,
    type MasterRecord,
    type Paginator,
    type SharedProps,
} from '@/types';

interface MasterDataIndexProps {
    records: Paginator<MasterRecord>;
    entityTypes?: (string | EntityTypeOption)[];
    filters?: {
        entity_type?: EntityType;
        search?: string;
    };
}

const DEFAULT_ENTITY_TYPES: EntityTypeOption[] = [
    { value: 'tenant', label: 'Tenant' },
    { value: 'aset', label: 'Aset' },
    { value: 'lokasi', label: 'Lokasi' },
    { value: 'utilitas', label: 'Utilitas' },
];

export default function Index({ records, entityTypes, filters }: MasterDataIndexProps) {
    const { props } = usePage<SharedProps>();
    const canViewSensitive = Boolean(props.auth?.user?.can_view_sensitive);
    const entityOptions: EntityTypeOption[] =
        entityTypes && entityTypes.length > 0
            ? entityTypes.map((item) =>
                  typeof item === 'string' ? { value: item, label: formatEntityTypeLabel(item) } : item,
              )
            : DEFAULT_ENTITY_TYPES;

    const [entityType, setEntityType] = useState<string>(filters?.entity_type ?? entityOptions[0]?.value ?? 'tenant');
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
                        <div>
                            <CardTitle>Daftar Master Data</CardTitle>
                            <CardDescription>
                                Telusuri data master kanonikal yang telah terpublikasi dan terverifikasi lintas divisi.
                            </CardDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {entityOptions.map((opt) => (
                                <Button
                                    key={opt.value}
                                    variant={entityType === opt.value ? 'default' : 'outline'}
                                    size="sm"
                                    onClick={() => {
                                        setEntityType(opt.value);
                                        applyFilter(opt.value, search);
                                    }}
                                >
                                    {opt.label}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <form onSubmit={handleSearch} className="flex shrink-0 items-center gap-2">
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
                                <TableHead className="whitespace-nowrap">Kode Master</TableHead>
                                <TableHead>Nama</TableHead>
                                <TableHead>Divisi Pemilik</TableHead>
                                <TableHead className="whitespace-nowrap">Status</TableHead>
                                <TableHead className="whitespace-nowrap">Atribut Sensitif</TableHead>
                                <TableHead className="w-24 text-right whitespace-nowrap">Detail</TableHead>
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
                                        <TableCell className="font-mono text-xs whitespace-nowrap">
                                            {rec.master_code}
                                        </TableCell>
                                        <TableCell className="max-w-xs truncate font-medium">{rec.name}</TableCell>
                                        <TableCell className="max-w-xs truncate text-sm text-muted-foreground">
                                            {rec.owner_divisi
                                                ? `${rec.owner_divisi.code} — ${rec.owner_divisi.name}`
                                                : '—'}
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap">
                                            <Badge variant={rec.status === 'published' ? 'success' : 'secondary'}>
                                                {rec.status === 'published' ? 'Terpublikasi' : 'Diarsipkan'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap">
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
                                        <TableCell className="text-right whitespace-nowrap">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="shrink-0 whitespace-nowrap"
                                                onClick={() => setSelected(rec)}
                                                aria-label={`Lihat detail ${rec.name}`}
                                            >
                                                <Eye className="size-3.5" />
                                                <span>Detail</span>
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
                            Kode: <span className="font-mono">{selected?.master_code}</span> • Kategori:{' '}
                            {selected ? formatEntityTypeLabel(selected.entity_type, entityOptions) : ''}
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
