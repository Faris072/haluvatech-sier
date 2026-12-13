import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    FileCheck2,
    FileSpreadsheet,
    RotateCcw,
    Save,
    Search,
    Send,
    Sparkles,
    Upload,
    Wand2,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import SubmissionFlowTabs from '@/components/SubmissionFlowTabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import AppLayout from '@/layouts/AppLayout';
import { cn } from '@/lib/utils';
import {
    BATCH_STATUS_META,
    type ColumnDetection,
    type ColumnDetectionMethod,
    type DataDictionaryColumn,
    formatCurrencyID,
    formatDateID,
    formatNumberID,
    formatPeriodMonth,
    type ImportBatch,
    type SharedProps,
    type SubmissionRow,
} from '@/types';

interface SubmissionsShowProps {
    batch: ImportBatch;
    columns: DataDictionaryColumn[];
    rows: SubmissionRow[];
    columnDetections?: ColumnDetection[] | null;
    mapping_warnings?: string[];
    template_mismatch?: boolean;
}

const DETECTION_BADGES: Record<
    ColumnDetectionMethod,
    { label: string; variant: 'success' | 'secondary' | 'warning' | 'outline' }
> = {
    exact: { label: 'Cocok', variant: 'success' },
    dictionary: { label: 'Dari Kamus', variant: 'success' },
    typo: { label: 'Typo Terdeteksi', variant: 'warning' },
    abbreviation: { label: 'Singkatan', variant: 'warning' },
    similar: { label: 'Mirip', variant: 'secondary' },
    none: { label: 'Belum Dicocokkan', variant: 'warning' },
};

const SUBMISSION_STAGES = [
    { step: 1, title: 'Pilih Sumber Data', description: 'Tentukan cara memasukkan data.' },
    { step: 2, title: 'Cocokkan Kolom', description: 'Sesuaikan kolom dengan standar SIER.' },
    { step: 3, title: 'Periksa Isi Data', description: 'Periksa dan perbaiki data yang belum sesuai.' },
    { step: 4, title: 'Tinjau dan Kirim', description: 'Pastikan data siap diajukan kepada PIC Master.' },
] as const;

const SOURCE_LABELS: Record<ImportBatch['source_type'], string> = {
    csv: 'Excel atau CSV (CSV)',
    xlsx: 'Excel atau CSV (XLSX)',
    form: 'Isi Secara Manual',
    hardfile: 'Foto atau PDF',
    integration: 'Integrasi Aplikasi',
};

type StageState = 'belum_dimulai' | 'sedang_dikerjakan' | 'perlu_diperbaiki' | 'sudah_selesai';

const STAGE_STATE_LABELS: Record<StageState, string> = {
    belum_dimulai: 'Belum dimulai',
    sedang_dikerjakan: 'Sedang dikerjakan',
    perlu_diperbaiki: 'Perlu diperbaiki',
    sudah_selesai: 'Sudah selesai',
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

function formatPreviewByColumn(value: string, col?: DataDictionaryColumn): string | null {
    if (!value.trim() || !col) return null;
    if (col.data_type === 'number') {
        const keyLower = col.column_key.toLowerCase();
        const isCurrency =
            keyLower.includes('nilai') ||
            keyLower.includes('harga') ||
            keyLower.includes('biaya') ||
            keyLower.includes('tarif') ||
            keyLower.includes('rupiah') ||
            keyLower.includes('nominal');
        return isCurrency ? formatCurrencyID(value) : formatNumberID(value);
    }
    if (col.data_type === 'date') {
        return formatDateID(value);
    }
    return null;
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

function getColumnError(errs: SubmissionRow['validation_errors'], key: string, mappedTarget: string): string | null {
    if (!errs || Array.isArray(errs)) return null;
    return errs[mappedTarget] ?? errs[key] ?? null;
}

export default function Show({
    batch,
    columns,
    rows,
    columnDetections,
    template_mismatch = false,
}: SubmissionsShowProps) {
    const { props } = usePage<SharedProps>();
    const canSubmit = Boolean(props.auth?.can?.submitData);
    const isDraft = batch.status === 'draft';
    const isPublished = batch.status === 'published';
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
            if (batch.wizard_step === 4 && batch.flagged_rows > 0) {
                return 3;
            }
            return batch.wizard_step;
        }
        return headers.length > 0 ? 2 : 3;
    });

    const [mapping, setMapping] = useState<Record<string, string>>(batch.column_mapping ?? {});
    const [mappingSearch, setMappingSearch] = useState('');
    const [mappingFilter, setMappingFilter] = useState<'all' | 'unmatched'>('all');
    const [savingMapping, setSavingMapping] = useState(false);
    const [learnToKamus, setLearnToKamus] = useState(true);
    const [suggestingAI, setSuggestingAI] = useState(false);

    const [confirmingValues, setConfirmingValues] = useState(false);
    const [savingRowId, setSavingRowId] = useState<number | null>(null);
    const [submittingBatch, setSubmittingBatch] = useState(false);
    const [rowFilter, setRowFilter] = useState<'all' | 'flagged' | 'valid'>(() =>
        batch.flagged_rows > 0 ? 'flagged' : 'all',
    );
    const [rowEdits, setRowEdits] = useState<Record<number, Record<string, string>>>(() => buildInitialRowEdits(rows));
    const [dismissedSuggestions, setDismissedSuggestions] = useState<Record<string, boolean>>({});
    const [applyAllDialogOpen, setApplyAllDialogOpen] = useState(false);
    const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
    const [activeErrorIdx, setActiveErrorIdx] = useState(0);

    // Evidence upload state per row
    const [evidenceNotes, setEvidenceNotes] = useState<Record<number, string>>({});
    const [evidenceFiles, setEvidenceFiles] = useState<Record<number, File | null>>({});
    const [uploadingEvidenceId, setUploadingEvidenceId] = useState<number | null>(null);

    const mappingSectionRef = useRef<HTMLDivElement | null>(null);
    const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});
    const skipUnsavedPromptRef = useRef(false);

    useEffect(() => {
        setMapping(batch.column_mapping ?? {});
    }, [batch.column_mapping]);

    useEffect(() => {
        setRowEdits(buildInitialRowEdits(rows));
    }, [rows]);

    const initialRowEdits = useMemo(() => buildInitialRowEdits(rows), [rows]);

    const hasUnsavedChanges = useMemo(() => {
        if (!isEditable) return false;
        const savedMapping = batch.column_mapping ?? {};
        const mappingKeys = new Set([...Object.keys(savedMapping), ...Object.keys(mapping)]);
        for (const k of mappingKeys) {
            if ((savedMapping[k] ?? '') !== (mapping[k] ?? '')) {
                return true;
            }
        }
        for (const row of rows) {
            const initEntry = initialRowEdits[row.id] ?? {};
            const currEntry = rowEdits[row.id] ?? {};
            const rowKeys = new Set([...Object.keys(initEntry), ...Object.keys(currEntry)]);
            for (const k of rowKeys) {
                if ((initEntry[k] ?? '') !== (currEntry[k] ?? '')) {
                    return true;
                }
            }
        }
        return false;
    }, [isEditable, batch.column_mapping, mapping, rows, initialRowEdits, rowEdits]);

    // Warn on unsaved changes (browser unload + Inertia navigation)
    useEffect(() => {
        if (!hasUnsavedChanges) return;

        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (skipUnsavedPromptRef.current) return;
            e.preventDefault();
            e.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        const removeInertiaBefore = router.on('before', () => {
            if (skipUnsavedPromptRef.current) return true;
            return window.confirm('Anda memiliki perubahan yang belum disimpan. Yakin ingin meninggalkan halaman ini?');
        });

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            removeInertiaBefore();
        };
    }, [hasUnsavedChanges]);

    const columnByKey = useMemo(() => {
        const map: Record<string, DataDictionaryColumn> = {};
        columns.forEach((c) => {
            map[c.column_key] = c;
        });
        return map;
    }, [columns]);

    const mappedTargetsSet = useMemo(() => {
        const set = new Set<string>();
        for (const val of Object.values(mapping)) {
            if (val && val !== '__ignore__') {
                set.add(val);
            }
        }
        return set;
    }, [mapping]);

    const unmappedRequiredColumns = useMemo(
        () => columns.filter((col) => col.is_required && !mappedTargetsSet.has(col.column_key)),
        [columns, mappedTargetsSet],
    );

    const { mappedCount, unmatchedCount, ignoredCount } = useMemo(() => {
        let mapped = 0;
        let unmatched = 0;
        let ignored = 0;
        for (const h of headers) {
            const val = mapping[h];
            if (val === '__ignore__') {
                ignored += 1;
            } else if (val && val.trim() !== '') {
                mapped += 1;
            } else {
                unmatched += 1;
            }
        }
        return { mappedCount: mapped, unmatchedCount: unmatched, ignoredCount: ignored };
    }, [headers, mapping]);

    const isTemplateMismatch = useMemo(() => {
        if (headers.length === 0) return false;
        return template_mismatch || mappedCount === 0 || mappedCount / headers.length < 0.5;
    }, [headers.length, template_mismatch, mappedCount]);

    const sampleValuesByHeader = useMemo(() => {
        const samples: Record<string, string[]> = {};
        for (const h of headers) {
            const vals: string[] = [];
            for (const r of rows) {
                const v = formatCellValue(r.raw_data?.[h]).trim();
                if (v && !vals.includes(v)) {
                    vals.push(v);
                }
                if (vals.length >= 2) break;
            }
            samples[h] = vals;
        }
        return samples;
    }, [headers, rows]);

    const filteredHeaders = useMemo(() => {
        return headers.filter((h) => {
            if (mappingFilter === 'unmatched') {
                const val = mapping[h];
                if (val && val.trim() !== '') return false;
            }
            if (mappingSearch.trim()) {
                const q = mappingSearch.trim().toLowerCase();
                const target = mapping[h] ?? '';
                const targetLabel = columnByKey[target]?.display_label ?? '';
                if (!h.toLowerCase().includes(q) && !targetLabel.toLowerCase().includes(q)) {
                    return false;
                }
            }
            return true;
        });
    }, [headers, mappingFilter, mappingSearch, mapping, columnByKey]);

    const flaggedRows = useMemo(() => rows.filter((r) => r.validation_status === 'flagged'), [rows]);
    const validRowsList = useMemo(() => rows.filter((r) => r.validation_status === 'valid'), [rows]);
    const needsEvidenceRows = useMemo(() => rows.filter((r) => r.reconciliation_status === 'needs_evidence'), [rows]);

    const visibleRows = useMemo(() => {
        if (rowFilter === 'flagged') return flaggedRows;
        if (rowFilter === 'valid') return validRowsList;
        return rows;
    }, [rows, rowFilter, flaggedRows, validRowsList]);

    const detectionByHeader = useMemo(() => {
        const map: Record<string, ColumnDetection> = {};
        (columnDetections ?? []).forEach((d) => {
            map[d.header] = d;
        });
        return map;
    }, [columnDetections]);

    const isRecommendation = (d?: ColumnDetection): d is ColumnDetection & { column_key: string } =>
        Boolean(d?.column_key) && d?.method !== 'exact' && d?.method !== 'dictionary';

    const pendingRecommendations = useMemo(
        () =>
            headers.filter((h) => {
                const d = detectionByHeader[h.trim()];
                return isRecommendation(d) && !d.ambiguous && !mapping[h]?.trim();
            }),
        [headers, detectionByHeader, mapping],
    );

    const applyAllRecommendations = () => {
        setMapping((prev) => {
            const next = { ...prev };
            pendingRecommendations.forEach((h) => {
                const key = detectionByHeader[h.trim()]?.column_key;
                if (key) next[h] = key;
            });
            return next;
        });
    };

    const getHeaderMatchStatus = (header: string, targetKey: string) => {
        const detection = detectionByHeader[header.trim()];
        if (targetKey === '__ignore__') {
            return {
                label: 'Tidak Digunakan',
                badgeVariant: 'secondary' as const,
                boxClass: 'border-border bg-muted/40',
                statusKey: 'ignored' as const,
            };
        }
        if (!targetKey) {
            return {
                label: isRecommendation(detection) ? 'Ada Rekomendasi' : 'Belum Dicocokkan',
                badgeVariant: 'warning' as const,
                boxClass: 'border-amber-300 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20',
                statusKey: 'unmatched' as const,
            };
        }
        if (detection && detection.column_key === targetKey && detection.method !== 'none') {
            const meta = DETECTION_BADGES[detection.method];
            const isAuto = detection.method === 'exact' || detection.method === 'dictionary';
            return {
                label: meta.label,
                badgeVariant: meta.variant,
                boxClass: isAuto
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                    : 'border-sky-300 bg-sky-50/70 dark:border-sky-900/50 dark:bg-sky-950/20',
                statusKey: isAuto ? ('matched' as const) : ('suggested' as const),
            };
        }
        const col = columnByKey[targetKey];
        const normHeader = normalizeKey(header);
        const exactMatch =
            normHeader === normalizeKey(targetKey) || (col && normHeader === normalizeKey(col.display_label));
        if (exactMatch) {
            return {
                label: 'Cocok',
                badgeVariant: 'success' as const,
                boxClass: 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20',
                statusKey: 'matched' as const,
            };
        }
        return {
            label: 'Saran Sistem',
            badgeVariant: 'info' as const,
            boxClass: 'border-sky-300 bg-sky-50/70 dark:border-sky-900/50 dark:bg-sky-950/20',
            statusKey: 'suggested' as const,
        };
    };

    const getStageState = (step: number): StageState => {
        if (!isDraft) return 'sudah_selesai';
        if (step === 3 && batch.flagged_rows > 0) {
            return currentStep === 3 ? 'sedang_dikerjakan' : 'perlu_diperbaiki';
        }
        if (step === 2 && (isTemplateMismatch || unmappedRequiredColumns.length > 0) && currentStep > 2) {
            return 'perlu_diperbaiki';
        }
        if (currentStep === step) return 'sedang_dikerjakan';
        if (currentStep > step) return 'sudah_selesai';
        return 'belum_dimulai';
    };

    const runWithSkipPrompt = (fn: () => void) => {
        skipUnsavedPromptRef.current = true;
        fn();
        window.setTimeout(() => {
            skipUnsavedPromptRef.current = false;
        }, 500);
    };

    const requestAISuggestions = () => {
        setSuggestingAI(true);
        runWithSkipPrompt(() => {
            router.post(
                `/submissions/${batch.id}/ai-suggest`,
                {},
                {
                    preserveScroll: true,
                    onFinish: () => setSuggestingAI(false),
                },
            );
        });
    };

    const saveMapping = (advanceToStep3: boolean) => {
        setSavingMapping(true);
        runWithSkipPrompt(() => {
            router.put(
                `/submissions/${batch.id}/mapping`,
                { column_mapping: mapping, save_suggestions: learnToKamus },
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        if (advanceToStep3) setCurrentStep(3);
                    },
                    onFinish: () => setSavingMapping(false),
                },
            );
        });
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
        setApplyAllDialogOpen(false);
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
        runWithSkipPrompt(() => {
            router.put(
                `/submissions/${batch.id}/rows/${row.id}`,
                { raw_data: rowEdits[row.id] ?? {} },
                {
                    preserveScroll: true,
                    onFinish: () => setSavingRowId(null),
                },
            );
        });
    };

    const confirmValuesAndNext = (advanceToStep4: boolean) => {
        setConfirmingValues(true);
        const rowsPayload = rows.map((row) => ({
            id: row.id,
            data: rowEdits[row.id] ?? {},
        }));
        runWithSkipPrompt(() => {
            router.post(
                `/submissions/${batch.id}/confirm-values`,
                { rows: rowsPayload },
                {
                    preserveScroll: true,
                    onSuccess: (page) => {
                        const updatedBatch = (page.props as unknown as SubmissionsShowProps)?.batch;
                        if (advanceToStep4 && (!updatedBatch || updatedBatch.flagged_rows === 0)) {
                            setCurrentStep(4);
                        }
                    },
                    onFinish: () => setConfirmingValues(false),
                },
            );
        });
    };

    const submitToReconciliation = () => {
        setSubmittingBatch(true);
        runWithSkipPrompt(() => {
            router.post(
                `/submissions/${batch.id}/submit`,
                {},
                {
                    preserveScroll: true,
                    onSuccess: () => setSubmitDialogOpen(false),
                    onFinish: () => setSubmittingBatch(false),
                },
            );
        });
    };

    const submitRowEvidence = (rowId: number) => {
        const note = evidenceNotes[rowId] ?? '';
        const file = evidenceFiles[rowId] ?? null;
        if (!note.trim() && !file) return;

        setUploadingEvidenceId(rowId);
        runWithSkipPrompt(() => {
            router.post(
                `/reconciliation/rows/${rowId}/evidence`,
                {
                    evidence_note: note,
                    evidence_file: file,
                },
                {
                    forceFormData: true,
                    preserveScroll: true,
                    onSuccess: () => {
                        setEvidenceNotes((prev) => ({ ...prev, [rowId]: '' }));
                        setEvidenceFiles((prev) => ({ ...prev, [rowId]: null }));
                    },
                    onFinish: () => setUploadingEvidenceId(null),
                },
            );
        });
    };

    const jumpToFlaggedRow = (direction: 'next' | 'prev') => {
        if (flaggedRows.length === 0) return;
        const nextIdx =
            direction === 'next'
                ? (activeErrorIdx + 1) % flaggedRows.length
                : (activeErrorIdx - 1 + flaggedRows.length) % flaggedRows.length;
        setActiveErrorIdx(nextIdx);
        const targetRow = flaggedRows[nextIdx];
        if (targetRow) {
            rowRefs.current[targetRow.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const formatRowErrors = (errs: SubmissionRow['validation_errors']): string => {
        if (!errs) return '';
        if (Array.isArray(errs)) return errs.join('; ');
        return Object.values(errs).join('; ');
    };

    const batchStatusMeta = BATCH_STATUS_META[batch.status] ?? {
        label: 'Dalam Proses',
        variant: 'secondary' as const,
    };
    const templateName = batch.template?.name ?? `Templat #${batch.template_id}`;
    const formattedPeriod = formatPeriodMonth(batch.period_month);

    return (
        <AppLayout title={`Pengajuan Data #${batch.id}`}>
            <Head title={`Pengajuan Data #${batch.id}`} />

            <SubmissionFlowTabs active="status" />

            {/* Context Header Bar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <Button variant="outline" size="sm" asChild>
                    <Link href="/submissions/status">
                        <ArrowLeft className="size-4" />
                        Kembali ke Daftar
                    </Link>
                </Button>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline" className="gap-1">
                        <FileSpreadsheet className="size-3.5" />
                        {batch.file_name || SOURCE_LABELS[batch.source_type]}
                    </Badge>
                    <Badge variant="outline">Templat: {templateName}</Badge>
                    <Badge variant="secondary">Periode: {formattedPeriod}</Badge>
                    <Badge variant={batchStatusMeta.variant}>{batchStatusMeta.label}</Badge>
                </div>
            </div>

            {/* Bug 8: Published Banner (No active submission flow for published batches) */}
            {isPublished ? (
                <div className="space-y-4">
                    <Alert className="border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                        <CheckCircle2 className="size-4 text-emerald-600" />
                        <AlertTitle>Data telah diterbitkan</AlertTitle>
                        <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <span>
                                Seluruh data pada pengajuan ini telah selesai diperiksa dan diterbitkan ke Data Master.
                            </span>
                            <Button size="sm" asChild>
                                <Link href="/master-data">
                                    Lihat Data Master
                                    <ArrowRight className="size-4" />
                                </Link>
                            </Button>
                        </AlertDescription>
                    </Alert>

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Ringkasan Pengajuan Terbit</CardTitle>
                        </CardHeader>
                        <CardContent className="grid gap-3 sm:grid-cols-4">
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Berkas / Sumber</p>
                                <p className="mt-1 truncate text-sm font-medium">
                                    {batch.file_name || SOURCE_LABELS[batch.source_type]}
                                </p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Templat Data</p>
                                <p className="mt-1 truncate text-sm font-medium">{templateName}</p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Periode Laporan</p>
                                <p className="mt-1 text-sm font-medium">{formattedPeriod}</p>
                            </div>
                            <div className="rounded-lg border p-3">
                                <p className="text-xs text-muted-foreground">Total Baris Terbit</p>
                                <p className="mt-1 text-sm font-medium">
                                    {formatNumberID(batch.published_rows)} / {formatNumberID(batch.total_rows)} baris
                                </p>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            ) : (
                <div className="space-y-4 pb-20">
                    {/* Compact 4-Stage Stepper */}
                    <Card>
                        <CardContent className="p-2.5">
                            <div className="grid gap-2 sm:grid-cols-4">
                                {SUBMISSION_STAGES.map((item) => {
                                    const state = getStageState(item.step);
                                    const isActive = currentStep === item.step;
                                    const isStep4Blocked = item.step === 4 && isDraft && batch.flagged_rows > 0;

                                    return (
                                        <Button
                                            key={item.step}
                                            type="button"
                                            variant="ghost"
                                            disabled={isStep4Blocked}
                                            onClick={() => setCurrentStep(item.step)}
                                            className={cn(
                                                'h-auto justify-start gap-2.5 rounded-lg border px-3 py-2 text-left font-normal',
                                                isActive
                                                    ? 'border-primary bg-primary/5 hover:bg-primary/10'
                                                    : state === 'perlu_diperbaiki'
                                                      ? 'border-destructive/50 bg-destructive/5 hover:bg-destructive/10'
                                                      : state === 'sudah_selesai'
                                                        ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/10'
                                                        : 'hover:bg-muted/40',
                                            )}
                                        >
                                            <div
                                                className={cn(
                                                    'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                                                    isActive
                                                        ? 'bg-primary text-primary-foreground'
                                                        : state === 'perlu_diperbaiki'
                                                          ? 'bg-destructive text-destructive-foreground'
                                                          : state === 'sudah_selesai'
                                                            ? 'bg-emerald-600 text-white'
                                                            : 'bg-muted text-muted-foreground',
                                                )}
                                            >
                                                {state === 'sudah_selesai' && !isActive ? (
                                                    <Check className="size-3.5" />
                                                ) : (
                                                    item.step
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-1">
                                                    <p className="truncate text-xs font-semibold">{item.title}</p>
                                                    <span
                                                        className={cn(
                                                            'shrink-0 text-[10px]',
                                                            state === 'perlu_diperbaiki'
                                                                ? 'font-medium text-destructive'
                                                                : state === 'sudah_selesai'
                                                                  ? 'text-emerald-700 dark:text-emerald-400'
                                                                  : 'text-muted-foreground',
                                                        )}
                                                    >
                                                        {STAGE_STATE_LABELS[state]}
                                                    </span>
                                                </div>
                                                <p className="truncate text-[11px] text-muted-foreground">
                                                    {item.description}
                                                </p>
                                            </div>
                                        </Button>
                                    );
                                })}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Step 1: Pilih Sumber Data */}
                    {currentStep === 1 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-base">Tahap 1: Pilih Sumber Data</CardTitle>
                                <CardDescription>
                                    Tentukan cara memasukkan data dan pastikan berkas serta templat sudah sesuai.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    <div className="rounded-lg border p-3">
                                        <p className="text-xs text-muted-foreground">Sumber Data</p>
                                        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                                            <FileSpreadsheet className="size-4 text-primary" />
                                            {SOURCE_LABELS[batch.source_type] ?? batch.source_type}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border p-3">
                                        <p className="text-xs text-muted-foreground">Nama Berkas</p>
                                        <p className="mt-1 truncate text-sm font-medium">
                                            {batch.file_name || 'Isi Secara Manual'}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border p-3">
                                        <p className="text-xs text-muted-foreground">Templat Data</p>
                                        <p className="mt-1 truncate text-sm font-medium">{templateName}</p>
                                    </div>
                                    <div className="rounded-lg border p-3">
                                        <p className="text-xs text-muted-foreground">Periode &amp; Total Baris</p>
                                        <p className="mt-1 text-sm font-medium">
                                            {formattedPeriod} • {formatNumberID(batch.total_rows)} baris
                                        </p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* Step 2: Cocokkan Kolom */}
                    {currentStep === 2 && (
                        <div ref={mappingSectionRef} className="space-y-4">
                            {isTemplateMismatch && (
                                <Alert variant="destructive">
                                    <AlertTriangle className="size-4" />
                                    <AlertTitle>Berkas mungkin tidak sesuai dengan templat</AlertTitle>
                                    <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <span>
                                            Hanya {mappedCount} dari {headers.length} kolom yang berhasil dikenali.
                                            Periksa kembali kesesuaian kolom berkas dengan templat aktif.
                                        </span>
                                        <div className="flex shrink-0 items-center gap-2">
                                            <Button variant="outline" size="sm" asChild>
                                                <Link href="/submissions">Ganti Templat</Link>
                                            </Button>
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    setMappingFilter('unmatched');
                                                    mappingSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                                                }}
                                            >
                                                Periksa Kolom
                                            </Button>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                            )}

                            {unmappedRequiredColumns.length > 0 && (
                                <Alert className="border-amber-300 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20">
                                    <AlertTriangle className="size-4 text-amber-600" />
                                    <AlertTitle className="text-amber-900 dark:text-amber-200">
                                        Kolom Wajib Belum Dicocokkan ({unmappedRequiredColumns.length})
                                    </AlertTitle>
                                    <AlertDescription className="mt-1 flex flex-wrap gap-1.5">
                                        {unmappedRequiredColumns.map((col) => (
                                            <Badge key={col.id} variant="destructive" className="text-[11px]">
                                                {col.display_label} *
                                            </Badge>
                                        ))}
                                    </AlertDescription>
                                </Alert>
                            )}

                            <Card>
                                <CardHeader className="space-y-4">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <CardTitle className="text-base">Tahap 2: Cocokkan Kolom</CardTitle>
                                                <Badge
                                                    variant={mappedCount === headers.length ? 'success' : 'secondary'}
                                                >
                                                    {mappedCount} dari {headers.length} kolom telah dicocokkan
                                                </Badge>
                                                <Badge variant="warning">{unmatchedCount} Belum Dicocokkan</Badge>
                                                <Badge variant="outline">{ignoredCount} Tidak Digunakan</Badge>
                                            </div>
                                            <CardDescription className="mt-1">
                                                Sesuaikan kolom dari berkas (kiri) dengan kolom standar SIER (kanan).
                                            </CardDescription>
                                            {isEditable && (
                                                <div className="mt-2 flex items-center gap-2">
                                                    <Checkbox
                                                        id="learn-to-kamus"
                                                        checked={learnToKamus}
                                                        onCheckedChange={(checked) => setLearnToKamus(checked === true)}
                                                    />
                                                    <Label
                                                        htmlFor="learn-to-kamus"
                                                        className="cursor-pointer text-xs font-normal"
                                                    >
                                                        Usulkan koreksi nama kolom ke Kamus (berlaku setelah disetujui
                                                        admin)
                                                    </Label>
                                                </div>
                                            )}
                                        </div>
                                        {isEditable && (
                                            <div className="flex flex-wrap items-center gap-2">
                                                {pendingRecommendations.length > 0 && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={applyAllRecommendations}
                                                    >
                                                        <Wand2 className="size-4" />
                                                        Terapkan {pendingRecommendations.length} Rekomendasi
                                                    </Button>
                                                )}
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={requestAISuggestions}
                                                    disabled={suggestingAI}
                                                >
                                                    <Sparkles className="size-4" />
                                                    {suggestingAI ? 'Mencari Saran...' : 'Cari Saran Otomatis'}
                                                </Button>
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="relative flex-1 sm:max-w-xs">
                                            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                                            <Input
                                                value={mappingSearch}
                                                onChange={(e) => setMappingSearch(e.target.value)}
                                                placeholder="Cari nama kolom..."
                                                className="h-8 pl-8 text-xs"
                                            />
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={mappingFilter === 'all' ? 'default' : 'outline'}
                                                onClick={() => setMappingFilter('all')}
                                            >
                                                Semua ({headers.length})
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={mappingFilter === 'unmatched' ? 'default' : 'outline'}
                                                onClick={() => setMappingFilter('unmatched')}
                                            >
                                                Belum Dicocokkan ({unmatchedCount})
                                            </Button>
                                        </div>
                                    </div>
                                </CardHeader>

                                <CardContent className="space-y-3">
                                    {filteredHeaders.length === 0 ? (
                                        <p className="py-8 text-center text-sm text-muted-foreground">
                                            {headers.length === 0
                                                ? 'Tidak ada kolom berkas untuk dicocokkan.'
                                                : 'Tidak ada kolom yang sesuai dengan pencarian atau filter.'}
                                        </p>
                                    ) : (
                                        <div className="overflow-hidden rounded-lg border">
                                            <div className="hidden grid-cols-12 border-b bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground md:grid">
                                                <div className="col-span-5">Kolom dari Berkas</div>
                                                <div className="col-span-2 text-center">Status</div>
                                                <div className="col-span-5">Kolom Standar SIER</div>
                                            </div>
                                            <div className="divide-y">
                                                {filteredHeaders.map((header) => {
                                                    const targetKey = mapping[header] ?? '';
                                                    const statusMeta = getHeaderMatchStatus(header, targetKey);
                                                    const samples = sampleValuesByHeader[header] ?? [];

                                                    const rowOptions = columns.map((col) => {
                                                        const isUsedElsewhere =
                                                            mappedTargetsSet.has(col.column_key) &&
                                                            targetKey !== col.column_key;
                                                        return {
                                                            value: col.column_key,
                                                            label: `${col.display_label} (${col.column_key})${col.is_required ? ' *' : ''}${isUsedElsewhere ? ' — Sudah dipetakan' : ''}`,
                                                            disabled: isUsedElsewhere,
                                                        };
                                                    });

                                                    return (
                                                        <div
                                                            key={header}
                                                            className="grid grid-cols-1 items-center gap-2 p-2.5 md:grid-cols-12"
                                                        >
                                                            <div className="md:col-span-5">
                                                                <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-foreground">
                                                                    <p className="truncate font-mono text-xs font-medium">
                                                                        {header}
                                                                    </p>
                                                                    {samples.length > 0 && (
                                                                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                                                            Contoh: {samples.join(' • ')}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="flex justify-center md:col-span-2">
                                                                <Badge variant={statusMeta.badgeVariant}>
                                                                    {statusMeta.label}
                                                                </Badge>
                                                            </div>

                                                            <div className="md:col-span-5">
                                                                <div
                                                                    className={cn(
                                                                        'rounded-md border px-2 py-1',
                                                                        statusMeta.boxClass,
                                                                    )}
                                                                >
                                                                    <SearchableSelect
                                                                        disabled={!isEditable}
                                                                        value={targetKey}
                                                                        onValueChange={(val) =>
                                                                            setMapping((prev) => ({
                                                                                ...prev,
                                                                                [header]: val,
                                                                            }))
                                                                        }
                                                                        pinnedOptions={[
                                                                            {
                                                                                value: '',
                                                                                label: '— Belum Dicocokkan —',
                                                                            },
                                                                            {
                                                                                value: '__ignore__',
                                                                                label: 'Tidak Digunakan',
                                                                            },
                                                                        ]}
                                                                        options={rowOptions}
                                                                        placeholder="Pilih kolom standar SIER..."
                                                                    />
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    )}

                    {/* Step 3: Periksa Isi Data */}
                    {currentStep === 3 && (
                        <div className="space-y-4">
                            {batch.flagged_rows > 0 && (
                                <Alert variant="destructive">
                                    <AlertTriangle className="size-4" />
                                    <AlertTitle>Terdapat {batch.flagged_rows} baris yang Perlu Diperbaiki</AlertTitle>
                                    <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <span>
                                            Perbaiki nilai pada baris yang ditandai, lalu klik &quot;Simpan
                                            Perubahan&quot; sebelum melanjutkan ke ringkasan.
                                        </span>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => jumpToFlaggedRow('prev')}
                                            >
                                                <ChevronUp className="size-3.5" />
                                                Kesalahan Sebelumnya
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => jumpToFlaggedRow('next')}
                                            >
                                                <ChevronDown className="size-3.5" />
                                                Kesalahan Berikutnya
                                            </Button>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                            )}

                            <Card>
                                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <CardTitle className="text-base">Tahap 3: Periksa Isi Data</CardTitle>
                                        <CardDescription>
                                            {formatNumberID(batch.valid_rows)} baris Sudah Sesuai •{' '}
                                            {formatNumberID(batch.flagged_rows)} baris Perlu Diperbaiki
                                        </CardDescription>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Button
                                            size="sm"
                                            variant={rowFilter === 'all' ? 'default' : 'outline'}
                                            onClick={() => setRowFilter('all')}
                                        >
                                            Semua Data ({rows.length})
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant={rowFilter === 'flagged' ? 'default' : 'outline'}
                                            onClick={() => setRowFilter('flagged')}
                                        >
                                            Perlu Diperbaiki ({flaggedRows.length})
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant={rowFilter === 'valid' ? 'default' : 'outline'}
                                            onClick={() => setRowFilter('valid')}
                                        >
                                            Sudah Sesuai ({validRowsList.length})
                                        </Button>
                                        {isEditable && (
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                onClick={() => setApplyAllDialogOpen(true)}
                                            >
                                                <Sparkles className="size-4" />
                                                Terapkan Semua Saran
                                            </Button>
                                        )}
                                    </div>
                                </CardHeader>

                                <CardContent className="space-y-4">
                                    {visibleRows.length === 0 ? (
                                        <p className="py-8 text-center text-sm text-muted-foreground">
                                            {rowFilter === 'flagged'
                                                ? 'Semua baris sudah sesuai.'
                                                : 'Tidak ada baris data pada filter ini.'}
                                        </p>
                                    ) : (
                                        visibleRows.map((row) => {
                                            const currentEdits = rowEdits[row.id] ?? {};
                                            const rawKeys = Object.keys(row.raw_data ?? {});
                                            const coveredTargets = new Set(rawKeys.map((k) => mapping[k] || k));
                                            const missingRequiredKeys =
                                                row.validation_status === 'flagged'
                                                    ? columns
                                                          .filter(
                                                              (c) => c.is_required && !coveredTargets.has(c.column_key),
                                                          )
                                                          .map((c) => c.column_key)
                                                    : [];
                                            const keys = [...rawKeys, ...missingRequiredKeys];

                                            return (
                                                <div
                                                    key={row.id}
                                                    ref={(el) => {
                                                        rowRefs.current[row.id] = el;
                                                    }}
                                                    className={cn(
                                                        'overflow-hidden rounded-lg border',
                                                        row.validation_status === 'flagged' && 'border-destructive/60',
                                                    )}
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="font-mono text-xs font-semibold">
                                                                Baris #{row.row_number}
                                                            </span>
                                                            <Badge
                                                                variant={
                                                                    row.validation_status === 'valid'
                                                                        ? 'success'
                                                                        : 'destructive'
                                                                }
                                                            >
                                                                {row.validation_status === 'valid'
                                                                    ? 'Sudah Sesuai'
                                                                    : 'Perlu Diperbaiki'}
                                                            </Badge>
                                                            {row.value_confirmed && (
                                                                <Badge variant="outline">Terkonfirmasi</Badge>
                                                            )}
                                                            {row.ai_confidence != null && (
                                                                <Badge variant="secondary" className="text-[10px]">
                                                                    Tingkat keyakinan AI{' '}
                                                                    {Math.round(row.ai_confidence * 100)}%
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
                                                                {savingRowId === row.id
                                                                    ? 'Menyimpan...'
                                                                    : 'Simpan Perubahan'}
                                                            </Button>
                                                        )}
                                                    </div>

                                                    {row.validation_status === 'flagged' &&
                                                        (row.ai_reason || row.validation_errors) && (
                                                            <div className="border-b bg-destructive/5 px-3 py-2 text-xs text-destructive">
                                                                {row.ai_reason && (
                                                                    <p className="font-medium">{row.ai_reason}</p>
                                                                )}
                                                                {row.validation_errors && (
                                                                    <p>{formatRowErrors(row.validation_errors)}</p>
                                                                )}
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
                                                            const suggestionKey = `${row.id}:${key}`;
                                                            const hasSuggestion =
                                                                suggestedVal !== '' &&
                                                                suggestedVal !== editedVal &&
                                                                !dismissedSuggestions[suggestionKey];
                                                            const colErr = getColumnError(
                                                                row.validation_errors,
                                                                key,
                                                                mappedTarget,
                                                            );
                                                            const formattedPreview = formatPreviewByColumn(
                                                                editedVal,
                                                                col,
                                                            );

                                                            return (
                                                                <div
                                                                    key={key}
                                                                    className="grid grid-cols-1 items-start gap-2 p-2.5 md:grid-cols-12"
                                                                >
                                                                    <div className="md:col-span-3">
                                                                        <p className="text-xs font-medium">
                                                                            {col ? col.display_label : key}
                                                                            {col?.is_required && (
                                                                                <span className="ml-1 text-destructive">
                                                                                    *
                                                                                </span>
                                                                            )}
                                                                        </p>
                                                                        <p className="font-mono text-[11px] text-muted-foreground">
                                                                            {mappedTarget}
                                                                        </p>
                                                                    </div>

                                                                    <div className="md:col-span-4">
                                                                        <div className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
                                                                            <p className="text-[10px] text-muted-foreground">
                                                                                Nilai Asli
                                                                            </p>
                                                                            <p className="truncate font-mono text-foreground">
                                                                                {originalVal || '—'}
                                                                            </p>
                                                                        </div>
                                                                    </div>

                                                                    <div className="space-y-1.5 md:col-span-5">
                                                                        <div className="flex items-center gap-1.5">
                                                                            <Input
                                                                                disabled={!isEditable}
                                                                                className={cn(
                                                                                    'h-8 font-mono text-xs',
                                                                                    colErr && 'border-destructive',
                                                                                )}
                                                                                placeholder={
                                                                                    col?.is_required
                                                                                        ? `Isi ${col.display_label}...`
                                                                                        : undefined
                                                                                }
                                                                                value={editedVal}
                                                                                onChange={(e) =>
                                                                                    updateCellEdit(
                                                                                        row.id,
                                                                                        key,
                                                                                        e.target.value,
                                                                                    )
                                                                                }
                                                                            />
                                                                            {isEditable &&
                                                                                editedVal !== originalVal && (
                                                                                    <Button
                                                                                        type="button"
                                                                                        variant="ghost"
                                                                                        size="icon"
                                                                                        className="size-8 shrink-0"
                                                                                        title="Kembalikan ke Nilai Asli"
                                                                                        onClick={() =>
                                                                                            updateCellEdit(
                                                                                                row.id,
                                                                                                key,
                                                                                                originalVal,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        <RotateCcw className="size-3.5" />
                                                                                    </Button>
                                                                                )}
                                                                        </div>

                                                                        {formattedPreview &&
                                                                            formattedPreview !== editedVal && (
                                                                                <p className="text-[11px] text-muted-foreground">
                                                                                    Tampilan: {formattedPreview}
                                                                                </p>
                                                                            )}

                                                                        {hasSuggestion && isEditable && (
                                                                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50/70 px-2 py-1 text-xs dark:border-sky-900/50 dark:bg-sky-950/20">
                                                                                <span className="truncate text-sky-900 dark:text-sky-200">
                                                                                    Saran: {suggestedVal}
                                                                                </span>
                                                                                <div className="flex items-center gap-1">
                                                                                    <Button
                                                                                        type="button"
                                                                                        size="sm"
                                                                                        variant="ghost"
                                                                                        className="h-6 px-2 text-[11px]"
                                                                                        onClick={() =>
                                                                                            updateCellEdit(
                                                                                                row.id,
                                                                                                key,
                                                                                                suggestedVal,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        <Check className="size-3" />
                                                                                        Terima
                                                                                    </Button>
                                                                                    <Button
                                                                                        type="button"
                                                                                        size="sm"
                                                                                        variant="ghost"
                                                                                        className="h-6 px-2 text-[11px] text-muted-foreground"
                                                                                        onClick={() =>
                                                                                            setDismissedSuggestions(
                                                                                                (prev) => ({
                                                                                                    ...prev,
                                                                                                    [suggestionKey]: true,
                                                                                                }),
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        <X className="size-3" />
                                                                                        Tolak
                                                                                    </Button>
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {colErr && (
                                                                            <p className="text-xs font-medium text-destructive">
                                                                                {colErr}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    )}

                    {/* Step 4: Tinjau dan Kirim */}
                    {currentStep === 4 && (
                        <div className="space-y-4">
                            <Card>
                                <CardHeader>
                                    <CardTitle className="text-base">Tahap 4: Tinjau dan Kirim</CardTitle>
                                    <CardDescription>Pastikan data siap diajukan kepada PIC Master.</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        <div className="rounded-lg border p-3">
                                            <p className="text-xs text-muted-foreground">Nama Berkas</p>
                                            <p className="mt-1 truncate text-sm font-medium">
                                                {batch.file_name || SOURCE_LABELS[batch.source_type]}
                                            </p>
                                        </div>
                                        <div className="rounded-lg border p-3">
                                            <p className="text-xs text-muted-foreground">Divisi</p>
                                            <p className="mt-1 truncate text-sm font-medium">
                                                {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                            </p>
                                        </div>
                                        <div className="rounded-lg border p-3">
                                            <p className="text-xs text-muted-foreground">Periode Laporan</p>
                                            <p className="mt-1 text-sm font-medium">{formattedPeriod}</p>
                                        </div>
                                        <div className="rounded-lg border p-3">
                                            <p className="text-xs text-muted-foreground">Templat Data</p>
                                            <p className="mt-1 truncate text-sm font-medium">{templateName}</p>
                                        </div>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-3">
                                        <div className="rounded-lg border p-4">
                                            <p className="text-xs text-muted-foreground">Total Baris</p>
                                            <p className="mt-1 text-2xl font-bold">
                                                {formatNumberID(batch.total_rows)}
                                            </p>
                                        </div>
                                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/10">
                                            <p className="text-xs text-emerald-700 dark:text-emerald-300">
                                                Baris Valid
                                            </p>
                                            <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                                                {formatNumberID(batch.valid_rows)}
                                            </p>
                                        </div>
                                        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/40 dark:bg-amber-950/10">
                                            <p className="text-xs text-amber-700 dark:text-amber-300">
                                                Perlu Diperbaiki
                                            </p>
                                            <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">
                                                {formatNumberID(batch.flagged_rows)}
                                            </p>
                                        </div>
                                    </div>

                                    {batch.flagged_rows > 0 && (
                                        <Alert variant="destructive">
                                            <AlertTriangle className="size-4" />
                                            <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                                <span>
                                                    Masih ada {batch.flagged_rows} baris yang perlu diperbaiki sebelum
                                                    dikirim ke PIC Master.
                                                </span>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() => setCurrentStep(3)}
                                                >
                                                    Perbaiki Data
                                                </Button>
                                            </AlertDescription>
                                        </Alert>
                                    )}

                                    {!isDraft && (
                                        <Alert>
                                            <CheckCircle2 className="size-4 text-emerald-600" />
                                            <AlertDescription>
                                                Pengajuan ini telah dikirim dengan status{' '}
                                                <span className="font-semibold">{batchStatusMeta.label}</span>.
                                            </AlertDescription>
                                        </Alert>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Needs Evidence Section */}
                            {needsEvidenceRows.length > 0 && (
                                <Card>
                                    <CardHeader>
                                        <CardTitle className="flex items-center gap-2 text-base">
                                            <FileCheck2 className="size-4 text-amber-600" />
                                            Permintaan Bukti Pendukung ({needsEvidenceRows.length})
                                        </CardTitle>
                                        <CardDescription>
                                            PIC Master meminta dokumen bukti atau penjelasan tambahan untuk baris data
                                            berikut.
                                        </CardDescription>
                                    </CardHeader>
                                    <CardContent className="space-y-4">
                                        {needsEvidenceRows.map((row) => (
                                            <div key={row.id} className="space-y-3 rounded-lg border p-4">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono text-xs font-semibold">
                                                            Baris #{row.row_number}
                                                        </span>
                                                        <span className="text-sm font-medium">
                                                            {row.display_name || row.master_code || 'Data Pengajuan'}
                                                        </span>
                                                    </div>
                                                    <Badge variant="warning">Menunggu Bukti</Badge>
                                                </div>

                                                <div className="rounded-md bg-amber-50/70 p-2.5 text-xs text-amber-950 dark:bg-amber-950/20 dark:text-amber-200">
                                                    <span className="font-semibold">Alasan PIC Master: </span>
                                                    {row.reviewer_note ||
                                                        row.ai_reason ||
                                                        'Mohon unggah bukti pendukung untuk memverifikasi data ini.'}
                                                </div>

                                                <div className="grid gap-3 sm:grid-cols-2">
                                                    <div className="space-y-1.5">
                                                        <Label htmlFor={`evidence-file-${row.id}`} className="text-xs">
                                                            Dokumen Bukti (.pdf, .jpg, .png, maks. 5 MB)
                                                        </Label>
                                                        <Input
                                                            id={`evidence-file-${row.id}`}
                                                            type="file"
                                                            accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
                                                            onChange={(e) =>
                                                                setEvidenceFiles((prev) => ({
                                                                    ...prev,
                                                                    [row.id]: e.target.files?.[0] ?? null,
                                                                }))
                                                            }
                                                        />
                                                    </div>
                                                    <div className="space-y-1.5">
                                                        <Label htmlFor={`evidence-note-${row.id}`} className="text-xs">
                                                            Catatan Penjelasan
                                                        </Label>
                                                        <Textarea
                                                            id={`evidence-note-${row.id}`}
                                                            rows={2}
                                                            placeholder="Tuliskan penjelasan atau keterangan bukti..."
                                                            value={evidenceNotes[row.id] ?? ''}
                                                            onChange={(e) =>
                                                                setEvidenceNotes((prev) => ({
                                                                    ...prev,
                                                                    [row.id]: e.target.value,
                                                                }))
                                                            }
                                                        />
                                                    </div>
                                                </div>

                                                <div className="flex justify-end">
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        disabled={
                                                            uploadingEvidenceId === row.id ||
                                                            (!evidenceFiles[row.id] &&
                                                                !(evidenceNotes[row.id] ?? '').trim())
                                                        }
                                                        onClick={() => submitRowEvidence(row.id)}
                                                    >
                                                        <Upload className="size-3.5" />
                                                        {uploadingEvidenceId === row.id
                                                            ? 'Mengunggah...'
                                                            : 'Kirim Bukti'}
                                                    </Button>
                                                </div>
                                            </div>
                                        ))}
                                    </CardContent>
                                </Card>
                            )}
                        </div>
                    )}

                    {/* Sticky Footer Navigation */}
                    <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-3 backdrop-blur-xs sm:-mx-6 sm:px-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                {currentStep > 1 ? (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setCurrentStep((s) => Math.max(1, s - 1))}
                                    >
                                        <ArrowLeft className="size-4" />
                                        Kembali
                                    </Button>
                                ) : (
                                    <Button type="button" variant="outline" size="sm" asChild>
                                        <Link href="/submissions/status">
                                            <ArrowLeft className="size-4" />
                                            Kembali
                                        </Link>
                                    </Button>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {isEditable && currentStep === 2 && (
                                    <>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={savingMapping}
                                            onClick={() => saveMapping(false)}
                                        >
                                            <Save className="size-4" />
                                            Simpan sebagai Draf
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={savingMapping}
                                            onClick={() => saveMapping(true)}
                                        >
                                            {savingMapping ? 'Menyimpan...' : 'Lanjutkan ke Pemeriksaan Data'}
                                            <ArrowRight className="size-4" />
                                        </Button>
                                    </>
                                )}

                                {isEditable && currentStep === 3 && (
                                    <>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={confirmingValues}
                                            onClick={() => confirmValuesAndNext(false)}
                                        >
                                            <Save className="size-4" />
                                            Simpan sebagai Draf
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={confirmingValues || batch.flagged_rows > 0}
                                            onClick={() => confirmValuesAndNext(true)}
                                        >
                                            {confirmingValues ? 'Menyimpan...' : 'Lanjutkan ke Ringkasan'}
                                            <ArrowRight className="size-4" />
                                        </Button>
                                    </>
                                )}

                                {!isEditable && currentStep < 4 && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => setCurrentStep((s) => Math.min(4, s + 1))}
                                    >
                                        Lanjutkan
                                        <ArrowRight className="size-4" />
                                    </Button>
                                )}

                                {isEditable && currentStep === 1 && (
                                    <Button type="button" size="sm" onClick={() => setCurrentStep(2)}>
                                        Lanjutkan ke Cocokkan Kolom
                                        <ArrowRight className="size-4" />
                                    </Button>
                                )}

                                {isEditable && currentStep === 4 && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={submittingBatch || batch.total_rows === 0 || batch.flagged_rows > 0}
                                        onClick={() => setSubmitDialogOpen(true)}
                                    >
                                        <Send className="size-4" />
                                        {submittingBatch ? 'Mengirim...' : 'Kirim ke PIC Master'}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmation Dialog: Terapkan Semua Saran */}
            <Dialog open={applyAllDialogOpen} onOpenChange={setApplyAllDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Terapkan Semua Saran Otomatis?</DialogTitle>
                        <DialogDescription>
                            Semua nilai yang memiliki saran perbaikan otomatis akan menggantikan nilai yang sedang
                            diedit pada formulir ini. Anda masih dapat meninjau ulang sebelum menyimpan.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setApplyAllDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button type="button" onClick={acceptAllValueSuggestions}>
                            Ya, Terapkan Semua
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Confirmation Dialog: Kirim ke PIC Master */}
            <Dialog open={submitDialogOpen} onOpenChange={setSubmitDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Kirim Pengajuan ke PIC Master?</DialogTitle>
                        <DialogDescription>
                            Sebanyak {formatNumberID(batch.valid_rows)} baris data valid untuk periode {formattedPeriod}{' '}
                            akan dikirim ke PIC Master untuk diperiksa. Data tidak dapat diubah setelah dikirim.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setSubmitDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button type="button" disabled={submittingBatch} onClick={submitToReconciliation}>
                            <Send className="size-4" />
                            {submittingBatch ? 'Mengirim...' : 'Ya, Kirim Sekarang'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
