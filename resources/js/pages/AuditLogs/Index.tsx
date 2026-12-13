import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    DataGrid as HaluvaDataGrid,
    DataGridActiveFilters,
    DataGridColumnVisibility,
    DataGridEmptyRow,
    DataGridFilter,
    DataGridPagination,
    DataGridRowActions,
    DataGridSearch,
    DataGridSort,
    DataGridSortHeader,
    DataGridTitle,
    DataGridToolbar,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router } from '@inertiajs/react';
import { Eye } from 'lucide-react';
import { useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
import { formatAuditActionLabel, formatAuditTargetLabel } from '@/lib/status';
import type { AuditLog, Paginator } from '@/types';

const AUDIT_COLUMNS: DataGridColumnOption[] = [
    { id: 'created_at', label: 'Waktu', hideable: false },
    { id: 'actor', label: 'Pengguna', hideable: true },
    { id: 'action', label: 'Aktivitas', hideable: false },
    { id: 'target', label: 'Objek terkait', hideable: true },
    { id: 'reason', label: 'Catatan', hideable: true },
];
const AUDIT_DEFAULT_COLS = AUDIT_COLUMNS.map((c) => c.id);
const AUDIT_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'created_at', label: 'Waktu', ascLabel: 'Terlama', descLabel: 'Terbaru' },
    { key: 'action', label: 'Aktivitas', ascLabel: 'A–Z', descLabel: 'Z–A' },
];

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
    const [targetType, setTargetType] = useState(filters?.target_type || 'all');
    const [sort, setSort] = useState<DataGridSortState | null>(null);
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:audit-logs:cols', AUDIT_DEFAULT_COLS);
    const [selected, setSelected] = useState<AuditLog | null>(null);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);
    const hasActiveFilters = Boolean(filters?.search || (filters?.target_type && filters.target_type !== 'all'));

    const applyFilters = (nextSearch: string, nextTargetType: string, nextPage?: number) => {
        router.get(
            '/audit-logs',
            {
                search: nextSearch || undefined,
                target_type: nextTargetType !== 'all' ? nextTargetType : undefined,
                page: nextPage && nextPage > 1 ? nextPage : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const filterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'target_type',
                label: 'Objek terkait',
                options: TARGET_TYPES.map((t) => ({ value: t, label: formatAuditTargetLabel(t) })),
            },
        ],
        [],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        if (!targetType || targetType === 'all') return [];
        return [
            {
                key: `target:${targetType}`,
                groupKey: 'target_type',
                groupLabel: 'Objek',
                label: formatAuditTargetLabel(targetType),
            },
        ];
    }, [targetType]);

    const sortedRows = useMemo(() => {
        if (!sort) return audit_logs.data;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...audit_logs.data].sort((a, b) => {
            if (sort.key === 'action') {
                return formatAuditActionLabel(a.action).localeCompare(formatAuditActionLabel(b.action), 'id') * mul;
            }
            return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * mul;
        });
    }, [audit_logs.data, sort]);

    return (
        <AppLayout title="Log Aktivitas">
            <Head title="Log Aktivitas" />

            <HaluvaPageHeader
                title="Log Aktivitas Sistem"
                description="Telusuri jejak perubahan data, persetujuan, dan aktivitas pengguna pada sistem."
            />

            <HaluvaDataGrid
                label="Log Aktivitas Sistem"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTitle
                                title="Catatan aktivitas"
                                count={`${formatNumber(audit_logs.total)} aktivitas`}
                            />
                        }
                        right={
                            <>
                                <DataGridFilter
                                    groups={filterGroups}
                                    value={{ target_type: targetType === 'all' ? '' : targetType }}
                                    onChange={(next) => {
                                        const v =
                                            typeof next.target_type === 'string' && next.target_type
                                                ? next.target_type
                                                : 'all';
                                        setTargetType(v);
                                        applyFilters(search, v);
                                    }}
                                    onReset={() => {
                                        setTargetType('all');
                                        applyFilters(search, 'all');
                                    }}
                                    labels={{
                                        tooltip: 'Filter data',
                                        title: 'Filter aktivitas',
                                        all: 'Semua',
                                        reset: 'Atur ulang',
                                    }}
                                />
                                <DataGridColumnVisibility
                                    columns={AUDIT_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={AUDIT_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={AUDIT_SORT_OPTIONS}
                                    value={sort}
                                    onChange={setSort}
                                    labels={{
                                        tooltip: 'Urutkan data',
                                        title: 'Urutkan berdasarkan',
                                        reset: 'Kembalikan bawaan',
                                    }}
                                />
                                <DataGridSearch
                                    value={search}
                                    onChange={(val) => {
                                        setSearch(val);
                                        applyFilters(val, targetType);
                                    }}
                                    debounceMs={300}
                                    placeholder="Cari aktivitas atau catatan..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={() => {
                            setTargetType('all');
                            applyFilters(search, 'all');
                        }}
                        onReset={() => {
                            setTargetType('all');
                            applyFilters(search, 'all');
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={audit_logs.current_page}
                        pageSize={audit_logs.per_page || 20}
                        totalItems={audit_logs.total}
                        onPageChange={(p) => applyFilters(search, targetType, p)}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 catatan aktivitas'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} catatan aktivitas`,
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman log aktivitas',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('created_at') && (
                            <DataGridSortHeader
                                sortKey="created_at"
                                sort={sort}
                                onSortChange={setSort}
                                className="w-40"
                            >
                                Waktu
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('actor') && <th scope="col">Pengguna</th>}
                        {visibleSet.has('action') && (
                            <DataGridSortHeader sortKey="action" sort={sort} onSortChange={setSort}>
                                Aktivitas
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('target') && <th scope="col">Objek terkait</th>}
                        {visibleSet.has('reason') && <th scope="col">Catatan</th>}
                        <th scope="col" className="haluva-data-grid__actions w-24">
                            Aksi
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {sortedRows.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={visibleCols.length + 1}
                            title={hasActiveFilters ? 'Aktivitas tidak ditemukan' : 'Belum ada log aktivitas'}
                            description={
                                hasActiveFilters
                                    ? 'Coba gunakan kata kunci lain atau ubah filter.'
                                    : 'Catatan aktivitas pengguna dan perubahan sistem akan tampil di sini.'
                            }
                            action={
                                hasActiveFilters ? (
                                    <HaluvaButton
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => {
                                            setSearch('');
                                            setTargetType('all');
                                            applyFilters('', 'all');
                                        }}
                                    >
                                        Hapus filter
                                    </HaluvaButton>
                                ) : undefined
                            }
                        />
                    ) : (
                        sortedRows.map((log) => (
                            <tr key={log.id} className="cursor-pointer" onClick={() => setSelected(log)}>
                                {visibleSet.has('created_at') && (
                                    <td className="text-xs whitespace-nowrap text-[var(--haluva-muted-text)] tabular-nums">
                                        {formatDateTime(log.created_at)}
                                    </td>
                                )}
                                {visibleSet.has('actor') && (
                                    <td>
                                        <span className="haluva-data-grid__cell-primary">
                                            {log.actor?.name ?? 'Sistem'}
                                        </span>
                                        {log.actor?.email && (
                                            <span className="haluva-data-grid__cell-secondary">{log.actor.email}</span>
                                        )}
                                    </td>
                                )}
                                {visibleSet.has('action') && (
                                    <td className="font-medium">{formatAuditActionLabel(log.action)}</td>
                                )}
                                {visibleSet.has('target') && (
                                    <td className="text-xs text-[var(--haluva-muted-text)]">
                                        {formatAuditTargetLabel(log.target_type, log.target_id)}
                                    </td>
                                )}
                                {visibleSet.has('reason') && (
                                    <td className="max-w-[160px] truncate text-xs text-[var(--haluva-muted-text)]">
                                        {log.reason ?? '—'}
                                    </td>
                                )}
                                <td className="haluva-data-grid__actions">
                                    <DataGridRowActions
                                        label="Aksi"
                                        ariaLabel={`Detail aktivitas ${log.id}`}
                                        items={[
                                            {
                                                key: 'detail',
                                                label: 'Lihat detail & kode teknis',
                                                icon: <Eye className="size-3.5" />,
                                                onSelect: () => setSelected(log),
                                            },
                                        ]}
                                    />
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </HaluvaDataGrid>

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
                            <p className="text-xs font-semibold text-muted-foreground">Nilai Sebelumnya</p>
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-xs">
                                {selected?.old_values ? JSON.stringify(selected.old_values, null, 2) : '—'}
                            </pre>
                        </div>
                        <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-muted-foreground">Nilai Baru</p>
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
