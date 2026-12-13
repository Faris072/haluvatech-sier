import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    DataGrid as HaluvaDataGrid,
    DataGridColumnVisibility,
    DataGridEmptyRow,
    DataGridPagination,
    DataGridSearch,
    DataGridTabs,
    DataGridToolbar,
    type DataGridColumnOption,
} from '@haluvatech/design-system/react';
import { Head, router, usePage } from '@inertiajs/react';
import { Lock, Search } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { DataTraceabilitySection } from '@/components/DataTraceabilitySection';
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
import { formatDateTime, formatNumber, formatPeriodMonth } from '@/lib/format';
import {
    type DataDictionaryTemplate,
    type EntityType,
    type EntityTypeOption,
    formatEntityTypeLabel,
    type MasterRecord,
    type MasterRecordLineage,
    type Paginator,
    type SharedProps,
} from '@/types';

interface MasterDataIndexProps {
    records: Paginator<MasterRecord>;
    lineages?: Record<string, MasterRecordLineage>;
    entityTypes?: (string | EntityTypeOption)[];
    entityCounts?: Record<string, number>;
    totalPublishedCount?: number;
    templates?: DataDictionaryTemplate[];
    activeTemplate?: DataDictionaryTemplate | null;
    filters?: {
        entity_type?: EntityType;
        search?: string;
    };
}

function formatTemplateTabLabel(name: string, version: number): string {
    const cleaned = name.replace(/\s+v\d+$/i, '').trim();
    return `${cleaned || name} (v${version})`;
}

const SOURCE_TYPE_LABELS: Record<string, string> = {
    csv: 'Unggah CSV',
    xlsx: 'Unggah Excel',
    form: 'Input Formulir',
    hardfile: 'Dokumen Pindai',
    integration: 'Integrasi Sistem',
};

const DEFAULT_ENTITY_TYPES: EntityTypeOption[] = [
    { value: 'tenant', label: 'Tenant' },
    { value: 'aset', label: 'Aset' },
    { value: 'lokasi', label: 'Lokasi' },
    { value: 'utilitas', label: 'Utilitas' },
];

const DECIMAL_ID_FORMATTER = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 4,
});

const COLUMN_UNIT_LABELS: Record<string, string> = {
    ha: '(ha)',
    m2: '(m²)',
    kwh: '(kWh)',
    m3: '(m³)',
    rp: '(Rp)',
    idr: '(Rp)',
};

function humanizeColumnKey(key: string): string {
    const parts = key.split('_').filter(Boolean);
    if (parts.length === 0) return key;
    const last = parts[parts.length - 1]?.toLowerCase() ?? '';
    const unit = parts.length > 1 ? COLUMN_UNIT_LABELS[last] : undefined;
    const labelParts = unit ? parts.slice(0, -1) : parts;
    const formatted = labelParts
        .map((part) => {
            const upper = part.toUpperCase();
            if (['ID', 'NPWP', 'NIK', 'PT', 'PIC', 'TI', 'SIER'].includes(upper)) return upper;
            return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
        })
        .join(' ');
    return unit ? `${formatted} ${unit}` : formatted;
}

function formatAttrValue(val: unknown, dataType?: string, columnKey?: string): string {
    if (val === undefined || val === null || val === '') return '—';
    const isCodeColumn = Boolean(columnKey && /(kode|code|nik|npwp|telp|phone|id$)/i.test(columnKey));
    if (typeof val === 'number') {
        if (dataType === 'currency') {
            return `Rp${DECIMAL_ID_FORMATTER.format(val)}`;
        }
        return DECIMAL_ID_FORMATTER.format(val);
    }
    if (typeof val === 'string') {
        const trimmed = val.trim();
        const isNumericType =
            dataType === 'number' || dataType === 'decimal' || dataType === 'integer' || dataType === 'currency';
        const looksLikeDecimal = /^-?\d+\.\d+$/.test(trimmed);
        if (!isCodeColumn && (isNumericType || looksLikeDecimal) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
            const parsed = Number(trimmed);
            if (!Number.isNaN(parsed)) {
                return dataType === 'currency'
                    ? `Rp${DECIMAL_ID_FORMATTER.format(parsed)}`
                    : DECIMAL_ID_FORMATTER.format(parsed);
            }
        }
        return val;
    }
    if (typeof val === 'boolean') {
        return val ? 'Ya' : 'Tidak';
    }
    return JSON.stringify(val);
}

export default function Index({
    records,
    lineages = {},
    entityTypes,
    entityCounts,
    totalPublishedCount,
    templates,
    activeTemplate,
    filters,
}: MasterDataIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canViewSensitive = Boolean(user?.can_view_sensitive);

    const entityOptions: EntityTypeOption[] =
        templates && templates.length > 0
            ? templates.map((tpl) => ({
                  value: tpl.entity_type,
                  label: formatTemplateTabLabel(tpl.name, tpl.version),
              }))
            : entityTypes && entityTypes.length > 0
              ? entityTypes.map((item) =>
                    typeof item === 'string' ? { value: item, label: formatEntityTypeLabel(item) } : item,
                )
              : DEFAULT_ENTITY_TYPES;

    const dynamicColumns = activeTemplate?.columns ?? [];
    const hasDynamicColumns = dynamicColumns.length > 0;
    const tableColSpan = hasDynamicColumns ? dynamicColumns.length : 2;

    const columnMetaByKey = new Map<string, { label: string; dataType?: string }>();
    for (const tpl of templates ?? []) {
        for (const col of tpl.columns ?? []) {
            if (!columnMetaByKey.has(col.column_key)) {
                columnMetaByKey.set(col.column_key, { label: col.display_label, dataType: col.data_type });
            }
        }
    }
    for (const col of dynamicColumns) {
        columnMetaByKey.set(col.column_key, { label: col.display_label, dataType: col.data_type });
    }
    const resolveColumnLabel = (key: string) => columnMetaByKey.get(key)?.label ?? humanizeColumnKey(key);
    const resolveColumnType = (key: string) => columnMetaByKey.get(key)?.dataType;

    const [entityType, setEntityType] = useState<string>(filters?.entity_type ?? entityOptions[0]?.value ?? 'tenant');
    const [search, setSearch] = useState(filters?.search ?? '');
    const [selected, setSelected] = useState<MasterRecord | null>(null);

    const dynamicColOptions = useMemo<DataGridColumnOption[]>(
        () =>
            dynamicColumns.map((col, idx) => ({
                id: col.column_key,
                label: col.display_label,
                hideable: idx > 0,
            })),
        [dynamicColumns],
    );
    const [hiddenCols, setHiddenCols] = useState<string[]>([]);
    const visibleDynamicColumns = useMemo(
        () => dynamicColumns.filter((c) => !hiddenCols.includes(c.column_key)),
        [dynamicColumns, hiddenCols],
    );
    const visibleColIds = useMemo(() => visibleDynamicColumns.map((c) => c.column_key), [visibleDynamicColumns]);

    const hasSearch = Boolean(filters?.search);

    const applyFilter = (nextEntity: string, nextSearch: string, nextPage?: number) => {
        router.get(
            '/master-data',
            {
                entity_type: nextEntity,
                search: nextSearch || undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilter(entityType, search);
    };

    const selectedLineage = selected ? lineages[String(selected.id)] : undefined;

    const detailModal = (
        <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
            <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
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
                            <p className="mb-2 text-xs font-semibold text-muted-foreground">Atribut Standar</p>
                            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                                {Object.entries(selected.attributes ?? {}).map(([key, val]) => (
                                    <div key={key}>
                                        <dt className="text-xs text-muted-foreground">{resolveColumnLabel(key)}</dt>
                                        <dd className="font-medium break-words">
                                            {formatAttrValue(val, resolveColumnType(key), key)}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </div>

                        {(selected.has_sensitive || selected.sensitive_attributes) && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                                    <Lock className="size-3.5" />
                                    Atribut Sensitif
                                </p>
                                {canViewSensitive && selected.sensitive_attributes ? (
                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                                        {Object.entries(selected.sensitive_attributes).map(([key, val]) => (
                                            <div key={key}>
                                                <dt className="text-xs text-amber-800/80">{resolveColumnLabel(key)}</dt>
                                                <dd className="font-medium break-words text-amber-950">
                                                    {formatAttrValue(val, resolveColumnType(key), key)}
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

                        {selectedLineage && (
                            <div className="rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] p-3">
                                <p className="mb-2 text-xs font-semibold text-[var(--haluva-muted-text)]">
                                    Sumber &amp; Riwayat Data
                                </p>
                                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Divisi asal</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)]">
                                            {selectedLineage.divisi_code
                                                ? `${selectedLineage.divisi_code} — ${selectedLineage.divisi_name}`
                                                : '—'}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Kawasan / Instansi</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)]">
                                            {selectedLineage.instansi_name || '—'}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Periode pengajuan</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)]">
                                            {selectedLineage.period_month
                                                ? formatPeriodMonth(selectedLineage.period_month)
                                                : '—'}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Sumber &amp; berkas</dt>
                                        <dd className="font-medium break-words text-[var(--haluva-text-color)]">
                                            {selectedLineage.file_name ||
                                                (selectedLineage.source_type
                                                    ? (SOURCE_TYPE_LABELS[selectedLineage.source_type] ??
                                                      selectedLineage.source_type)
                                                    : '—')}
                                            {selectedLineage.row_number
                                                ? ` (Baris #${selectedLineage.row_number})`
                                                : ''}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Templat &amp; versi</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)]">
                                            {selectedLineage.template_name
                                                ? `${selectedLineage.template_name.replace(/\s+v\d+$/i, '')}${selectedLineage.template_version ? ` (v${selectedLineage.template_version})` : ''}`
                                                : '—'}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Pengunggah</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)]">
                                            {selectedLineage.uploader_name || '—'}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-[var(--haluva-muted-text)]">Tanggal diterbitkan</dt>
                                        <dd className="font-medium text-[var(--haluva-text-color)] tabular-nums">
                                            {selectedLineage.published_at
                                                ? formatDateTime(selectedLineage.published_at)
                                                : '—'}
                                        </dd>
                                    </div>
                                </dl>
                            </div>
                        )}
                        <DataTraceabilitySection
                            endpoint={`/master-data/${selected.id}/trace`}
                            defaultTab="original"
                        />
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
                            ? `${activeTemplate.is_active ? 'Struktur templat aktif' : 'Templat yang ditampilkan'}: ${activeTemplate.name} (v${activeTemplate.version}${activeTemplate.is_active ? '' : ' · arsip'}). Klik baris untuk melihat rincian data.`
                            : 'Data bersama yang telah lolos pemeriksaan dan siap digunakan lintas divisi.'
                    }
                    actions={
                        typeof totalPublishedCount === 'number' ? (
                            <HaluvaBadge variant={totalPublishedCount > 0 ? 'success' : 'neutral'}>
                                {formatNumber(totalPublishedCount)} Total Data Terbit
                            </HaluvaBadge>
                        ) : undefined
                    }
                />

                <HaluvaDataGrid
                    label="Daftar Data Terbit"
                    toolbar={
                        <DataGridToolbar
                            left={
                                entityOptions.length > 1 ? (
                                    <DataGridTabs
                                        ariaLabel="Pilih kategori templat data terbit"
                                        value={entityType}
                                        tabMaxWidth={140}
                                        maxWidth="min(100%, 520px)"
                                        labels={{
                                            scrollLeft: 'Geser tab ke kiri',
                                            scrollRight: 'Geser tab ke kanan',
                                        }}
                                        onChange={(val) => {
                                            setEntityType(val);
                                            setHiddenCols([]);
                                            applyFilter(val, search);
                                        }}
                                        tabs={entityOptions.map((opt) => {
                                            const matchedTpl = templates?.find((t) => t.entity_type === opt.value);
                                            const isActiveTpl = Boolean(matchedTpl?.is_active);
                                            return {
                                                value: opt.value,
                                                label: opt.label,
                                                dot: isActiveTpl ? 'success' : undefined,
                                                tooltip: isActiveTpl ? `${opt.label} · Templat aktif` : opt.label,
                                                count: entityCounts?.[opt.value],
                                            };
                                        })}
                                    />
                                ) : undefined
                            }
                            right={
                                <>
                                    {hasDynamicColumns && dynamicColOptions.length > 1 && (
                                        <DataGridColumnVisibility
                                            columns={dynamicColOptions}
                                            visibleColumns={visibleColIds}
                                            defaultVisibleColumns={dynamicColOptions.map((c) => c.id)}
                                            onChange={(next) => {
                                                const nextSet = new Set(next);
                                                setHiddenCols(
                                                    dynamicColOptions
                                                        .filter((c) => !nextSet.has(c.id))
                                                        .map((c) => c.id),
                                                );
                                            }}
                                            labels={{
                                                tooltip: 'Atur kolom',
                                                title: 'Atur kolom',
                                                showAll: 'Tampilkan semua',
                                                reset: 'Kembali ke bawaan',
                                                searchPlaceholder: 'Cari kolom...',
                                            }}
                                        />
                                    )}
                                    <DataGridSearch
                                        value={search}
                                        onChange={(val) => {
                                            setSearch(val);
                                            applyFilter(entityType, val);
                                        }}
                                        debounceMs={300}
                                        placeholder="Cari kode atau nama..."
                                        tooltip="Cari data"
                                        clearLabel="Hapus pencarian"
                                    />
                                </>
                            }
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={records.current_page}
                            pageSize={records.per_page || 15}
                            totalItems={records.total}
                            onPageChange={(nextPage) => applyFilter(entityType, search, nextPage)}
                            labels={{
                                summary: ({ from, to, total }) =>
                                    total === 0
                                        ? '0 data terbit'
                                        : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} data terbit`,
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman data terbit',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            {hasDynamicColumns ? (
                                visibleDynamicColumns.map((col) => (
                                    <th key={col.id} scope="col">
                                        {col.display_label}
                                        {col.is_sensitive && <Lock className="ml-1 inline size-3 text-amber-600" />}
                                    </th>
                                ))
                            ) : (
                                <>
                                    <th scope="col">Kode data</th>
                                    <th scope="col">Nama</th>
                                </>
                            )}
                        </tr>
                    </thead>
                    <tbody>
                        {records.data.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={hasDynamicColumns ? Math.max(1, visibleDynamicColumns.length) : 2}
                                title={hasSearch ? 'Data tidak ditemukan' : 'Belum ada data terbit'}
                                description={
                                    hasSearch
                                        ? `Tidak ada data yang cocok dengan kata kunci "${filters?.search}".`
                                        : 'Belum ada data terbit untuk kategori atau templat yang dipilih.'
                                }
                                action={
                                    hasSearch ? (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setSearch('');
                                                applyFilter(entityType, '');
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    ) : undefined
                                }
                            />
                        ) : (
                            records.data.map((rec) => (
                                <tr key={rec.id} className="cursor-pointer" onClick={() => setSelected(rec)}>
                                    {hasDynamicColumns ? (
                                        visibleDynamicColumns.map((col) => {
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
                                                            formatAttrValue(rawVal, col.data_type, col.column_key)
                                                        ) : (
                                                            <HaluvaBadge variant="neutral" className="gap-1">
                                                                <Lock className="size-3" />
                                                                Tersensor
                                                            </HaluvaBadge>
                                                        )
                                                    ) : (
                                                        formatAttrValue(rawVal, col.data_type, col.column_key)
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
                            ))
                        )}
                    </tbody>
                </HaluvaDataGrid>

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
