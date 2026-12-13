import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCircle2,
    FileSpreadsheet,
    Minus,
    Plus,
    Save,
    Send,
    Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import SubmissionFlowTabs from '@/components/SubmissionFlowTabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { cn } from '@/lib/utils';
import {
    type DataDictionaryColumn,
    type EntityTypeOption,
    formatEntityTypeLabel,
    type ImportBatch,
    type SharedProps,
    type SubmissionRow,
} from '@/types';

interface SubmissionsShowProps {
    batch: ImportBatch;
    columns: DataDictionaryColumn[];
    rows: SubmissionRow[];
    entityTypes?: EntityTypeOption[];
}

const WIZARD_STEPS = [
    { step: 1, title: 'Sumber Data', description: 'Ringkasan kanal & berkas' },
    { step: 2, title: 'Review Kolom', description: 'Pemetaan header ke standar' },
    { step: 3, title: 'Review Value', description: 'Normalisasi & validasi nilai' },
    { step: 4, title: 'Kirim ke PIC Master', description: 'Finalisasi pengajuan' },
] as const;

const SOURCE_LABELS: Record<ImportBatch['source_type'], string> = {
    csv: 'Softfile CSV',
    xlsx: 'Softfile XLSX',
    form: 'Form Standar',
    hardfile: 'Hardfile (OCR)',
    integration: 'Integrasi Aplikasi Divisi',
};

function normalizeKey(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
}

function formatCellValue(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
    return JSON.stringify(v);
}

function buildInitialRowEdits(rows: SubmissionRow[]): Record<number, Record<string, string>> {
    const out: Record<number, Record<string, string>> = {};
    for (const row of rows) {
        const entry: Record<string, string> = {};
        for (const [k, v] of Object.entries(row.raw_data ?? {})) {
            entry[k] = formatCellValue(v);
        }
        out[row.id] = entry;
    }
    return out;
}

export default function Show({ batch, columns, rows, entityTypes }: SubmissionsShowProps) {
    const { props } = usePage<SharedProps>();
    const canSubmit = Boolean(props.auth?.can?.submitData);
    const isDraft = batch.status === 'draft';
    const isEditable = isDraft && canSubmit;
    const headers = useMemo(() => {
        if (batch.source_headers && batch.source_headers.length > 0) {
            return batch.source_headers;
        }
        const firstRow = rows[0];
        return firstRow ? Object.keys(firstRow.raw_data ?? {}) : [];
    }, [batch.source_headers, rows]);

    const [currentStep, setCurrentStep] = useState<number>(() => {
        if (!isDraft) return 4;
        if (batch.wizard_step && batch.wizard_step >= 1 && batch.wizard_step <= 4) {
            return batch.wizard_step;
        }
        return headers.length > 0 ? 2 : 3;
    });

    const [mapping, setMapping] = useState<Record<string, string>>(batch.column_mapping ?? {});
    const [savingMapping, setSavingMapping] = useState(false);
    const [suggestingAI, setSuggestingAI] = useState(false);
    const [confirmingValues, setConfirmingValues] = useState(false);
    const [savingRowId, setSavingRowId] = useState<number | null>(null);
    const [submittingBatch, setSubmittingBatch] = useState(false);
    const [rowFilter, setRowFilter] = useState<'all' | 'flagged'>('all');
    const [rowEdits, setRowEdits] = useState<Record<number, Record<string, string>>>(() => buildInitialRowEdits(rows));

    useEffect(() => {
        setMapping(batch.column_mapping ?? {});
    }, [batch.column_mapping]);

    useEffect(() => {
        setRowEdits(buildInitialRowEdits(rows));
    }, [rows]);

    const columnByKey = useMemo(() => {
        const map: Record<string, DataDictionaryColumn> = {};
        columns.forEach((c) => {
            map[c.column_key] = c;
        });
        return map;
    }, [columns]);

    const columnOptions = useMemo(
        () =>
            columns.map((col) => ({
                value: col.column_key,
                label: `${col.display_label} (${col.column_key})${col.is_required ? ' *' : ''}`,
            })),
        [columns],
    );

    const mappedCount = useMemo(() => headers.filter((h) => Boolean(mapping[h]?.trim())).length, [headers, mapping]);
    const visibleRows = useMemo(
        () => (rowFilter === 'flagged' ? rows.filter((r) => r.validation_status === 'flagged') : rows),
        [rows, rowFilter],
    );

    const getHeaderMatchStatus = (header: string, targetKey: string) => {
        if (!targetKey) {
            return { label: 'Belum Dipetakan', variant: 'warning' as const, isMapped: false };
        }
        const col = columnByKey[targetKey];
        const normHeader = normalizeKey(header);
        const exactMatch =
            normHeader === normalizeKey(targetKey) || (col && normHeader === normalizeKey(col.display_label));
        if (exactMatch) {
            return { label: 'Cocok', variant: 'success' as const, isMapped: true };
        }
        return { label: 'Saran AI', variant: 'secondary' as const, isMapped: true };
    };

    const requestAISuggestions = () => {
        setSuggestingAI(true);
        router.post(
            `/submissions/${batch.id}/ai-suggest`,
            {},
            {
                preserveScroll: true,
                onFinish: () => setSuggestingAI(false),
            },
        );
    };

    const confirmColumnsAndNext = () => {
        setSavingMapping(true);
        router.put(
            `/submissions/${batch.id}/mapping`,
            { column_mapping: mapping },
            {
                preserveScroll: true,
                onSuccess: () => setCurrentStep(3),
                onFinish: () => setSavingMapping(false),
            },
        );
    };

    const acceptAllValueSuggestions = () => {
        setRowEdits((prev) => {
            const next: Record<number, Record<string, string>> = { ...prev };
            for (const row of rows) {
                const current = { ...next[row.id] };
                const suggestions = row.suggested_data ?? {};
                for (const [key, suggestedVal] of Object.entries(suggestions)) {
                    if (suggestedVal !== undefined && suggestedVal !== null && String(suggestedVal).trim() !== '') {
                        current[key] = String(suggestedVal);
                    }
                }
                next[row.id] = current;
            }
            return next;
        });
    };

    const updateCellEdit = (rowId: number, key: string, value: string) => {
        setRowEdits((prev) => ({
            ...prev,
            [rowId]: {
                ...prev[rowId],
                [key]: value,
            },
        }));
    };

    const saveSingleRow = (row: SubmissionRow) => {
        setSavingRowId(row.id);
        router.put(
            `/submissions/${batch.id}/rows/${row.id}`,
            { raw_data: rowEdits[row.id] ?? {} },
            {
                preserveScroll: true,
                onFinish: () => setSavingRowId(null),
            },
        );
    };

    const confirmValuesAndNext = () => {
        setConfirmingValues(true);
        const rowsPayload = rows.map((row) => ({
            id: row.id,
            raw_data: rowEdits[row.id] ?? {},
        }));
        router.post(
            `/submissions/${batch.id}/confirm-values`,
            { rows: rowsPayload },
            {
                preserveScroll: true,
                onSuccess: () => setCurrentStep(4),
                onFinish: () => setConfirmingValues(false),
            },
        );
    };

    const submitToReconciliation = () => {
        setSubmittingBatch(true);
        router.post(
            `/submissions/${batch.id}/submit`,
            {},
            {
                preserveScroll: true,
                onFinish: () => setSubmittingBatch(false),
            },
        );
    };

    const formatErrors = (errs: SubmissionRow['validation_errors']): string => {
        if (!errs) return '';
        if (Array.isArray(errs)) return errs.join('; ');
        return Object.values(errs).join('; ');
    };

    return (
        <AppLayout title={`Wizard Pengajuan #${batch.id}`}>
            <Head title={`Wizard Pengajuan #${batch.id}`} />

            <SubmissionFlowTabs active="status" />

            <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="outline" size="sm" asChild>
                    <Link href="/submissions/status">
                        <ArrowLeft className="size-4" />
                        Kembali ke Daftar
                    </Link>
                </Button>

                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{SOURCE_LABELS[batch.source_type] ?? batch.source_type}</Badge>
                    <Badge variant="secondary">Periode {batch.period_month}</Badge>
                    <Badge variant={batch.flagged_rows > 0 ? 'warning' : 'success'}>
                        {batch.valid_rows}/{batch.total_rows} Valid
                    </Badge>
                </div>
            </div>

            {/* 4-Step Linear Progress Stepper */}
            <Card>
                <CardContent className="py-4">
                    <div className="grid gap-2 sm:grid-cols-4">
                        {WIZARD_STEPS.map((item) => {
                            const isActive = currentStep === item.step;
                            const isCompleted = currentStep > item.step || !isDraft;
                            return (
                                <Button
                                    key={item.step}
                                    type="button"
                                    variant="ghost"
                                    onClick={() => setCurrentStep(item.step)}
                                    className={cn(
                                        'h-auto justify-start gap-3 rounded-lg border p-3 text-left font-normal',
                                        isActive
                                            ? 'border-primary bg-primary/5 hover:bg-primary/10'
                                            : isCompleted
                                              ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/10'
                                              : 'hover:bg-muted/40',
                                    )}
                                >
                                    <div
                                        className={cn(
                                            'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                                            isActive
                                                ? 'bg-primary text-primary-foreground'
                                                : isCompleted
                                                  ? 'bg-emerald-600 text-white'
                                                  : 'bg-muted text-muted-foreground',
                                        )}
                                    >
                                        {isCompleted && !isActive ? <Check className="size-3.5" /> : item.step}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-semibold">{item.title}</p>
                                        <p className="truncate text-[11px] text-muted-foreground">{item.description}</p>
                                    </div>
                                </Button>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>

            {/* Step 1: Sumber Data */}
            {currentStep === 1 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Step 1: Ringkasan Sumber Data</CardTitle>
                        <CardDescription>
                            Pastikan berkas sumber dan template format standar sudah sesuai sebelum meninjau kolom.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Kanal Sumber</p>
                                <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                                    <FileSpreadsheet className="size-4 text-primary" />
                                    {SOURCE_LABELS[batch.source_type] ?? batch.source_type}
                                </p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Nama Berkas / Sumber</p>
                                <p className="mt-1 truncate text-sm font-medium">
                                    {batch.file_name || 'Input Form Standar'}
                                </p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Template Standar</p>
                                <p className="mt-1 truncate text-sm font-medium">
                                    {batch.template?.name ?? formatEntityTypeLabel(batch.entity_type, entityTypes)}
                                </p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Total Baris</p>
                                <p className="mt-1 text-sm font-medium">{batch.total_rows} baris data</p>
                            </div>
                        </div>

                        <div className="flex justify-end">
                            <Button onClick={() => setCurrentStep(2)}>
                                Lanjut ke Review Kolom
                                <ArrowRight className="size-4" />
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Step 2: Review Kolom (GitHub Diff Style) */}
            {currentStep === 2 && (
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <CardTitle className="text-base">Step 2: Review Kolom (GitHub Diff)</CardTitle>
                                <Badge variant={mappedCount === headers.length ? 'success' : 'secondary'}>
                                    {mappedCount}/{headers.length} Terpetakan
                                </Badge>
                            </div>
                            <CardDescription>
                                Bandingkan header asli dari sumber data (kiri) dengan kolom format standar / saran AI
                                (kanan).
                            </CardDescription>
                        </div>
                        {isEditable && (
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={requestAISuggestions}
                                    disabled={suggestingAI}
                                >
                                    <Sparkles className="size-4" />
                                    {suggestingAI ? 'Memproses AI...' : 'Saran Mapping AI'}
                                </Button>
                                <Button size="sm" onClick={confirmColumnsAndNext} disabled={savingMapping}>
                                    <Save className="size-4" />
                                    {savingMapping ? 'Menyimpan...' : 'Konfirmasi Kolom & Lanjut'}
                                </Button>
                            </div>
                        )}
                    </CardHeader>

                    <CardContent className="space-y-3">
                        {headers.length === 0 ? (
                            <p className="py-8 text-center text-sm text-muted-foreground">
                                Tidak ada header kolom sumber untuk dipetakan.
                            </p>
                        ) : (
                            <div className="overflow-hidden rounded-lg border">
                                <div className="grid grid-cols-12 border-b bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground">
                                    <div className="col-span-5">- Header Asli File</div>
                                    <div className="col-span-2 text-center">Status</div>
                                    <div className="col-span-5">+ Kolom Standar / Saran AI</div>
                                </div>
                                <div className="divide-y">
                                    {headers.map((header) => {
                                        const targetKey = mapping[header] ?? '';
                                        const statusMeta = getHeaderMatchStatus(header, targetKey);

                                        return (
                                            <div
                                                key={header}
                                                className="grid grid-cols-1 items-center gap-2 p-2.5 md:grid-cols-12"
                                            >
                                                <div className="md:col-span-5">
                                                    <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50/70 px-3 py-2 font-mono text-xs text-rose-950 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-200">
                                                        <Minus className="size-3.5 shrink-0 text-rose-600" />
                                                        <span className="truncate">{header}</span>
                                                    </div>
                                                </div>

                                                <div className="flex justify-center md:col-span-2">
                                                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                                                </div>

                                                <div className="md:col-span-5">
                                                    <div
                                                        className={cn(
                                                            'flex items-center gap-2 rounded-md border px-2 py-1',
                                                            statusMeta.isMapped
                                                                ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/40 dark:bg-emerald-950/20'
                                                                : 'border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20',
                                                        )}
                                                    >
                                                        <Plus
                                                            className={cn(
                                                                'size-3.5 shrink-0',
                                                                statusMeta.isMapped
                                                                    ? 'text-emerald-600'
                                                                    : 'text-amber-600',
                                                            )}
                                                        />
                                                        <div className="min-w-0 flex-1">
                                                            <SearchableSelect
                                                                disabled={!isEditable}
                                                                value={targetKey || 'ignore'}
                                                                onValueChange={(val) =>
                                                                    setMapping((prev) => ({
                                                                        ...prev,
                                                                        [header]: val === 'ignore' ? '' : val,
                                                                    }))
                                                                }
                                                                pinnedOptions={[
                                                                    { value: 'ignore', label: '— Abaikan kolom —' },
                                                                ]}
                                                                options={columnOptions}
                                                                placeholder="Pilih kolom standar..."
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <div className="flex items-center justify-between pt-2">
                            <Button variant="outline" size="sm" onClick={() => setCurrentStep(1)}>
                                <ArrowLeft className="size-4" />
                                Kembali
                            </Button>
                            {!isDraft && (
                                <Button size="sm" onClick={() => setCurrentStep(3)}>
                                    Lanjut ke Review Value
                                    <ArrowRight className="size-4" />
                                </Button>
                            )}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Step 3: Review Value (GitHub Diff Style) */}
            {currentStep === 3 && (
                <div className="space-y-4">
                    {batch.flagged_rows > 0 && (
                        <Alert variant="destructive">
                            <AlertTriangle className="size-4" />
                            <AlertDescription>
                                Terdapat {batch.flagged_rows} baris bermasalah. Periksa nilai pada diff di bawah ini
                                lalu klik &quot;Konfirmasi Value &amp; Lanjut&quot;.
                            </AlertDescription>
                        </Alert>
                    )}

                    <Card>
                        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <CardTitle className="text-base">Step 3: Review Value (GitHub Diff)</CardTitle>
                                <CardDescription>
                                    Bandingkan nilai asli (kiri) dengan saran standar sistem / AI (kanan). Anda dapat
                                    menerima saran otomatis atau mengubah nilai langsung.
                                </CardDescription>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    size="sm"
                                    variant={rowFilter === 'all' ? 'default' : 'outline'}
                                    onClick={() => setRowFilter('all')}
                                >
                                    Semua ({rows.length})
                                </Button>
                                <Button
                                    size="sm"
                                    variant={rowFilter === 'flagged' ? 'default' : 'outline'}
                                    onClick={() => setRowFilter('flagged')}
                                >
                                    Bermasalah ({batch.flagged_rows})
                                </Button>
                                {isEditable && (
                                    <>
                                        <Button size="sm" variant="secondary" onClick={acceptAllValueSuggestions}>
                                            <Sparkles className="size-4" />
                                            Terima Semua Saran
                                        </Button>
                                        <Button size="sm" onClick={confirmValuesAndNext} disabled={confirmingValues}>
                                            <CheckCircle2 className="size-4" />
                                            {confirmingValues ? 'Menyimpan...' : 'Konfirmasi Value & Lanjut'}
                                        </Button>
                                    </>
                                )}
                            </div>
                        </CardHeader>

                        <CardContent className="space-y-4">
                            {visibleRows.length === 0 ? (
                                <p className="py-8 text-center text-sm text-muted-foreground">
                                    {rowFilter === 'flagged'
                                        ? 'Semua baris sudah valid.'
                                        : 'Tidak ada baris data pada batch ini.'}
                                </p>
                            ) : (
                                visibleRows.map((row) => {
                                    const currentEdits = rowEdits[row.id] ?? {};
                                    const rawKeys = Object.keys(row.raw_data ?? {});
                                    const coveredTargets = new Set(rawKeys.map((k) => mapping[k] || k));
                                    const missingRequiredKeys =
                                        row.validation_status === 'flagged'
                                            ? columns
                                                  .filter((c) => c.is_required && !coveredTargets.has(c.column_key))
                                                  .map((c) => c.column_key)
                                            : [];
                                    const keys = [...rawKeys, ...missingRequiredKeys];
                                    return (
                                        <div
                                            key={row.id}
                                            className={cn(
                                                'overflow-hidden rounded-lg border',
                                                row.validation_status === 'flagged' && 'border-destructive/50',
                                            )}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-mono text-xs font-semibold">
                                                        Baris #{row.row_number}
                                                    </span>
                                                    <Badge
                                                        variant={
                                                            row.validation_status === 'valid' ? 'success' : 'warning'
                                                        }
                                                    >
                                                        {row.validation_status === 'valid' ? 'Valid' : 'Bermasalah'}
                                                    </Badge>
                                                    {row.value_confirmed && (
                                                        <Badge variant="outline">Terkonfirmasi</Badge>
                                                    )}
                                                    {row.ai_confidence != null && (
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            AI {Math.round(row.ai_confidence * 100)}%
                                                        </Badge>
                                                    )}
                                                </div>
                                                {isEditable && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={savingRowId === row.id}
                                                        onClick={() => saveSingleRow(row)}
                                                    >
                                                        <Save className="size-3.5" />
                                                        {savingRowId === row.id ? 'Menyimpan...' : 'Simpan Baris'}
                                                    </Button>
                                                )}
                                            </div>

                                            {row.validation_status === 'flagged' && row.validation_errors && (
                                                <div className="border-b bg-destructive/5 px-3 py-1.5 text-xs font-medium text-destructive">
                                                    {formatErrors(row.validation_errors)}
                                                </div>
                                            )}

                                            <div className="divide-y">
                                                {keys.map((key) => {
                                                    const mappedTarget = mapping[key] || key;
                                                    const col = columnByKey[mappedTarget];
                                                    const originalVal = formatCellValue(row.raw_data?.[key]);
                                                    const suggestedVal =
                                                        row.suggested_data?.[mappedTarget] ??
                                                        row.suggested_data?.[key] ??
                                                        '';
                                                    const editedVal = currentEdits[key] ?? originalVal;
                                                    const hasSuggestionDiff =
                                                        suggestedVal !== '' && suggestedVal !== originalVal;

                                                    return (
                                                        <div
                                                            key={key}
                                                            className="grid grid-cols-1 items-center gap-2 p-2.5 md:grid-cols-12"
                                                        >
                                                            <div className="md:col-span-3">
                                                                <p className="text-xs font-medium">
                                                                    {col ? col.display_label : key}
                                                                    {col?.is_required && (
                                                                        <span className="ml-1 text-destructive">*</span>
                                                                    )}
                                                                </p>
                                                                <p className="font-mono text-[11px] text-muted-foreground">
                                                                    {mappedTarget}
                                                                </p>
                                                            </div>

                                                            {hasSuggestionDiff ? (
                                                                <>
                                                                    <div className="md:col-span-4">
                                                                        <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 font-mono text-xs text-rose-950 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-200">
                                                                            <Minus className="size-3 shrink-0 text-rose-600" />
                                                                            <span className="truncate">
                                                                                {originalVal || '—'}
                                                                            </span>
                                                                        </div>
                                                                    </div>

                                                                    <div className="md:col-span-5">
                                                                        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                                                                            <Plus className="size-3 shrink-0 text-emerald-600" />
                                                                            <Input
                                                                                disabled={!isEditable}
                                                                                className="h-7 border-0 bg-transparent px-1 font-mono text-xs shadow-none focus-visible:ring-0"
                                                                                value={editedVal}
                                                                                onChange={(e) =>
                                                                                    updateCellEdit(
                                                                                        row.id,
                                                                                        key,
                                                                                        e.target.value,
                                                                                    )
                                                                                }
                                                                            />
                                                                            <Badge
                                                                                variant="secondary"
                                                                                className="shrink-0 text-[10px]"
                                                                            >
                                                                                Saran: {suggestedVal}
                                                                            </Badge>
                                                                        </div>
                                                                    </div>
                                                                </>
                                                            ) : (
                                                                <div className="md:col-span-9">
                                                                    <Input
                                                                        disabled={!isEditable}
                                                                        className="h-8 font-mono text-xs"
                                                                        placeholder={
                                                                            col?.is_required
                                                                                ? `Isi ${col.display_label}...`
                                                                                : undefined
                                                                        }
                                                                        value={editedVal}
                                                                        onChange={(e) =>
                                                                            updateCellEdit(row.id, key, e.target.value)
                                                                        }
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })
                            )}

                            <div className="flex items-center justify-between pt-2">
                                <Button variant="outline" size="sm" onClick={() => setCurrentStep(2)}>
                                    <ArrowLeft className="size-4" />
                                    Kembali ke Review Kolom
                                </Button>
                                {!isDraft && (
                                    <Button size="sm" onClick={() => setCurrentStep(4)}>
                                        Lanjut ke Ringkasan Kirim
                                        <ArrowRight className="size-4" />
                                    </Button>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Step 4: Kirim ke PIC Master */}
            {currentStep === 4 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Step 4: Kirim Laporan ke PIC Master</CardTitle>
                        <CardDescription>
                            Periksa ringkasan akhir sebelum mengirim laporan ke antrean rekonsiliasi PIC Master.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="rounded-lg border p-4">
                                <p className="text-xs text-muted-foreground">Total Baris</p>
                                <p className="mt-1 text-2xl font-bold">{batch.total_rows}</p>
                            </div>
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/10">
                                <p className="text-xs text-emerald-700 dark:text-emerald-300">Baris Valid</p>
                                <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                                    {batch.valid_rows}
                                </p>
                            </div>
                            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/40 dark:bg-amber-950/10">
                                <p className="text-xs text-amber-700 dark:text-amber-300">Baris Bermasalah</p>
                                <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">
                                    {batch.flagged_rows}
                                </p>
                            </div>
                        </div>

                        {batch.flagged_rows > 0 && (
                            <Alert variant="destructive">
                                <AlertTriangle className="size-4" />
                                <AlertDescription>
                                    Masih ada {batch.flagged_rows} baris bermasalah. Kembali ke Step 2 atau Step 3 untuk
                                    memperbaiki sebelum mengirim ke PIC Master.
                                </AlertDescription>
                            </Alert>
                        )}

                        {!isDraft && (
                            <Alert>
                                <CheckCircle2 className="size-4 text-emerald-600" />
                                <AlertDescription>
                                    Laporan ini sudah dikirim dengan status{' '}
                                    <span className="font-semibold">{batch.status}</span>.
                                </AlertDescription>
                            </Alert>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                            <Button variant="outline" size="sm" onClick={() => setCurrentStep(3)}>
                                <ArrowLeft className="size-4" />
                                Kembali ke Review Value
                            </Button>

                            {isEditable && (
                                <Button
                                    onClick={submitToReconciliation}
                                    disabled={submittingBatch || batch.total_rows === 0 || batch.flagged_rows > 0}
                                >
                                    <Send className="size-4" />
                                    {submittingBatch ? 'Mengirim...' : 'Kirim Laporan ke PIC Master'}
                                </Button>
                            )}
                        </div>
                    </CardContent>
                </Card>
            )}
        </AppLayout>
    );
}
