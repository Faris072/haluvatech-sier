import { Head, router, useForm } from '@inertiajs/react';
import { BookOpen, Check, Layers, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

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
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { type DataDictionaryTemplate, ENTITY_TYPE_LABELS, type Instansi, type SuggestionDictionary } from '@/types';

type SuggestionStatusValue = 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled' | 'pending';

type SuggestionItem = Omit<SuggestionDictionary, 'status' | 'entity_type'> & {
    entity_type: string;
    raw_terms?: string[] | null;
    status: SuggestionStatusValue;
};

interface DictionaryIndexProps {
    templates: DataDictionaryTemplate[];
    suggestions: SuggestionItem[];
    instansis: Instansi[];
    entityTypes?: string[];
    filters?: {
        entity_type?: string;
        status?: string;
    };
}

const DEFAULT_ENTITY_TYPES = ['tenant', 'aset', 'lokasi', 'utilitas'];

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

function formatEntityLabel(type: string): string {
    const known = (ENTITY_TYPE_LABELS as Record<string, string>)[type];
    if (known) return known;
    return type.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function getStatusMeta(status: string) {
    return (
        STATUS_OPTIONS.find((s) => s.value === status) ?? {
            value: status,
            label: status === 'pending' ? 'Menunggu' : status,
            variant: 'outline' as const,
        }
    );
}

function getEffectiveRawTerms(item: SuggestionItem): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const t of [...(item.raw_terms ?? []), item.source_term]) {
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

export default function Index({ templates, suggestions, instansis, entityTypes, filters }: DictionaryIndexProps) {
    const availableEntities = entityTypes && entityTypes.length > 0 ? entityTypes : DEFAULT_ENTITY_TYPES;

    const [entityFilter, setEntityFilter] = useState<string>(filters?.entity_type ?? 'all');
    const [statusFilter, setStatusFilter] = useState<string>(filters?.status ?? 'all');
    const [suggestionDialogOpen, setSuggestionDialogOpen] = useState(false);
    const [editingSuggestion, setEditingSuggestion] = useState<SuggestionItem | null>(null);
    const [rawTermInput, setRawTermInput] = useState('');

    const suggestionForm = useForm({
        entity_type: availableEntities[0] ?? 'tenant',
        raw_terms: [] as string[],
        target_column_key: '',
        instansi_id: 'none',
        status: 'approved' as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled',
    });

    const filteredSuggestions = suggestions.filter((s) => {
        if (entityFilter !== 'all' && s.entity_type !== entityFilter) return false;
        if (statusFilter !== 'all' && s.status !== statusFilter) return false;
        return true;
    });

    const groupedEntities = (entityFilter === 'all' ? availableEntities : [entityFilter]).filter((et) =>
        filteredSuggestions.some((s) => s.entity_type === et),
    );

    const activeColumnsForForm = templates
        .filter((t) => t.entity_type === suggestionForm.data.entity_type)
        .flatMap((t) => t.columns ?? []);

    const columnLabelByEntityAndKey = new Map<string, string>();
    for (const tpl of templates) {
        for (const col of tpl.columns ?? []) {
            columnLabelByEntityAndKey.set(`${tpl.entity_type}:${col.column_key}`, col.display_label);
        }
    }

    const applyFilters = (nextEntity: string, nextStatus: string) => {
        setEntityFilter(nextEntity);
        setStatusFilter(nextStatus);
        router.get(
            '/dictionary',
            {
                entity_type: nextEntity !== 'all' ? nextEntity : undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const openCreateSuggestion = () => {
        setEditingSuggestion(null);
        setRawTermInput('');
        suggestionForm.setData({
            entity_type: entityFilter !== 'all' ? entityFilter : (availableEntities[0] ?? 'tenant'),
            raw_terms: [],
            target_column_key: '',
            instansi_id: 'none',
            status: 'approved',
        });
        suggestionForm.clearErrors();
        setSuggestionDialogOpen(true);
    };

    const openEditSuggestion = (item: SuggestionItem) => {
        setEditingSuggestion(item);
        setRawTermInput('');
        const normalizedStatus =
            item.status === 'pending'
                ? 'ambiguous'
                : (item.status as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled');
        suggestionForm.setData({
            entity_type: item.entity_type,
            raw_terms: getEffectiveRawTerms(item),
            target_column_key: item.target_column_key,
            instansi_id: item.instansi_id ? String(item.instansi_id) : 'none',
            status: normalizedStatus,
        });
        suggestionForm.clearErrors();
        setSuggestionDialogOpen(true);
    };

    const addRawTermChips = () => {
        if (!rawTermInput.trim()) return;
        const next = parseRawTermsInput(rawTermInput, suggestionForm.data.raw_terms);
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

        const payload = {
            entity_type: suggestionForm.data.entity_type,
            source_term: terms[0] ?? '',
            raw_terms: terms,
            target_column_key: suggestionForm.data.target_column_key,
            instansi_id: suggestionForm.data.instansi_id === 'none' ? null : Number(suggestionForm.data.instansi_id),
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

    const updateSuggestionStatus = (item: SuggestionItem, status: string) => {
        router.post(`/dictionary/suggestions/${item.id}/approve`, { status }, { preserveScroll: true });
    };

    return (
        <AppLayout title="Kamus Data & Kamus Saran">
            <Head title="Kamus Data & Kamus Saran" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <BookOpen className="size-5 text-primary" />
                            Kamus Data &amp; Kamus Saran
                        </CardTitle>
                        <CardDescription>
                            Pemetaan beberapa istilah header sumber (raw terms) ke istilah kolom standar Master Data
                            secara case-insensitive.
                        </CardDescription>
                    </div>
                    <Button size="sm" onClick={openCreateSuggestion}>
                        <Plus className="size-4" />
                        Tambah Kamus Saran
                    </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant={entityFilter === 'all' ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => applyFilters('all', statusFilter)}
                        >
                            Semua Entitas
                        </Button>
                        {availableEntities.map((type) => (
                            <Button
                                key={type}
                                variant={entityFilter === type ? 'default' : 'outline'}
                                size="sm"
                                onClick={() => applyFilters(type, statusFilter)}
                            >
                                {formatEntityLabel(type)}
                            </Button>
                        ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant={statusFilter === 'all' ? 'secondary' : 'ghost'}
                            size="sm"
                            onClick={() => applyFilters(entityFilter, 'all')}
                        >
                            Semua Status
                        </Button>
                        {STATUS_OPTIONS.map((opt) => (
                            <Button
                                key={opt.value}
                                variant={statusFilter === opt.value ? 'secondary' : 'ghost'}
                                size="sm"
                                onClick={() => applyFilters(entityFilter, opt.value)}
                            >
                                {opt.label}
                            </Button>
                        ))}
                    </div>
                </CardContent>
            </Card>

            {filteredSuggestions.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-muted-foreground">
                        Belum ada data kamus saran untuk filter ini.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {groupedEntities.map((entity) => {
                        const groupItems = filteredSuggestions.filter((s) => s.entity_type === entity);
                        return (
                            <Card key={entity}>
                                <CardHeader className="pb-3">
                                    <div className="flex items-center gap-2">
                                        <Layers className="size-4 text-primary" />
                                        <CardTitle className="text-base">{formatEntityLabel(entity)}</CardTitle>
                                        <Badge variant="secondary">{groupItems.length} entri</Badge>
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Istilah Sumber (Raw Terms)</TableHead>
                                                <TableHead>Istilah Standar (Target)</TableHead>
                                                <TableHead>Kawasan / Instansi</TableHead>
                                                <TableHead>Status</TableHead>
                                                <TableHead className="text-right">Aksi</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {groupItems.map((item) => {
                                                const terms = getEffectiveRawTerms(item);
                                                const statusMeta = getStatusMeta(item.status);
                                                const targetLabel = columnLabelByEntityAndKey.get(
                                                    `${item.entity_type}:${item.target_column_key}`,
                                                );

                                                return (
                                                    <TableRow key={item.id}>
                                                        <TableCell>
                                                            <div className="flex flex-wrap gap-1.5">
                                                                {terms.map((term) => (
                                                                    <Badge
                                                                        key={term}
                                                                        variant="outline"
                                                                        className="font-mono text-xs"
                                                                    >
                                                                        {term}
                                                                    </Badge>
                                                                ))}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell>
                                                            <div className="font-mono text-xs font-medium">
                                                                {item.target_column_key}
                                                            </div>
                                                            {targetLabel && (
                                                                <div className="text-xs text-muted-foreground">
                                                                    {targetLabel}
                                                                </div>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground">
                                                            {item.instansi ? item.instansi.code : 'Global'}
                                                        </TableCell>
                                                        <TableCell>
                                                            <Badge variant={statusMeta.variant}>
                                                                {statusMeta.label}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <div className="flex justify-end gap-1">
                                                                {item.status !== 'approved' && (
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        onClick={() =>
                                                                            updateSuggestionStatus(item, 'approved')
                                                                        }
                                                                        aria-label={`Setujui ${terms[0] ?? item.source_term}`}
                                                                    >
                                                                        <Check className="size-4 text-emerald-600" />
                                                                    </Button>
                                                                )}
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openEditSuggestion(item)}
                                                                    aria-label={`Edit ${terms[0] ?? item.source_term}`}
                                                                >
                                                                    <Pencil className="size-4" />
                                                                </Button>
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
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            )}

            <Dialog open={suggestionDialogOpen} onOpenChange={setSuggestionDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editingSuggestion ? 'Edit Kamus Saran' : 'Tambah Kamus Saran'}</DialogTitle>
                        <DialogDescription>
                            Petakan satu atau beberapa istilah header sumber ke satu key kolom standar (pencocokan
                            case-insensitive).
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitSuggestion} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Entitas</Label>
                                <Select
                                    value={suggestionForm.data.entity_type}
                                    onValueChange={(v) => suggestionForm.setData('entity_type', v)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {availableEntities.map((type) => (
                                            <SelectItem key={type} value={type}>
                                                {formatEntityLabel(type)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label>Status</Label>
                                <Select
                                    value={suggestionForm.data.status}
                                    onValueChange={(v) =>
                                        suggestionForm.setData(
                                            'status',
                                            v as 'approved' | 'ai_suggested' | 'ambiguous' | 'disabled',
                                        )
                                    }
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {STATUS_OPTIONS.map((opt) => (
                                            <SelectItem key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="sug-raw-terms">Istilah Sumber / Raw Terms (pisahkan koma)</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="sug-raw-terms"
                                    value={rawTermInput}
                                    onChange={(e) => setRawTermInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            addRawTermChips();
                                        }
                                    }}
                                    placeholder="Nama Perusahaan, PT / CV, tenant_name"
                                />
                                <Button type="button" variant="outline" onClick={addRawTermChips}>
                                    Tambah
                                </Button>
                            </div>
                            {suggestionForm.data.raw_terms.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                    {suggestionForm.data.raw_terms.map((term) => (
                                        <Badge key={term} variant="secondary" className="gap-1 font-mono text-xs">
                                            {term}
                                            <button
                                                type="button"
                                                onClick={() => removeRawTermChip(term)}
                                                aria-label={`Hapus istilah ${term}`}
                                            >
                                                <X className="size-3" />
                                            </button>
                                        </Badge>
                                    ))}
                                </div>
                            )}
                            {suggestionForm.errors.raw_terms && (
                                <p className="text-xs text-destructive">{suggestionForm.errors.raw_terms}</p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="sug-target">Key Kolom Standar Target</Label>
                            <Input
                                id="sug-target"
                                value={suggestionForm.data.target_column_key}
                                onChange={(e) => suggestionForm.setData('target_column_key', e.target.value)}
                                placeholder="nama_tenant"
                                list="target-column-options"
                                required
                            />
                            <datalist id="target-column-options">
                                {activeColumnsForForm.map((col) => (
                                    <option key={col.id} value={col.column_key}>
                                        {col.display_label}
                                    </option>
                                ))}
                            </datalist>
                            {suggestionForm.errors.target_column_key && (
                                <p className="text-xs text-destructive">{suggestionForm.errors.target_column_key}</p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label>Kawasan / Instansi (Opsional)</Label>
                            <Select
                                value={suggestionForm.data.instansi_id}
                                onValueChange={(v) => suggestionForm.setData('instansi_id', v)}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">Berlaku Global (Semua Kawasan / Instansi)</SelectItem>
                                    {instansis.map((ins) => (
                                        <SelectItem key={ins.id} value={String(ins.id)}>
                                            {ins.code} — {ins.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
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
