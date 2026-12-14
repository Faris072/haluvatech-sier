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
    Input as HaluvaInput,
    type DataGridActiveFilterChip,
    type DataGridColumnOption,
    type DataGridFilterGroup,
    type DataGridRowActionItem,
    type DataGridSortOption,
    type DataGridSortState,
    useDataGridColumnVisibility,
} from '@haluvatech/design-system/react';
import { Head, router, useForm } from '@inertiajs/react';
import {
    AlertTriangle,
    Ban,
    Check,
    Eye,
    GitMerge,
    HelpCircle,
    Info,
    Pencil,
    Plus,
    Power,
    Trash2,
    X,
    XCircle,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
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

const MATCH_TYPE_OPTIONS: SearchableSelectOption[] = [
    { value: 'column', label: 'Nama Kolom' },
    { value: 'value', label: 'Nilai Data' },
];

function getMatchType(item: SuggestionDictionary): 'column' | 'value' {
    return (item as { scope?: string }).scope === 'value' ? 'value' : 'column';
}

function isPendingStatus(status: string): boolean {
    return status === 'pending' || status === 'ai_suggested' || status === 'ambiguous';
}

function getStatusMeta(status: string): {
    label: string;
    variant: 'success' | 'warning' | 'danger' | 'neutral';
} {
    switch (status) {
        case 'approved':
            return { label: 'Disetujui', variant: 'success' };
        case 'rejected':
            return { label: 'Ditolak', variant: 'danger' };
        case 'disabled':
            return { label: 'Nonaktif', variant: 'neutral' };
        default:
            return { label: 'Menunggu Persetujuan', variant: 'warning' };
    }
}

function normalizeTermForComparison(term: string): string {
    return term
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function getEffectiveRawTerms(item: SuggestionDictionary): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const candidates =
        getMatchType(item) === 'value' ? [...(item.raw_terms ?? [])] : [...(item.raw_terms ?? []), item.source_term];
    for (const t of candidates) {
        const trimmed = (t ?? '').trim();
        if (!trimmed) continue;
        const key = normalizeTermForComparison(trimmed);
        if (!key || seen.has(key)) continue;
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
        const key = normalizeTermForComparison(trimmed);
        if (!key || seen.has(key)) return;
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

const DICT_COLUMNS: DataGridColumnOption[] = [
    { id: 'terms', label: 'Istilah sumber', hideable: false },
    { id: 'target', label: 'Istilah standar', hideable: false },
    { id: 'match_type', label: 'Jenis pencocokan', hideable: true },
    { id: 'scope', label: 'Cakupan', hideable: true },
    { id: 'status', label: 'Status', hideable: true },
    { id: 'updated_at', label: 'Terakhir diperbarui', hideable: true },
];
const DICT_DEFAULT_COLS = DICT_COLUMNS.map((c) => c.id);

const DICT_SORT_OPTIONS: DataGridSortOption[] = [
    { key: 'updated_at', label: 'Terakhir diperbarui', ascLabel: 'Terlama', descLabel: 'Terbaru' },
    { key: 'terms', label: 'Istilah sumber', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'target', label: 'Istilah standar', ascLabel: 'A–Z', descLabel: 'Z–A' },
    { key: 'status', label: 'Status', ascLabel: 'A–Z', descLabel: 'Z–A' },
];

type DictionaryTab = 'active' | 'pending' | 'history' | 'conflicts';

function readInitialTab(): DictionaryTab {
    if (typeof window === 'undefined') return 'active';
    const param = new URLSearchParams(window.location.search).get('tab');
    if (param === 'pending' || param === 'history' || param === 'conflicts') return param;
    return 'active';
}

export default function Index({
    templates,
    suggestions,
    instansis,
    categories,
    activeColumnKeys,
    filters,
}: DictionaryIndexProps) {
    const activeKeySet = useMemo(() => {
        const set = new Set<string>(activeColumnKeys ?? []);
        for (const tpl of templates) {
            if (tpl.is_active) {
                for (const col of tpl.columns ?? []) set.add(col.column_key);
            }
        }
        return set;
    }, [activeColumnKeys, templates]);

    const standardColumns = useMemo<DictionaryCategory[]>(() => {
        const byKey = new Map<string, DictionaryCategory>();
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
        for (const cat of categories ?? []) {
            if (!byKey.has(cat.column_key)) {
                byKey.set(cat.column_key, {
                    ...cat,
                    in_active_template: cat.in_active_template ?? activeKeySet.has(cat.column_key),
                });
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
            return a.display_label.localeCompare(b.display_label, 'id');
        });
    }, [templates, categories, suggestions, activeKeySet]);

    const columnLabelByKey = useMemo(() => {
        const map = new Map<string, string>();
        for (const col of standardColumns) map.set(col.column_key, col.display_label);
        return map;
    }, [standardColumns]);

    const columnSelectOptions = useMemo<SearchableSelectOption[]>(
        () =>
            standardColumns.map((col) => ({
                value: col.column_key,
                label: col.in_active_template ? `${col.display_label} (Aktif)` : col.display_label,
            })),
        [standardColumns],
    );

    const instansiOptions = useMemo<SearchableSelectOption[]>(
        () => instansis.map((ins) => ({ value: String(ins.id), label: `${ins.code} — ${ins.name}` })),
        [instansis],
    );

    // Scope-aware conflict detection: same match type + same instansi scope + same category + same normalized source term -> different target
    const conflictAnalysis = useMemo(() => {
        const termTargets = new Map<string, Set<string>>();
        for (const s of suggestions) {
            if (s.status === 'disabled' || s.status === 'rejected') continue;
            const matchType = getMatchType(s);
            const scopeBucket = `${matchType}::${s.instansi_id ?? 'global'}::${s.entity_type || 'master'}${matchType === 'value' ? `::${s.target_column_key}` : ''}`;
            const target =
                matchType === 'value' ? normalizeTermForComparison(s.source_term) : s.target_column_key.toLowerCase();
            for (const rawTerm of getEffectiveRawTerms(s)) {
                const norm = normalizeTermForComparison(rawTerm);
                if (!norm) continue;
                const mapKey = `${scopeBucket}::${norm}`;
                if (!termTargets.has(mapKey)) termTargets.set(mapKey, new Set());
                termTargets.get(mapKey)!.add(target);
            }
        }

        const conflictingTerms = new Set<string>();
        const suggestionConflicts = new Map<number, string[]>();
        for (const s of suggestions) {
            if (s.status === 'disabled' || s.status === 'rejected') continue;
            const matchType = getMatchType(s);
            const scopeBucket = `${matchType}::${s.instansi_id ?? 'global'}::${s.entity_type || 'master'}${matchType === 'value' ? `::${s.target_column_key}` : ''}`;
            const hits: string[] = [];
            for (const rawTerm of getEffectiveRawTerms(s)) {
                const norm = normalizeTermForComparison(rawTerm);
                if (!norm) continue;
                const targets = termTargets.get(`${scopeBucket}::${norm}`);
                if (targets && targets.size > 1) {
                    conflictingTerms.add(rawTerm);
                    hits.push(rawTerm);
                }
            }
            if (hits.length > 0) suggestionConflicts.set(s.id, hits);
        }

        // Similar-target grouping: multiple non-disabled/non-rejected rules pointing to the same standard target in the same context
        const targetGroups = new Map<string, SuggestionDictionary[]>();
        for (const s of suggestions) {
            if (s.status === 'disabled' || s.status === 'rejected') continue;
            const matchType = getMatchType(s);
            const targetKey =
                matchType === 'value'
                    ? `${s.target_column_key.toLowerCase()}::${normalizeTermForComparison(s.source_term)}`
                    : s.target_column_key.toLowerCase();
            const groupKey = `${matchType}::${s.instansi_id ?? 'global'}::${s.entity_type || 'master'}::${targetKey}`;
            if (!targetGroups.has(groupKey)) targetGroups.set(groupKey, []);
            targetGroups.get(groupKey)!.push(s);
        }

        const similarGroups: SuggestionDictionary[][] = [];
        const similarGroupById = new Map<number, SuggestionDictionary[]>();
        for (const group of targetGroups.values()) {
            if (group.length < 2) continue;
            // Prioritize approved rule first as primary
            const sorted = [...group].sort((a, b) => {
                if (a.status === 'approved' && b.status !== 'approved') return -1;
                if (b.status === 'approved' && a.status !== 'approved') return 1;
                return a.id - b.id;
            });
            similarGroups.push(sorted);
            for (const item of sorted) {
                similarGroupById.set(item.id, sorted);
            }
        }

        return {
            totalConflictingRules: suggestionConflicts.size,
            conflictingTerms: Array.from(conflictingTerms),
            suggestionConflicts,
            similarGroups,
            similarGroupById,
        };
    }, [suggestions]);

    const [activeTab, setActiveTab] = useState<DictionaryTab>(readInitialTab);
    const [columnFilter, setColumnFilter] = useState<string>(filters?.column_key || 'all');
    const [statusFilter, setStatusFilter] = useState<string>(filters?.status || 'all');
    const [matchTypeFilter, setMatchTypeFilter] = useState<string>(filters?.scope || 'all');
    const [searchQuery, setSearchQuery] = useState('');
    const [sort, setSort] = useState<DataGridSortState | null>({ key: 'updated_at', direction: 'desc' });
    const [visibleCols, setVisibleCols] = useDataGridColumnVisibility('sier:kamus:cols', DICT_DEFAULT_COLS);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const [helpOpen, setHelpOpen] = useState(false);
    const [conflictModal, setConflictModal] = useState<{
        candidate: SuggestionDictionary;
        conflicts: SuggestionDictionary[];
    } | null>(null);
    const [mergeModal, setMergeModal] = useState<{
        primary: SuggestionDictionary;
        sources: SuggestionDictionary[];
    } | null>(null);
    const [mergeSubmitting, setMergeSubmitting] = useState(false);
    const [detailItem, setDetailItem] = useState<SuggestionDictionary | null>(null);
    const [ruleDialogOpen, setRuleDialogOpen] = useState(false);
    const [editingRule, setEditingRule] = useState<SuggestionDictionary | null>(null);
    const [rawTermInput, setRawTermInput] = useState('');

    const visibleSet = useMemo(() => new Set(visibleCols), [visibleCols]);

    const ruleForm = useForm({
        raw_terms: [] as string[],
        canonical_target: '',
        target_column_key: standardColumns[0]?.column_key ?? '',
        scope: 'column' as 'column' | 'value',
        instansi_id: 'all',
        status: 'approved' as SuggestionStatus,
    });

    const activeCount = useMemo(() => suggestions.filter((s) => s.status === 'approved').length, [suggestions]);

    const pendingCount = useMemo(() => suggestions.filter((s) => isPendingStatus(s.status)).length, [suggestions]);

    const historyCount = useMemo(
        () => suggestions.filter((s) => s.status === 'rejected' || s.status === 'disabled').length,
        [suggestions],
    );

    const filterGroups = useMemo<DataGridFilterGroup[]>(
        () => [
            {
                key: 'scope',
                label: 'Jenis pencocokan',
                options: MATCH_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
            },
            {
                key: 'column_key',
                label: 'Kolom standar',
                searchable: true,
                searchPlaceholder: 'Cari kolom standar...',
                options: standardColumns.map((c) => ({ value: c.column_key, label: c.display_label })),
            },
            {
                key: 'status',
                label: 'Status',
                options: [
                    { value: 'approved', label: 'Disetujui' },
                    { value: 'pending', label: 'Menunggu Persetujuan' },
                    { value: 'rejected', label: 'Ditolak' },
                    { value: 'disabled', label: 'Nonaktif' },
                ],
            },
        ],
        [standardColumns],
    );

    const activeFilterChips = useMemo<DataGridActiveFilterChip[]>(() => {
        const chips: DataGridActiveFilterChip[] = [];
        if (matchTypeFilter !== 'all') {
            chips.push({
                key: `scope:${matchTypeFilter}`,
                groupKey: 'scope',
                groupLabel: 'Jenis',
                label: matchTypeFilter === 'value' ? 'Nilai Data' : 'Nama Kolom',
            });
        }
        if (columnFilter !== 'all') {
            chips.push({
                key: `col:${columnFilter}`,
                groupKey: 'column_key',
                groupLabel: 'Kolom',
                label: columnLabelByKey.get(columnFilter) ?? formatColumnLabel(columnFilter),
            });
        }
        if (statusFilter !== 'all') {
            chips.push({
                key: `st:${statusFilter}`,
                groupKey: 'status',
                groupLabel: 'Status',
                label: getStatusMeta(statusFilter).label,
            });
        }
        return chips;
    }, [matchTypeFilter, columnFilter, statusFilter, columnLabelByKey]);

    const filteredAndSorted = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const filtered = suggestions.filter((s) => {
            if (activeTab === 'active' && s.status !== 'approved') return false;
            if (activeTab === 'pending' && !isPendingStatus(s.status)) return false;
            if (activeTab === 'history' && s.status !== 'rejected' && s.status !== 'disabled') return false;
            if (activeTab === 'conflicts' && !conflictAnalysis.suggestionConflicts.has(s.id)) return false;
            if (matchTypeFilter !== 'all' && getMatchType(s) !== matchTypeFilter) return false;
            if (columnFilter !== 'all' && s.target_column_key !== columnFilter) return false;
            if (statusFilter !== 'all') {
                if (statusFilter === 'pending' && !isPendingStatus(s.status)) return false;
                if (statusFilter !== 'pending' && s.status !== statusFilter) return false;
            }
            if (q) {
                const terms = getEffectiveRawTerms(s).join(' ').toLowerCase();
                const colLabel = (columnLabelByKey.get(s.target_column_key) ?? s.target_column_key).toLowerCase();
                const hay = `${terms} ${colLabel} ${s.target_column_key} ${s.source_term}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        if (!sort) return filtered;
        const mul = sort.direction === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => {
            if (sort.key === 'terms') {
                return (
                    (getEffectiveRawTerms(a)[0] ?? a.source_term).localeCompare(
                        getEffectiveRawTerms(b)[0] ?? b.source_term,
                        'id',
                    ) * mul
                );
            }
            if (sort.key === 'target') {
                const la = columnLabelByKey.get(a.target_column_key) ?? a.target_column_key;
                const lb = columnLabelByKey.get(b.target_column_key) ?? b.target_column_key;
                return la.localeCompare(lb, 'id') * mul;
            }
            if (sort.key === 'status') {
                return getStatusMeta(a.status).label.localeCompare(getStatusMeta(b.status).label, 'id') * mul;
            }
            const ta = new Date(a.updated_at || a.created_at || 0).getTime();
            const tb = new Date(b.updated_at || b.created_at || 0).getTime();
            return (ta - tb) * mul;
        });
    }, [
        suggestions,
        activeTab,
        conflictAnalysis.suggestionConflicts,
        matchTypeFilter,
        columnFilter,
        statusFilter,
        searchQuery,
        sort,
        columnLabelByKey,
    ]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedRules = useMemo(
        () => filteredAndSorted.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filteredAndSorted, safePage, pageSize],
    );

    const hasActiveCriteria =
        activeTab !== 'active' ||
        Boolean(searchQuery.trim()) ||
        columnFilter !== 'all' ||
        statusFilter !== 'all' ||
        matchTypeFilter !== 'all';

    const resetCriteria = () => {
        setActiveTab('active');
        setSearchQuery('');
        setColumnFilter('all');
        setStatusFilter('all');
        setMatchTypeFilter('all');
        setPage(1);
    };

    const openCreateRule = () => {
        setEditingRule(null);
        setRawTermInput('');
        ruleForm.setData({
            raw_terms: [],
            canonical_target: '',
            target_column_key: columnFilter !== 'all' ? columnFilter : (standardColumns[0]?.column_key ?? ''),
            scope: matchTypeFilter === 'value' ? 'value' : 'column',
            instansi_id: 'all',
            status: 'approved',
        });
        ruleForm.clearErrors();
        setRuleDialogOpen(true);
    };

    const openEditRule = (item: SuggestionDictionary) => {
        setEditingRule(item);
        setRawTermInput('');
        const mType = getMatchType(item);
        ruleForm.setData({
            raw_terms: getEffectiveRawTerms(item),
            canonical_target: mType === 'value' ? item.source_term : '',
            target_column_key: item.target_column_key,
            scope: mType,
            instansi_id: item.instansi_id ? String(item.instansi_id) : 'all',
            status: isPendingStatus(item.status) ? 'pending' : item.status,
        });
        ruleForm.clearErrors();
        setRuleDialogOpen(true);
    };

    const addRawTermChips = (override?: string) => {
        const text = override ?? rawTermInput;
        if (!text.trim()) return;
        const merged = parseRawTermsInput(text, ruleForm.data.raw_terms);
        ruleForm.setData('raw_terms', merged);
        setRawTermInput('');
    };

    const removeRawTermChip = (term: string) => {
        ruleForm.setData(
            'raw_terms',
            ruleForm.data.raw_terms.filter((t) => t !== term),
        );
    };

    const submitRule = (e: FormEvent) => {
        e.preventDefault();
        const finalTerms = parseRawTermsInput(rawTermInput, ruleForm.data.raw_terms);
        if (finalTerms.length === 0) {
            ruleForm.setError('raw_terms', 'Masukkan minimal satu istilah sumber.');
            return;
        }
        const isValueScope = ruleForm.data.scope === 'value';
        const canonicalValue = ruleForm.data.canonical_target.trim();
        if (isValueScope && !canonicalValue) {
            ruleForm.setError('canonical_target', 'Nilai standar wajib diisi untuk aturan Nilai Data.');
            return;
        }

        const payload = {
            entity_type: editingRule?.entity_type || templates[0]?.entity_type || 'master',
            source_term: isValueScope ? canonicalValue : finalTerms[0],
            raw_terms: finalTerms,
            target_column_key: ruleForm.data.target_column_key,
            instansi_id: ruleForm.data.instansi_id === 'all' ? null : Number(ruleForm.data.instansi_id),
            scope: ruleForm.data.scope,
            status: ruleForm.data.status,
        };

        if (editingRule) {
            router.put(`/dictionary/suggestions/${editingRule.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => {
                    setRuleDialogOpen(false);
                    setEditingRule(null);
                    setDetailItem(null);
                },
                onError: (errs) => ruleForm.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post('/dictionary/suggestions', payload, {
            preserveScroll: true,
            onSuccess: () => {
                setRuleDialogOpen(false);
                setRawTermInput('');
            },
            onError: (errs) => ruleForm.setError(errs as Record<string, string>),
        });
    };

    const findActiveConflictsFor = (candidate: SuggestionDictionary): SuggestionDictionary[] => {
        const candMatchType = getMatchType(candidate);
        const candTerms = new Set(getEffectiveRawTerms(candidate).map(normalizeTermForComparison).filter(Boolean));
        const candTarget =
            candMatchType === 'value'
                ? normalizeTermForComparison(candidate.source_term)
                : candidate.target_column_key.toLowerCase();

        return suggestions.filter((ex) => {
            if (ex.id === candidate.id || ex.status !== 'approved') return false;
            if (getMatchType(ex) !== candMatchType) return false;
            if ((ex.entity_type || 'master') !== (candidate.entity_type || 'master')) return false;
            if ((ex.instansi_id ?? null) !== (candidate.instansi_id ?? null)) return false;
            if (candMatchType === 'value' && ex.target_column_key !== candidate.target_column_key) return false;
            const overlaps = getEffectiveRawTerms(ex).some((t) => candTerms.has(normalizeTermForComparison(t)));
            if (!overlaps) return false;
            const exTarget =
                candMatchType === 'value'
                    ? normalizeTermForComparison(ex.source_term)
                    : ex.target_column_key.toLowerCase();
            return exTarget !== candTarget;
        });
    };

    const updateRuleStatus = (
        item: SuggestionDictionary,
        status: SuggestionStatus,
        options?: { replaceConflicts?: boolean; reason?: string },
    ) => {
        if (status === 'approved' && !options?.replaceConflicts) {
            const conflicts = findActiveConflictsFor(item);
            if (conflicts.length > 0) {
                setConflictModal({ candidate: item, conflicts });
                return;
            }
        }
        router.post(
            `/dictionary/suggestions/${item.id}/approve`,
            {
                status,
                replace_conflicts: Boolean(options?.replaceConflicts),
                reason: options?.reason || undefined,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setConflictModal(null);
                    if (detailItem?.id === item.id) {
                        setDetailItem({ ...item, status });
                    }
                },
            },
        );
    };

    const openMergeForGroup = (group: SuggestionDictionary[]) => {
        if (group.length < 2) return;
        const [primary, ...sources] = group;
        setMergeModal({ primary, sources });
    };

    const confirmMergeRules = () => {
        if (!mergeModal) return;
        setMergeSubmitting(true);
        router.post(
            '/dictionary/suggestions/merge',
            {
                primary_id: mergeModal.primary.id,
                source_ids: mergeModal.sources.map((s) => s.id),
            },
            {
                preserveScroll: true,
                onFinish: () => setMergeSubmitting(false),
                onSuccess: () => {
                    setMergeModal(null);
                    setDetailItem(null);
                },
            },
        );
    };

    const deleteRule = (item: SuggestionDictionary) => {
        router.delete(`/dictionary/suggestions/${item.id}`, {
            preserveScroll: true,
            onSuccess: () => {
                if (detailItem?.id === item.id) setDetailItem(null);
            },
        });
    };

    const buildRowActions = (item: SuggestionDictionary): DataGridRowActionItem[] => {
        const items: DataGridRowActionItem[] = [
            {
                key: 'detail',
                label: 'Lihat detail',
                icon: <Eye className="size-3.5" />,
                onSelect: () => setDetailItem(item),
            },
        ];

        if (item.status !== 'approved') {
            items.push({
                key: 'approve',
                label: item.status === 'disabled' ? 'Aktifkan kembali' : 'Setujui aturan',
                icon: <Check className="size-3.5 text-emerald-700" />,
                onSelect: () => updateRuleStatus(item, 'approved'),
            });
        }

        if (isPendingStatus(item.status)) {
            items.push({
                key: 'reject',
                label: 'Tolak usulan',
                icon: <XCircle className="size-3.5 text-[var(--haluva-danger-text)]" />,
                onSelect: () => updateRuleStatus(item, 'rejected'),
            });
        }

        const similarGroup = conflictAnalysis.similarGroupById.get(item.id);
        if (similarGroup && similarGroup.length >= 2) {
            items.push({
                key: 'merge',
                label: 'Gabungkan aturan serupa',
                icon: <GitMerge className="size-3.5 text-[var(--haluva-action)]" />,
                onSelect: () => openMergeForGroup(similarGroup),
            });
        }

        items.push({
            key: 'edit',
            label: 'Edit aturan',
            icon: <Pencil className="size-3.5" />,
            onSelect: () => openEditRule(item),
        });

        if (item.status === 'approved') {
            items.push({
                key: 'disable',
                label: 'Nonaktifkan aturan',
                icon: <Ban className="size-3.5" />,
                onSelect: () => updateRuleStatus(item, 'disabled'),
            });
        }

        items.push({
            key: 'delete',
            label: 'Hapus aturan',
            icon: <Trash2 className="size-3.5" />,
            destructive: true,
            separatorBefore: true,
            onSelect: () => deleteRule(item),
        });

        return items;
    };

    return (
        <AppLayout title="Kamus Data">
            <Head title="Kamus Data" />

            <HaluvaPageHeader
                title="Kamus Data"
                description="Atur berbagai istilah yang memiliki arti sama agar data dari setiap divisi dapat diseragamkan secara otomatis."
                actions={
                    <HaluvaButton variant="ghost" size="md" onClick={() => setHelpOpen(true)}>
                        <HelpCircle className="size-3.5" />
                        Contoh Penggunaan
                    </HaluvaButton>
                }
            />

            {conflictAnalysis.similarGroups.length > 0 && (
                <Alert>
                    <Info className="size-4 text-[var(--haluva-action)]" />
                    <AlertDescription>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="leading-relaxed">
                                <strong>Aturan Serupa Ditemukan:</strong> Terdapat{' '}
                                {formatNumber(conflictAnalysis.similarGroups.length)} kelompok aturan dengan istilah
                                standar yang sama pada cakupan yang sama. Gabungkan agar dikelola dalam satu aturan.
                            </p>
                            <HaluvaButton
                                size="sm"
                                variant="secondary"
                                onClick={() => openMergeForGroup(conflictAnalysis.similarGroups[0])}
                            >
                                <GitMerge className="size-3.5" />
                                Gabungkan Aturan
                            </HaluvaButton>
                        </div>
                    </AlertDescription>
                </Alert>
            )}

            {conflictAnalysis.totalConflictingRules > 0 && (
                <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertDescription>
                        <p className="leading-relaxed">
                            <strong>Deteksi Konflik Aturan:</strong> Ditemukan {conflictAnalysis.totalConflictingRules}{' '}
                            aturan pada cakupan yang sama dengan istilah sumber identik namun tujuan berbeda (
                            <span className="font-mono">
                                {conflictAnalysis.conflictingTerms.slice(0, 4).join(', ')}
                            </span>
                            {conflictAnalysis.conflictingTerms.length > 4 ? ', ...' : ''}). Tinjau pada tab{' '}
                            <button
                                type="button"
                                className="font-semibold underline"
                                onClick={() => {
                                    setActiveTab('conflicts');
                                    setPage(1);
                                }}
                            >
                                Konflik Aturan
                            </button>
                            .
                        </p>
                    </AlertDescription>
                </Alert>
            )}

            <HaluvaDataGrid
                label="Daftar Aturan Kamus Data"
                toolbar={
                    <DataGridToolbar
                        left={
                            <DataGridTabs
                                ariaLabel="Filter tab Kamus Data"
                                value={activeTab}
                                onChange={(val) => {
                                    setActiveTab(val as DictionaryTab);
                                    setPage(1);
                                }}
                                tabs={[
                                    { value: 'active', label: 'Aktif', count: activeCount },
                                    {
                                        value: 'pending',
                                        label: 'Menunggu Persetujuan',
                                        count: pendingCount,
                                        dot: pendingCount > 0 ? 'warning' : undefined,
                                    },
                                    { value: 'history', label: 'Riwayat', count: historyCount },
                                    ...(conflictAnalysis.totalConflictingRules > 0
                                        ? [
                                              {
                                                  value: 'conflicts',
                                                  label: 'Konflik Aturan',
                                                  count: conflictAnalysis.totalConflictingRules,
                                                  dot: 'danger' as const,
                                              },
                                          ]
                                        : []),
                                ]}
                            />
                        }
                        right={
                            <>
                                <DataGridFilter
                                    groups={filterGroups}
                                    value={{
                                        scope: matchTypeFilter === 'all' ? '' : matchTypeFilter,
                                        column_key: columnFilter === 'all' ? '' : columnFilter,
                                        status: statusFilter === 'all' ? '' : statusFilter,
                                    }}
                                    onChange={(next) => {
                                        setMatchTypeFilter(
                                            typeof next.scope === 'string' && next.scope ? next.scope : 'all',
                                        );
                                        setColumnFilter(
                                            typeof next.column_key === 'string' && next.column_key
                                                ? next.column_key
                                                : 'all',
                                        );
                                        setStatusFilter(
                                            typeof next.status === 'string' && next.status ? next.status : 'all',
                                        );
                                        setPage(1);
                                    }}
                                    onReset={() => {
                                        setMatchTypeFilter('all');
                                        setColumnFilter('all');
                                        setStatusFilter('all');
                                        setPage(1);
                                    }}
                                    labels={{
                                        tooltip: 'Filter data',
                                        title: 'Filter aturan kamus',
                                        all: 'Semua',
                                        reset: 'Atur ulang',
                                        searchPlaceholder: 'Cari opsi...',
                                        emptySearch: 'Opsi tidak ditemukan',
                                    }}
                                />
                                <DataGridColumnVisibility
                                    columns={DICT_COLUMNS}
                                    visibleColumns={visibleCols}
                                    onChange={setVisibleCols}
                                    defaultVisibleColumns={DICT_DEFAULT_COLS}
                                    labels={{
                                        tooltip: 'Atur kolom',
                                        title: 'Atur kolom',
                                        showAll: 'Tampilkan semua',
                                        reset: 'Kembali ke bawaan',
                                    }}
                                />
                                <DataGridSort
                                    options={DICT_SORT_OPTIONS}
                                    value={sort}
                                    onChange={(next) => {
                                        setSort(next);
                                        setPage(1);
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
                                        setPage(1);
                                    }}
                                    placeholder="Cari istilah sumber atau standar..."
                                    tooltip="Cari data"
                                    clearLabel="Hapus pencarian"
                                />
                                <DataGridToolbarSeparator />
                                <HaluvaButton size="md" variant="primary" onClick={openCreateRule}>
                                    <Plus className="size-3.5" />
                                    Tambah Aturan
                                </HaluvaButton>
                            </>
                        }
                    />
                }
                activeFilters={
                    <DataGridActiveFilters
                        chips={activeFilterChips}
                        onRemove={(chip) => {
                            if (chip.groupKey === 'scope') setMatchTypeFilter('all');
                            else if (chip.groupKey === 'column_key') setColumnFilter('all');
                            else if (chip.groupKey === 'status') setStatusFilter('all');
                            setPage(1);
                        }}
                        onReset={() => {
                            setMatchTypeFilter('all');
                            setColumnFilter('all');
                            setStatusFilter('all');
                            setPage(1);
                        }}
                        resetLabel="Hapus filter"
                    />
                }
                footer={
                    <DataGridPagination
                        page={safePage}
                        pageSize={pageSize}
                        totalItems={filteredAndSorted.length}
                        pageSizeOptions={[10, 25, 50, 100]}
                        onPageChange={setPage}
                        onPageSizeChange={(n) => {
                            setPageSize(n);
                            setPage(1);
                        }}
                        labels={{
                            summary: ({ from, to, total }) =>
                                total === 0
                                    ? '0 data'
                                    : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} aturan`,
                            rowsPerPage: 'Baris per halaman',
                            previous: 'Halaman sebelumnya',
                            next: 'Halaman berikutnya',
                            navigation: 'Navigasi halaman kamus data',
                        }}
                    />
                }
            >
                <thead>
                    <tr>
                        {visibleSet.has('terms') && (
                            <DataGridSortHeader sortKey="terms" sort={sort} onSortChange={setSort}>
                                Istilah sumber
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('target') && (
                            <DataGridSortHeader sortKey="target" sort={sort} onSortChange={setSort}>
                                Istilah standar
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('match_type') && (
                            <th scope="col" className="w-32">
                                Jenis pencocokan
                            </th>
                        )}
                        {visibleSet.has('scope') && (
                            <th scope="col" className="w-36">
                                Cakupan
                            </th>
                        )}
                        {visibleSet.has('status') && (
                            <DataGridSortHeader sortKey="status" sort={sort} onSortChange={setSort} className="w-40">
                                Status
                            </DataGridSortHeader>
                        )}
                        {visibleSet.has('updated_at') && (
                            <DataGridSortHeader
                                sortKey="updated_at"
                                sort={sort}
                                onSortChange={setSort}
                                className="w-40"
                            >
                                Terakhir diperbarui
                            </DataGridSortHeader>
                        )}
                        <th scope="col" className="haluva-data-grid__actions w-24">
                            Aksi
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {paginatedRules.length === 0 ? (
                        <DataGridEmptyRow
                            colSpan={visibleCols.length + 1}
                            title={
                                suggestions.length === 0
                                    ? 'Belum ada aturan kamus'
                                    : activeTab === 'pending'
                                      ? 'Tidak ada usulan menunggu persetujuan'
                                      : activeTab === 'conflicts'
                                        ? 'Tidak ada konflik aturan'
                                        : 'Aturan tidak ditemukan'
                            }
                            description={
                                suggestions.length === 0
                                    ? 'Tambahkan aturan penyamaan istilah pertama agar pencocokan nama kolom dan nilai berjalan konsisten.'
                                    : activeTab === 'pending'
                                      ? 'Seluruh usulan kamus sudah ditinjau.'
                                      : activeTab === 'conflicts'
                                        ? 'Tidak ditemukan aturan dengan istilah sumber yang bertentangan.'
                                        : 'Coba gunakan kata kunci lain atau ubah filter.'
                            }
                            action={
                                suggestions.length === 0 ? (
                                    <HaluvaButton size="md" variant="primary" onClick={openCreateRule}>
                                        <Plus className="size-3.5" />
                                        Tambah Aturan
                                    </HaluvaButton>
                                ) : hasActiveCriteria ? (
                                    <HaluvaButton variant="secondary" size="sm" onClick={resetCriteria}>
                                        Hapus filter
                                    </HaluvaButton>
                                ) : undefined
                            }
                        />
                    ) : (
                        paginatedRules.map((item) => {
                            const terms = getEffectiveRawTerms(item);
                            const matchType = getMatchType(item);
                            const statusMeta = getStatusMeta(item.status);
                            const conflictingHits = conflictAnalysis.suggestionConflicts.get(item.id) ?? [];
                            const similarGroup = conflictAnalysis.similarGroupById.get(item.id);
                            const targetColLabel =
                                columnLabelByKey.get(item.target_column_key) ??
                                formatColumnLabel(item.target_column_key);
                            const isTargetObsolete = activeKeySet.size > 0 && !activeKeySet.has(item.target_column_key);

                            return (
                                <tr key={item.id} className="cursor-pointer" onClick={() => setDetailItem(item)}>
                                    {visibleSet.has('terms') && (
                                        <td>
                                            <div className="flex flex-wrap gap-1">
                                                {terms.slice(0, 4).map((term) => (
                                                    <HaluvaBadge
                                                        key={term}
                                                        variant={conflictingHits.includes(term) ? 'caution' : 'neutral'}
                                                        appearance={conflictingHits.includes(term) ? 'soft' : 'outline'}
                                                    >
                                                        {term}
                                                    </HaluvaBadge>
                                                ))}
                                                {terms.length > 4 && (
                                                    <HaluvaBadge variant="neutral">+{terms.length - 4}</HaluvaBadge>
                                                )}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('target') && (
                                        <td>
                                            {matchType === 'value' ? (
                                                <>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="haluva-data-grid__cell-primary">
                                                            {item.source_term}
                                                        </span>
                                                        {similarGroup && (
                                                            <HaluvaBadge variant="info" appearance="soft">
                                                                Perlu Digabungkan
                                                            </HaluvaBadge>
                                                        )}
                                                    </div>
                                                    <span className="haluva-data-grid__cell-secondary">
                                                        Kolom: {targetColLabel}
                                                    </span>
                                                </>
                                            ) : (
                                                <>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="haluva-data-grid__cell-primary">
                                                            {targetColLabel}
                                                        </span>
                                                        {similarGroup && (
                                                            <HaluvaBadge variant="info" appearance="soft">
                                                                Perlu Digabungkan
                                                            </HaluvaBadge>
                                                        )}
                                                    </div>
                                                    {isTargetObsolete && (
                                                        <span
                                                            className="haluva-data-grid__cell-secondary"
                                                            title="Kolom ini tidak digunakan pada templat aktif. Aturan akan digunakan kembali apabila kolom tersedia."
                                                        >
                                                            Kolom ini tidak digunakan pada templat aktif. Aturan akan
                                                            digunakan kembali apabila kolom tersedia.
                                                        </span>
                                                    )}
                                                </>
                                            )}
                                        </td>
                                    )}
                                    {visibleSet.has('match_type') && (
                                        <td className="whitespace-nowrap">
                                            <HaluvaBadge variant={matchType === 'value' ? 'info' : 'neutral'}>
                                                {matchType === 'value' ? 'Nilai Data' : 'Nama Kolom'}
                                            </HaluvaBadge>
                                        </td>
                                    )}
                                    {visibleSet.has('scope') && (
                                        <td className="text-xs text-[var(--haluva-muted-text)] whitespace-nowrap">
                                            {item.instansi ? item.instansi.code : 'Semua Instansi'}
                                        </td>
                                    )}
                                    {visibleSet.has('status') && (
                                        <td>
                                            <div className="flex flex-wrap items-center gap-1">
                                                <HaluvaBadge variant={statusMeta.variant}>
                                                    {statusMeta.label}
                                                </HaluvaBadge>
                                                {conflictingHits.length > 0 && (
                                                    <HaluvaBadge variant="caution">Konflik</HaluvaBadge>
                                                )}
                                            </div>
                                        </td>
                                    )}
                                    {visibleSet.has('updated_at') && (
                                        <td className="text-xs whitespace-nowrap text-[var(--haluva-muted-text)] tabular-nums">
                                            {formatDateTime(item.updated_at || item.created_at)}
                                        </td>
                                    )}
                                    <td className="haluva-data-grid__actions">
                                        <DataGridRowActions
                                            label="Aksi"
                                            ariaLabel={`Aksi aturan ${terms[0] ?? item.source_term}`}
                                            items={buildRowActions(item)}
                                        />
                                    </td>
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </HaluvaDataGrid>

            {/* Detail & Approval Review Dialog */}
            <Dialog open={Boolean(detailItem)} onOpenChange={(open) => !open && setDetailItem(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Detail Aturan Kamus Data</DialogTitle>
                        <DialogDescription>
                            Tinjau rincian penyamaan istilah sebelum menyetujui, menolak, atau mengubah status aturan.
                        </DialogDescription>
                    </DialogHeader>
                    {detailItem &&
                        (() => {
                            const terms = getEffectiveRawTerms(detailItem);
                            const matchType = getMatchType(detailItem);
                            const statusMeta = getStatusMeta(detailItem.status);
                            const conflicts = conflictAnalysis.suggestionConflicts.get(detailItem.id) ?? [];
                            const targetLabel =
                                columnLabelByKey.get(detailItem.target_column_key) ??
                                formatColumnLabel(detailItem.target_column_key);

                            return (
                                <div className="space-y-4 text-sm">
                                    {conflicts.length > 0 && (
                                        <Alert variant="destructive">
                                            <AlertTriangle className="size-4" />
                                            <AlertDescription>
                                                Istilah <span className="font-mono">{conflicts.join(', ')}</span>{' '}
                                                memiliki lebih dari satu tujuan standar pada cakupan yang sama.
                                                Nonaktifkan atau perbaiki aturan yang tidak relevan.
                                            </AlertDescription>
                                        </Alert>
                                    )}

                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-[var(--haluva-border)] p-3.5 text-xs">
                                        <div className="col-span-2">
                                            <dt className="text-[var(--haluva-muted-text)]">Istilah Sumber</dt>
                                            <dd className="mt-1 flex flex-wrap gap-1">
                                                {terms.map((t) => (
                                                    <HaluvaBadge key={t} variant="neutral" appearance="outline">
                                                        {t}
                                                    </HaluvaBadge>
                                                ))}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Istilah Standar</dt>
                                            <dd className="mt-0.5 font-semibold text-[var(--haluva-text-color)]">
                                                {matchType === 'value' ? detailItem.source_term : targetLabel}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Jenis Pencocokan</dt>
                                            <dd className="mt-0.5 font-medium">
                                                {matchType === 'value' ? 'Nilai Data' : 'Nama Kolom'}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Kolom Terkait</dt>
                                            <dd className="mt-0.5 font-medium">{targetLabel}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Cakupan Instansi</dt>
                                            <dd className="mt-0.5 font-medium">
                                                {detailItem.instansi
                                                    ? `${detailItem.instansi.code} — ${detailItem.instansi.name}`
                                                    : 'Semua Instansi'}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Status Persetujuan</dt>
                                            <dd className="mt-1">
                                                <HaluvaBadge variant={statusMeta.variant}>
                                                    {statusMeta.label}
                                                </HaluvaBadge>
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-[var(--haluva-muted-text)]">Disetujui Oleh</dt>
                                            <dd className="mt-0.5 font-medium">{detailItem.approver?.name ?? '—'}</dd>
                                        </div>
                                        <div className="col-span-2">
                                            <dt className="text-[var(--haluva-muted-text)]">Terakhir Diperbarui</dt>
                                            <dd className="mt-0.5 font-medium">
                                                {formatDateTime(detailItem.updated_at || detailItem.created_at)}
                                            </dd>
                                        </div>
                                    </dl>

                                    <DialogFooter className="flex-wrap gap-2">
                                        {detailItem.status !== 'approved' && (
                                            <HaluvaButton
                                                variant="primary"
                                                size="md"
                                                onClick={() => updateRuleStatus(detailItem, 'approved')}
                                            >
                                                <Check className="size-3.5" />
                                                {detailItem.status === 'disabled' ? 'Aktifkan Kembali' : 'Setujui'}
                                            </HaluvaButton>
                                        )}
                                        {isPendingStatus(detailItem.status) && (
                                            <HaluvaButton
                                                variant="destructive"
                                                size="md"
                                                onClick={() => updateRuleStatus(detailItem, 'rejected')}
                                            >
                                                <XCircle className="size-3.5" />
                                                Tolak
                                            </HaluvaButton>
                                        )}
                                        {detailItem.status === 'approved' && (
                                            <HaluvaButton
                                                variant="secondary"
                                                size="md"
                                                onClick={() => updateRuleStatus(detailItem, 'disabled')}
                                            >
                                                <Power className="size-3.5" />
                                                Nonaktifkan
                                            </HaluvaButton>
                                        )}
                                        <HaluvaButton
                                            variant="secondary"
                                            size="md"
                                            onClick={() => {
                                                const target = detailItem;
                                                setDetailItem(null);
                                                openEditRule(target);
                                            }}
                                        >
                                            <Pencil className="size-3.5" />
                                            Edit
                                        </HaluvaButton>
                                    </DialogFooter>
                                </div>
                            );
                        })()}
                </DialogContent>
            </Dialog>

            {/* Add / Edit Rule Dialog */}
            <Dialog open={ruleDialogOpen} onOpenChange={setRuleDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editingRule ? 'Edit Aturan Kamus Data' : 'Tambah Aturan Kamus Data'}</DialogTitle>
                        <DialogDescription>
                            Atur penyamaan istilah sumber ke istilah standar agar pengajuan lintas divisi konsisten.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitRule} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label>Jenis Pencocokan</Label>
                            <SearchableSelect
                                value={ruleForm.data.scope}
                                onValueChange={(v) => ruleForm.setData('scope', v as 'column' | 'value')}
                                options={MATCH_TYPE_OPTIONS}
                                placeholder="Pilih jenis pencocokan..."
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label>{ruleForm.data.scope === 'value' ? 'Berlaku pada Kolom' : 'Kolom Standar'}</Label>
                            <SearchableSelect
                                value={ruleForm.data.target_column_key}
                                onValueChange={(v) => ruleForm.setData('target_column_key', v)}
                                options={columnSelectOptions}
                                placeholder="Pilih kolom standar..."
                                searchPlaceholder="Cari nama kolom..."
                            />
                            {ruleForm.errors.target_column_key && (
                                <p className="text-xs text-destructive">{ruleForm.errors.target_column_key}</p>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="raw-terms-input">
                                {ruleForm.data.scope === 'value'
                                    ? 'Nilai Sumber (Variasi dari Berkas)'
                                    : 'Istilah Sumber (Nama Kolom dari Berkas)'}
                            </Label>
                            <div className="flex gap-2">
                                <HaluvaInput
                                    id="raw-terms-input"
                                    value={rawTermInput}
                                    onChange={(e) => setRawTermInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ',') {
                                            e.preventDefault();
                                            addRawTermChips();
                                        }
                                    }}
                                    placeholder={
                                        ruleForm.data.scope === 'value'
                                            ? 'Contoh: Kab. Malang, Kab Malang (tekan Enter)'
                                            : 'Contoh: Nama PT, Nama Perusahaan (tekan Enter)'
                                    }
                                    fieldClassName="flex-1"
                                />
                                <HaluvaButton
                                    type="button"
                                    variant="secondary"
                                    size="md"
                                    onClick={() => addRawTermChips()}
                                >
                                    Tambah
                                </HaluvaButton>
                            </div>
                            {ruleForm.data.raw_terms.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                    {ruleForm.data.raw_terms.map((term) => (
                                        <Badge key={term} variant="secondary" className="gap-1 pr-1 font-normal">
                                            <span>{term}</span>
                                            <button
                                                type="button"
                                                onClick={() => removeRawTermChip(term)}
                                                aria-label={`Hapus ${term}`}
                                                className="rounded-full p-0.5 hover:bg-black/10"
                                            >
                                                <X className="size-3" />
                                            </button>
                                        </Badge>
                                    ))}
                                </div>
                            )}
                            {ruleForm.errors.raw_terms && (
                                <p className="text-xs text-destructive">{ruleForm.errors.raw_terms}</p>
                            )}
                        </div>

                        {ruleForm.data.scope === 'value' && (
                            <HaluvaInput
                                id="canonical-target"
                                label="Nilai Standar"
                                value={ruleForm.data.canonical_target}
                                onChange={(e) => ruleForm.setData('canonical_target', e.target.value)}
                                placeholder="Contoh: Kabupaten Malang"
                                error={ruleForm.errors.canonical_target}
                                required
                            />
                        )}

                        <div className="space-y-1.5">
                            <Label>Cakupan Instansi</Label>
                            <SearchableSelect
                                value={ruleForm.data.instansi_id}
                                onValueChange={(v) => ruleForm.setData('instansi_id', v)}
                                pinnedOptions={[{ value: 'all', label: 'Semua Instansi (Berlaku Umum)' }]}
                                options={instansiOptions}
                                placeholder="Semua Instansi"
                            />
                        </div>

                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setRuleDialogOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton type="submit" variant="primary">
                                {editingRule ? 'Simpan Perubahan' : 'Simpan & Setujui'}
                            </HaluvaButton>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Conflict Replacement Confirmation Dialog */}
            <Dialog open={Boolean(conflictModal)} onOpenChange={(open) => !open && setConflictModal(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Konflik Aturan Kamus Terdeteksi</DialogTitle>
                        <DialogDescription>
                            Aturan yang akan disetujui memiliki istilah sumber yang sama dengan aturan aktif lain dalam
                            konteks yang sama namun memiliki tujuan berbeda.
                        </DialogDescription>
                    </DialogHeader>
                    {conflictModal && (
                        <div className="space-y-3 text-xs">
                            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                                <p className="font-semibold text-amber-900">
                                    Aturan Aktif Saat Ini (Akan Dinonaktifkan):
                                </p>
                                <ul className="mt-1.5 space-y-1 text-amber-900">
                                    {conflictModal.conflicts.map((c) => (
                                        <li key={c.id}>
                                            <span className="font-mono">{getEffectiveRawTerms(c).join(', ')}</span> →{' '}
                                            <strong>
                                                {getMatchType(c) === 'value'
                                                    ? c.source_term
                                                    : (columnLabelByKey.get(c.target_column_key) ??
                                                      c.target_column_key)}
                                            </strong>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                                <p className="font-semibold text-emerald-900">Aturan Baru yang Akan Diaktifkan:</p>
                                <p className="mt-1 text-emerald-900">
                                    <span className="font-mono">
                                        {getEffectiveRawTerms(conflictModal.candidate).join(', ')}
                                    </span>{' '}
                                    →{' '}
                                    <strong>
                                        {getMatchType(conflictModal.candidate) === 'value'
                                            ? conflictModal.candidate.source_term
                                            : (columnLabelByKey.get(conflictModal.candidate.target_column_key) ??
                                              conflictModal.candidate.target_column_key)}
                                    </strong>
                                </p>
                            </div>
                        </div>
                    )}
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setConflictModal(null)}>
                            Pertahankan Aturan Lama
                        </HaluvaButton>
                        <HaluvaButton
                            variant="primary"
                            onClick={() =>
                                conflictModal &&
                                updateRuleStatus(conflictModal.candidate, 'approved', { replaceConflicts: true })
                            }
                        >
                            Gantikan Aturan Lama &amp; Setujui
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Merge Similar Rules Dialog */}
            <Dialog open={Boolean(mergeModal)} onOpenChange={(open) => !open && setMergeModal(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Gabungkan Aturan Serupa</DialogTitle>
                        <DialogDescription>
                            Satukan beberapa aturan dengan istilah standar yang sama agar lebih mudah dikelola.
                        </DialogDescription>
                    </DialogHeader>
                    {mergeModal &&
                        (() => {
                            const matchType = getMatchType(mergeModal.primary);
                            const targetLabel =
                                matchType === 'value'
                                    ? `${mergeModal.primary.source_term} (kolom ${columnLabelByKey.get(mergeModal.primary.target_column_key) ?? formatColumnLabel(mergeModal.primary.target_column_key)})`
                                    : (columnLabelByKey.get(mergeModal.primary.target_column_key) ??
                                      formatColumnLabel(mergeModal.primary.target_column_key));
                            const primaryTerms = getEffectiveRawTerms(mergeModal.primary);
                            const addedTerms = mergeModal.sources.flatMap((s) => getEffectiveRawTerms(s));
                            const finalTerms = parseRawTermsInput('', [...primaryTerms, ...addedTerms]);

                            return (
                                <div className="space-y-3 text-xs">
                                    <div className="rounded-lg border border-[var(--haluva-border)] p-3">
                                        <p className="font-semibold text-[var(--haluva-text-color)]">Aturan saat ini</p>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                            {primaryTerms.map((t) => (
                                                <HaluvaBadge key={t} variant="neutral" appearance="outline">
                                                    {t}
                                                </HaluvaBadge>
                                            ))}
                                            <span className="mx-1 text-[var(--haluva-muted-text)]">→</span>
                                            <strong className="text-[var(--haluva-text-color)]">{targetLabel}</strong>
                                        </div>
                                    </div>

                                    <div className="rounded-lg border border-[var(--haluva-border)] p-3">
                                        <p className="font-semibold text-[var(--haluva-text-color)]">
                                            Istilah sumber yang akan ditambahkan ({mergeModal.sources.length} aturan)
                                        </p>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                            {addedTerms.map((t, idx) => (
                                                <HaluvaBadge key={`${t}-${idx}`} variant="info" appearance="soft">
                                                    {t}
                                                </HaluvaBadge>
                                            ))}
                                            <span className="mx-1 text-[var(--haluva-muted-text)]">→</span>
                                            <strong className="text-[var(--haluva-text-color)]">{targetLabel}</strong>
                                        </div>
                                    </div>

                                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                                        <p className="font-semibold text-emerald-900">
                                            Hasil akhir setelah penggabungan
                                        </p>
                                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                            {finalTerms.map((t) => (
                                                <HaluvaBadge key={t} variant="success" appearance="soft">
                                                    {t}
                                                </HaluvaBadge>
                                            ))}
                                            <span className="mx-1 text-emerald-800">→</span>
                                            <strong className="text-emerald-950">{targetLabel}</strong>
                                        </div>
                                    </div>

                                    <p className="leading-relaxed text-[var(--haluva-muted-text)]">
                                        Konsekuensi: Seluruh istilah sumber akan disatukan tanpa duplikasi pada satu
                                        aturan aktif. Aturan lama akan dinonaktifkan, tetap tersimpan di tab Riwayat,
                                        dan tercatat pada Log Aktivitas.
                                    </p>
                                </div>
                            );
                        })()}
                    <DialogFooter>
                        <HaluvaButton
                            variant="secondary"
                            onClick={() => setMergeModal(null)}
                            disabled={mergeSubmitting}
                        >
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="primary" onClick={confirmMergeRules} disabled={mergeSubmitting}>
                            {mergeSubmitting ? 'Menggabungkan...' : 'Gabungkan Aturan'}
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Contextual Help Dialog */}
            <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Contoh Penggunaan Kamus Data</DialogTitle>
                        <DialogDescription>
                            Aturan yang telah disetujui Admin akan otomatis digunakan pada unggahan laporan berikutnya.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 text-xs text-[var(--haluva-muted-text)]">
                        <div className="rounded-lg border border-[var(--haluva-border)] p-3">
                            <p className="font-semibold text-[var(--haluva-text-color)]">1. Aturan Nama Kolom</p>
                            <p className="mt-1">
                                <span className="font-mono">Nama PT</span>,{' '}
                                <span className="font-mono">Nama Perusahaan</span>,{' '}
                                <span className="font-mono">Nama Penyewa</span> →{' '}
                                <strong className="text-[var(--haluva-text-color)]">Nama Tenant</strong>
                            </p>
                        </div>
                        <div className="rounded-lg border border-[var(--haluva-border)] p-3">
                            <p className="font-semibold text-[var(--haluva-text-color)]">2. Aturan Nilai Data</p>
                            <p className="mt-1">
                                Pada kolom <strong>Kabupaten/Kota</strong>:{' '}
                                <span className="font-mono">Kab. Malang</span>,{' '}
                                <span className="font-mono">Kab Malang</span> →{' '}
                                <strong className="text-[var(--haluva-text-color)]">Kabupaten Malang</strong>
                            </p>
                        </div>
                    </div>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setHelpOpen(false)}>
                            Tutup
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
