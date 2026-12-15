import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCheck,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    FileCheck2,
    FileSpreadsheet,
    Lightbulb,
    Loader2,
    RotateCcw,
    Save,
    Search,
    Send,
    Trash2,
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
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
    BATCH_STATUS_META,
    type ColumnDetection,
    type ColumnDetectionMethod,
    type DataDictionaryColumn,
    ENTITY_TYPE_LABELS,
    formatCurrencyID,
    formatDateID,
    formatNumberID,
    formatPeriodMonth,
    type ImportBatch,
    type SharedProps,
    type SubmissionRow,
} from '@/types';

interface MappingConflictSample {
    row_number: number;
    values: Record<string, unknown>;
    merged_value?: unknown;
}

interface MappingHeaderConflict {
    column_key: string;
    display_label: string;
    headers: string[];
    conflict_kind: 'differs' | 'partial_empty' | 'identical';
    title: string;
    description: string;
    samples: MappingConflictSample[];
}

interface SubmissionsShowProps {
    batch: ImportBatch;
    columns: DataDictionaryColumn[];
    rows: SubmissionRow[];
    columnDetections?: ColumnDetection[] | null;
    mappingConflicts?: MappingHeaderConflict[];
    mapping_warnings?: string[];
    template_mismatch?: boolean;
    refOptions?: Record<string, string[]>;
    cancelWindowMinutes?: number;
    cancelDeadline?: string | null;
    canCancel?: boolean;
    cancelDisabledReason?: string;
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

function formatCellValue(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
    return JSON.stringify(v);
}

function stringSimilarity(rawA: string, rawB: string): number {
    const normalize = (s: string) =>
        s
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
    const a = normalize(rawA);
    const b = normalize(rawB);
    if (!a || !b) return 0;
    if (a === b) return 1;

    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j++) {
            const tmp = dp[j];
            dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
            prev = tmp;
        }
    }
    const levSim = 1 - dp[n] / Math.max(m, n);

    const tokensA = new Set(a.split(' '));
    const tokensB = new Set(b.split(' '));
    let overlap = 0;
    for (const t of tokensA) {
        if (tokensB.has(t)) overlap++;
    }
    const union = tokensA.size + tokensB.size - overlap;
    const jaccard = union > 0 ? overlap / union : 0;

    return Math.max(levSim, jaccard);
}

function computeHeaderSimilarity(header: string, col: DataDictionaryColumn): number {
    return Math.max(stringSimilarity(header, col.display_label), stringSimilarity(header, col.column_key));
}

function findBestRefSuggestion(val: string, candidates?: string[]): string {
    const trimmed = val.trim();
    if (!trimmed || !candidates?.length) return '';

    const lower = trimmed.toLowerCase();
    if (candidates.some((cand) => cand.trim().toLowerCase() === lower)) {
        return '';
    }

    let bestCand = '';
    let bestScore = 0;
    for (const cand of candidates) {
        const score = stringSimilarity(trimmed, cand);
        if (score > bestScore) {
            bestScore = score;
            bestCand = cand;
        }
    }

    return bestScore >= 0.55 ? bestCand : '';
}

function normalizeSuggestionValue(val: unknown): string {
    if (typeof val === 'string') return val.trim() !== '' ? val : '';
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    return '';
}

function resolveCellSuggestion(
    row: SubmissionRow,
    col: DataDictionaryColumn,
    cellKey: string,
    currentVal: string,
    colErr: string | null,
    candidates?: string[],
): string {
    const dbSuggestion =
        normalizeSuggestionValue(row.suggested_data?.[col.column_key]) ||
        normalizeSuggestionValue(row.suggested_data?.[cellKey]);
    if (dbSuggestion) return dbSuggestion;
    return colErr ? findBestRefSuggestion(currentVal, candidates) : '';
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

function rowEditsEqual(a?: Record<string, string>, b?: Record<string, string>): boolean {
    const left = a ?? {};
    const right = b ?? {};
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const k of keys) {
        if ((left[k] ?? '') !== (right[k] ?? '')) {
            return false;
        }
    }
    return true;
}

function isValidDateString(value: string): boolean {
    let year: number;
    let month: number;
    let day: number;

    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (isoMatch) {
        year = Number(isoMatch[1]);
        month = Number(isoMatch[2]);
        day = Number(isoMatch[3]);
    } else {
        const dmyMatch = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(value);
        if (!dmyMatch) return false;
        day = Number(dmyMatch[1]);
        month = Number(dmyMatch[2]);
        year = Number(dmyMatch[3]);
    }

    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validateCellLive(value: string, col: DataDictionaryColumn): string | null {
    const trimmed = value.trim();
    if (trimmed === '') {
        return col.is_required ? 'Wajib diisi.' : null;
    }

    switch (col.data_type) {
        case 'number': {
            const normalized = trimmed.replace(',', '.');
            if (/[a-zA-Z]/.test(trimmed) || !Number.isFinite(Number(normalized))) {
                return 'Harus berupa angka.';
            }
            return null;
        }
        case 'date':
            return isValidDateString(trimmed) ? null : 'Format tanggal tidak valid.';
        case 'boolean': {
            const lower = trimmed.toLowerCase();
            return ['true', 'false', '1', '0', 'ya', 'tidak'].includes(lower)
                ? null
                : 'Harus berupa Ya/Tidak atau true/false.';
        }
        case 'enum': {
            const enumValues = col.validation_rules?.enum_values;
            if (enumValues?.length) {
                const lower = trimmed.toLowerCase();
                if (!enumValues.some((v) => v.toLowerCase() === lower)) {
                    return 'Pilihan tidak sesuai daftar aturan.';
                }
            }
            return null;
        }
        default:
            return null;
    }
}

function validateCellWithRef(value: string, col: DataDictionaryColumn, colRefOptions: string[]): string | null {
    const liveErr = validateCellLive(value, col);
    if (liveErr) return liveErr;
    const trimmed = value.trim();
    if (trimmed !== '' && colRefOptions.length > 0) {
        const lower = trimmed.toLowerCase();
        if (!colRefOptions.some((v) => v.toLowerCase() === lower)) {
            return 'Tidak ada di daftar referensi.';
        }
    }
    return null;
}

function partitionRowErrors(
    errs: SubmissionRow['validation_errors'],
    columns: DataDictionaryColumn[],
    headerByColumnKey: Record<string, string>,
): { byColumnKey: Record<string, string>; unmappedRowErrors: string[] } {
    const byColumnKey: Record<string, string> = {};
    const unmappedRowErrors: string[] = [];

    if (!errs) {
        return { byColumnKey, unmappedRowErrors };
    }

    if (!Array.isArray(errs)) {
        const matchedKeys = new Set<string>();
        for (const col of columns) {
            const mappedHeader = headerByColumnKey[col.column_key];
            const msg = errs[col.column_key] ?? (mappedHeader ? errs[mappedHeader] : undefined);
            if (msg) {
                byColumnKey[col.column_key] = msg;
                matchedKeys.add(col.column_key);
                if (mappedHeader) matchedKeys.add(mappedHeader);
            }
        }
        for (const [k, msg] of Object.entries(errs)) {
            if (!matchedKeys.has(k) && msg) {
                unmappedRowErrors.push(msg);
            }
        }
        return { byColumnKey, unmappedRowErrors };
    }

    const sortedCols = [...columns].sort((a, b) => b.display_label.length - a.display_label.length);

    for (const err of errs) {
        if (!err) continue;
        const lowerErr = err.toLowerCase();
        let matchedCol: DataDictionaryColumn | undefined;

        for (const col of sortedCols) {
            const prefix = `kolom ${col.display_label.toLowerCase()}`;
            if (lowerErr.startsWith(prefix)) {
                const nextChar = lowerErr.charAt(prefix.length);
                if (nextChar === '' || nextChar === ' ' || nextChar === ':') {
                    matchedCol = col;
                    break;
                }
            }
        }

        if (!matchedCol) {
            for (const col of sortedCols) {
                if (!col.relation_target) continue;
                const targetLabel = (ENTITY_TYPE_LABELS[col.relation_target] ?? col.relation_target).toLowerCase();
                if (lowerErr.includes(`referensi ${targetLabel}`)) {
                    matchedCol = col;
                    break;
                }
            }
        }

        if (matchedCol) {
            byColumnKey[matchedCol.column_key] = byColumnKey[matchedCol.column_key]
                ? `${byColumnKey[matchedCol.column_key]}; ${err}`
                : err;
        } else {
            unmappedRowErrors.push(err);
        }
    }

    return { byColumnKey, unmappedRowErrors };
}

export default function Show({
    batch,
    columns,
    rows,
    columnDetections,
    mappingConflicts = [],
    template_mismatch = false,
    refOptions = {},
    cancelWindowMinutes = 15,
    cancelDeadline = null,
    canCancel = false,
    cancelDisabledReason = '',
}: SubmissionsShowProps) {
    const { props } = usePage<SharedProps>();
    const canSubmit = Boolean(props.auth?.can?.submitData);
    const isDraft = batch.status === 'draft';
    const isPublished = batch.status === 'published';
    const isEditable = isDraft && canSubmit;
    const canReupload = (batch.status === 'draft' || batch.status === 'rejected') && canSubmit;
    const canDelete = canReupload;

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
    const [mergeTargets, setMergeTargets] = useState<Record<string, string[]>>({});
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
    const [colFilter, setColFilter] = useState<'all' | 'issues' | 'required'>('all');
    const [colSearch, setColSearch] = useState('');
    const [rowEdits, setRowEdits] = useState<Record<number, Record<string, string>>>(() => buildInitialRowEdits(rows));
    const [dismissedSuggestions, setDismissedSuggestions] = useState<Record<string, boolean>>({});
    const [appliedSuggestions, setAppliedSuggestions] = useState<Record<string, boolean>>({});
    const [applyAllDialogOpen, setApplyAllDialogOpen] = useState(false);
    const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
    const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
    const [cancellingBatch, setCancellingBatch] = useState(false);
    const [cancelReason, setCancelReason] = useState('');
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [deletingBatch, setDeletingBatch] = useState(false);
    const [activeErrorIdx, setActiveErrorIdx] = useState(0);

    // Evidence upload state per row
    const [evidenceNotes, setEvidenceNotes] = useState<Record<number, string>>({});
    const [evidenceFiles, setEvidenceFiles] = useState<Record<number, File | null>>({});
    const [uploadingEvidenceId, setUploadingEvidenceId] = useState<number | null>(null);

    const [reuploading, setReuploading] = useState(false);
    const [reuploadError, setReuploadError] = useState<string | null>(null);
    const reuploadInputRef = useRef<HTMLInputElement | null>(null);

    const handleReuploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setReuploadError(null);
        lastSavedRowIdRef.current = null;
        skipUnsavedPromptRef.current = true;
        router.post(
            `/submissions/${batch.id}/reupload`,
            { file },
            {
                forceFormData: true,
                preserveScroll: true,
                onStart: () => setReuploading(true),
                onSuccess: () => {
                    prevInitialRowEditsRef.current = null;
                    setCurrentStep(2);
                },
                onError: (errors) => {
                    setReuploadError(errors.file ?? 'Gagal mengunggah ulang berkas.');
                },
                onFinish: () => {
                    setReuploading(false);
                    skipUnsavedPromptRef.current = false;
                },
            },
        );
    };

    const mappingSectionRef = useRef<HTMLDivElement | null>(null);
    const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});
    const skipUnsavedPromptRef = useRef(false);
    const lastSavedRowIdRef = useRef<number | null>(null);
    const prevInitialRowEditsRef = useRef<Record<number, Record<string, string>> | null>(null);

    useEffect(() => {
        setMapping(batch.column_mapping ?? {});
    }, [batch.column_mapping]);

    useEffect(() => {
        const nextInitial = buildInitialRowEdits(rows);
        const prevInitial = prevInitialRowEditsRef.current;
        const savedRowId = lastSavedRowIdRef.current;

        setRowEdits((prev) => {
            if (!prevInitial) {
                return nextInitial;
            }
            const merged: Record<number, Record<string, string>> = {};
            for (const r of rows) {
                if (r.id === savedRowId) {
                    merged[r.id] = nextInitial[r.id] ?? {};
                    continue;
                }
                const prevRow = prev[r.id];
                const prevInitRow = prevInitial[r.id];
                const hasLocalEdits = prevRow !== undefined && !rowEditsEqual(prevRow, prevInitRow);
                merged[r.id] = hasLocalEdits ? prevRow : (nextInitial[r.id] ?? {});
            }
            return merged;
        });

        prevInitialRowEditsRef.current = nextInitial;
        lastSavedRowIdRef.current = null;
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

    const headerByColumnKey = useMemo(() => {
        const map: Record<string, string> = {};
        for (const [header, target] of Object.entries(mapping)) {
            if (target && target !== '__ignore__' && !map[target]) {
                map[target] = header;
            }
        }
        return map;
    }, [mapping]);

    const getMappedHeader = (columnKey: string): string => headerByColumnKey[columnKey] ?? '';

    const handleTargetAssign = (columnKey: string, newHeader: string) => {
        setMapping((prev) => {
            const next: Record<string, string> = {};
            for (const [h, target] of Object.entries(prev)) {
                if (target !== columnKey) {
                    next[h] = target;
                }
            }
            if (newHeader) {
                next[newHeader] = columnKey;
            }
            return next;
        });
    };

    const { mappedCount, unmatchedCount, unusedHeadersCount } = useMemo(() => {
        let mapped = 0;
        for (const col of columns) {
            if (headerByColumnKey[col.column_key]) {
                mapped += 1;
            }
        }
        let unused = 0;
        for (const h of headers) {
            const target = mapping[h];
            if (!target || target.trim() === '' || target === '__ignore__' || !columnByKey[target]) {
                unused += 1;
            }
        }
        return {
            mappedCount: mapped,
            unmatchedCount: columns.length - mapped,
            unusedHeadersCount: unused,
        };
    }, [columns, headers, mapping, headerByColumnKey, columnByKey]);

    const isTemplateMismatch = useMemo(() => {
        if (headers.length === 0 || columns.length === 0) return false;
        return template_mismatch || mappedCount === 0 || mappedCount / columns.length < 0.5;
    }, [headers.length, columns.length, template_mismatch, mappedCount]);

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

    const filteredColumns = useMemo(() => {
        return columns.filter((col) => {
            const mappedHeader = headerByColumnKey[col.column_key] ?? '';
            if (mappingFilter === 'unmatched' && mappedHeader) {
                return false;
            }
            if (mappingSearch.trim()) {
                const q = mappingSearch.trim().toLowerCase();
                const matchesCol =
                    col.display_label.toLowerCase().includes(q) || col.column_key.toLowerCase().includes(q);
                const matchesHeader = mappedHeader.toLowerCase().includes(q);
                if (!matchesCol && !matchesHeader) {
                    return false;
                }
            }
            return true;
        });
    }, [columns, headerByColumnKey, mappingFilter, mappingSearch]);

    const flaggedRows = useMemo(() => rows.filter((r) => r.validation_status === 'flagged'), [rows]);
    const validRowsList = useMemo(() => rows.filter((r) => r.validation_status === 'valid'), [rows]);
    const needsEvidenceRows = useMemo(() => rows.filter((r) => r.reconciliation_status === 'needs_evidence'), [rows]);

    const visibleRows = useMemo(() => {
        if (rowFilter === 'flagged') return flaggedRows;
        if (rowFilter === 'valid') return validRowsList;
        return rows;
    }, [rows, rowFilter, flaggedRows, validRowsList]);

    const issueColumnKeys = useMemo(() => {
        const keys = new Set<string>();
        for (const row of rows) {
            const { byColumnKey } = partitionRowErrors(row.validation_errors, columns, headerByColumnKey);
            for (const colKey of Object.keys(byColumnKey)) {
                keys.add(colKey);
            }
            for (const col of columns) {
                const mappedHeader = headerByColumnKey[col.column_key];
                const hasSuggestion = Boolean(
                    row.suggested_data?.[col.column_key] || (mappedHeader && row.suggested_data?.[mappedHeader]),
                );
                if (hasSuggestion) {
                    keys.add(col.column_key);
                }
            }
        }
        return keys;
    }, [columns, rows, headerByColumnKey]);

    const requiredCount = useMemo(() => columns.filter((col) => col.is_required).length, [columns]);

    const visibleColumns = useMemo(() => {
        const q = colSearch.trim().toLowerCase();
        return columns.filter((col) => {
            if (colFilter === 'issues' && !issueColumnKeys.has(col.column_key)) {
                return false;
            }
            if (colFilter === 'required' && !col.is_required) {
                return false;
            }
            if (q && !col.display_label.toLowerCase().includes(q) && !col.column_key.toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });
    }, [columns, colFilter, colSearch, issueColumnKeys]);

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
                return (
                    isRecommendation(d) && !d.ambiguous && !mapping[h]?.trim() && !mappedTargetsSet.has(d.column_key)
                );
            }),
        [headers, detectionByHeader, mapping, mappedTargetsSet],
    );

    const applyAllRecommendations = () => {
        setMapping((prev) => {
            const next = { ...prev };
            const usedTargets = new Set(Object.values(next).filter((v) => v && v !== '__ignore__'));
            pendingRecommendations.forEach((h) => {
                const key = detectionByHeader[h.trim()]?.column_key;
                if (key && !usedTargets.has(key)) {
                    next[h] = key;
                    usedTargets.add(key);
                }
            });
            return next;
        });
    };

    const getColumnMatchStatus = (col: DataDictionaryColumn, mappedHeader: string) => {
        if (!mappedHeader) {
            const hasSuggestion = headers.some((h) => {
                if (mapping[h]?.trim() && mapping[h] !== '__ignore__') return false;
                const d = detectionByHeader[h.trim()];
                return isRecommendation(d) && d.column_key === col.column_key;
            });
            return {
                label: hasSuggestion ? 'Ada Rekomendasi' : 'Belum Dicocokkan',
                badgeVariant: 'warning' as const,
                boxClass: 'border-amber-300 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20',
            };
        }
        const detection = detectionByHeader[mappedHeader.trim()];
        if (detection && detection.column_key === col.column_key && detection.method !== 'none') {
            const meta = DETECTION_BADGES[detection.method];
            const isAuto = detection.method === 'exact' || detection.method === 'dictionary';
            const label =
                !isAuto && detection.confidence > 0
                    ? `${meta.label} (${Math.round(detection.confidence * 100)}%)`
                    : meta.label;
            return {
                label,
                badgeVariant: meta.variant,
                boxClass: isAuto
                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                    : 'border-sky-300 bg-sky-50/70 dark:border-sky-900/50 dark:bg-sky-950/20',
            };
        }
        if (
            detection &&
            detection.column_key &&
            detection.column_key !== col.column_key &&
            detection.method !== 'none'
        ) {
            return {
                label: 'Kemungkinan Tertukar',
                badgeVariant: 'warning' as const,
                boxClass: 'border-amber-300 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20',
            };
        }
        const pct = Math.round(computeHeaderSimilarity(mappedHeader, col) * 100);
        if (pct >= 60) {
            return {
                label: `Mirip (${pct}%)`,
                badgeVariant: 'info' as const,
                boxClass: 'border-sky-300 bg-sky-50/70 dark:border-sky-900/50 dark:bg-sky-950/20',
            };
        }
        return {
            label: `Kemiripan Rendah (${pct}%)`,
            badgeVariant: 'warning' as const,
            boxClass: 'border-amber-300 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20',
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
                { column_mapping: mapping, merge_targets: mergeTargets, save_suggestions: learnToKamus },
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

    const availableSuggestionsCount = useMemo(() => {
        let count = 0;
        for (const row of rows) {
            const currentEdits = rowEdits[row.id] ?? {};
            const { byColumnKey } = partitionRowErrors(row.validation_errors, columns, headerByColumnKey);
            for (const col of columns) {
                const mappedHeader = headerByColumnKey[col.column_key];
                const cellKey =
                    mappedHeader && (mappedHeader in (row.raw_data ?? {}) || mappedHeader in currentEdits)
                        ? mappedHeader
                        : col.column_key;
                const editedVal = currentEdits[cellKey] ?? formatCellValue(row.raw_data?.[cellKey]);
                const suggestedVal = resolveCellSuggestion(
                    row,
                    col,
                    cellKey,
                    editedVal,
                    byColumnKey[col.column_key] ?? null,
                    refOptions?.[col.column_key],
                );
                if (suggestedVal !== '' && suggestedVal !== editedVal) {
                    count++;
                }
            }
        }
        return count;
    }, [rows, rowEdits, columns, headerByColumnKey, refOptions]);

    const acceptAllValueSuggestions = () => {
        const next: Record<number, Record<string, string>> = { ...rowEdits };
        const newlyApplied: Record<string, boolean> = {};
        for (const row of rows) {
            const current = { ...next[row.id] };
            const suggestions = row.suggested_data ?? {};
            const appliedKeys = new Set<string>();
            for (const [key, suggestedVal] of Object.entries(suggestions)) {
                if (suggestedVal !== undefined && suggestedVal !== null && String(suggestedVal).trim() !== '') {
                    const mappedHeader = headerByColumnKey[key];
                    const targetKey =
                        mappedHeader && (mappedHeader in (row.raw_data ?? {}) || mappedHeader in current)
                            ? mappedHeader
                            : key;
                    current[targetKey] = String(suggestedVal);
                    newlyApplied[`${row.id}:${targetKey}`] = true;
                    appliedKeys.add(key);
                    appliedKeys.add(targetKey);
                }
            }

            const { byColumnKey } = partitionRowErrors(row.validation_errors, columns, headerByColumnKey);
            for (const col of columns) {
                const colErr = byColumnKey[col.column_key] ?? null;
                if (!colErr) continue;
                const mappedHeader = headerByColumnKey[col.column_key];
                const targetKey =
                    mappedHeader && (mappedHeader in (row.raw_data ?? {}) || mappedHeader in current)
                        ? mappedHeader
                        : col.column_key;
                if (
                    appliedKeys.has(col.column_key) ||
                    appliedKeys.has(targetKey) ||
                    (mappedHeader && appliedKeys.has(mappedHeader))
                ) {
                    continue;
                }
                const currentVal = current[targetKey] ?? formatCellValue(row.raw_data?.[targetKey]);
                const fallback = resolveCellSuggestion(
                    row,
                    col,
                    targetKey,
                    currentVal,
                    colErr,
                    refOptions?.[col.column_key],
                );
                if (fallback) {
                    current[targetKey] = fallback;
                    newlyApplied[`${row.id}:${targetKey}`] = true;
                }
            }

            next[row.id] = current;
        }
        setRowEdits(next);
        if (Object.keys(newlyApplied).length > 0) {
            setAppliedSuggestions((prev) => ({ ...prev, ...newlyApplied }));
        }
        setApplyAllDialogOpen(false);
    };

    const acceptSuggestion = (rowId: number, key: string, suggestedVal: string) => {
        updateCellEdit(rowId, key, suggestedVal, true);
        setAppliedSuggestions((prev) => ({ ...prev, [`${rowId}:${key}`]: true }));
    };

    const updateCellEdit = (rowId: number, key: string, value: string, keepApplied = false) => {
        setRowEdits((prev) => ({
            ...prev,
            [rowId]: {
                ...prev[rowId],
                [key]: value,
            },
        }));
        if (!keepApplied) {
            const suggestionKey = `${rowId}:${key}`;
            setAppliedSuggestions((prev) => {
                if (!prev[suggestionKey]) {
                    return prev;
                }
                const next = { ...prev };
                delete next[suggestionKey];
                return next;
            });
        }
    };

    const saveSingleRow = (row: SubmissionRow) => {
        setSavingRowId(row.id);
        lastSavedRowIdRef.current = row.id;
        runWithSkipPrompt(() => {
            router.put(
                `/submissions/${batch.id}/rows/${row.id}`,
                { raw_data: rowEdits[row.id] ?? {} },
                {
                    preserveScroll: true,
                    preserveState: true,
                    onSuccess: () => {
                        const prefix = `${row.id}:`;
                        setAppliedSuggestions((prev) => {
                            const next: Record<string, boolean> = {};
                            for (const [k, v] of Object.entries(prev)) {
                                if (!k.startsWith(prefix)) {
                                    next[k] = v;
                                }
                            }
                            return next;
                        });
                    },
                    onError: () => {
                        lastSavedRowIdRef.current = null;
                    },
                    onFinish: () => setSavingRowId(null),
                },
            );
        });
    };

    const confirmValuesAndNext = (advanceToStep4: boolean) => {
        setConfirmingValues(true);
        lastSavedRowIdRef.current = null;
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
                        prevInitialRowEditsRef.current = null;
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

    const deleteDraft = () => {
        setDeletingBatch(true);
        runWithSkipPrompt(() => {
            router.delete(`/submissions/${batch.id}`, {
                onSuccess: () => setDeleteDialogOpen(false),
                onFinish: () => setDeletingBatch(false),
            });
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
            if (rowFilter === 'valid') {
                setRowFilter('all');
                requestAnimationFrame(() => {
                    rowRefs.current[targetRow.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                });
                return;
            }
            rowRefs.current[targetRow.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const batchStatusMeta =
        batch.status === 'submitted' && batch.review_started_at
            ? { label: 'Dalam Pemeriksaan', variant: 'info' as const }
            : (BATCH_STATUS_META[batch.status] ?? {
                  label: 'Dalam Proses',
                  variant: 'secondary' as const,
              });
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
                    {canDelete && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => setDeleteDialogOpen(true)}
                        >
                            <Trash2 className="size-4" />
                            Hapus Draf
                        </Button>
                    )}
                    {canSubmit && canCancel && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-amber-400 text-amber-800 hover:bg-amber-50"
                            onClick={() => setCancelDialogOpen(true)}
                        >
                            Batalkan Pengajuan
                        </Button>
                    )}
                </div>
            </div>

            {batch.status === 'submitted' && (cancelDeadline || cancelDisabledReason) && (
                <Alert
                    className={`mb-4 ${canCancel ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-slate-200 bg-slate-50 text-slate-800'}`}
                >
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        {canCancel && cancelDeadline ? (
                            <span>
                                Pengajuan menunggu pemeriksaan PIC Master. Anda masih dapat membatalkan pengajuan ke
                                Draf hingga <strong>{formatDateTime(cancelDeadline)}</strong> ({cancelWindowMinutes}{' '}
                                menit sejak pengiriman), selama pemeriksaan belum dimulai.
                            </span>
                        ) : (
                            <span>{cancelDisabledReason}</span>
                        )}
                    </AlertDescription>
                </Alert>
            )}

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

                                {canReupload && (
                                    <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="space-y-1">
                                            <p className="text-sm font-medium">Perlu mengganti berkas?</p>
                                            <p className="text-xs text-muted-foreground">
                                                Unggah ulang berkas .xlsx atau .csv untuk mengganti seluruh baris data
                                                pada pengajuan ini.
                                            </p>
                                            {reuploadError && (
                                                <p className="text-xs text-destructive">{reuploadError}</p>
                                            )}
                                        </div>
                                        <div className="shrink-0">
                                            <input
                                                ref={reuploadInputRef}
                                                type="file"
                                                accept=".xlsx,.csv"
                                                className="hidden"
                                                onChange={handleReuploadFile}
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                disabled={reuploading}
                                                onClick={() => reuploadInputRef.current?.click()}
                                            >
                                                <Upload className="size-4" />
                                                {reuploading ? 'Mengunggah...' : 'Unggah Ulang Berkas'}
                                            </Button>
                                        </div>
                                    </div>
                                )}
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
                                            Hanya {mappedCount} dari {columns.length} kolom standar yang berhasil
                                            dikenali. Periksa kembali kesesuaian kolom berkas dengan templat aktif.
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
                                                    variant={mappedCount === columns.length ? 'success' : 'secondary'}
                                                >
                                                    {mappedCount} dari {columns.length} kolom standar telah dicocokkan
                                                </Badge>
                                                <Badge variant="warning">{unmatchedCount} Belum Dicocokkan</Badge>
                                                {unusedHeadersCount > 0 && (
                                                    <Badge variant="outline">
                                                        {unusedHeadersCount} kolom berkas tidak digunakan
                                                    </Badge>
                                                )}
                                            </div>
                                            <CardDescription className="mt-1">
                                                Cocokkan setiap kolom standar SIER (kiri) dengan kolom dari berkas Anda
                                                (kanan).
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
                                                    <Lightbulb className="size-4" />
                                                    {suggestingAI ? 'Mencari Saran...' : 'Cari Saran Otomatis'}
                                                </Button>
                                            </div>
                                        )}
                                    </div>

                                    {mappingConflicts.length > 0 && (
                                        <div className="space-y-3 pt-2">
                                            {mappingConflicts.map((conflict) => {
                                                const chosenHeader = conflict.headers.find(
                                                    (h) => mapping[h] === conflict.column_key,
                                                );
                                                return (
                                                    <Alert
                                                        key={conflict.column_key}
                                                        className={
                                                            conflict.conflict_kind === 'identical'
                                                                ? 'border-blue-300 bg-blue-50 text-blue-950'
                                                                : 'border-amber-300 bg-amber-50 text-amber-950'
                                                        }
                                                    >
                                                        <AlertDescription className="space-y-2.5 text-xs">
                                                            <div>
                                                                <p className="font-semibold">{conflict.title}</p>
                                                                <p className="mt-0.5">{conflict.description}</p>
                                                            </div>
                                                            {conflict.samples.length > 0 && (
                                                                <div className="overflow-x-auto rounded border border-black/10 bg-white/80">
                                                                    <table className="w-full text-left text-[11px]">
                                                                        <thead className="bg-black/5">
                                                                            <tr>
                                                                                <th className="px-2 py-1 font-medium">
                                                                                    Baris
                                                                                </th>
                                                                                {conflict.headers.map((h) => (
                                                                                    <th
                                                                                        key={h}
                                                                                        className="px-2 py-1 font-medium"
                                                                                    >
                                                                                        {h}
                                                                                    </th>
                                                                                ))}
                                                                                {conflict.conflict_kind ===
                                                                                    'partial_empty' && (
                                                                                    <th className="px-2 py-1 font-medium text-emerald-800">
                                                                                        Hasil Gabungan
                                                                                    </th>
                                                                                )}
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-black/5">
                                                                            {conflict.samples.map((s) => (
                                                                                <tr key={s.row_number}>
                                                                                    <td className="px-2 py-1 font-mono">
                                                                                        #{s.row_number}
                                                                                    </td>
                                                                                    {conflict.headers.map((h) => (
                                                                                        <td
                                                                                            key={h}
                                                                                            className="px-2 py-1 font-mono"
                                                                                        >
                                                                                            {s.values[h] !== null &&
                                                                                            s.values[h] !== undefined &&
                                                                                            String(s.values[h]) !== ''
                                                                                                ? String(s.values[h])
                                                                                                : '—'}
                                                                                        </td>
                                                                                    ))}
                                                                                    {conflict.conflict_kind ===
                                                                                        'partial_empty' && (
                                                                                        <td className="px-2 py-1 font-mono font-semibold text-emerald-800">
                                                                                            {s.merged_value !== null &&
                                                                                            s.merged_value !==
                                                                                                undefined &&
                                                                                            String(s.merged_value) !==
                                                                                                ''
                                                                                                ? String(s.merged_value)
                                                                                                : '—'}
                                                                                        </td>
                                                                                    )}
                                                                                </tr>
                                                                            ))}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            )}
                                                            {isEditable && (
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    {conflict.conflict_kind === 'partial_empty' && (
                                                                        <Button
                                                                            type="button"
                                                                            size="sm"
                                                                            variant={
                                                                                mergeTargets[conflict.column_key]
                                                                                    ? 'default'
                                                                                    : 'secondary'
                                                                            }
                                                                            onClick={() => {
                                                                                const primary = conflict.headers[0];
                                                                                setMergeTargets((prev) => ({
                                                                                    ...prev,
                                                                                    [conflict.column_key]:
                                                                                        conflict.headers,
                                                                                }));
                                                                                setMapping((prev) => {
                                                                                    const next = { ...prev };
                                                                                    for (const other of conflict.headers) {
                                                                                        delete next[other];
                                                                                    }
                                                                                    next[primary] = conflict.column_key;
                                                                                    return next;
                                                                                });
                                                                            }}
                                                                        >
                                                                            Gabungkan Nilai yang Tersedia
                                                                        </Button>
                                                                    )}
                                                                    {conflict.headers.map((h) => (
                                                                        <Button
                                                                            key={h}
                                                                            type="button"
                                                                            size="sm"
                                                                            variant={
                                                                                chosenHeader === h
                                                                                    ? 'default'
                                                                                    : 'outline'
                                                                            }
                                                                            onClick={() => {
                                                                                setMapping((prev) => {
                                                                                    const next = { ...prev };
                                                                                    for (const other of conflict.headers) {
                                                                                        if (
                                                                                            other !== h &&
                                                                                            next[other] ===
                                                                                                conflict.column_key
                                                                                        ) {
                                                                                            delete next[other];
                                                                                        }
                                                                                    }
                                                                                    next[h] = conflict.column_key;
                                                                                    return next;
                                                                                });
                                                                            }}
                                                                        >
                                                                            Gunakan &quot;{h}&quot;
                                                                        </Button>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </AlertDescription>
                                                    </Alert>
                                                );
                                            })}
                                        </div>
                                    )}

                                    <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="relative flex-1 sm:max-w-xs">
                                            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                                            <Input
                                                value={mappingSearch}
                                                onChange={(e) => setMappingSearch(e.target.value)}
                                                placeholder="Cari kolom standar atau berkas..."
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
                                                Semua ({columns.length})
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
                                    {filteredColumns.length === 0 ? (
                                        <p className="py-8 text-center text-sm text-muted-foreground">
                                            {columns.length === 0
                                                ? 'Tidak ada kolom standar SIER untuk dicocokkan.'
                                                : 'Tidak ada kolom yang sesuai dengan pencarian atau filter.'}
                                        </p>
                                    ) : (
                                        <div className="overflow-hidden rounded-lg border">
                                            <div className="hidden grid-cols-12 border-b bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground md:grid">
                                                <div className="col-span-5">Kolom Standar SIER</div>
                                                <div className="col-span-2 text-center">Status</div>
                                                <div className="col-span-5">Kolom dari Berkas</div>
                                            </div>
                                            <div className="divide-y">
                                                {filteredColumns.map((col) => {
                                                    const mappedHeader = getMappedHeader(col.column_key);
                                                    const statusMeta = getColumnMatchStatus(col, mappedHeader);

                                                    const rowOptions = headers.map((h) => {
                                                        const assignedTarget = mapping[h];
                                                        const isUsedElsewhere = Boolean(
                                                            assignedTarget &&
                                                            assignedTarget !== '__ignore__' &&
                                                            assignedTarget !== col.column_key,
                                                        );
                                                        const samples = sampleValuesByHeader[h] ?? [];
                                                        const sampleText =
                                                            samples.length > 0 ? ` (Contoh: ${samples[0]})` : '';
                                                        return {
                                                            value: h,
                                                            label: `${h}${sampleText}${isUsedElsewhere ? ' — Sudah dipetakan' : ''}`,
                                                            disabled: isUsedElsewhere,
                                                        };
                                                    });

                                                    return (
                                                        <div
                                                            key={col.id}
                                                            className="grid grid-cols-1 items-center gap-2 p-2.5 md:grid-cols-12"
                                                        >
                                                            <div className="md:col-span-5">
                                                                <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-foreground">
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <span className="text-xs font-medium">
                                                                            {col.display_label}
                                                                        </span>
                                                                        {col.is_required && (
                                                                            <Badge
                                                                                variant="destructive"
                                                                                className="px-1.5 py-0 text-[10px]"
                                                                            >
                                                                                Wajib
                                                                            </Badge>
                                                                        )}
                                                                    </div>
                                                                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                                                        {col.column_key}
                                                                        {col.data_type ? ` • ${col.data_type}` : ''}
                                                                        {col.relation_target
                                                                            ? ` • Ref: ${ENTITY_TYPE_LABELS[col.relation_target] ?? col.relation_target}`
                                                                            : ''}
                                                                    </p>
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
                                                                        value={mappedHeader}
                                                                        onValueChange={(val) =>
                                                                            handleTargetAssign(col.column_key, val)
                                                                        }
                                                                        pinnedOptions={[
                                                                            {
                                                                                value: '',
                                                                                label: '— Pilih kolom berkas —',
                                                                            },
                                                                        ]}
                                                                        options={rowOptions}
                                                                        placeholder="— Pilih kolom berkas —"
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
                                                disabled={availableSuggestionsCount === 0}
                                                onClick={() => setApplyAllDialogOpen(true)}
                                            >
                                                <CheckCheck className="size-4" />
                                                Terapkan Semua Saran ({availableSuggestionsCount})
                                            </Button>
                                        )}
                                    </div>
                                </CardHeader>

                                <CardContent className="space-y-4">
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="relative flex-1 sm:max-w-xs">
                                            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                                            <Input
                                                value={colSearch}
                                                onChange={(e) => setColSearch(e.target.value)}
                                                placeholder="Cari kolom..."
                                                className="h-8 pl-8 text-xs"
                                            />
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={colFilter === 'all' ? 'default' : 'outline'}
                                                onClick={() => setColFilter('all')}
                                            >
                                                Semua Kolom ({columns.length})
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={colFilter === 'issues' ? 'default' : 'outline'}
                                                onClick={() => setColFilter('issues')}
                                            >
                                                Bermasalah ({issueColumnKeys.size})
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={colFilter === 'required' ? 'default' : 'outline'}
                                                onClick={() => setColFilter('required')}
                                            >
                                                Wajib ({requiredCount})
                                            </Button>
                                        </div>
                                    </div>

                                    {visibleRows.length === 0 ? (
                                        <p className="py-8 text-center text-sm text-muted-foreground">
                                            {rowFilter === 'flagged'
                                                ? 'Semua baris sudah sesuai.'
                                                : 'Tidak ada baris data pada filter ini.'}
                                        </p>
                                    ) : (
                                        <div className="max-h-[70vh] overflow-auto rounded-lg border">
                                            <table className="w-full border-collapse text-left text-xs">
                                                <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur">
                                                    <tr className="border-b">
                                                        <th className="sticky left-0 z-30 w-14 whitespace-nowrap bg-muted px-3 py-2.5 font-semibold text-muted-foreground">
                                                            #
                                                        </th>
                                                        <th className="sticky left-14 z-30 min-w-[140px] whitespace-nowrap border-r bg-muted px-3 py-2.5 font-semibold text-muted-foreground">
                                                            Status
                                                        </th>
                                                        {visibleColumns.map((col) => (
                                                            <th
                                                                key={col.column_key}
                                                                className="min-w-[180px] px-3 py-2.5 align-top font-semibold"
                                                            >
                                                                <div className="flex items-center gap-1 text-xs text-foreground">
                                                                    <span>{col.display_label}</span>
                                                                    {col.is_required && (
                                                                        <span className="text-destructive">*</span>
                                                                    )}
                                                                </div>
                                                                <div className="mt-0.5 font-mono text-[10px] font-normal text-muted-foreground">
                                                                    {col.column_key} · {col.data_type}
                                                                </div>
                                                            </th>
                                                        ))}
                                                        {isEditable && (
                                                            <th className="sticky right-0 z-30 w-28 border-l bg-muted px-3 py-2.5 text-right font-semibold text-muted-foreground">
                                                                Aksi
                                                            </th>
                                                        )}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y">
                                                    {visibleColumns.length === 0 ? (
                                                        <tr>
                                                            <td
                                                                colSpan={2 + (isEditable ? 1 : 0)}
                                                                className="px-4 py-8 text-center text-sm text-muted-foreground"
                                                            >
                                                                Tidak ada kolom yang sesuai dengan filter ini.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        visibleRows.map((row) => {
                                                            const currentEdits = rowEdits[row.id] ?? {};
                                                            const isFlagged = row.validation_status === 'flagged';
                                                            const { byColumnKey, unmappedRowErrors } =
                                                                partitionRowErrors(
                                                                    row.validation_errors,
                                                                    columns,
                                                                    headerByColumnKey,
                                                                );
                                                            const cellStates = Object.fromEntries(
                                                                columns.map((col) => {
                                                                    const mappedHeader =
                                                                        headerByColumnKey[col.column_key];
                                                                    const cellKey =
                                                                        mappedHeader &&
                                                                        (mappedHeader in (row.raw_data ?? {}) ||
                                                                            mappedHeader in currentEdits)
                                                                            ? mappedHeader
                                                                            : col.column_key;
                                                                    const originalVal = formatCellValue(
                                                                        row.raw_data?.[cellKey],
                                                                    );
                                                                    const editedVal =
                                                                        currentEdits[cellKey] ?? originalVal;
                                                                    const isModified = editedVal !== originalVal;
                                                                    const colErr = byColumnKey[col.column_key] ?? null;
                                                                    const colRefOptions =
                                                                        refOptions?.[col.column_key] ?? [];
                                                                    const suggestedVal = resolveCellSuggestion(
                                                                        row,
                                                                        col,
                                                                        cellKey,
                                                                        editedVal,
                                                                        colErr,
                                                                        refOptions?.[col.column_key],
                                                                    );
                                                                    const liveError = isEditable
                                                                        ? validateCellWithRef(
                                                                              editedVal,
                                                                              col,
                                                                              colRefOptions,
                                                                          )
                                                                        : null;
                                                                    const cellError = isModified
                                                                        ? liveError
                                                                        : (colErr ?? liveError);
                                                                    return [
                                                                        col.column_key,
                                                                        {
                                                                            cellKey,
                                                                            originalVal,
                                                                            editedVal,
                                                                            isModified,
                                                                            colErr,
                                                                            colRefOptions,
                                                                            suggestedVal,
                                                                            cellError,
                                                                        },
                                                                    ];
                                                                }),
                                                            );
                                                            const erroredCols = columns.filter((col) =>
                                                                Boolean(byColumnKey[col.column_key]),
                                                            );
                                                            const hasAnyEdit = columns.some(
                                                                (col) => cellStates[col.column_key].isModified,
                                                            );
                                                            const hasAnyCellError = columns.some(
                                                                (col) => cellStates[col.column_key].cellError !== null,
                                                            );
                                                            const isRowLocallyFixed =
                                                                isFlagged &&
                                                                unmappedRowErrors.length === 0 &&
                                                                !hasAnyCellError &&
                                                                (erroredCols.length > 0
                                                                    ? erroredCols.every(
                                                                          (col) =>
                                                                              cellStates[col.column_key].isModified,
                                                                      )
                                                                    : hasAnyEdit);

                                                            return (
                                                                <tr
                                                                    key={row.id}
                                                                    ref={(el) => {
                                                                        rowRefs.current[row.id] = el;
                                                                    }}
                                                                    className={cn(
                                                                        'align-top transition-colors hover:bg-muted/20',
                                                                        isFlagged &&
                                                                            (isRowLocallyFixed
                                                                                ? 'bg-amber-50/40 dark:bg-amber-950/15'
                                                                                : 'bg-destructive/5'),
                                                                    )}
                                                                >
                                                                    <td className="sticky left-0 z-10 w-14 whitespace-nowrap bg-background px-3 py-2.5 font-mono font-semibold text-muted-foreground">
                                                                        #{row.row_number}
                                                                    </td>
                                                                    <td className="sticky left-14 z-10 min-w-[140px] border-r bg-background px-3 py-2.5">
                                                                        <div className="flex flex-wrap items-center gap-1">
                                                                            <Badge
                                                                                variant={
                                                                                    row.validation_status === 'valid'
                                                                                        ? 'success'
                                                                                        : isRowLocallyFixed
                                                                                          ? 'warning'
                                                                                          : 'destructive'
                                                                                }
                                                                            >
                                                                                {row.validation_status === 'valid'
                                                                                    ? 'Sudah Sesuai'
                                                                                    : isRowLocallyFixed
                                                                                      ? 'Siap Dicek / Belum Disimpan'
                                                                                      : 'Perlu Diperbaiki'}
                                                                            </Badge>
                                                                            {row.value_confirmed && (
                                                                                <Badge variant="outline">
                                                                                    Terkonfirmasi
                                                                                </Badge>
                                                                            )}
                                                                            {row.ai_confidence != null && (
                                                                                <Badge
                                                                                    variant="secondary"
                                                                                    className="text-[10px]"
                                                                                >
                                                                                    AI{' '}
                                                                                    {Math.round(
                                                                                        row.ai_confidence * 100,
                                                                                    )}
                                                                                    %
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                        {isFlagged &&
                                                                            (row.ai_reason ||
                                                                                unmappedRowErrors.length > 0) && (
                                                                                <div className="mt-1.5 max-w-[220px] space-y-0.5 text-[11px] text-destructive">
                                                                                    {row.ai_reason && (
                                                                                        <p className="font-medium">
                                                                                            {row.ai_reason}
                                                                                        </p>
                                                                                    )}
                                                                                    {unmappedRowErrors.length > 0 && (
                                                                                        <p>
                                                                                            {unmappedRowErrors.join(
                                                                                                '; ',
                                                                                            )}
                                                                                        </p>
                                                                                    )}
                                                                                </div>
                                                                            )}
                                                                    </td>
                                                                    {visibleColumns.map((col) => {
                                                                        const {
                                                                            cellKey,
                                                                            originalVal,
                                                                            editedVal,
                                                                            isModified,
                                                                            colRefOptions,
                                                                            suggestedVal,
                                                                            cellError,
                                                                        } = cellStates[col.column_key];
                                                                        const suggestionKey = `${row.id}:${cellKey}`;
                                                                        const isSuggestionApplied =
                                                                            Boolean(
                                                                                appliedSuggestions[suggestionKey],
                                                                            ) &&
                                                                            suggestedVal !== '' &&
                                                                            editedVal === suggestedVal;
                                                                        const hasSuggestion =
                                                                            suggestedVal !== '' &&
                                                                            suggestedVal !== editedVal &&
                                                                            !dismissedSuggestions[suggestionKey];
                                                                        const formattedPreview = formatPreviewByColumn(
                                                                            editedVal,
                                                                            col,
                                                                        );

                                                                        return (
                                                                            <td
                                                                                key={col.column_key}
                                                                                className="min-w-[180px] px-3 py-2 align-top"
                                                                            >
                                                                                <div className="space-y-1">
                                                                                    <Input
                                                                                        disabled={!isEditable}
                                                                                        list={
                                                                                            Boolean(
                                                                                                col.relation_target,
                                                                                            ) &&
                                                                                            (refOptions?.[
                                                                                                col.column_key
                                                                                            ]?.length ?? 0) > 0
                                                                                                ? `ref-list-${col.column_key}`
                                                                                                : undefined
                                                                                        }
                                                                                        className={cn(
                                                                                            'h-8 font-mono text-xs',
                                                                                            (isModified ||
                                                                                                isSuggestionApplied) &&
                                                                                                !cellError &&
                                                                                                'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20',
                                                                                            cellError &&
                                                                                                'border-destructive focus-visible:ring-destructive',
                                                                                        )}
                                                                                        placeholder={
                                                                                            col.is_required
                                                                                                ? `Isi ${col.display_label}...`
                                                                                                : undefined
                                                                                        }
                                                                                        value={editedVal}
                                                                                        onChange={(e) =>
                                                                                            updateCellEdit(
                                                                                                row.id,
                                                                                                cellKey,
                                                                                                e.target.value,
                                                                                            )
                                                                                        }
                                                                                    />

                                                                                    {cellError && (
                                                                                        <p className="text-[11px] font-medium text-destructive">
                                                                                            {cellError}
                                                                                        </p>
                                                                                    )}

                                                                                    {cellError &&
                                                                                        isEditable &&
                                                                                        col.relation_target &&
                                                                                        colRefOptions.length > 0 && (
                                                                                            <select
                                                                                                aria-label={`Pilih nilai referensi ${col.display_label}`}
                                                                                                className="h-7 w-full rounded border border-input bg-background px-1.5 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                                                                value=""
                                                                                                onChange={(e) => {
                                                                                                    if (
                                                                                                        e.target.value
                                                                                                    ) {
                                                                                                        updateCellEdit(
                                                                                                            row.id,
                                                                                                            cellKey,
                                                                                                            e.target
                                                                                                                .value,
                                                                                                        );
                                                                                                    }
                                                                                                }}
                                                                                            >
                                                                                                <option value="">
                                                                                                    Pilih nilai
                                                                                                    referensi...
                                                                                                </option>
                                                                                                {colRefOptions.map(
                                                                                                    (opt) => (
                                                                                                        <option
                                                                                                            key={opt}
                                                                                                            value={opt}
                                                                                                        >
                                                                                                            {opt}
                                                                                                        </option>
                                                                                                    ),
                                                                                                )}
                                                                                            </select>
                                                                                        )}

                                                                                    {editedVal !== originalVal && (
                                                                                        <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
                                                                                            <span className="truncate font-mono">
                                                                                                Asli:{' '}
                                                                                                {originalVal || '—'}
                                                                                            </span>
                                                                                            <div className="flex shrink-0 items-center gap-1">
                                                                                                {!cellError && (
                                                                                                    <Badge
                                                                                                        variant="warning"
                                                                                                        className="px-1.5 py-0 text-[10px]"
                                                                                                    >
                                                                                                        {isSuggestionApplied
                                                                                                            ? 'Saran diterapkan'
                                                                                                            : 'Diubah • Belum disimpan'}
                                                                                                    </Badge>
                                                                                                )}
                                                                                                {isEditable && (
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        title="Kembalikan ke Nilai Asli"
                                                                                                        className="inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground"
                                                                                                        onClick={() =>
                                                                                                            updateCellEdit(
                                                                                                                row.id,
                                                                                                                cellKey,
                                                                                                                originalVal,
                                                                                                            )
                                                                                                        }
                                                                                                    >
                                                                                                        <RotateCcw className="size-3" />
                                                                                                    </button>
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {formattedPreview &&
                                                                                        formattedPreview !==
                                                                                            editedVal && (
                                                                                            <p className="text-[11px] text-muted-foreground">
                                                                                                Tampilan:{' '}
                                                                                                {formattedPreview}
                                                                                            </p>
                                                                                        )}

                                                                                    {hasSuggestion && isEditable && (
                                                                                        <div className="flex items-center justify-between gap-1 rounded border border-sky-200 bg-sky-50/70 px-1.5 py-0.5 text-[11px] dark:border-sky-900/50 dark:bg-sky-950/20">
                                                                                            <span className="truncate text-sky-900 dark:text-sky-200">
                                                                                                Saran: {suggestedVal}
                                                                                            </span>
                                                                                            <div className="flex shrink-0 items-center gap-0.5">
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-sky-700"
                                                                                                    onClick={() =>
                                                                                                        acceptSuggestion(
                                                                                                            row.id,
                                                                                                            cellKey,
                                                                                                            suggestedVal,
                                                                                                        )
                                                                                                    }
                                                                                                >
                                                                                                    Pakai
                                                                                                </button>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    title="Abaikan saran"
                                                                                                    className="rounded p-0.5 text-muted-foreground hover:text-foreground"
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
                                                                                                </button>
                                                                                            </div>
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            </td>
                                                                        );
                                                                    })}
                                                                    {isEditable && (
                                                                        <td className="sticky right-0 z-10 border-l bg-background px-3 py-2 text-right align-top">
                                                                            <Button
                                                                                type="button"
                                                                                variant="outline"
                                                                                size="sm"
                                                                                className="h-8"
                                                                                disabled={savingRowId === row.id}
                                                                                onClick={() => saveSingleRow(row)}
                                                                            >
                                                                                {savingRowId === row.id ? (
                                                                                    <Loader2 className="size-3.5 animate-spin" />
                                                                                ) : (
                                                                                    <Save className="size-3.5" />
                                                                                )}
                                                                                Simpan
                                                                            </Button>
                                                                        </td>
                                                                    )}
                                                                </tr>
                                                            );
                                                        })
                                                    )}
                                                </tbody>
                                            </table>
                                            {visibleColumns.map((col) => {
                                                const opts = refOptions?.[col.column_key];
                                                if (!col.relation_target || (opts?.length ?? 0) === 0) {
                                                    return null;
                                                }
                                                return (
                                                    <datalist key={col.column_key} id={`ref-list-${col.column_key}`}>
                                                        {opts.map((opt) => (
                                                            <option key={opt} value={opt} />
                                                        ))}
                                                    </datalist>
                                                );
                                            })}
                                        </div>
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
                            akan dikirim ke PIC Master untuk diperiksa. Data tidak dapat diubah setelah dikirim, dan
                            pembatalan hanya tersedia dalam {cancelWindowMinutes} menit sebelum pemeriksaan dimulai.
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

            {/* Confirmation Dialog: Batalkan Pengajuan */}
            <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Batalkan Pengajuan dan Kembalikan ke Draf?</DialogTitle>
                        <DialogDescription>
                            Pengajuan akan dikembalikan ke status Draf tanpa menghapus data maupun riwayat pengiriman.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-2">
                        <Label htmlFor="cancel-reason">Alasan Pembatalan (Opsional)</Label>
                        <Input
                            id="cancel-reason"
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="Contoh: Perlu melengkapi data tambahan sebelum pemeriksaan"
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setCancelDialogOpen(false)}>
                            Tutup
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            disabled={cancellingBatch}
                            onClick={() => {
                                setCancellingBatch(true);
                                router.post(
                                    `/submissions/${batch.id}/cancel`,
                                    { reason: cancelReason },
                                    {
                                        preserveScroll: true,
                                        onFinish: () => setCancellingBatch(false),
                                        onSuccess: () => {
                                            setCancelDialogOpen(false);
                                            setCancelReason('');
                                        },
                                    },
                                );
                            }}
                        >
                            {cancellingBatch ? 'Membatalkan...' : 'Ya, Batalkan Pengajuan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Confirmation Dialog: Hapus Draf */}
            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Draf Pengajuan?</DialogTitle>
                        <DialogDescription>
                            Pengajuan{' '}
                            <span className="font-medium text-foreground">
                                {batch.file_name || SOURCE_LABELS[batch.source_type]}
                            </span>{' '}
                            beserta seluruh baris datanya akan dihapus permanen dan tidak dapat dikembalikan.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button type="button" variant="destructive" disabled={deletingBatch} onClick={deleteDraft}>
                            <Trash2 className="size-4" />
                            {deletingBatch ? 'Menghapus...' : 'Ya, Hapus Draf'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
