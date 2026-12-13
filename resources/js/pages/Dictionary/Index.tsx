import { Head, router, useForm } from '@inertiajs/react';
import {
    AlertTriangle,
    BookOpen,
    Check,
    FolderPlus,
    Layers,
    Lock,
    Pencil,
    Plus,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
    variant: 'success' | 'secondary' | 'warning' | 'outline';
}[] = [
    { value: 'approved', label: 'Disetujui', variant: 'success' },
    { value: 'ai_suggested', label: 'Disarankan AI', variant: 'secondary' },
    { value: 'ambiguous', label: 'Belum Ditentukan / Ambigu', variant: 'warning' },
    { value: 'disabled', label: 'Dinonaktifkan', variant: 'outline' },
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
            variant: 'outline' as const,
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

            <Card>
                <CardHeader className="space-y-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle className="flex items-center gap-2">
                                <BookOpen className="size-5 text-primary" />
                                Kamus Data Bisnis &amp; Kamus Saran
                            </CardTitle>
                            <CardDescription className="mt-1">
                                {activeTab === 'suggestions'
                                    ? 'Atur istilah yang memiliki arti sama agar sistem dapat mencocokkan nama kolom dari berbagai divisi secara otomatis.'
                                    : 'Daftar kolom standar bisnis dari templat dokumen aktif yang menjadi acuan pemetaan data divisi.'}
                            </CardDescription>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    categoryForm.reset();
                                    categoryForm.clearErrors();
                                    setCategoryDialogOpen(true);
                                }}
                            >
                                <FolderPlus className="size-4" />
                                Tambah Kategori Kolom
                            </Button>
                            <Button size="sm" onClick={() => openCreateSuggestion()}>
                                <Plus className="size-4" />
                                Tambah Kamus Saran
                            </Button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-b pb-3">
                        <Button
                            type="button"
                            size="sm"
                            variant={activeTab === 'suggestions' ? 'default' : 'outline'}
                            onClick={() => setActiveTab('suggestions')}
                        >
                            Kamus Saran (Pencocokan Otomatis)
                            <Badge variant="secondary" className="ml-1.5">
                                {suggestions.length}
                            </Badge>
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={activeTab === 'business' ? 'default' : 'outline'}
                            onClick={() => setActiveTab('business')}
                        >
                            Kamus Data Bisnis (Kolom Standar)
                            <Badge variant="secondary" className="ml-1.5">
                                {mergedCategories.length}
                            </Badge>
                        </Button>
                    </div>

                    <div className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                        {activeTab === 'suggestions' ? (
                            <p>
                                <span className="font-semibold text-foreground">Contoh penggunaan:</span>{' '}
                                <span className="font-mono">Nama PT</span>,{' '}
                                <span className="font-mono">Nama Perusahaan</span>, dan{' '}
                                <span className="font-mono">Nama Penyewa</span> dapat dikenali sebagai{' '}
                                <span className="font-semibold text-foreground">Nama Tenant</span> (cakupan{' '}
                                <em>Nama Kolom</em>), atau <span className="font-mono">Kab. Malang</span> dikenali
                                sebagai <span className="font-mono">Kabupaten Malang</span> (cakupan <em>Nilai Data</em>
                                ).
                            </p>
                        ) : (
                            <p>
                                <span className="font-semibold text-foreground">Fungsi Kamus Data Bisnis:</span>{' '}
                                Menyediakan daftar kode dan nama kolom standar yang digunakan sebagai target pemetaan
                                pada saat divisi mengunggah laporan.
                            </p>
                        )}
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full sm:w-64">
                            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Cari kolom atau istilah..."
                                className="pl-9"
                            />
                        </div>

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
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setSearchQuery('');
                                    applyFilters('all', 'all', 'all');
                                }}
                            >
                                Reset Filter
                            </Button>
                        )}
                    </div>
                </CardContent>
            </Card>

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
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Daftar Kolom Standar Bisnis</CardTitle>
                        <CardDescription>
                            Acuan kode kolom, nama kolom, dan jumlah aturan pencocokan yang terhubung.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Kode Kolom</TableHead>
                                    <TableHead>Nama Kolom</TableHead>
                                    <TableHead>Status Pemakaian</TableHead>
                                    <TableHead>Jumlah Aturan Saran</TableHead>
                                    <TableHead className="text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {groupedCategories.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                                            {mergedCategories.length === 0
                                                ? 'Belum ada kategori kolom bisnis yang terdaftar.'
                                                : 'Tidak ada kolom standar yang cocok dengan pencarian atau filter.'}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    groupedCategories.map((cat) => {
                                        const inActive = Boolean(
                                            cat.in_active_template || activeKeySet.has(cat.column_key),
                                        );
                                        const ruleCount = suggestions.filter(
                                            (s) => s.target_column_key === cat.column_key,
                                        ).length;
                                        return (
                                            <TableRow key={cat.column_key}>
                                                <TableCell className="font-mono text-xs">{cat.column_key}</TableCell>
                                                <TableCell className="font-medium">{cat.display_label}</TableCell>
                                                <TableCell>
                                                    {inActive ? (
                                                        <Badge variant="success" className="gap-1">
                                                            <Lock className="size-3" />
                                                            Dipakai Templat Aktif
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="secondary">Kategori Tambahan</Badge>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm text-muted-foreground">
                                                    {ruleCount} aturan pencocokan
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => {
                                                            setActiveTab('suggestions');
                                                            applyFilters(cat.column_key, statusFilter, scopeFilter);
                                                        }}
                                                    >
                                                        Lihat Saran
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            ) : groupedCategories.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-muted-foreground">
                        {mergedCategories.length === 0
                            ? 'Belum ada kategori kolom atau aturan kamus saran.'
                            : 'Tidak ada kamus saran yang cocok dengan pencarian atau filter ini.'}
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {groupedCategories.map((cat) => {
                        const groupItems = filteredSuggestions.filter((s) => s.target_column_key === cat.column_key);
                        const inActive = Boolean(cat.in_active_template || activeKeySet.has(cat.column_key));
                        const canDeleteCategory = Boolean(cat.id) && !inActive;

                        return (
                            <Card key={cat.column_key}>
                                <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Layers className="size-4 text-primary" />
                                        <CardTitle className="text-base">{cat.display_label}</CardTitle>
                                        <Badge variant="outline" className="font-mono text-xs">
                                            {cat.column_key}
                                        </Badge>
                                        <Badge variant="secondary">{groupItems.length} pemetaan</Badge>
                                        {inActive && (
                                            <Badge variant="success" className="gap-1">
                                                <Lock className="size-3" />
                                                Dipakai Templat Aktif
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => openCreateSuggestion(cat.column_key)}
                                        >
                                            <Plus className="size-4" />
                                            Tambah Saran
                                        </Button>
                                        {cat.id && (
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                disabled={!canDeleteCategory}
                                                onClick={() => deleteCategory(cat)}
                                                title={
                                                    inActive
                                                        ? 'Kategori dipakai oleh template aktif dan tidak dapat dihapus'
                                                        : `Hapus kategori ${cat.display_label}`
                                                }
                                                aria-label={`Hapus kategori ${cat.display_label}`}
                                            >
                                                <Trash2
                                                    className={
                                                        canDeleteCategory
                                                            ? 'size-4 text-destructive'
                                                            : 'size-4 text-muted-foreground opacity-40'
                                                    }
                                                />
                                            </Button>
                                        )}
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Istilah dari Berkas</TableHead>
                                                <TableHead>Kolom Standar</TableHead>
                                                <TableHead>Cakupan Aturan</TableHead>
                                                <TableHead>Status</TableHead>
                                                <TableHead className="text-right">Aksi</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {groupItems.length === 0 ? (
                                                <TableRow>
                                                    <TableCell
                                                        colSpan={5}
                                                        className="py-6 text-center text-muted-foreground"
                                                    >
                                                        {searchQuery || statusFilter !== 'all' || scopeFilter !== 'all'
                                                            ? 'Tidak ada aturan pencocokan yang cocok dengan filter pada kolom ini.'
                                                            : 'Belum ada istilah dari berkas yang dipetakan ke kolom ini.'}
                                                    </TableCell>
                                                </TableRow>
                                            ) : (
                                                groupItems.map((item) => {
                                                    const terms = getEffectiveRawTerms(item);
                                                    const statusMeta = getStatusMeta(item.status);
                                                    const itemScope = getSuggestionScope(item);
                                                    const conflictingHits =
                                                        conflictAnalysis.suggestionConflicts.get(item.id) ?? [];

                                                    return (
                                                        <TableRow
                                                            key={item.id}
                                                            className={
                                                                conflictingHits.length > 0
                                                                    ? 'bg-orange-50/50 dark:bg-orange-950/15'
                                                                    : undefined
                                                            }
                                                        >
                                                            <TableCell>
                                                                <div className="flex flex-wrap gap-1.5">
                                                                    {terms.map((term) => (
                                                                        <Badge
                                                                            key={term}
                                                                            variant={
                                                                                conflictingHits.includes(term)
                                                                                    ? 'orange'
                                                                                    : 'outline'
                                                                            }
                                                                            className="font-mono text-xs"
                                                                        >
                                                                            {term}
                                                                        </Badge>
                                                                    ))}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell className="text-xs font-medium">
                                                                {itemScope === 'value' ? (
                                                                    <Badge variant="default" className="font-mono">
                                                                        {item.source_term}
                                                                    </Badge>
                                                                ) : (
                                                                    <span className="font-mono text-muted-foreground">
                                                                        {item.target_column_key}
                                                                    </span>
                                                                )}
                                                            </TableCell>
                                                            <TableCell className="whitespace-nowrap">
                                                                <Badge
                                                                    variant={
                                                                        itemScope === 'value' ? 'secondary' : 'outline'
                                                                    }
                                                                >
                                                                    {itemScope === 'value'
                                                                        ? 'Nilai Data'
                                                                        : 'Nama Kolom'}
                                                                </Badge>
                                                            </TableCell>
                                                            <TableCell>
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <Badge variant={statusMeta.variant}>
                                                                        {statusMeta.label}
                                                                    </Badge>
                                                                    {conflictingHits.length > 0 && (
                                                                        <Badge variant="orange">Konflik Aturan</Badge>
                                                                    )}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell className="text-right">
                                                                <div className="flex justify-end gap-1">
                                                                    {item.status !== 'approved' && (
                                                                        <IconTooltip label="Setujui aturan saran">
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                onClick={() =>
                                                                                    updateSuggestionStatus(
                                                                                        item,
                                                                                        'approved',
                                                                                    )
                                                                                }
                                                                                aria-label={`Setujui ${terms[0] ?? item.source_term}`}
                                                                            >
                                                                                <Check className="size-4 text-emerald-600" />
                                                                            </Button>
                                                                        </IconTooltip>
                                                                    )}
                                                                    <IconTooltip label="Edit aturan saran">
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            onClick={() => openEditSuggestion(item)}
                                                                            aria-label={`Edit ${terms[0] ?? item.source_term}`}
                                                                        >
                                                                            <Pencil className="size-4" />
                                                                        </Button>
                                                                    </IconTooltip>
                                                                    <IconTooltip label="Hapus aturan saran">
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            onClick={() =>
                                                                                router.delete(
                                                                                    `/dictionary/suggestions/${item.id}`,
                                                                                    { preserveScroll: true },
                                                                                )
                                                                            }
                                                                            aria-label={`Hapus ${terms[0] ?? item.source_term}`}
                                                                        >
                                                                            <Trash2 className="size-4 text-destructive" />
                                                                        </Button>
                                                                    </IconTooltip>
                                                                </div>
                                                            </TableCell>
                                                        </TableRow>
                                                    );
                                                })
                                            )}
                                        </TableBody>
                                    </Table>
                                </CardContent>
                            </Card>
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
