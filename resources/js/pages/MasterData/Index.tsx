import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router, usePage } from '@inertiajs/react';
import { Lock, Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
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
import { formatNumber } from '@/lib/format';
import {
    type DataDictionaryTemplate,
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
    templates?: DataDictionaryTemplate[];
    activeTemplate?: DataDictionaryTemplate | null;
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

function formatAttrValue(val: unknown): string {
    if (val === undefined || val === null || val === '') return '—';
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        return String(val);
    }
    return JSON.stringify(val);
}

export default function Index({ records, entityTypes, templates, activeTemplate, filters }: MasterDataIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canViewSensitive = Boolean(user?.can_view_sensitive);

    const entityOptions: EntityTypeOption[] =
        templates && templates.length > 0
            ? templates.map((tpl) => ({
                  value: tpl.entity_type,
                  label: `${tpl.name} (v${tpl.version})`,
              }))
            : entityTypes && entityTypes.length > 0
              ? entityTypes.map((item) =>
                    typeof item === 'string' ? { value: item, label: formatEntityTypeLabel(item) } : item,
                )
              : DEFAULT_ENTITY_TYPES;

    const dynamicColumns = activeTemplate?.columns ?? [];
    const hasDynamicColumns = dynamicColumns.length > 0;
    const tableColSpan = hasDynamicColumns ? dynamicColumns.length : 2;

    const [entityType, setEntityType] = useState<string>(filters?.entity_type ?? entityOptions[0]?.value ?? 'tenant');
    const [search, setSearch] = useState(filters?.search ?? '');
    const [selected, setSelected] = useState<MasterRecord | null>(null);

    const hasSearch = Boolean(filters?.search);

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

    const detailModal = (
        <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{selected?.name}</DialogTitle>
                    <DialogDescription>
                        Kode: <span className="font-mono">{selected?.master_code}</span> · Kategori:{' '}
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
                                        <dd className="font-medium break-words">{formatAttrValue(val)}</dd>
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
                                                <dd className="font-medium break-words text-amber-950">
                                                    {formatAttrValue(val)}
                                                </dd>
                                            </div>
                                        ))}
                                    </dl>
                                ) : (
                                    <p className="text-xs text-amber-900">
                                        [Tersensor — memerlukan izin data sensitif]
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter>
                    {isAdminOrTI ? (
                        <HaluvaButton variant="secondary" onClick={() => setSelected(null)}>
                            Tutup
                        </HaluvaButton>
                    ) : (
                        <Button variant="outline" onClick={() => setSelected(null)}>
                            Tutup
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );

    if (isAdminOrTI) {
        return (
            <AppLayout title="Data Terbit">
                <Head title="Data Terbit" />

                <HaluvaPageHeader
                    title="Data Terbit"
                    description={
                        activeTemplate
                            ? `Struktur templat aktif: ${activeTemplate.name} (v${activeTemplate.version}). Klik baris untuk melihat rincian data.`
                            : 'Data bersama yang telah lolos pemeriksaan dan siap digunakan lintas divisi.'
                    }
                />

                {/* Category tabs + Search toolbar */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    {entityOptions.length > 1 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                            {entityOptions.map((opt) => (
                                <HaluvaButton
                                    key={opt.value}
                                    variant={entityType === opt.value ? 'primary' : 'secondary'}
                                    size="sm"
                                    onClick={() => {
                                        setEntityType(opt.value);
                                        applyFilter(opt.value, search);
                                    }}
                                >
                                    {opt.label}
                                </HaluvaButton>
                            ))}
                        </div>
                    ) : (
                        <div />
                    )}

                    <form onSubmit={handleSearch} className="flex shrink-0 items-center gap-2">
                        <div className="relative flex-1 sm:flex-initial">
                            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                            <input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Cari kode atau nama..."
                                className="haluva-control w-full pl-8 sm:w-60"
                            />
                        </div>
                        <HaluvaButton type="submit" variant="secondary" size="md">
                            Cari
                        </HaluvaButton>
                        {hasSearch && (
                            <HaluvaButton
                                type="button"
                                variant="ghost"
                                size="md"
                                onClick={() => {
                                    setSearch('');
                                    applyFilter(entityType, '');
                                }}
                            >
                                Reset
                            </HaluvaButton>
                        )}
                    </form>
                </div>

                {records.data.length === 0 ? (
                    <HaluvaCard>
                        <HaluvaEmptyState
                            title={hasSearch ? 'Pencarian tidak ditemukan' : 'Belum ada data terbit'}
                            description={
                                hasSearch
                                    ? `Tidak ada data yang cocok dengan kata kunci "${filters?.search}".`
                                    : 'Belum ada data terbit untuk kategori atau templat yang dipilih.'
                            }
                        />
                    </HaluvaCard>
                ) : (
                    <HaluvaDataGrid
                        label="Daftar Data Terbit"
                        footer={
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <HaluvaText as="span" variant="caption" muted>
                                    Menampilkan {formatNumber(records.data.length)} dari {formatNumber(records.total)}{' '}
                                    data terbit
                                </HaluvaText>
                                <Pagination paginator={records} />
                            </div>
                        }
                    >
                        <thead>
                            <tr>
                                {hasDynamicColumns ? (
                                    dynamicColumns.map((col) => (
                                        <th key={col.id} scope="col">
                                            {col.display_label}
                                            {col.is_sensitive && <Lock className="ml-1 inline size-3 text-amber-600" />}
                                        </th>
                                    ))
                                ) : (
                                    <>
                                        <th scope="col">Kode Data</th>
                                        <th scope="col">Nama</th>
                                    </>
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {records.data.map((rec) => (
                                <tr key={rec.id} className="cursor-pointer" onClick={() => setSelected(rec)}>
                                    {hasDynamicColumns ? (
                                        dynamicColumns.map((col) => {
                                            const rawVal = col.is_sensitive
                                                ? rec.sensitive_attributes?.[col.column_key]
                                                : rec.attributes?.[col.column_key];
                                            return (
                                                <td
                                                    key={col.id}
                                                    className={
                                                        col.is_unique_key
                                                            ? 'font-mono text-xs whitespace-nowrap'
                                                            : 'max-w-xs truncate'
                                                    }
                                                >
                                                    {col.is_sensitive ? (
                                                        canViewSensitive ? (
                                                            formatAttrValue(rawVal)
                                                        ) : (
                                                            <HaluvaBadge variant="neutral" className="gap-1">
                                                                <Lock className="size-3" />
                                                                Tersensor
                                                            </HaluvaBadge>
                                                        )
                                                    ) : (
                                                        formatAttrValue(rawVal)
                                                    )}
                                                </td>
                                            );
                                        })
                                    ) : (
                                        <>
                                            <td className="font-mono text-xs whitespace-nowrap">{rec.master_code}</td>
                                            <td className="max-w-xs truncate font-medium">{rec.name}</td>
                                        </>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </HaluvaDataGrid>
                )}

                {detailModal}
            </AppLayout>
        );
    }

    // Preserved untouched view for PIC Master / Viewer
    return (
        <AppLayout title="Master Data Kanonikal">
            <Head title="Master Data Kanonikal" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2">
                        <div>
                            <CardTitle>Daftar Master Data</CardTitle>
                            <CardDescription>
                                {activeTemplate
                                    ? `${activeTemplate.name} (v${activeTemplate.version})${activeTemplate.description ? ` — ${activeTemplate.description}` : ''}`
                                    : 'Telusuri data master kanonikal yang telah terpublikasi dan terverifikasi lintas divisi.'}
                            </CardDescription>
                        </div>
                        {entityOptions.length > 1 && (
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
                        )}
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
                                {hasDynamicColumns ? (
                                    dynamicColumns.map((col) => (
                                        <TableHead key={col.id} className="whitespace-nowrap">
                                            {col.display_label}
                                            {col.is_sensitive && <Lock className="ml-1 inline size-3 text-amber-600" />}
                                        </TableHead>
                                    ))
                                ) : (
                                    <>
                                        <TableHead className="whitespace-nowrap">Kode Master</TableHead>
                                        <TableHead>Nama</TableHead>
                                    </>
                                )}
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {records.data.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={tableColSpan}
                                        className="py-8 text-center text-muted-foreground"
                                    >
                                        Belum ada master data terpublikasi untuk template ini.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                records.data.map((rec) => (
                                    <TableRow key={rec.id} className="cursor-pointer" onClick={() => setSelected(rec)}>
                                        {hasDynamicColumns ? (
                                            dynamicColumns.map((col) => {
                                                const rawVal = col.is_sensitive
                                                    ? rec.sensitive_attributes?.[col.column_key]
                                                    : rec.attributes?.[col.column_key];
                                                return (
                                                    <TableCell
                                                        key={col.id}
                                                        className={
                                                            col.is_unique_key
                                                                ? 'font-mono text-xs whitespace-nowrap'
                                                                : 'max-w-xs truncate text-sm'
                                                        }
                                                    >
                                                        {col.is_sensitive ? (
                                                            canViewSensitive ? (
                                                                formatAttrValue(rawVal)
                                                            ) : (
                                                                <Badge variant="outline" className="gap-1">
                                                                    <Lock className="size-3" />
                                                                    Tersamar
                                                                </Badge>
                                                            )
                                                        ) : (
                                                            formatAttrValue(rawVal)
                                                        )}
                                                    </TableCell>
                                                );
                                            })
                                        ) : (
                                            <>
                                                <TableCell className="font-mono text-xs whitespace-nowrap">
                                                    {rec.master_code}
                                                </TableCell>
                                                <TableCell className="max-w-xs truncate font-medium">
                                                    {rec.name}
                                                </TableCell>
                                            </>
                                        )}
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={records} />
                </CardContent>
            </Card>

            {detailModal}
        </AppLayout>
    );
}
