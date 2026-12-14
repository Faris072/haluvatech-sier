import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    Checkbox as HaluvaCheckbox,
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
    DataGridToolbarSeparator,
    Text as HaluvaText,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { ArrowLeft, BookOpen, Copy, Lock, Pencil, Plus, Power, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
import {
    type ColumnDataType,
    type DataDictionaryColumn,
    type DataDictionaryTemplate,
    type Divisi,
    type Instansi,
} from '@/types';

interface TemplatesShowProps {
    template: DataDictionaryTemplate;
    isLocked?: boolean;
    otherVersions: DataDictionaryTemplate[];
    catalogColumns?: DataDictionaryColumn[];
    instansis: Instansi[];
    divisis: Divisi[];
    entityTypes?: string[];
    relationFieldOptions?: Record<string, { value: string; label: string }[]>;
}

const DATA_TYPE_OPTIONS: SearchableSelectOption[] = [
    { value: 'string', label: 'string (Teks)' },
    { value: 'number', label: 'number (Angka)' },
    { value: 'date', label: 'date (Tanggal)' },
    { value: 'boolean', label: 'boolean (Ya/Tidak)' },
    { value: 'enum', label: 'enum (Pilihan)' },
];

const MASTER_REFERENCE_OPTIONS: SearchableSelectOption[] = [
    { value: 'tenant', label: 'Tenant' },
    { value: 'divisi', label: 'Divisi' },
    { value: 'kavling', label: 'Kavling' },
];

const MASTER_REFERENCE_LABELS: Record<string, string> = {
    tenant: 'Tenant',
    divisi: 'Divisi',
    kavling: 'Kavling',
};

function toColumnKey(label: string): string {
    return label
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
}

const SHOW_COL_OPTIONS: DataGridColumnOption[] = [
    { id: 'sort_order', label: 'Urutan', hideable: true },
    { id: 'display_label', label: 'Nama kolom', hideable: false },
    { id: 'data_type', label: 'Tipe & validasi', hideable: true },
    { id: 'rules', label: 'Aturan', hideable: true },
];
const SHOW_DEFAULT_COLS = SHOW_COL_OPTIONS.map((c) => c.id);

const SHOW_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'sort_order', label: 'Urutan', ascLabel: 'Terkecil', descLabel: 'Terbesar' },
    { key: 'display_label', label: 'Nama kolom', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'data_type', label: 'Tipe data', ascLabel: 'A–Z', descLabel: 'Z–A' },
];

export default function Show({
    template,
    isLocked = false,
    otherVersions,
    catalogColumns = [],
    instansis: _instansis,
    divisis: _divisis,
    entityTypes: _entityTypes,
    relationFieldOptions = {},
}: TemplatesShowProps) {
    const columns = useMemo(
        () =>
            [...(template.columns ?? [])].sort((a, b) =>
                a.sort_order !== b.sort_order ? a.sort_order - b.sort_order : a.id - b.id,
            ),
        [template.columns],
    );

    const [editVersionOpen, setEditVersionOpen] = useState(false);
    const [cloneVersionOpen, setCloneVersionOpen] = useState(false);
    const [deleteVersionOpen, setDeleteVersionOpen] = useState(false);
    const [activateVersionOpen, setActivateVersionOpen] = useState(false);
    const [activateConfirmed, setActivateConfirmed] = useState(false);

    const [columnDialogOpen, setColumnDialogOpen] = useState(false);
    const [catalogDialogOpen, setCatalogDialogOpen] = useState(false);
    const [catalogSearch, setCatalogSearch] = useState('');
    const [editingColumn, setEditingColumn] = useState<DataDictionaryColumn | null>(null);
    const [deletingColumn, setDeletingColumn] = useState<DataDictionaryColumn | null>(null);

    const existingColumnKeys = useMemo(() => new Set(columns.map((c) => c.column_key)), [columns]);
    const filteredCatalog = useMemo(() => {
        const q = catalogSearch.trim().toLowerCase();
        return catalogColumns.filter((col) => {
            if (!q) return true;
            return (
                col.column_key.toLowerCase().includes(q) ||
                col.display_label.toLowerCase().includes(q) ||
                (col.validation_rules?.description ?? '').toLowerCase().includes(q)
            );
        });
    }, [catalogColumns, catalogSearch]);

    const [colSearch, setColSearch] = useState('');
    const [colFilters, setColFilters] = useState<Record<string, string | string[]>>({ type: '', rule: '' });
    const [colSort, setColSort] = useState<DataGridSortState | null>({ key: 'sort_order', direction: 'asc' });
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:template-cols:visible', SHOW_DEFAULT_COLS);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);

    const colFilterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'type',
                label: 'Tipe data',
                options: DATA_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            },
            {
                key: 'rule',
                label: 'Aturan',
                options: [
                    { value: 'required', label: 'Wajib diisi' },
                    { value: 'optional', label: 'Opsional' },
                    { value: 'unique', label: 'Kunci unik' },
                    { value: 'sensitive', label: 'Data sensitif' },
                ],
            },
        ],
        [],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        const t = typeof colFilters.type === 'string' ? colFilters.type : '';
        const r = typeof colFilters.rule === 'string' ? colFilters.rule : '';
        if (t) {
            const label = DATA_TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t;
            chips.push({ key: `type:${t}`, groupKey: 'type', groupLabel: 'Tipe data', label });
        }
        if (r) {
            const label = colFilterGroups[1].options.find((o) => o.value === r)?.label ?? r;
            chips.push({ key: `rule:${r}`, groupKey: 'rule', groupLabel: 'Aturan', label });
        }
        return chips;
    }, [colFilters, colFilterGroups]);

    const filteredColumns = useMemo(() => {
        const q = colSearch.trim().toLowerCase();
        const t = typeof colFilters.type === 'string' ? colFilters.type : '';
        const r = typeof colFilters.rule === 'string' ? colFilters.rule : '';
        const list = columns.filter((col) => {
            if (t && col.data_type !== t) return false;
            if (r === 'required' && !col.is_required) return false;
            if (r === 'optional' && col.is_required) return false;
            if (r === 'sensitive' && !col.is_sensitive) return false;
            if (r === 'unique' && !col.is_unique_key) return false;
            if (!q) return true;
            return col.column_key.toLowerCase().includes(q) || col.display_label.toLowerCase().includes(q);
        });
        if (!colSort) return list;
        const mul = colSort.direction === 'asc' ? 1 : -1;
        return [...list].sort((a, b) => {
            if (colSort.key === 'sort_order') return (a.sort_order - b.sort_order) * mul;
            if (colSort.key === 'column_key') return a.column_key.localeCompare(b.column_key, 'id') * mul;
            if (colSort.key === 'data_type') return a.data_type.localeCompare(b.data_type, 'id') * mul;
            return a.display_label.localeCompare(b.display_label, 'id') * mul;
        });
    }, [columns, colSearch, colFilters, colSort]);

    const totalPages = Math.max(1, Math.ceil(filteredColumns.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedColumns = useMemo(
        () => filteredColumns.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredColumns, safePage, pageSize],
    );

    const versionForm = useForm({
        entity_type: template.entity_type,
        name: template.name,
        description: template.description ?? '',
        instansi_id: template.instansi_id ? String(template.instansi_id) : 'none',
    });

    const cloneForm = useForm({
        entity_type: template.entity_type,
        name: `${template.name} (Salinan)`,
        description: template.description ?? '',
        instansi_id: template.instansi_id ? String(template.instansi_id) : 'none',
    });

    const columnForm = useForm({
        column_key: '',
        display_label: '',
        data_type: 'string' as ColumnDataType,
        is_required: false,
        is_unique_key: false,
        is_sensitive: false,
        enum_values: '',
        min_value: '',
        max_value: '',
        description: '',
        unit: '',
        example: '',
        owner_divisi_id: 'none',
        relation_target: 'none',
        relation_field: 'code',
        sort_order: '1',
    });

    const openEditVersion = () => {
        versionForm.setData({
            entity_type: template.entity_type,
            name: template.name,
            description: template.description ?? '',
            instansi_id: template.instansi_id ? String(template.instansi_id) : 'none',
        });
        versionForm.clearErrors();
        setEditVersionOpen(true);
    };

    const submitEditVersion = (e: FormEvent) => {
        e.preventDefault();
        router.put(
            `/templates/${template.id}`,
            {
                entity_type: versionForm.data.entity_type.trim(),
                name: versionForm.data.name,
                description: versionForm.data.description || null,
                instansi_id: versionForm.data.instansi_id === 'none' ? null : Number(versionForm.data.instansi_id),
            },
            {
                preserveScroll: true,
                onSuccess: () => setEditVersionOpen(false),
                onError: (errs) => versionForm.setError(errs as Record<string, string>),
            },
        );
    };

    const openCloneVersion = () => {
        cloneForm.setData({
            entity_type: template.entity_type,
            name: `${template.name} (Revisi)`,
            description: `Disalin dari v${template.version}`,
            instansi_id: template.instansi_id ? String(template.instansi_id) : 'none',
        });
        cloneForm.clearErrors();
        setCloneVersionOpen(true);
    };

    const submitCloneVersion = (e: FormEvent) => {
        e.preventDefault();
        router.post(
            '/templates',
            {
                entity_type: cloneForm.data.entity_type.trim(),
                name: cloneForm.data.name,
                description: cloneForm.data.description || null,
                instansi_id: cloneForm.data.instansi_id === 'none' ? null : Number(cloneForm.data.instansi_id),
                source_template_id: template.id,
            },
            {
                preserveScroll: true,
                onSuccess: () => setCloneVersionOpen(false),
                onError: (errs) => cloneForm.setError(errs as Record<string, string>),
            },
        );
    };

    const confirmDeleteVersion = () => {
        router.delete(`/templates/${template.id}`, {
            onSuccess: () => setDeleteVersionOpen(false),
        });
    };

    const openActivateVersion = () => {
        setActivateConfirmed(false);
        setActivateVersionOpen(true);
    };

    const confirmActivateVersion = () => {
        if (!activateConfirmed) return;
        router.post(
            `/templates/${template.id}/activate`,
            {},
            {
                preserveScroll: true,
                onSuccess: () => {
                    setActivateVersionOpen(false);
                    setActivateConfirmed(false);
                },
            },
        );
    };

    const openAddColumn = () => {
        setEditingColumn(null);
        const nextOrder = columns.length > 0 ? Math.max(...columns.map((c) => c.sort_order)) + 1 : 1;
        columnForm.setData({
            column_key: '',
            display_label: '',
            data_type: 'string',
            is_required: false,
            is_unique_key: false,
            is_sensitive: false,
            enum_values: '',
            min_value: '',
            max_value: '',
            description: '',
            unit: '',
            example: '',
            owner_divisi_id: 'none',
            relation_target: 'none',
            relation_field: 'code',
            sort_order: String(nextOrder),
        });
        columnForm.clearErrors();
        setColumnDialogOpen(true);
    };

    const applyFromCatalog = (col: DataDictionaryColumn) => {
        setEditingColumn(null);
        const nextOrder = columns.length > 0 ? Math.max(...columns.map((c) => c.sort_order)) + 1 : 1;
        columnForm.setData({
            column_key: col.column_key,
            display_label: col.display_label,
            data_type: col.data_type,
            is_required: col.is_required,
            is_unique_key: col.is_unique_key,
            is_sensitive: col.is_sensitive,
            enum_values: col.validation_rules?.enum_values?.join(', ') ?? '',
            min_value:
                col.validation_rules?.min !== undefined && col.validation_rules?.min !== null
                    ? String(col.validation_rules.min)
                    : '',
            max_value:
                col.validation_rules?.max !== undefined && col.validation_rules?.max !== null
                    ? String(col.validation_rules.max)
                    : '',
            description: col.validation_rules?.description ?? '',
            unit: col.validation_rules?.unit ?? '',
            example: col.validation_rules?.example ?? '',
            owner_divisi_id: col.owner_divisi_id ? String(col.owner_divisi_id) : 'none',
            relation_target: col.relation_target ?? 'none',
            relation_field: col.validation_rules?.relation_field ?? 'code',
            sort_order: String(nextOrder),
        });
        columnForm.clearErrors();
        setCatalogDialogOpen(false);
        setColumnDialogOpen(true);
    };

    const openEditColumn = (col: DataDictionaryColumn) => {
        setEditingColumn(col);
        columnForm.setData({
            column_key: col.column_key,
            display_label: col.display_label,
            data_type: col.data_type,
            is_required: col.is_required,
            is_unique_key: col.is_unique_key,
            is_sensitive: col.is_sensitive,
            enum_values: col.validation_rules?.enum_values?.join(', ') ?? '',
            min_value:
                col.validation_rules?.min !== undefined && col.validation_rules?.min !== null
                    ? String(col.validation_rules.min)
                    : '',
            max_value:
                col.validation_rules?.max !== undefined && col.validation_rules?.max !== null
                    ? String(col.validation_rules.max)
                    : '',
            description: col.validation_rules?.description ?? '',
            unit: col.validation_rules?.unit ?? '',
            example: col.validation_rules?.example ?? '',
            owner_divisi_id: col.owner_divisi_id ? String(col.owner_divisi_id) : 'none',
            relation_target: col.relation_target ?? 'none',
            relation_field: col.validation_rules?.relation_field ?? 'code',
            sort_order: String(col.sort_order),
        });
        columnForm.clearErrors();
        setColumnDialogOpen(true);
    };

    const submitColumn = (e: FormEvent) => {
        e.preventDefault();

        const validationRules: {
            enum_values?: string[];
            min?: number;
            max?: number;
            description?: string;
            unit?: string;
            example?: string;
            relation_field?: string;
        } = {};
        if (columnForm.data.data_type === 'enum' && columnForm.data.enum_values.trim()) {
            const values = columnForm.data.enum_values
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean);
            if (values.length > 0) {
                validationRules.enum_values = values;
            }
        }
        if (columnForm.data.data_type === 'number') {
            if (columnForm.data.min_value.trim() !== '') {
                const minNum = Number(columnForm.data.min_value);
                if (!Number.isNaN(minNum)) validationRules.min = minNum;
            }
            if (columnForm.data.max_value.trim() !== '') {
                const maxNum = Number(columnForm.data.max_value);
                if (!Number.isNaN(maxNum)) validationRules.max = maxNum;
            }
        }
        if (columnForm.data.description.trim()) {
            validationRules.description = columnForm.data.description.trim();
        }
        if (columnForm.data.unit.trim()) {
            validationRules.unit = columnForm.data.unit.trim();
        }
        if (columnForm.data.example.trim()) {
            validationRules.example = columnForm.data.example.trim();
        }
        if (columnForm.data.relation_target !== 'none' && columnForm.data.relation_field) {
            validationRules.relation_field = columnForm.data.relation_field;
        }

        const generatedKey = editingColumn
            ? editingColumn.column_key
            : columnForm.data.column_key.trim() || toColumnKey(columnForm.data.display_label);

        const payload = {
            column_key: generatedKey,
            display_label: columnForm.data.display_label,
            data_type: columnForm.data.data_type,
            is_required: columnForm.data.is_required,
            is_unique_key: columnForm.data.is_unique_key,
            is_sensitive: columnForm.data.is_sensitive,
            validation_rules: Object.keys(validationRules).length > 0 ? validationRules : null,
            owner_divisi_id: null,
            relation_target: columnForm.data.relation_target === 'none' ? null : columnForm.data.relation_target,
            sort_order: Number(columnForm.data.sort_order) || 0,
        };

        if (editingColumn) {
            router.put(`/templates/columns/${editingColumn.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setColumnDialogOpen(false),
                onError: (errs) => columnForm.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post(`/templates/${template.id}/columns`, payload, {
            preserveScroll: true,
            onSuccess: () => setColumnDialogOpen(false),
            onError: (errs) => columnForm.setError(errs as Record<string, string>),
        });
    };

    const confirmDeleteColumn = () => {
        if (!deletingColumn) return;
        router.delete(`/templates/columns/${deletingColumn.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeletingColumn(null),
        });
    };

    return (
        <AppLayout title={`Detail Versi — ${template.name}`}>
            <Head title={`Detail Versi v${template.version} — ${template.name}`} />

            <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link href="/templates" className="no-underline">
                        <HaluvaButton variant="ghost" size="sm">
                            <ArrowLeft className="size-3.5" />
                            Kembali ke Templat Dokumen
                        </HaluvaButton>
                    </Link>

                    {otherVersions.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <HaluvaText as="span" variant="caption" muted>
                                Versi lain:
                            </HaluvaText>
                            {otherVersions.map((ver) => (
                                <Link key={ver.id} href={`/templates/${ver.id}`} className="no-underline">
                                    <HaluvaButton size="sm" variant={ver.id === template.id ? 'primary' : 'secondary'}>
                                        v{ver.version}
                                        {ver.is_active ? ' (Aktif)' : ''}
                                    </HaluvaButton>
                                </Link>
                            ))}
                        </div>
                    )}
                </div>

                <HaluvaCard
                    header={
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                            <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <HaluvaBadge variant="neutral" className="font-mono">
                                        v{template.version}
                                    </HaluvaBadge>
                                    <HaluvaText as="h2" variant="title" className="font-semibold">
                                        {template.name}
                                    </HaluvaText>
                                    <HaluvaBadge variant={template.is_active ? 'success' : 'neutral'}>
                                        {template.is_active ? 'Aktif' : 'Arsip'}
                                    </HaluvaBadge>
                                    {isLocked && (
                                        <HaluvaBadge variant="warning">
                                            <Lock className="mr-1 size-3" />
                                            Terkunci
                                        </HaluvaBadge>
                                    )}
                                </div>
                                <HaluvaText as="p" variant="caption" muted>
                                    {template.description?.trim()
                                        ? template.description
                                        : 'Tidak ada catatan perubahan untuk versi templat ini.'}{' '}
                                    · Diperbarui {formatDateTime(template.updated_at || template.created_at)}
                                </HaluvaText>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {!template.is_active && (
                                    <HaluvaButton variant="primary" size="md" onClick={openActivateVersion}>
                                        <Power className="size-3.5" />
                                        Aktifkan Versi Ini
                                    </HaluvaButton>
                                )}
                                <HaluvaButton
                                    variant={isLocked ? 'primary' : 'secondary'}
                                    size="md"
                                    onClick={openCloneVersion}
                                >
                                    <Copy className="size-3.5" />
                                    {isLocked ? 'Buat Versi Baru' : 'Salin ke Versi Baru'}
                                </HaluvaButton>
                                {!isLocked && (
                                    <HaluvaButton variant="secondary" size="md" onClick={openEditVersion}>
                                        <Pencil className="size-3.5" />
                                        Edit Versi
                                    </HaluvaButton>
                                )}
                                {!template.is_active && !isLocked && (
                                    <HaluvaButton
                                        variant="destructive"
                                        size="md"
                                        onClick={() => setDeleteVersionOpen(true)}
                                    >
                                        <Trash2 className="size-3.5" />
                                        Hapus
                                    </HaluvaButton>
                                )}
                            </div>
                        </div>
                    }
                >
                    {isLocked && (
                        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-950">
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span>
                                    Templat ini telah digunakan dalam pengajuan data. Buat versi baru untuk mengubah
                                    struktur kolom tanpa memengaruhi data sebelumnya.
                                </span>
                                <HaluvaButton variant="secondary" size="sm" onClick={openCloneVersion}>
                                    <Copy className="size-3.5" />
                                    Buat Versi Baru
                                </HaluvaButton>
                            </AlertDescription>
                        </Alert>
                    )}
                    {columns.length > 0 ? (
                        <div>
                            <HaluvaText as="p" variant="caption" muted className="mb-2 font-medium">
                                Pratinjau Kolom ({columns.length} kolom)
                            </HaluvaText>
                            <div className="flex gap-2 overflow-x-auto pb-1">
                                {columns.map((col, idx) => (
                                    <div
                                        key={col.id}
                                        className="flex shrink-0 flex-col gap-0.5 rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] px-3 py-2 text-xs"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-mono text-[10px] text-[var(--haluva-muted-text)]">
                                                #{col.sort_order || idx + 1}
                                            </span>
                                            <span className="font-medium text-[var(--haluva-text-color)]">
                                                {col.display_label}
                                                {col.is_required && <span className="ml-0.5 text-red-600">*</span>}
                                            </span>
                                            {col.is_unique_key && (
                                                <HaluvaBadge variant="info" className="text-[11px]">
                                                    Kunci
                                                </HaluvaBadge>
                                            )}
                                        </div>
                                        <span className="font-mono text-[11px] text-[var(--haluva-muted-text)]">
                                            {col.column_key} · {col.data_type}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <HaluvaText as="p" variant="caption" muted>
                            Belum ada kolom yang didefinisikan pada versi ini. Tambahkan kolom di bawah untuk menyusun
                            struktur dokumen.
                        </HaluvaText>
                    )}
                </HaluvaCard>

                {/* Column DataGrid */}
                <HaluvaDataGrid
                    label="Daftar Kolom Templat Dokumen"
                    toolbar={
                        <DataGridToolbar
                            left={
                                <DataGridTitle
                                    title="Pengaturan kolom templat"
                                    count={`${formatNumber(columns.length)} kolom`}
                                />
                            }
                            right={
                                <>
                                    <DataGridFilter
                                        groups={colFilterGroups}
                                        value={colFilters}
                                        onChange={(next) => {
                                            setColFilters(next);
                                            setPage(1);
                                        }}
                                        onReset={() => {
                                            setColFilters({ type: '', rule: '' });
                                            setPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Filter data',
                                            title: 'Filter kolom',
                                            all: 'Semua',
                                            reset: 'Atur ulang',
                                        }}
                                    />
                                    <DataGridColumnVisibility
                                        columns={SHOW_COL_OPTIONS}
                                        visibleColumns={visibleCols}
                                        onChange={setVisibleCols}
                                        defaultVisibleColumns={SHOW_DEFAULT_COLS}
                                        labels={{
                                            tooltip: 'Atur kolom',
                                            title: 'Atur kolom',
                                            showAll: 'Tampilkan semua',
                                            reset: 'Kembali ke bawaan',
                                        }}
                                    />
                                    <DataGridSort
                                        options={SHOW_SORT_OPTIONS}
                                        value={colSort}
                                        onChange={(next) => {
                                            setColSort(next);
                                            setPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Urutkan data',
                                            title: 'Urutkan berdasarkan',
                                            reset: 'Kembalikan bawaan',
                                        }}
                                    />
                                    <DataGridSearch
                                        value={colSearch}
                                        onChange={(val) => {
                                            setColSearch(val);
                                            setPage(1);
                                        }}
                                        placeholder="Cari kode atau nama kolom..."
                                        tooltip="Cari data"
                                        clearLabel="Hapus pencarian"
                                    />
                                    <DataGridToolbarSeparator />
                                    {!isLocked && catalogColumns.length > 0 && (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="md"
                                            onClick={() => {
                                                setCatalogSearch('');
                                                setCatalogDialogOpen(true);
                                            }}
                                        >
                                            <BookOpen className="size-3.5" />
                                            Katalog Kolom
                                        </HaluvaButton>
                                    )}
                                    {!isLocked && (
                                        <HaluvaButton variant="primary" size="md" onClick={openAddColumn}>
                                            <Plus className="size-3.5" />
                                            Tambah Kolom
                                        </HaluvaButton>
                                    )}
                                </>
                            }
                        />
                    }
                    activeFilters={
                        <DataGridActiveFilters
                            chips={activeFilterChips}
                            onRemove={(chip) => {
                                if (chip.groupKey) {
                                    setColFilters((prev) => ({ ...prev, [chip.groupKey!]: '' }));
                                    setPage(1);
                                }
                            }}
                            onReset={() => {
                                setColFilters({ type: '', rule: '' });
                                setPage(1);
                            }}
                            resetLabel="Hapus filter"
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={safePage}
                            pageSize={pageSize}
                            totalItems={filteredColumns.length}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setPage}
                            onPageSizeChange={(n) => {
                                setPageSize(n);
                                setPage(1);
                            }}
                            labels={{
                                summary: ({ from, to, total }) =>
                                    total === 0
                                        ? '0 kolom'
                                        : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} kolom`,
                                rowsPerPage: 'Baris per halaman',
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman kolom',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            {visibleSet.has('sort_order') && (
                                <DataGridSortHeader
                                    sortKey="sort_order"
                                    sort={colSort}
                                    onSortChange={setColSort}
                                    className="w-20"
                                >
                                    Urutan
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('display_label') && (
                                <DataGridSortHeader sortKey="display_label" sort={colSort} onSortChange={setColSort}>
                                    Nama kolom
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('data_type') && (
                                <DataGridSortHeader sortKey="data_type" sort={colSort} onSortChange={setColSort}>
                                    Tipe &amp; validasi
                                </DataGridSortHeader>
                            )}
                            {visibleSet.has('rules') && <th scope="col">Aturan</th>}
                            <th scope="col" className="haluva-data-grid__actions w-24">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedColumns.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={visibleCols.length + 1}
                                title={columns.length === 0 ? 'Belum ada kolom' : 'Kolom tidak ditemukan'}
                                description={
                                    columns.length === 0
                                        ? 'Tambahkan kolom pertama untuk menyusun struktur dokumen.'
                                        : 'Coba gunakan kata kunci lain atau ubah filter.'
                                }
                                action={
                                    columns.length === 0 ? (
                                        <HaluvaButton variant="primary" size="md" onClick={openAddColumn}>
                                            <Plus className="size-3.5" />
                                            Tambah Kolom
                                        </HaluvaButton>
                                    ) : (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setColSearch('');
                                                setColFilters({ type: '', rule: '' });
                                                setPage(1);
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    )
                                }
                            />
                        ) : (
                            paginatedColumns.map((col) => (
                                <tr key={col.id}>
                                    {visibleSet.has('sort_order') && (
                                        <td className="font-mono text-xs text-[var(--haluva-muted-text)] tabular-nums">
                                            #{col.sort_order}
                                        </td>
                                    )}
                                    {visibleSet.has('display_label') && (
                                        <td>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-medium text-[var(--haluva-text-color)]">
                                                    {col.display_label}
                                                </span>
                                                {col.is_system_default && (
                                                    <HaluvaBadge variant="neutral" className="text-[10px]">
                                                        Bawaan Sistem
                                                    </HaluvaBadge>
                                                )}
                                                {col.relation_target && MASTER_REFERENCE_LABELS[col.relation_target] ? (
                                                    <HaluvaBadge variant="info" className="text-[10px]">
                                                        Referensi: {MASTER_REFERENCE_LABELS[col.relation_target]}
                                                        {col.validation_rules?.relation_field
                                                            ? ` (${col.validation_rules.relation_field})`
                                                            : ''}
                                                    </HaluvaBadge>
                                                ) : (
                                                    (col.is_system_default ||
                                                        ['divisi', 'kavling', 'tenant'].includes(col.column_key)) && (
                                                        <HaluvaBadge variant="info" className="text-[10px]">
                                                            Validasi Referensi
                                                        </HaluvaBadge>
                                                    )
                                                )}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('data_type') && (
                                        <td>
                                            <div className="flex flex-col items-start gap-1">
                                                <HaluvaBadge variant="neutral">{col.data_type}</HaluvaBadge>
                                                {col.validation_rules?.enum_values?.length ? (
                                                    <span className="text-xs text-[var(--haluva-muted-text)]">
                                                        Pilihan: {col.validation_rules.enum_values.join(', ')}
                                                    </span>
                                                ) : null}
                                                {(col.validation_rules?.min !== undefined &&
                                                    col.validation_rules?.min !== null) ||
                                                (col.validation_rules?.max !== undefined &&
                                                    col.validation_rules?.max !== null) ? (
                                                    <span className="text-xs text-[var(--haluva-muted-text)]">
                                                        {col.validation_rules?.min !== undefined &&
                                                        col.validation_rules?.min !== null
                                                            ? `Min: ${col.validation_rules.min}`
                                                            : ''}
                                                        {col.validation_rules?.min !== undefined &&
                                                        col.validation_rules?.min !== null &&
                                                        col.validation_rules?.max !== undefined &&
                                                        col.validation_rules?.max !== null
                                                            ? ' · '
                                                            : ''}
                                                        {col.validation_rules?.max !== undefined &&
                                                        col.validation_rules?.max !== null
                                                            ? `Maks: ${col.validation_rules.max}`
                                                            : ''}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('rules') && (
                                        <td>
                                            <div className="flex flex-wrap gap-1">
                                                {col.is_required && <HaluvaBadge variant="neutral">Wajib</HaluvaBadge>}
                                                {col.is_unique_key && (
                                                    <HaluvaBadge variant="info">Kunci Unik</HaluvaBadge>
                                                )}
                                                {col.is_sensitive && (
                                                    <HaluvaBadge variant="warning">Sensitif</HaluvaBadge>
                                                )}
                                                {!col.is_required && !col.is_unique_key && !col.is_sensitive && (
                                                    <span className="text-xs text-[var(--haluva-muted-text)]">
                                                        Opsional
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                    )}
                                    <td className="haluva-data-grid__actions">
                                        {isLocked ? (
                                            <span className="inline-flex items-center gap-1 text-xs text-[var(--haluva-muted-text)]">
                                                <Lock className="size-3" />
                                                Terkunci
                                            </span>
                                        ) : (
                                            <DataGridRowActions
                                                label="Aksi"
                                                ariaLabel={`Aksi kolom ${col.display_label}`}
                                                items={[
                                                    {
                                                        key: 'edit',
                                                        label: 'Edit kolom',
                                                        icon: <Pencil className="size-3.5" />,
                                                        onSelect: () => openEditColumn(col),
                                                    },
                                                    ...(!col.is_system_default
                                                        ? [
                                                              {
                                                                  key: 'delete',
                                                                  label: 'Hapus kolom',
                                                                  icon: <Trash2 className="size-3.5" />,
                                                                  destructive: true,
                                                                  separatorBefore: true,
                                                                  onSelect: () => setDeletingColumn(col),
                                                              },
                                                          ]
                                                        : []),
                                                ]}
                                            />
                                        )}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </HaluvaDataGrid>
            </div>

            <Dialog open={editVersionOpen} onOpenChange={setEditVersionOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Edit Versi Template</DialogTitle>
                        <DialogDescription>Perbarui metadata versi template dokumen Master Data.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitEditVersion} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="edit-tpl-name">Nama Versi Template</Label>
                            <Input
                                id="edit-tpl-name"
                                value={versionForm.data.name}
                                onChange={(e) => versionForm.setData('name', e.target.value)}
                                required
                            />
                            {versionForm.errors.name && (
                                <p className="text-xs text-destructive">{versionForm.errors.name}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="edit-tpl-desc">Keterangan / Catatan Versi (Opsional)</Label>
                            <Input
                                id="edit-tpl-desc"
                                value={versionForm.data.description}
                                onChange={(e) => versionForm.setData('description', e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setEditVersionOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Simpan Perubahan</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={cloneVersionOpen} onOpenChange={setCloneVersionOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Salin ke Versi Baru</DialogTitle>
                        <DialogDescription>
                            Buat versi baru dengan menyalin seluruh {columns.length} kolom dari versi v
                            {template.version}.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitCloneVersion} className="space-y-4">
                        <Alert className="border-amber-300 bg-amber-50 text-amber-950">
                            <AlertDescription className="text-xs leading-relaxed">
                                Struktur templat akan terkunci setelah digunakan untuk mengunggah data. Jika diperlukan
                                perubahan, Anda dapat membuat versi baru tanpa memengaruhi data sebelumnya.
                            </AlertDescription>
                        </Alert>
                        <div className="space-y-2">
                            <Label htmlFor="clone-tpl-name">Nama Versi Baru</Label>
                            <Input
                                id="clone-tpl-name"
                                value={cloneForm.data.name}
                                onChange={(e) => cloneForm.setData('name', e.target.value)}
                                required
                            />
                            {cloneForm.errors.name && (
                                <p className="text-xs text-destructive">{cloneForm.errors.name}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="clone-tpl-desc">Catatan Perubahan (Opsional)</Label>
                            <Input
                                id="clone-tpl-desc"
                                value={cloneForm.data.description}
                                onChange={(e) => cloneForm.setData('description', e.target.value)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setCloneVersionOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Buat Versi Baru</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={deleteVersionOpen} onOpenChange={setDeleteVersionOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Versi Template</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus versi <span className="font-semibold">{template.name}</span> (v
                            {template.version})? Semua pengaturan kolom pada versi ini akan ikut terhapus.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeleteVersionOpen(false)}>
                            Batal
                        </Button>
                        <Button type="button" variant="destructive" onClick={confirmDeleteVersion}>
                            Hapus Versi
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={columnDialogOpen} onOpenChange={setColumnDialogOpen}>
                <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>{editingColumn ? 'Edit Kolom Templat' : 'Tambah Kolom Templat'}</DialogTitle>
                        <DialogDescription>
                            Versi: {template.name} (v{template.version})
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitColumn} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="col-label">Nama Kolom</Label>
                            <Input
                                id="col-label"
                                value={columnForm.data.display_label}
                                onChange={(e) => columnForm.setData('display_label', e.target.value)}
                                placeholder="Contoh: Luas Kavling atau Nilai Kontrak"
                                required
                            />
                            {(columnForm.errors.display_label || columnForm.errors.column_key) && (
                                <p className="text-xs text-destructive">
                                    {columnForm.errors.display_label || columnForm.errors.column_key}
                                </p>
                            )}
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Tipe Data</Label>
                                <SearchableSelect
                                    value={columnForm.data.data_type}
                                    onValueChange={(v) => columnForm.setData('data_type', v as ColumnDataType)}
                                    options={DATA_TYPE_OPTIONS}
                                    placeholder="Pilih tipe data..."
                                    searchPlaceholder="Cari tipe data..."
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="col-order">Urutan Kolom</Label>
                                <Input
                                    id="col-order"
                                    type="number"
                                    value={columnForm.data.sort_order}
                                    onChange={(e) => columnForm.setData('sort_order', e.target.value)}
                                />
                            </div>
                        </div>

                        {columnForm.data.data_type === 'enum' && (
                            <div className="space-y-2">
                                <Label htmlFor="col-enum">Nilai Pilihan / Enum (pisahkan koma)</Label>
                                <Input
                                    id="col-enum"
                                    value={columnForm.data.enum_values}
                                    onChange={(e) => columnForm.setData('enum_values', e.target.value)}
                                    placeholder="aktif, nonaktif, sewa"
                                />
                            </div>
                        )}

                        {columnForm.data.data_type === 'number' && (
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="col-min">Nilai Minimum (Opsional)</Label>
                                    <Input
                                        id="col-min"
                                        type="number"
                                        step="any"
                                        value={columnForm.data.min_value}
                                        onChange={(e) => columnForm.setData('min_value', e.target.value)}
                                        placeholder="0"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="col-max">Nilai Maksimum (Opsional)</Label>
                                    <Input
                                        id="col-max"
                                        type="number"
                                        step="any"
                                        value={columnForm.data.max_value}
                                        onChange={(e) => columnForm.setData('max_value', e.target.value)}
                                        placeholder="1000"
                                    />
                                </div>
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <Label>Referensi Data Master (Opsional)</Label>
                            <SearchableSelect
                                value={columnForm.data.relation_target}
                                onValueChange={(v) => {
                                    columnForm.setData('relation_target', v);
                                    const opts = relationFieldOptions[v] ?? [];
                                    if (
                                        opts.length > 0 &&
                                        !opts.some((o) => o.value === columnForm.data.relation_field)
                                    ) {
                                        columnForm.setData('relation_field', opts[0].value);
                                    }
                                }}
                                pinnedOptions={[{ value: 'none', label: 'Tidak ada referensi' }]}
                                options={MASTER_REFERENCE_OPTIONS}
                                placeholder="Pilih data master referensi..."
                                searchPlaceholder="Cari data master..."
                            />
                            <p className="text-xs text-[var(--haluva-muted-text)]">
                                Pilih jika nilai kolom ini harus dicek terhadap Data Referensi (Tenant, Divisi, atau
                                Kavling). Nilai yang belum terdaftar akan ditandai saat pemeriksaan PIC Master untuk
                                dikonfirmasi ke divisi terkait.
                            </p>
                        </div>

                        {columnForm.data.relation_target !== 'none' && (
                            <div className="space-y-1.5">
                                <Label>Kolom Acuan Referensi</Label>
                                <Select
                                    value={columnForm.data.relation_field}
                                    onValueChange={(v) => columnForm.setData('relation_field', v)}
                                >
                                    <SelectTrigger>
                                        <SelectValue placeholder="Pilih kolom acuan referensi..." />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(relationFieldOptions[columnForm.data.relation_target] ?? []).map((opt) => (
                                            <SelectItem key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                {columnForm.errors.relation_field && (
                                    <p className="text-xs text-destructive">{columnForm.errors.relation_field}</p>
                                )}
                            </div>
                        )}

                        <div className="space-y-2.5 rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] p-3">
                            <div className="flex items-start gap-2.5">
                                <Checkbox
                                    id="col-required"
                                    className="mt-0.5"
                                    checked={columnForm.data.is_required}
                                    onCheckedChange={(checked) => columnForm.setData('is_required', checked === true)}
                                />
                                <div className="space-y-0.5">
                                    <Label htmlFor="col-required" className="cursor-pointer font-medium">
                                        Wajib diisi
                                    </Label>
                                    <p className="text-xs text-[var(--haluva-muted-text)]">
                                        Baris yang kosong pada kolom ini akan ditandai perlu diperbaiki.
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-start gap-2.5">
                                <Checkbox
                                    id="col-unique"
                                    className="mt-0.5"
                                    checked={columnForm.data.is_unique_key}
                                    onCheckedChange={(checked) => columnForm.setData('is_unique_key', checked === true)}
                                />
                                <div className="space-y-0.5">
                                    <Label htmlFor="col-unique" className="cursor-pointer font-medium">
                                        Kunci unik
                                    </Label>
                                    <p className="text-xs text-[var(--haluva-muted-text)]">
                                        Penanda identitas utama agar sistem bisa mendeteksi data ganda atau konflik saat
                                        rekonsiliasi.
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-start gap-2.5">
                                <Checkbox
                                    id="col-sensitive"
                                    className="mt-0.5"
                                    checked={columnForm.data.is_sensitive}
                                    onCheckedChange={(checked) => columnForm.setData('is_sensitive', checked === true)}
                                />
                                <div className="space-y-0.5">
                                    <Label htmlFor="col-sensitive" className="cursor-pointer font-medium">
                                        Data sensitif
                                    </Label>
                                    <p className="text-xs text-[var(--haluva-muted-text)]">
                                        Nilai kolom akan otomatis disensor bagi pengguna tanpa izin akses data sensitif.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setColumnDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Simpan Kolom</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deletingColumn)} onOpenChange={(open) => !open && setDeletingColumn(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Kolom Template</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus kolom{' '}
                            <span className="font-semibold">{deletingColumn?.display_label}</span> (
                            <span className="font-mono">{deletingColumn?.column_key}</span>) dari versi ini?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeletingColumn(null)}>
                            Batal
                        </Button>
                        <Button type="button" variant="destructive" onClick={confirmDeleteColumn}>
                            Hapus Kolom
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog
                open={activateVersionOpen}
                onOpenChange={(open) => {
                    setActivateVersionOpen(open);
                    if (!open) setActivateConfirmed(false);
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Konfirmasi Aktivasi Versi Templat</DialogTitle>
                        <DialogDescription>
                            Anda akan mengaktifkan{' '}
                            <span className="font-semibold text-foreground">{template.name}</span> (v
                            {template.version}). Versi templat yang sedang aktif saat ini akan otomatis diarsipkan,
                            sedangkan data pengajuan dan data bersama terdahulu tetap tersimpan dan dapat diakses.
                        </DialogDescription>
                    </DialogHeader>
                    {columns.length === 0 ? (
                        <Alert variant="destructive">
                            <AlertDescription>
                                <strong>Tidak dapat diaktifkan:</strong> Templat ini belum memiliki kolom. Tambahkan
                                minimal satu kolom terlebih dahulu sebelum mengaktifkan templat ini.
                            </AlertDescription>
                        </Alert>
                    ) : (
                        <HaluvaCheckbox
                            variant="card"
                            checked={activateConfirmed}
                            onChange={(e) => setActivateConfirmed(e.target.checked)}
                            label="Konfirmasi pergantian versi aktif"
                            description="Saya memahami bahwa versi templat aktif sebelumnya akan diarsipkan dan versi ini digunakan sebagai standar aktif untuk pengajuan berikutnya."
                        />
                    )}
                    <DialogFooter>
                        <HaluvaButton
                            variant="secondary"
                            onClick={() => {
                                setActivateVersionOpen(false);
                                setActivateConfirmed(false);
                            }}
                        >
                            Batal
                        </HaluvaButton>
                        <HaluvaButton
                            variant="primary"
                            disabled={columns.length === 0 || !activateConfirmed}
                            onClick={confirmActivateVersion}
                        >
                            Ya, Aktifkan Versi Ini
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Katalog Kolom Dialog */}
            <Dialog open={catalogDialogOpen} onOpenChange={setCatalogDialogOpen}>
                <DialogContent className="sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>Katalog Kolom Standar</DialogTitle>
                        <DialogDescription>
                            Gunakan kembali definisi kolom yang sudah tersedia di templat lain agar standar penamaan dan
                            validasi tetap konsisten.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--haluva-muted-text)]" />
                            <Input
                                value={catalogSearch}
                                onChange={(e) => setCatalogSearch(e.target.value)}
                                placeholder="Cari nama kolom atau kode kolom..."
                                className="pl-8"
                            />
                        </div>
                        <div className="max-h-72 divide-y divide-[var(--haluva-border)] overflow-y-auto rounded-lg border border-[var(--haluva-border)]">
                            {filteredCatalog.length === 0 ? (
                                <div className="px-4 py-6 text-center text-sm text-[var(--haluva-muted-text)]">
                                    Kolom tidak ditemukan di katalog.
                                </div>
                            ) : (
                                filteredCatalog.map((col) => {
                                    const alreadyAdded = existingColumnKeys.has(col.column_key);
                                    return (
                                        <div
                                            key={col.column_key}
                                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-sm font-medium text-[var(--haluva-text-color)]">
                                                        {col.display_label}
                                                    </span>
                                                    <span className="font-mono text-xs text-[var(--haluva-muted-text)]">
                                                        {col.column_key}
                                                    </span>
                                                    <HaluvaBadge variant="neutral">{col.data_type}</HaluvaBadge>
                                                </div>
                                                {col.validation_rules?.description && (
                                                    <p className="mt-0.5 line-clamp-1 text-xs text-[var(--haluva-muted-text)]">
                                                        {col.validation_rules.description}
                                                    </p>
                                                )}
                                            </div>
                                            {alreadyAdded ? (
                                                <HaluvaBadge variant="success">Sudah ada</HaluvaBadge>
                                            ) : (
                                                <HaluvaButton
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={() => applyFromCatalog(col)}
                                                >
                                                    Gunakan
                                                </HaluvaButton>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setCatalogDialogOpen(false)}>
                            Tutup
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
