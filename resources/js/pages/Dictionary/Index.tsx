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
    DataGridTabs,
    DataGridToolbar,
    DataGridToolbarSeparator,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridRowActionItem,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router, useForm } from '@inertiajs/react';
import { AlertTriangle, Check, Eye, FolderPlus, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
import {
    type DataDictionaryTemplate,
    type DictionaryCategory,
    type Instansi,
    type SuggestionDictionary,
    type SuggestionStatus,
} from '@/types';

interface DictionaryIndexProps {
    templates: DataDictionaryTemplate[];
    suggestions: SuggestionDictionary[];
    instansis: Instansi[];
    categories?: DictionaryCategory[];
    activeColumnKeys?: string[];
    filters?: {
        column_key?: string;
        status?: string;
        scope?: string;
    };
}

const SCOPE_OPTIONS: SearchableSelectOption[] = [
    { value: 'column', label: 'Nama Kolom' },
    { value: 'value', label: 'Nilai Data' },
];

function getSuggestionScope(item: SuggestionDictionary): 'column' | 'value' {
    return (item as { scope?: string }).scope === 'value' ? 'value' : 'column';
}

const STATUS_OPTIONS: {
    value: 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled';
    label: string;
    variant: 'success' | 'info' | 'warning' | 'neutral';
}[] = [
    { value: 'approved', label: 'Disetujui', variant: 'success' },
    { value: 'ai_suggested', label: 'Disarankan AI', variant: 'info' },
    { value: 'ambiguous', label: 'Belum Ditentukan / Ambigu', variant: 'warning' },
    { value: 'disabled', label: 'Dinonaktifkan', variant: 'neutral' },
];

const STATUS_SELECT_OPTIONS: SearchableSelectOption[] = STATUS_OPTIONS.map((opt) => ({
    value: opt.value,
    label: opt.label,
}));

const PENDING_STATUS_META = { value: 'pending', label: 'Menunggu Persetujuan', variant: 'warning' as const };

function getStatusMeta(status: string) {
    if (status === 'pending') return PENDING_STATUS_META;
    return (
        STATUS_OPTIONS.find((s) => s.value === status) ?? {
            value: status,
            label: status,
            variant: 'neutral' as const,
        }
    );
}

function getEffectiveRawTerms(item: SuggestionDictionary): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const candidates =
        getSuggestionScope(item) === 'value'
            ? [...(item.raw_terms ?? [])]
            : [...(item.raw_terms ?? []), item.source_term];
    for (const t of candidates) {
        const trimmed = (t ?? '').trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(trimmed);
    }
    return out;
}

function parseRawTermsInput(input: string, existing: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (val: string) => {
        const trimmed = val.trim();
        if (!trimmed) return;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        out.push(trimmed);
    };
    for (const t of existing) add(t);
    for (const part of input.split(/[,\n]+/)) add(part);
    return out;
}

function formatColumnLabel(key: string): string {
    return key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function Index({ templates, suggestions, categories, activeColumnKeys, filters }: DictionaryIndexProps) {
    const activeKeySet = useMemo(() => {
        const set = new Set<string>(activeColumnKeys ?? []);
        for (const tpl of templates) {
            if (tpl.is_active) {
                for (const col of tpl.columns ?? []) {
                    set.add(col.column_key);
                }
            }
        }
        return set;
    }, [activeColumnKeys, templates]);

    const mergedCategories = useMemo<DictionaryCategory[]>(() => {
        const byKey = new Map<string, DictionaryCategory>();
        for (const cat of categories ?? []) {
            byKey.set(cat.column_key, {
                ...cat,
                in_active_template: cat.in_active_template ?? activeKeySet.has(cat.column_key),
            });
        }
        for (const tpl of templates) {
            for (const col of tpl.columns ?? []) {
                if (!byKey.has(col.column_key)) {
                    byKey.set(col.column_key, {
                        column_key: col.column_key,
                        display_label: col.display_label,
                        in_active_template: activeKeySet.has(col.column_key),
                    });
                }
            }
        }
        for (const sug of suggestions) {
            if (sug.target_column_key && !byKey.has(sug.target_column_key)) {
                byKey.set(sug.target_column_key, {
                    column_key: sug.target_column_key,
                    display_label: formatColumnLabel(sug.target_column_key),
                    in_active_template: activeKeySet.has(sug.target_column_key),
                });
            }
        }
        return Array.from(byKey.values()).sort((a, b) => {
            if (Boolean(a.in_active_template) !== Boolean(b.in_active_template)) {
                return a.in_active_template ? -1 : 1;
            }
            return a.column_key.localeCompare(b.column_key);
        });
    }, [categories, templates, suggestions, activeKeySet]);

    const [columnFilter, setColumnFilter] = useState<string>(filters?.column_key || 'all');
    const [statusFilter, setStatusFilter] = useState<string>(filters?.status || 'all');
    const [scopeFilter, setScopeFilter] = useState<string>(filters?.scope || 'all');
    const [searchQuery, setSearchQuery] = useState('');

    const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
    const [suggestionDialogOpen, setSuggestionDialogOpen] = useState(false);
    const [editingSuggestion, setEditingSuggestion] = useState<SuggestionDictionary | null>(null);
    const [rawTermInput, setRawTermInput] = useState('');

    const categoryForm = useForm({
        column_key: '',
        display_label: '',
    });

    const suggestionForm = useForm({
        raw_terms: [] as string[],
        canonical_target: '',
        target_column_key: mergedCategories[0]?.column_key ?? '',
        scope: 'column' as 'column' | 'value',
        status: 'approved' as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled',
    });

    const categoryOptions = useMemo<SearchableSelectOption[]>(
        () =>
            mergedCategories.map((cat) => ({
                value: cat.column_key,
                label: `${cat.display_label} (${cat.column_key})${cat.in_active_template ? ' • Aktif' : ''}`,
            })),
        [mergedCategories],
    );

    const filteredSuggestions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return suggestions.filter((s) => {
            if (columnFilter !== 'all' && s.target_column_key !== columnFilter) return false;
            if (statusFilter !== 'all' && s.status !== statusFilter) return false;
            if (scopeFilter !== 'all' && getSuggestionScope(s) !== scopeFilter) return false;
            if (q) {
                const terms = getEffectiveRawTerms(s).join(' ').toLowerCase();
                const hay = `${s.target_column_key} ${s.source_term} ${terms}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [suggestions, columnFilter, statusFilter, scopeFilter, searchQuery]);

    const groupedCategories = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return mergedCategories.filter((c) => {
            if (columnFilter !== 'all' && c.column_key !== columnFilter) return false;
            if (q) {
                const matchesCat = c.column_key.toLowerCase().includes(q) || c.display_label.toLowerCase().includes(q);
                const hasMatchingSug = filteredSuggestions.some((s) => s.target_column_key === c.column_key);
                return matchesCat || hasMatchingSug;
            }
            return true;
        });
    }, [mergedCategories, columnFilter, searchQuery, filteredSuggestions]);

    const [activeTab, setActiveTab] = useState<'suggestions' | 'business'>('suggestions');
    const [sugSort, setSugSort] = useState<DataGridSortState | null>({ key: 'target', direction: 'asc' });
    const [bizSort, setBizSort] = useState<DataGridSortState | null>({ key: 'column_key', direction: 'asc' });
    const [sugPage, setSugPage] = useState(1);
    const [bizPage, setBizPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const sugColumns: DataGridColumnOption[] = [
        { id: 'terms', label: 'Istilah dari berkas', hideable: false },
        { id: 'target', label: 'Kolom standar', hideable: false },
        { id: 'scope', label: 'Cakupan aturan', hideable: true },
        { id: 'status', label: 'Status', hideable: true },
    ];
    const bizColumns: DataGridColumnOption[] = [
        { id: 'column_key', label: 'Kode kolom', hideable: false },
        { id: 'display_label', label: 'Nama kolom', hideable: false },
        { id: 'usage', label: 'Status pemakaian', hideable: true },
        { id: 'rule_count', label: 'Jumlah aturan saran', hideable: true },
    ];

    const [visibleSugCols, setVisibleSugCols] = useDataGridColumnVisibility(
        'sier:dict-sug:cols',
        sugColumns.map((c) => c.id),
    );
    const [visibleBizCols, setVisibleBizCols] = useDataGridColumnVisibility(
        'sier:dict-biz:cols',
        bizColumns.map((c) => c.id),
    );
    const sugVisSet = useMemo(() => new Set(visibleSugCols), [visibleSugCols]);
    const bizVisSet = useMemo(() => new Set(visibleBizCols), [visibleBizCols]);

    const categoryLabelByKey = useMemo(() => {
        const m = new Map<string, string>();
        for (const c of mergedCategories) m.set(c.column_key, c.display_label);
        return m;
    }, [mergedCategories]);

    const sugFilterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'column_key',
                label: 'Kolom standar',
                searchable: true,
                searchPlaceholder: 'Cari kolom standar...',
                options: mergedCategories.map((c) => ({
                    value: c.column_key,
                    label: `${c.display_label} (${c.column_key})`,
                })),
            },
            {
                key: 'status',
                label: 'Status',
                options: [PENDING_STATUS_META, ...STATUS_OPTIONS].map((s) => ({ value: s.value, label: s.label })),
            },
            {
                key: 'scope',
                label: 'Cakupan aturan',
                options: SCOPE_OPTIONS.map((s) => ({ value: s.value, label: s.label })),
            },
        ],
        [mergedCategories],
    );

    const activeSugChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        if (columnFilter !== 'all') {
            chips.push({
                key: `col:${columnFilter}`,
                groupKey: 'column_key',
                groupLabel: 'Kolom',
                label: categoryLabelByKey.get(columnFilter) ?? columnFilter,
            });
        }
        if (activeTab === 'suggestions' && statusFilter !== 'all') {
            chips.push({
                key: `status:${statusFilter}`,
                groupKey: 'status',
                groupLabel: 'Status',
                label: getStatusMeta(statusFilter).label,
            });
        }
        if (activeTab === 'suggestions' && scopeFilter !== 'all') {
            chips.push({
                key: `scope:${scopeFilter}`,
                groupKey: 'scope',
                groupLabel: 'Cakupan',
                label: scopeFilter === 'value' ? 'Nilai Data' : 'Nama Kolom',
            });
        }
        return chips;
    }, [activeTab, columnFilter, statusFilter, scopeFilter, categoryLabelByKey]);

    const sortedSuggestions = useMemo(() => {
        if (!sugSort) return filteredSuggestions;
        const mul = sugSort.direction === 'asc' ? 1 : -1;
        return [...filteredSuggestions].sort((a, b) => {
            if (sugSort.key === 'terms') {
                return (
                    (getEffectiveRawTerms(a)[0] ?? a.source_term).localeCompare(
                        getEffectiveRawTerms(b)[0] ?? b.source_term,
                        'id',
                    ) * mul
                );
            }
            if (sugSort.key === 'scope') return getSuggestionScope(a).localeCompare(getSuggestionScope(b)) * mul;
            if (sugSort.key === 'status') return a.status.localeCompare(b.status) * mul;
            return a.target_column_key.localeCompare(b.target_column_key, 'id') * mul;
        });
    }, [filteredSuggestions, sugSort]);

    const sortedCategories = useMemo(() => {
        if (!bizSort) return groupedCategories;
        const mul = bizSort.direction === 'asc' ? 1 : -1;
        return [...groupedCategories].sort((a, b) => {
            if (bizSort.key === 'display_label') return a.display_label.localeCompare(b.display_label, 'id') * mul;
            if (bizSort.key === 'rule_count') {
                const ca = suggestions.filter((s) => s.target_column_key === a.column_key).length;
                const cb = suggestions.filter((s) => s.target_column_key === b.column_key).length;
                return (ca - cb) * mul;
            }
            return a.column_key.localeCompare(b.column_key, 'id') * mul;
        });
    }, [groupedCategories, bizSort, suggestions]);

    const sugTotalPages = Math.max(1, Math.ceil(sortedSuggestions.length / pageSize));
    const safeSugPage = Math.min(sugPage, sugTotalPages);
    const paginatedSuggestions = useMemo(
        () => sortedSuggestions.slice((safeSugPage - 1) * pageSize, safeSugPage * pageSize),
        [sortedSuggestions, safeSugPage, pageSize],
    );

    const bizTotalPages = Math.max(1, Math.ceil(sortedCategories.length / pageSize));
    const safeBizPage = Math.min(bizPage, bizTotalPages);
    const paginatedCategories = useMemo(
        () => sortedCategories.slice((safeBizPage - 1) * pageSize, safeBizPage * pageSize),
        [sortedCategories, safeBizPage, pageSize],
    );

    const conflictAnalysis = useMemo(() => {
        const termTargets = new Map<string, Set<string>>();
        for (const s of suggestions) {
            if (s.status === 'disabled') continue;
            const scope = getSuggestionScope(s);
            const target =
                scope === 'value' ? `${s.target_column_key}:${s.source_term.toLowerCase()}` : s.target_column_key;
            for (const rawTerm of getEffectiveRawTerms(s)) {
                const norm = rawTerm.trim().toLowerCase();
                if (!norm) continue;
                const mapKey = `${scope}::${norm}`;
                if (!termTargets.has(mapKey)) {
                    termTargets.set(mapKey, new Set());
                }
                termTargets.get(mapKey)!.add(target);
            }
        }

        const conflictingTerms = new Set<string>();
        const suggestionConflicts = new Map<number, string[]>();
        for (const s of suggestions) {
            if (s.status === 'disabled') continue;
            const scope = getSuggestionScope(s);
            const hits: string[] = [];
            for (const rawTerm of getEffectiveRawTerms(s)) {
                const norm = rawTerm.trim().toLowerCase();
                const mapKey = `${scope}::${norm}`;
                const targets = termTargets.get(mapKey);
                if (targets && targets.size > 1) {
                    conflictingTerms.add(norm);
                    hits.push(rawTerm);
                }
            }
            if (hits.length > 0) {
                suggestionConflicts.set(s.id, hits);
            }
        }
        return {
            totalConflictingRules: suggestionConflicts.size,
            conflictingTerms: Array.from(conflictingTerms),
            suggestionConflicts,
        };
    }, [suggestions]);

    const applyFilters = (nextColumn: string, nextStatus: string, nextScope: string = scopeFilter) => {
        setColumnFilter(nextColumn);
        setStatusFilter(nextStatus);
        setScopeFilter(nextScope);
        router.get(
            '/dictionary',
            {
                column_key: nextColumn !== 'all' ? nextColumn : undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
                scope: nextScope !== 'all' ? nextScope : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const submitCategory = (e: FormEvent) => {
        e.preventDefault();
        router.post(
            '/dictionary/categories',
            {
                column_key: categoryForm.data.column_key.trim(),
                display_label: categoryForm.data.display_label.trim(),
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setCategoryDialogOpen(false);
                    categoryForm.reset();
                },
                onError: (errs) => categoryForm.setError(errs as Record<string, string>),
            },
        );
    };

    const deleteCategory = (cat: DictionaryCategory) => {
        if (!cat.id || cat.in_active_template || activeKeySet.has(cat.column_key)) return;
        router.delete(`/dictionary/categories/${cat.id}`, { preserveScroll: true });
    };

    const openCreateSuggestion = (defaultColumnKey?: string) => {
        setEditingSuggestion(null);
        setRawTermInput('');
        suggestionForm.setData({
            raw_terms: [],
            canonical_target: '',
            target_column_key:
                defaultColumnKey ?? (columnFilter !== 'all' ? columnFilter : (mergedCategories[0]?.column_key ?? '')),
            scope: scopeFilter === 'value' ? 'value' : 'column',
            status: 'approved',
        });
        suggestionForm.clearErrors();
        setSuggestionDialogOpen(true);
    };

    const openEditSuggestion = (item: SuggestionDictionary) => {
        setEditingSuggestion(item);
        setRawTermInput('');
        const normalizedStatus: SuggestionStatus = item.status === 'pending' ? 'ambiguous' : item.status;
        const itemScope = getSuggestionScope(item);
        suggestionForm.setData({
            raw_terms: getEffectiveRawTerms(item),
            canonical_target: itemScope === 'value' ? item.source_term : '',
            target_column_key: item.target_column_key,
            scope: itemScope,
            status: normalizedStatus as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled',
        });
        suggestionForm.clearErrors();
        setSuggestionDialogOpen(true);
    };

    const addRawTermChips = (inputOverride?: string) => {
        const value = inputOverride ?? rawTermInput;
        if (!value.trim()) return;
        const next = parseRawTermsInput(value, suggestionForm.data.raw_terms);
        suggestionForm.setData('raw_terms', next);
        setRawTermInput('');
    };

    const removeRawTermChip = (term: string) => {
        suggestionForm.setData(
            'raw_terms',
            suggestionForm.data.raw_terms.filter((t) => t !== term),
        );
    };

    const submitSuggestion = (e: FormEvent) => {
        e.preventDefault();
        const terms = parseRawTermsInput(rawTermInput, suggestionForm.data.raw_terms);
        const canonical = suggestionForm.data.canonical_target.trim();

        const payload = {
            entity_type: editingSuggestion?.entity_type ?? 'tenant',
            source_term: suggestionForm.data.scope === 'value' && canonical ? canonical : (terms[0] ?? ''),
            raw_terms: terms,
            target_column_key: suggestionForm.data.target_column_key,
            scope: suggestionForm.data.scope,
            instansi_id: null,
            status: suggestionForm.data.status,
        };

        if (editingSuggestion) {
            router.put(`/dictionary/suggestions/${editingSuggestion.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => {
                    setSuggestionDialogOpen(false);
                    setEditingSuggestion(null);
                    setRawTermInput('');
                },
                onError: (errs) => suggestionForm.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post('/dictionary/suggestions', payload, {
            preserveScroll: true,
            onSuccess: () => {
                setSuggestionDialogOpen(false);
                setRawTermInput('');
                suggestionForm.reset();
            },
            onError: (errs) => suggestionForm.setError(errs as Record<string, string>),
        });
    };

    const updateSuggestionStatus = (item: SuggestionDictionary, status: string) => {
        router.post(`/dictionary/suggestions/${item.id}/approve`, { status }, { preserveScroll: true });
    };

    return (
        <AppLayout title="Kamus Data &amp; Saran">
            <Head title="Kamus Data & Saran" />

            <HaluvaPageHeader
                title="Kamus Data Bisnis &amp; Kamus Saran"
                description={
                    activeTab === 'suggestions'
                        ? 'Atur istilah yang memiliki arti sama agar sistem dapat mencocokkan nama kolom dari berbagai divisi secara otomatis.'
                        : 'Daftar kolom standar bisnis dari templat dokumen aktif yang menjadi acuan pemetaan data divisi.'
                }
            />

            <div className="rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] px-3.5 py-2.5 text-xs text-[var(--haluva-muted-text)]">
                {activeTab === 'suggestions' ? (
                    <p>
                        <span className="font-semibold text-[var(--haluva-text-color)]">Contoh penggunaan:</span>{' '}
                        <span className="font-mono">Nama PT</span>, <span className="font-mono">Nama Perusahaan</span>,
                        dan <span className="font-mono">Nama Penyewa</span> dapat dikenali sebagai{' '}
                        <span className="font-semibold text-[var(--haluva-text-color)]">Nama Tenant</span> (cakupan{' '}
                        <em>Nama Kolom</em>), atau <span className="font-mono">Kab. Malang</span> dikenali sebagai{' '}
                        <span className="font-mono">Kabupaten Malang</span> (cakupan <em>Nilai Data</em>).
                    </p>
                ) : (
                    <p>
                        <span className="font-semibold text-[var(--haluva-text-color)]">
                            Fungsi Kamus Data Bisnis:
                        </span>{' '}
                        Menyediakan daftar kode dan nama kolom standar yang digunakan sebagai target pemetaan saat
                        divisi mengunggah laporan.
                    </p>
                )}
            </div>

            {conflictAnalysis.totalConflictingRules > 0 && (
                <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertDescription>
                        <p className="leading-relaxed">
                            <strong>Deteksi Konflik Aturan:</strong> Ditemukan {conflictAnalysis.totalConflictingRules}{' '}
                            aturan pencocokan dengan istilah dari berkas yang sama namun mengarah ke target berbeda (
                            <span className="font-mono">
                                {conflictAnalysis.conflictingTerms.slice(0, 5).join(', ')}
                            </span>
                            {conflictAnalysis.conflictingTerms.length > 5 ? ', ...' : ''}). Periksa baris bertanda{' '}
                            <strong>Konflik Aturan</strong> di bawah ini.
                        </p>
                    </AlertDescription>
                </Alert>
            )}

            {activeTab === 'business' ? (
                <HaluvaDataGrid
                    label="Daftar Kolom Standar Bisnis"
                    toolbar={
                        <DataGridToolbar
                            left={
                                <DataGridTabs
                                    ariaLabel="Pilih tampilan kamus"
                                    value={activeTab}
                                    onChange={(val) => setActiveTab(val as 'suggestions' | 'business')}
                                    tabs={[
                                        { value: 'suggestions', label: 'Kamus Saran', count: suggestions.length },
                                        { value: 'business', label: 'Kamus Data Bisnis', count: mergedCategories.length },
                                    ]}
                                />
                            }
                            right={
                                <>
                                    <DataGridColumnVisibility
                                        columns={bizColumns}
                                        visibleColumns={visibleBizCols}
                                        onChange={setVisibleBizCols}
                                        defaultVisibleColumns={bizColumns.map((c) => c.id)}
                                        labels={{
                                            tooltip: 'Atur kolom',
                                            title: 'Atur kolom',
                                            showAll: 'Tampilkan semua',
                                            reset: 'Kembali ke bawaan',
                                        }}
                                    />
                                    <DataGridSort
                                        options={[
                                            { key: 'column_key', label: 'Kode kolom', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                            { key: 'display_label', label: 'Nama kolom', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                            {
                                                key: 'rule_count',
                                                label: 'Jumlah aturan',
                                                ascLabel: 'Terkecil',
                                                descLabel: 'Terbesar',
                                            },
                                        ]}
                                        value={bizSort}
                                        onChange={(next) => {
                                            setBizSort(next);
                                            setBizPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Urutkan data',
                                            title: 'Urutkan berdasarkan',
                                            reset: 'Kembalikan bawaan',
                                        }}
                                    />
                                    <DataGridSearch
                                        value={searchQuery}
                                        onChange={(val) => {
                                            setSearchQuery(val);
                                            setBizPage(1);
                                        }}
                                        placeholder="Cari kode atau nama kolom..."
                                        tooltip="Cari data"
                                        clearLabel="Hapus pencarian"
                                    />
                                    <DataGridToolbarSeparator />
                                    <HaluvaButton
                                        size="md"
                                        variant="primary"
                                        onClick={() => {
                                            categoryForm.reset();
                                            categoryForm.clearErrors();
                                            setCategoryDialogOpen(true);
                                        }}
                                    >
                                        <FolderPlus className="size-3.5" />
                                        Tambah Kategori
                                    </HaluvaButton>
                                </>
                            }
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={safeBizPage}
                            pageSize={pageSize}
                            totalItems={sortedCategories.length}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setBizPage}
                            onPageSizeChange={(n) => {
                                setPageSize(n);
                                setBizPage(1);
                                setSugPage(1);
                            }}
                            labels={{
                                summary: ({ from, to, total }) =>
                                    `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} kolom standar`,
                                rowsPerPage: 'Baris per halaman',
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman kamus bisnis',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            {bizVisSet.has('column_key') && (
                                <DataGridSortHeader sortKey="column_key" sort={bizSort} onSortChange={setBizSort}>
                                    Kode kolom
                                </DataGridSortHeader>
                            )}
                            {bizVisSet.has('display_label') && (
                                <DataGridSortHeader sortKey="display_label" sort={bizSort} onSortChange={setBizSort}>
                                    Nama kolom
                                </DataGridSortHeader>
                            )}
                            {bizVisSet.has('usage') && <th scope="col">Status pemakaian</th>}
                            {bizVisSet.has('rule_count') && (
                                <DataGridSortHeader
                                    sortKey="rule_count"
                                    sort={bizSort}
                                    onSortChange={setBizSort}
                                    align="number"
                                >
                                    Jumlah aturan saran
                                </DataGridSortHeader>
                            )}
                            <th scope="col" className="haluva-data-grid__actions w-24">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedCategories.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={visibleBizCols.length + 1}
                                title={
                                    mergedCategories.length === 0
                                        ? 'Belum ada kolom standar'
                                        : 'Kolom tidak ditemukan'
                                }
                                description={
                                    mergedCategories.length === 0
                                        ? 'Tambahkan kategori kolom bisnis pertama.'
                                        : 'Coba gunakan kata kunci lain.'
                                }
                                action={
                                    searchQuery ? (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setSearchQuery('');
                                                applyFilters('all', 'all', 'all');
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    ) : undefined
                                }
                            />
                        ) : (
                            paginatedCategories.map((cat) => {
                                const inActive = Boolean(cat.in_active_template || activeKeySet.has(cat.column_key));
                                const canDeleteCategory = Boolean(cat.id) && !inActive;
                                const ruleCount = suggestions.filter(
                                    (s) => s.target_column_key === cat.column_key,
                                ).length;
                                const rowItems: DataGridRowActionItem[] = [
                                    {
                                        key: 'view-sug',
                                        label: 'Lihat saran',
                                        icon: <Eye className="size-3.5" />,
                                        onSelect: () => {
                                            setActiveTab('suggestions');
                                            applyFilters(cat.column_key, statusFilter, scopeFilter);
                                        },
                                    },
                                    {
                                        key: 'add-sug',
                                        label: 'Tambah saran',
                                        icon: <Plus className="size-3.5" />,
                                        onSelect: () => openCreateSuggestion(cat.column_key),
                                    },
                                ];
                                if (cat.id) {
                                    rowItems.push({
                                        key: 'delete-cat',
                                        label: 'Hapus kategori',
                                        icon: <Trash2 className="size-3.5" />,
                                        destructive: true,
                                        separatorBefore: true,
                                        disabled: !canDeleteCategory,
                                        disabledReason: inActive
                                            ? 'Dipakai templat aktif dan tidak dapat dihapus'
                                            : undefined,
                                        onSelect: () => deleteCategory(cat),
                                    });
                                }
                                return (
                                    <tr key={cat.column_key}>
                                        {bizVisSet.has('column_key') && (
                                            <td className="font-mono text-xs">{cat.column_key}</td>
                                        )}
                                        {bizVisSet.has('display_label') && (
                                            <td className="font-medium">{cat.display_label}</td>
                                        )}
                                        {bizVisSet.has('usage') && (
                                            <td>
                                                {inActive ? (
                                                    <HaluvaBadge variant="success" className="gap-1">
                                                        <Lock className="size-3" />
                                                        Dipakai Templat Aktif
                                                    </HaluvaBadge>
                                                ) : (
                                                    <HaluvaBadge variant="neutral">Kategori Tambahan</HaluvaBadge>
                                                )}
                                            </td>
                                        )}
                                        {bizVisSet.has('rule_count') && (
                                            <td className="haluva-data-grid__number">
                                                {formatNumber(ruleCount)} aturan
                                            </td>
                                        )}
                                        <td className="haluva-data-grid__actions">
                                            <DataGridRowActions
                                                label="Aksi"
                                                ariaLabel={`Aksi kategori ${cat.display_label}`}
                                                items={rowItems}
                                            />
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </HaluvaDataGrid>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Kamus Saran Pencocokan"
                    toolbar={
                        <DataGridToolbar
                            left={
                                <DataGridTabs
                                    ariaLabel="Pilih tampilan kamus"
                                    value={activeTab}
                                    onChange={(val) => setActiveTab(val as 'suggestions' | 'business')}
                                    tabs={[
                                        { value: 'suggestions', label: 'Kamus Saran', count: suggestions.length },
                                        { value: 'business', label: 'Kamus Data Bisnis', count: mergedCategories.length },
                                    ]}
                                />
                            }
                            right={
                                <>
                                    <DataGridFilter
                                        groups={sugFilterGroups}
                                        value={{
                                            column_key: columnFilter === 'all' ? '' : columnFilter,
                                            status: statusFilter === 'all' ? '' : statusFilter,
                                            scope: scopeFilter === 'all' ? '' : scopeFilter,
                                        }}
                                        onChange={(next) => {
                                            const c = typeof next.column_key === 'string' && next.column_key ? next.column_key : 'all';
                                            const st = typeof next.status === 'string' && next.status ? next.status : 'all';
                                            const sc = typeof next.scope === 'string' && next.scope ? next.scope : 'all';
                                            setSugPage(1);
                                            applyFilters(c, st, sc);
                                        }}
                                        onReset={() => {
                                            setSugPage(1);
                                            applyFilters('all', 'all', 'all');
                                        }}
                                        labels={{
                                            tooltip: 'Filter data',
                                            title: 'Filter kamus saran',
                                            all: 'Semua',
                                            reset: 'Atur ulang',
                                            searchPlaceholder: 'Cari opsi...',
                                            emptySearch: 'Opsi tidak ditemukan',
                                        }}
                                    />
                                    <DataGridColumnVisibility
                                        columns={sugColumns}
                                        visibleColumns={visibleSugCols}
                                        onChange={setVisibleSugCols}
                                        defaultVisibleColumns={sugColumns.map((c) => c.id)}
                                        labels={{
                                            tooltip: 'Atur kolom',
                                            title: 'Atur kolom',
                                            showAll: 'Tampilkan semua',
                                            reset: 'Kembali ke bawaan',
                                        }}
                                    />
                                    <DataGridSort
                                        options={[
                                            { key: 'target', label: 'Kolom standar', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                            { key: 'terms', label: 'Istilah berkas', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                            { key: 'scope', label: 'Cakupan aturan', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                            { key: 'status', label: 'Status', ascLabel: 'A–Z', descLabel: 'Z–A' },
                                        ] as DataGridSortOption[]}
                                        value={sugSort}
                                        onChange={(next) => {
                                            setSugSort(next);
                                            setSugPage(1);
                                        }}
                                        labels={{
                                            tooltip: 'Urutkan data',
                                            title: 'Urutkan berdasarkan',
                                            reset: 'Kembalikan bawaan',
                                        }}
                                    />
                                    <DataGridSearch
                                        value={searchQuery}
                                        onChange={(val) => {
                                            setSearchQuery(val);
                                            setSugPage(1);
                                        }}
                                        placeholder="Cari kolom atau istilah..."
                                        tooltip="Cari data"
                                        clearLabel="Hapus pencarian"
                                    />
                                    <DataGridToolbarSeparator />
                                    <HaluvaButton
                                        size="md"
                                        variant="secondary"
                                        onClick={() => {
                                            categoryForm.reset();
                                            categoryForm.clearErrors();
                                            setCategoryDialogOpen(true);
                                        }}
                                    >
                                        <FolderPlus className="size-3.5" />
                                        Kategori
                                    </HaluvaButton>
                                    <HaluvaButton size="md" variant="primary" onClick={() => openCreateSuggestion()}>
                                        <Plus className="size-3.5" />
                                        Tambah Saran
                                    </HaluvaButton>
                                </>
                            }
                        />
                    }
                    activeFilters={
                        <DataGridActiveFilters
                            chips={activeSugChips}
                            onRemove={(chip) => {
                                if (chip.groupKey === 'column_key') applyFilters('all', statusFilter, scopeFilter);
                                else if (chip.groupKey === 'status') applyFilters(columnFilter, 'all', scopeFilter);
                                else if (chip.groupKey === 'scope') applyFilters(columnFilter, statusFilter, 'all');
                                setSugPage(1);
                            }}
                            onReset={() => {
                                setSugPage(1);
                                applyFilters('all', 'all', 'all');
                            }}
                            resetLabel="Hapus filter"
                        />
                    }
                    footer={
                        <DataGridPagination
                            page={safeSugPage}
                            pageSize={pageSize}
                            totalItems={sortedSuggestions.length}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setSugPage}
                            onPageSizeChange={(n) => {
                                setPageSize(n);
                                setSugPage(1);
                                setBizPage(1);
                            }}
                            labels={{
                                summary: ({ from, to, total }) =>
                                    `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} aturan saran`,
                                rowsPerPage: 'Baris per halaman',
                                previous: 'Halaman sebelumnya',
                                next: 'Halaman berikutnya',
                                navigation: 'Navigasi halaman kamus saran',
                            }}
                        />
                    }
                >
                    <thead>
                        <tr>
                            {sugVisSet.has('terms') && (
                                <DataGridSortHeader sortKey="terms" sort={sugSort} onSortChange={setSugSort}>
                                    Istilah dari berkas
                                </DataGridSortHeader>
                            )}
                            {sugVisSet.has('target') && (
                                <DataGridSortHeader sortKey="target" sort={sugSort} onSortChange={setSugSort}>
                                    Kolom standar
                                </DataGridSortHeader>
                            )}
                            {sugVisSet.has('scope') && (
                                <DataGridSortHeader sortKey="scope" sort={sugSort} onSortChange={setSugSort}>
                                    Cakupan aturan
                                </DataGridSortHeader>
                            )}
                            {sugVisSet.has('status') && (
                                <DataGridSortHeader sortKey="status" sort={sugSort} onSortChange={setSugSort}>
                                    Status
                                </DataGridSortHeader>
                            )}
                            <th scope="col" className="haluva-data-grid__actions w-24">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedSuggestions.length === 0 ? (
                            <DataGridEmptyRow
                                colSpan={visibleSugCols.length + 1}
                                title={
                                    suggestions.length === 0 ? 'Belum ada aturan saran' : 'Aturan saran tidak ditemukan'
                                }
                                description={
                                    suggestions.length === 0
                                        ? 'Tambahkan aturan saran pertama untuk pencocokan kolom atau nilai otomatis.'
                                        : 'Coba gunakan kata kunci lain atau ubah filter.'
                                }
                                action={
                                    suggestions.length === 0 ? (
                                        <HaluvaButton size="md" variant="primary" onClick={() => openCreateSuggestion()}>
                                            <Plus className="size-3.5" />
                                            Tambah Saran
                                        </HaluvaButton>
                                    ) : (
                                        <HaluvaButton
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setSearchQuery('');
                                                setSugPage(1);
                                                applyFilters('all', 'all', 'all');
                                            }}
                                        >
                                            Hapus filter
                                        </HaluvaButton>
                                    )
                                }
                            />
                        ) : (
                            paginatedSuggestions.map((item) => {
                                const terms = getEffectiveRawTerms(item);
                                const statusMeta = getStatusMeta(item.status);
                                const itemScope = getSuggestionScope(item);
                                const conflictingHits = conflictAnalysis.suggestionConflicts.get(item.id) ?? [];
                                const targetLabel =
                                    categoryLabelByKey.get(item.target_column_key) ??
                                    formatColumnLabel(item.target_column_key);

                                const rowItems: DataGridRowActionItem[] = [];
                                if (item.status !== 'approved') {
                                    rowItems.push({
                                        key: 'approve',
                                        label: 'Setujui aturan',
                                        icon: <Check className="size-3.5 text-emerald-700" />,
                                        onSelect: () => updateSuggestionStatus(item, 'approved'),
                                    });
                                }
                                rowItems.push(
                                    {
                                        key: 'edit',
                                        label: 'Edit aturan',
                                        icon: <Pencil className="size-3.5" />,
                                        onSelect: () => openEditSuggestion(item),
                                    },
                                    {
                                        key: 'delete',
                                        label: 'Hapus aturan',
                                        icon: <Trash2 className="size-3.5" />,
                                        destructive: true,
                                        separatorBefore: true,
                                        onSelect: () =>
                                            router.delete(`/dictionary/suggestions/${item.id}`, {
                                                preserveScroll: true,
                                            }),
                                    },
                                );

                                return (
                                    <tr key={item.id}>
                                        {sugVisSet.has('terms') && (
                                            <td>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {terms.map((term) => (
                                                        <HaluvaBadge
                                                            key={term}
                                                            variant={
                                                                conflictingHits.includes(term) ? 'caution' : 'neutral'
                                                            }
                                                            appearance={
                                                                conflictingHits.includes(term) ? 'soft' : 'outline'
                                                            }
                                                            className="font-mono"
                                                        >
                                                            {term}
                                                        </HaluvaBadge>
                                                    ))}
                                                </div>
                                            </td>
                                        )}
                                        {sugVisSet.has('target') && (
                                            <td>
                                                <span className="haluva-data-grid__cell-primary">{targetLabel}</span>
                                                <span className="haluva-data-grid__cell-secondary font-mono">
                                                    {itemScope === 'value'
                                                        ? `${item.target_column_key} → ${item.source_term}`
                                                        : item.target_column_key}
                                                </span>
                                            </td>
                                        )}
                                        {sugVisSet.has('scope') && (
                                            <td className="whitespace-nowrap">
                                                <HaluvaBadge variant={itemScope === 'value' ? 'info' : 'neutral'}>
                                                    {itemScope === 'value' ? 'Nilai Data' : 'Nama Kolom'}
                                                </HaluvaBadge>
                                            </td>
                                        )}
                                        {sugVisSet.has('status') && (
                                            <td>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <HaluvaBadge variant={statusMeta.variant}>
                                                        {statusMeta.label}
                                                    </HaluvaBadge>
                                                    {conflictingHits.length > 0 && (
                                                        <HaluvaBadge variant="caution">Konflik Aturan</HaluvaBadge>
                                                    )}
                                                </div>
                                            </td>
                                        )}
                                        <td className="haluva-data-grid__actions">
                                            <DataGridRowActions
                                                label="Aksi"
                                                ariaLabel={`Aksi aturan ${terms[0] ?? item.source_term}`}
                                                items={rowItems}
                                            />
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </HaluvaDataGrid>
            )}

            <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Tambah Kategori Kolom Kamus</DialogTitle>
                        <DialogDescription>
                            Buat kategori kolom standar baru untuk mengelompokkan istilah kamus saran.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitCategory} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="cat-key">Kode Kolom Standar</Label>
                            <Input
                                id="cat-key"
                                value={categoryForm.data.column_key}
                                onChange={(e) => categoryForm.setData('column_key', e.target.value)}
                                placeholder="contoh: kode_tenant"
                                required
                            />
                            {categoryForm.errors.column_key && (
                                <p className="text-xs text-destructive">{categoryForm.errors.column_key}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="cat-label">Nama Kolom</Label>
                            <Input
                                id="cat-label"
                                value={categoryForm.data.display_label}
                                onChange={(e) => categoryForm.setData('display_label', e.target.value)}
                                placeholder="contoh: Kode Tenant"
                                required
                            />
                            {categoryForm.errors.display_label && (
                                <p className="text-xs text-destructive">{categoryForm.errors.display_label}</p>
                            )}
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setCategoryDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Simpan Kategori</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={suggestionDialogOpen} onOpenChange={setSuggestionDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editingSuggestion ? 'Edit Kamus Saran' : 'Tambah Kamus Saran'}</DialogTitle>
                        <DialogDescription>
                            Petakan satu atau beberapa istilah header sumber ke kategori kolom template standar
                            (pencocokan case-insensitive).
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitSuggestion} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Kolom Standar</Label>
                                <SearchableSelect
                                    value={suggestionForm.data.target_column_key}
                                    onValueChange={(v) => suggestionForm.setData('target_column_key', v)}
                                    options={categoryOptions}
                                    limit={100}
                                    placeholder="Pilih kolom standar..."
                                    searchPlaceholder="Cari kolom..."
                                    aria-invalid={Boolean(suggestionForm.errors.target_column_key)}
                                />
                                {suggestionForm.errors.target_column_key && (
                                    <p className="text-xs text-destructive">
                                        {suggestionForm.errors.target_column_key}
                                    </p>
                                )}
                            </div>
                            <div className="space-y-2">
                                <Label>Status</Label>
                                <SearchableSelect
                                    value={suggestionForm.data.status}
                                    onValueChange={(v) =>
                                        suggestionForm.setData(
                                            'status',
                                            v as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled',
                                        )
                                    }
                                    options={STATUS_SELECT_OPTIONS}
                                    placeholder="Pilih status..."
                                    searchPlaceholder="Cari status..."
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>Cakupan Aturan</Label>
                            <SearchableSelect
                                value={suggestionForm.data.scope}
                                onValueChange={(v) => suggestionForm.setData('scope', v as 'column' | 'value')}
                                options={SCOPE_OPTIONS}
                                placeholder="Pilih cakupan..."
                            />
                            <p className="text-xs text-muted-foreground">
                                {suggestionForm.data.scope === 'value'
                                    ? 'Contoh: istilah "Kab. Malang" atau "Malang Kab" diseragamkan menjadi "Kabupaten Malang".'
                                    : 'Contoh: header "Nama PT" atau "Nama Perusahaan" otomatis dikenali sebagai kolom standar.'}
                            </p>
                        </div>

                        {suggestionForm.data.scope === 'value' && (
                            <div className="space-y-2">
                                <Label htmlFor="sug-canonical-target">Istilah Target Standar</Label>
                                <Input
                                    id="sug-canonical-target"
                                    value={suggestionForm.data.canonical_target}
                                    onChange={(e) => suggestionForm.setData('canonical_target', e.target.value)}
                                    placeholder="Contoh: Kabupaten Malang"
                                    required
                                />
                                <p className="text-xs text-muted-foreground">
                                    Nilai baku yang diharapkan sebagai standar dari seluruh istilah sumber di bawah.
                                </p>
                            </div>
                        )}

                        <div className="space-y-2">
                            <Label htmlFor="sug-raw-terms">Istilah dari Berkas</Label>
                            <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-background px-2.5 py-2 focus-within:ring-2 focus-within:ring-ring">
                                {suggestionForm.data.raw_terms.map((term) => (
                                    <Badge key={term} variant="secondary" className="gap-1 font-mono text-xs">
                                        {term}
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="size-4 p-0 hover:bg-transparent"
                                            onClick={() => removeRawTermChip(term)}
                                            aria-label={`Hapus istilah ${term}`}
                                        >
                                            <X className="size-3" />
                                        </Button>
                                    </Badge>
                                ))}
                                <input
                                    id="sug-raw-terms"
                                    type="text"
                                    value={rawTermInput}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        if (val.includes(',')) {
                                            addRawTermChips(val);
                                        } else {
                                            setRawTermInput(val);
                                        }
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addRawTermChips();
                                        } else if (
                                            e.key === 'Backspace' &&
                                            rawTermInput === '' &&
                                            suggestionForm.data.raw_terms.length > 0
                                        ) {
                                            const last =
                                                suggestionForm.data.raw_terms[suggestionForm.data.raw_terms.length - 1];
                                            removeRawTermChip(last);
                                        }
                                    }}
                                    placeholder={
                                        suggestionForm.data.raw_terms.length === 0
                                            ? 'Ketik istilah lalu tekan Enter atau koma...'
                                            : 'Tambah istilah lagi...'
                                    }
                                    className="min-w-[160px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2.5 text-xs"
                                    onClick={() => addRawTermChips()}
                                >
                                    + Tambah
                                </Button>
                            </div>
                            {suggestionForm.errors.raw_terms && (
                                <p className="text-xs text-destructive">{suggestionForm.errors.raw_terms}</p>
                            )}
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setSuggestionDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">{editingSuggestion ? 'Simpan Perubahan' : 'Simpan'}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
