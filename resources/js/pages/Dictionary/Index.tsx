import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, router, useForm } from '@inertiajs/react';
import { AlertTriangle, Check, FolderPlus, Layers, Lock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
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
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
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

function getStatusMeta(status: string) {
    return (
        STATUS_OPTIONS.find((s) => s.value === status) ?? {
            value: status,
            label: status === 'pending' ? 'Menunggu' : status,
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
                actions={
                    <>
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
                            Tambah Kategori Kolom
                        </HaluvaButton>
                        <HaluvaButton size="md" variant="primary" onClick={() => openCreateSuggestion()}>
                            <Plus className="size-3.5" />
                            Tambah Kamus Saran
                        </HaluvaButton>
                    </>
                }
            />

            {/* Tab Switcher + Contextual Example */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--haluva-border)] pb-3">
                    <HaluvaButton
                        size="md"
                        variant={activeTab === 'suggestions' ? 'primary' : 'secondary'}
                        onClick={() => setActiveTab('suggestions')}
                    >
                        Kamus Saran (Pencocokan Otomatis)
                        <HaluvaBadge variant="neutral" className="ml-1.5">
                            {suggestions.length}
                        </HaluvaBadge>
                    </HaluvaButton>
                    <HaluvaButton
                        size="md"
                        variant={activeTab === 'business' ? 'primary' : 'secondary'}
                        onClick={() => setActiveTab('business')}
                    >
                        Kamus Data Bisnis (Kolom Standar)
                        <HaluvaBadge variant="neutral" className="ml-1.5">
                            {mergedCategories.length}
                        </HaluvaBadge>
                    </HaluvaButton>
                </div>

                <div className="rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] px-3.5 py-2.5 text-xs text-[var(--haluva-muted-text)]">
                    {activeTab === 'suggestions' ? (
                        <p>
                            <span className="font-semibold text-[var(--haluva-text-color)]">Contoh penggunaan:</span>{' '}
                            <span className="font-mono">Nama PT</span>,{' '}
                            <span className="font-mono">Nama Perusahaan</span>, dan{' '}
                            <span className="font-mono">Nama Penyewa</span> dapat dikenali sebagai{' '}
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

                {/* Filter & Search Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                    <HaluvaInput
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari kolom atau istilah..."
                        aria-label="Cari kolom atau istilah kamus"
                        leading={<Search />}
                        fieldClassName="w-full sm:w-64"
                    />

                    <SearchableSelect
                        value={columnFilter}
                        onValueChange={(val) => applyFilters(val, statusFilter, scopeFilter)}
                        pinnedOptions={[{ value: 'all', label: 'Semua Kolom Standar' }]}
                        options={categoryOptions}
                        limit={100}
                        placeholder="Semua Kolom Standar"
                        searchPlaceholder="Cari kolom..."
                        className="w-60"
                    />

                    {activeTab === 'suggestions' && (
                        <>
                            <SearchableSelect
                                value={statusFilter}
                                onValueChange={(val) => applyFilters(columnFilter, val, scopeFilter)}
                                pinnedOptions={[{ value: 'all', label: 'Semua Status' }]}
                                options={STATUS_SELECT_OPTIONS}
                                placeholder="Semua Status"
                                searchPlaceholder="Cari status..."
                                className="w-48"
                            />

                            <SearchableSelect
                                value={scopeFilter}
                                onValueChange={(val) => applyFilters(columnFilter, statusFilter, val)}
                                pinnedOptions={[{ value: 'all', label: 'Semua Cakupan' }]}
                                options={SCOPE_OPTIONS}
                                placeholder="Semua Cakupan"
                                searchPlaceholder="Cari cakupan..."
                                className="w-44"
                            />
                        </>
                    )}

                    {(searchQuery || columnFilter !== 'all' || statusFilter !== 'all' || scopeFilter !== 'all') && (
                        <HaluvaButton
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setSearchQuery('');
                                applyFilters('all', 'all', 'all');
                            }}
                        >
                            Reset Filter
                        </HaluvaButton>
                    )}
                </div>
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
                groupedCategories.length === 0 ? (
                    <HaluvaCard>
                        <HaluvaEmptyState
                            title={
                                mergedCategories.length === 0 ? 'Belum ada kolom standar' : 'Pencarian tidak ditemukan'
                            }
                            description={
                                mergedCategories.length === 0
                                    ? 'Belum ada kategori kolom bisnis yang terdaftar.'
                                    : 'Tidak ada kolom standar yang cocok dengan pencarian atau filter.'
                            }
                        />
                    </HaluvaCard>
                ) : (
                    <HaluvaDataGrid
                        label="Daftar Kolom Standar Bisnis"
                        footer={
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {groupedCategories.length} kolom standar bisnis
                            </HaluvaText>
                        }
                    >
                        <thead>
                            <tr>
                                <th scope="col">Kode Kolom</th>
                                <th scope="col">Nama Kolom</th>
                                <th scope="col">Status Pemakaian</th>
                                <th scope="col">Jumlah Aturan Saran</th>
                                <th scope="col" className="haluva-data-grid__actions">
                                    Aksi
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {groupedCategories.map((cat) => {
                                const inActive = Boolean(cat.in_active_template || activeKeySet.has(cat.column_key));
                                const ruleCount = suggestions.filter(
                                    (s) => s.target_column_key === cat.column_key,
                                ).length;
                                return (
                                    <tr key={cat.column_key}>
                                        <td className="font-mono text-xs">{cat.column_key}</td>
                                        <td className="font-medium">{cat.display_label}</td>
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
                                        <td className="text-xs text-[var(--haluva-muted-text)]">
                                            {ruleCount} aturan pencocokan
                                        </td>
                                        <td className="haluva-data-grid__actions">
                                            <HaluvaButton
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    setActiveTab('suggestions');
                                                    applyFilters(cat.column_key, statusFilter, scopeFilter);
                                                }}
                                            >
                                                Lihat Saran
                                            </HaluvaButton>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </HaluvaDataGrid>
                )
            ) : groupedCategories.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={mergedCategories.length === 0 ? 'Belum ada aturan saran' : 'Pencarian tidak ditemukan'}
                        description={
                            mergedCategories.length === 0
                                ? 'Belum ada kategori kolom atau aturan kamus saran.'
                                : 'Tidak ada kamus saran yang cocok dengan pencarian atau filter ini.'
                        }
                    />
                </HaluvaCard>
            ) : (
                <div className="space-y-4">
                    {groupedCategories.map((cat) => {
                        const groupItems = filteredSuggestions.filter((s) => s.target_column_key === cat.column_key);
                        const inActive = Boolean(cat.in_active_template || activeKeySet.has(cat.column_key));
                        const canDeleteCategory = Boolean(cat.id) && !inActive;

                        return (
                            <HaluvaCard
                                key={cat.column_key}
                                className="[&_.haluva-card__body]:p-0"
                                header={
                                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Layers className="size-4 text-[var(--haluva-action)]" />
                                            <HaluvaText as="h3" variant="label" className="font-semibold">
                                                {cat.display_label}
                                            </HaluvaText>
                                            <HaluvaBadge variant="neutral" appearance="outline" className="font-mono">
                                                {cat.column_key}
                                            </HaluvaBadge>
                                            <HaluvaBadge variant="neutral">{groupItems.length} pemetaan</HaluvaBadge>
                                            {inActive && (
                                                <HaluvaBadge variant="success" className="gap-1">
                                                    <Lock className="size-3" />
                                                    Dipakai Templat Aktif
                                                </HaluvaBadge>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <HaluvaButton
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => openCreateSuggestion(cat.column_key)}
                                            >
                                                <Plus className="size-3.5" />
                                                Tambah Saran
                                            </HaluvaButton>
                                            {cat.id && (
                                                <IconTooltip
                                                    label={
                                                        inActive
                                                            ? 'Kategori dipakai oleh templat aktif dan tidak dapat dihapus'
                                                            : `Hapus kategori ${cat.display_label}`
                                                    }
                                                >
                                                    <HaluvaButton
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={!canDeleteCategory}
                                                        onClick={() => deleteCategory(cat)}
                                                        aria-label={`Hapus kategori ${cat.display_label}`}
                                                    >
                                                        <Trash2
                                                            className={
                                                                canDeleteCategory
                                                                    ? 'size-3.5 text-[var(--haluva-danger-text)]'
                                                                    : 'size-3.5 text-[var(--haluva-muted-text)] opacity-40'
                                                            }
                                                        />
                                                    </HaluvaButton>
                                                </IconTooltip>
                                            )}
                                        </div>
                                    </div>
                                }
                            >
                                {groupItems.length === 0 ? (
                                    <div className="px-4 py-6 text-center text-sm text-[var(--haluva-muted-text)]">
                                        {searchQuery || statusFilter !== 'all' || scopeFilter !== 'all'
                                            ? 'Tidak ada aturan pencocokan yang cocok dengan filter pada kolom ini.'
                                            : 'Belum ada istilah dari berkas yang dipetakan ke kolom ini.'}
                                    </div>
                                ) : (
                                    <HaluvaDataGrid
                                        label={`Aturan pencocokan untuk ${cat.display_label}`}
                                        className="rounded-none border-0"
                                    >
                                        <thead>
                                            <tr>
                                                <th scope="col">Istilah dari Berkas</th>
                                                <th scope="col">Kolom Standar</th>
                                                <th scope="col">Cakupan Aturan</th>
                                                <th scope="col">Status</th>
                                                <th scope="col" className="haluva-data-grid__actions">
                                                    Aksi
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {groupItems.map((item) => {
                                                const terms = getEffectiveRawTerms(item);
                                                const statusMeta = getStatusMeta(item.status);
                                                const itemScope = getSuggestionScope(item);
                                                const conflictingHits =
                                                    conflictAnalysis.suggestionConflicts.get(item.id) ?? [];

                                                return (
                                                    <tr
                                                        key={item.id}
                                                        className={
                                                            conflictingHits.length > 0
                                                                ? 'bg-[var(--haluva-caution-surface)]/60'
                                                                : undefined
                                                        }
                                                    >
                                                        <td>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {terms.map((term) => (
                                                                    <HaluvaBadge
                                                                        key={term}
                                                                        variant={
                                                                            conflictingHits.includes(term)
                                                                                ? 'caution'
                                                                                : 'neutral'
                                                                        }
                                                                        appearance={
                                                                            conflictingHits.includes(term)
                                                                                ? 'soft'
                                                                                : 'outline'
                                                                        }
                                                                        className="font-mono"
                                                                    >
                                                                        {term}
                                                                    </HaluvaBadge>
                                                                ))}
                                                            </div>
                                                        </td>
                                                        <td className="text-xs font-medium">
                                                            {itemScope === 'value' ? (
                                                                <HaluvaBadge
                                                                    variant="info"
                                                                    appearance="soft"
                                                                    className="font-mono"
                                                                >
                                                                    {item.source_term}
                                                                </HaluvaBadge>
                                                            ) : (
                                                                <span className="font-mono text-[var(--haluva-muted-text)]">
                                                                    {item.target_column_key}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="whitespace-nowrap">
                                                            <HaluvaBadge
                                                                variant={itemScope === 'value' ? 'info' : 'neutral'}
                                                            >
                                                                {itemScope === 'value' ? 'Nilai Data' : 'Nama Kolom'}
                                                            </HaluvaBadge>
                                                        </td>
                                                        <td>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <HaluvaBadge variant={statusMeta.variant}>
                                                                    {statusMeta.label}
                                                                </HaluvaBadge>
                                                                {conflictingHits.length > 0 && (
                                                                    <HaluvaBadge variant="caution">
                                                                        Konflik Aturan
                                                                    </HaluvaBadge>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="haluva-data-grid__actions">
                                                            <div className="inline-flex justify-end gap-1">
                                                                {item.status !== 'approved' && (
                                                                    <IconTooltip label="Setujui aturan saran">
                                                                        <HaluvaButton
                                                                            variant="ghost"
                                                                            size="sm"
                                                                            onClick={() =>
                                                                                updateSuggestionStatus(item, 'approved')
                                                                            }
                                                                            aria-label={`Setujui ${terms[0] ?? item.source_term}`}
                                                                        >
                                                                            <Check className="size-3.5 text-emerald-700" />
                                                                        </HaluvaButton>
                                                                    </IconTooltip>
                                                                )}
                                                                <IconTooltip label="Edit aturan saran">
                                                                    <HaluvaButton
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        onClick={() => openEditSuggestion(item)}
                                                                        aria-label={`Edit ${terms[0] ?? item.source_term}`}
                                                                    >
                                                                        <Pencil className="size-3.5" />
                                                                    </HaluvaButton>
                                                                </IconTooltip>
                                                                <IconTooltip label="Hapus aturan saran">
                                                                    <HaluvaButton
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        onClick={() =>
                                                                            router.delete(
                                                                                `/dictionary/suggestions/${item.id}`,
                                                                                { preserveScroll: true },
                                                                            )
                                                                        }
                                                                        aria-label={`Hapus ${terms[0] ?? item.source_term}`}
                                                                    >
                                                                        <Trash2 className="size-3.5 text-[var(--haluva-danger-text)]" />
                                                                    </HaluvaButton>
                                                                </IconTooltip>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </HaluvaDataGrid>
                                )}
                            </HaluvaCard>
                        );
                    })}
                </div>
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
