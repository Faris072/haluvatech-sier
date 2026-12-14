import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    DataGrid as HaluvaDataGrid,
    DataGridEmptyRow,
    DataGridPagination,
    DataGridSearch,
    DataGridTabs,
    DataGridToolbar,
    DataGridToolbarSeparator,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    Camera,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Copy,
    Download,
    Eye,
    FileSpreadsheet,
    FileText,
    Info,
    Plug,
    Plus,
    RefreshCw,
    ScanText,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import { type DragEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { DocumentPreviewPanel } from '@/components/DocumentPreviewPanel';
import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import SubmissionFlowTabs from '@/components/SubmissionFlowTabs';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber, formatPeriodMonth } from '@/lib/format';
import { getBatchStatusMeta } from '@/lib/status';
import { cn } from '@/lib/utils';
import {
    BATCH_STATUS_META,
    type BatchStatus,
    type DataDictionaryTemplate,
    formatNumberID,
    type ImportBatch,
    type Paginator,
    type SharedProps,
} from '@/types';

interface SubmissionsIndexProps {
    batches: Paginator<ImportBatch>;
    templates: DataDictionaryTemplate[];
    view?: string;
}

type SourceMethod = 'excel_csv' | 'photo_pdf' | 'manual' | 'integration';

const SOURCE_METHODS: {
    id: SourceMethod;
    title: string;
    description: string;
    icon: typeof FileSpreadsheet;
}[] = [
    {
        id: 'excel_csv',
        title: 'Unggah Excel atau CSV',
        description: 'Gunakan berkas yang biasa digunakan divisi Anda.',
        icon: FileSpreadsheet,
    },
    {
        id: 'photo_pdf',
        title: 'Unggah Foto atau PDF',
        description: 'Sistem akan membaca dan mengambil data dari dokumen Anda secara otomatis.',
        icon: Camera,
    },
    {
        id: 'manual',
        title: 'Isi Secara Manual',
        description: 'Masukkan data langsung melalui formulir yang tersedia.',
        icon: FileText,
    },
    {
        id: 'integration',
        title: 'Integrasi Aplikasi',
        description: 'Ambil data dari aplikasi divisi yang telah terhubung.',
        icon: Plug,
    },
];
const SOURCE_TYPE_LABELS: Record<ImportBatch['source_type'], string> = {
    csv: 'Excel atau CSV (CSV)',
    xlsx: 'Excel atau CSV (XLSX)',
    form: 'Isi Secara Manual',
    hardfile: 'Foto atau PDF',
    integration: 'Integrasi Aplikasi',
};

const DATA_TYPE_LABELS: Record<string, string> = {
    string: 'Teks',
    number: 'Angka',
    date: 'Tanggal',
    boolean: 'Ya/Tidak',
    enum: 'Pilihan',
};

function currentMonth(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function buildSamplePayload(template?: DataDictionaryTemplate): string {
    if (!template || !template.columns?.length) {
        return JSON.stringify([{ kode: 'DATA-001', nama: 'Contoh Data Divisi' }], null, 2);
    }
    const sampleRow: Record<string, string> = {};
    for (const col of template.columns) {
        if (col.data_type === 'number') {
            sampleRow[col.column_key] = '100';
        } else if (col.data_type === 'date') {
            sampleRow[col.column_key] = '2026-12-01';
        } else if (col.data_type === 'boolean') {
            sampleRow[col.column_key] = 'true';
        } else if (col.validation_rules?.enum_values?.length) {
            sampleRow[col.column_key] = col.validation_rules.enum_values[0];
        } else {
            sampleRow[col.column_key] = `Contoh ${col.display_label}`;
        }
    }
    return JSON.stringify([sampleRow], null, 2);
}

function TemplatePreviewPanel({
    template,
    showDownloadButtons = false,
}: {
    template?: DataDictionaryTemplate;
    showDownloadButtons?: boolean;
}) {
    const [expanded, setExpanded] = useState(false);

    if (!template) return null;
    const cols = template.columns ?? [];

    return (
        <div className="rounded-lg border bg-muted/30 p-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5 text-xs">
                    <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="space-y-0.5">
                        <p className="font-medium text-foreground">Templat Data: {template.name}</p>
                        <p className="text-muted-foreground">
                            {template.description || `Struktur standar (${cols.length} kolom).`}
                        </p>
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {cols.length > 0 && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => setExpanded((prev) => !prev)}>
                            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                            Pratinjau Struktur Kolom ({cols.length})
                        </Button>
                    )}
                    {showDownloadButtons && (
                        <>
                            <Button variant="outline" size="sm" asChild>
                                <a href={`/submissions/templates/${template.id}/download?format=xlsx`}>
                                    <Download className="size-3.5" />
                                    Unduh Excel
                                </a>
                            </Button>
                            <Button variant="outline" size="sm" asChild>
                                <a href={`/submissions/templates/${template.id}/download?format=csv`}>
                                    <Download className="size-3.5" />
                                    Unduh CSV
                                </a>
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {expanded && cols.length > 0 && (
                <div className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2 lg:grid-cols-3">
                    {cols.map((col) => (
                        <div
                            key={col.id}
                            className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                        >
                            <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">{col.display_label}</p>
                                <p className="truncate font-mono text-[11px] text-muted-foreground">
                                    {col.column_key} • {DATA_TYPE_LABELS[col.data_type] ?? col.data_type}
                                </p>
                            </div>
                            <Badge
                                variant={col.is_required ? 'destructive' : 'secondary'}
                                className="shrink-0 text-[10px]"
                            >
                                {col.is_required ? 'Wajib' : 'Opsional'}
                            </Badge>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function Index({ batches, templates, view }: SubmissionsIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canSubmit = Boolean(props.auth?.can?.submitData);
    const isStatusView = view === 'status';
    const [adminStatusTab, setAdminStatusTab] = useState<string>('all');
    const [adminSearch, setAdminSearch] = useState<string>('');
    const [previewBatch, setPreviewBatch] = useState<ImportBatch | null>(null);
    const [formOpen, setFormOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<ImportBatch | null>(null);
    const [deletingBatch, setDeletingBatch] = useState(false);
    const [adminSourceTab, setAdminSourceTab] = useState<'softfile' | 'hardfile'>('softfile');
    const activeTemplates = useMemo(() => {
        const active = templates.filter((t) => t.is_active);
        return active.length > 0 ? active : templates;
    }, [templates]);

    const activeTemplate = activeTemplates[0];
    const [sourceMethod, setSourceMethod] = useState<SourceMethod>('excel_csv');

    // Excel / CSV state
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const cameraInputRef = useRef<HTMLInputElement | null>(null);
    const [dragActive, setDragActive] = useState(false);

    const importForm = useForm<{
        period_month: string;
        file: File | null;
    }>({
        period_month: currentMonth(),
        file: null,
    });

    // Foto atau PDF state
    const hardfileInputRef = useRef<HTMLInputElement | null>(null);
    const [hardfileDragActive, setHardfileDragActive] = useState(false);
    const hardfileForm = useForm<{
        period_month: string;
        file: File | null;
    }>({
        period_month: currentMonth(),
        file: null,
    });

    // Isi Secara Manual state
    const [formPeriod, setFormPeriod] = useState(currentMonth());
    const [formRows, setFormRows] = useState<Record<string, string>[]>([{}]);
    const [formSubmitting, setFormSubmitting] = useState(false);

    const formColumns = activeTemplate?.columns ?? [];

    const nonEmptyRows = useMemo(
        () => formRows.filter((row) => Object.values(row).some((val) => String(val ?? '').trim() !== '')),
        [formRows],
    );

    // Integrasi Aplikasi state
    const [integrationPeriod, setIntegrationPeriod] = useState(currentMonth());
    const [sourceApp, setSourceApp] = useState('SIM-DIVISI');
    const [showJsonImport, setShowJsonImport] = useState(false);
    const [payloadJson, setPayloadJson] = useState(() => buildSamplePayload(activeTemplate));
    const [payloadError, setPayloadError] = useState<string | null>(null);
    const [integrating, setIntegrating] = useState(false);

    // Status Pengajuan filters
    const [filterPeriod, setFilterPeriod] = useState('');
    const [filterStatus, setFilterStatus] = useState('');

    const filteredBatches = useMemo(() => {
        return batches.data.filter((batch) => {
            if (filterPeriod && batch.period_month !== filterPeriod) return false;
            if (filterStatus && batch.status !== filterStatus) return false;
            return true;
        });
    }, [batches.data, filterPeriod, filterStatus]);

    const statusCounts = useMemo(() => {
        return filteredBatches.reduce(
            (acc, b) => {
                acc.valid += b.valid_rows;
                acc.flagged += b.flagged_rows;
                acc.published += b.published_rows;
                if (b.status === 'submitted' || b.status === 'rejected') {
                    acc.pendingReview += 1;
                }
                return acc;
            },
            { valid: 0, flagged: 0, pendingReview: 0, published: 0 },
        );
    }, [filteredBatches]);

    const statusFilterOptions = useMemo(() => {
        const opts = (Object.keys(BATCH_STATUS_META) as BatchStatus[]).map((key) => ({
            value: key,
            label: BATCH_STATUS_META[key].label,
        }));
        return [{ value: '', label: 'Semua Status' }, ...opts];
    }, []);

    const clearImportFile = () => {
        importForm.setData('file', null);
        importForm.clearErrors('file');
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const clearHardfileFile = () => {
        hardfileForm.setData('file', null);
        hardfileForm.clearErrors('file');
        if (hardfileInputRef.current) {
            hardfileInputRef.current.value = '';
        }
    };

    const submitImport = (e: FormEvent) => {
        e.preventDefault();
        if (!importForm.data.file) return;
        importForm.post('/submissions/import', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => clearImportFile(),
        });
    };

    const submitHardfile = (e: FormEvent) => {
        e.preventDefault();
        if (!hardfileForm.data.file) return;
        hardfileForm.post('/submissions/hardfile', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                clearHardfileFile();
                if (cameraInputRef.current) cameraInputRef.current.value = '';
            },
        });
    };

    const photoPreviewUrl = useMemo(
        () => (hardfileForm.data.file ? URL.createObjectURL(hardfileForm.data.file) : null),
        [hardfileForm.data.file],
    );
    useEffect(() => {
        return () => {
            if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
        };
    }, [photoPreviewUrl]);

    const submitIntegration = (e: FormEvent) => {
        e.preventDefault();

        let parsedRows: unknown;
        try {
            parsedRows = JSON.parse(payloadJson);
            if (!Array.isArray(parsedRows) || parsedRows.length === 0) {
                setPayloadError('Data JSON harus berupa daftar berisi minimal 1 baris data.');
                return;
            }
        } catch {
            setPayloadError('Format JSON tidak valid. Periksa kembali penulisan data.');
            return;
        }

        setPayloadError(null);
        setIntegrating(true);
        router.post(
            '/submissions/integrate',
            {
                period_month: integrationPeriod,
                source_app: sourceApp.trim() || 'SIM-DIVISI',
                rows: parsedRows as Record<string, string>[],
            },
            {
                preserveScroll: true,
                onFinish: () => setIntegrating(false),
            },
        );
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragActive(false);
        const droppedFile = e.dataTransfer.files?.[0];
        if (droppedFile) {
            importForm.setData('file', droppedFile);
            importForm.clearErrors('file');
        }
    };

    const handleHardfileDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setHardfileDragActive(false);
        const droppedFile = e.dataTransfer.files?.[0];
        if (droppedFile) {
            hardfileForm.setData('file', droppedFile);
            hardfileForm.clearErrors('file');
        }
    };

    const updateCell = (rowIndex: number, columnKey: string, value: string) => {
        setFormRows((prev) => prev.map((row, idx) => (idx === rowIndex ? { ...row, [columnKey]: value } : row)));
    };

    const addRow = () => {
        setFormRows((prev) => [...prev, {}]);
    };

    const duplicateRow = (rowIndex: number) => {
        setFormRows((prev) => {
            const target = { ...prev[rowIndex] };
            const next = [...prev];
            next.splice(rowIndex + 1, 0, target);
            return next;
        });
    };

    const removeRow = (rowIndex: number) => {
        setFormRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== rowIndex)));
    };

    const submitStandardForm = (e?: FormEvent) => {
        e?.preventDefault();
        if (nonEmptyRows.length === 0) return;
        setFormSubmitting(true);
        router.post(
            '/submissions/manual',
            {
                period_month: formPeriod,
                rows: nonEmptyRows,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setFormRows([{}]);
                    setFormOpen(false);
                },
                onFinish: () => setFormSubmitting(false),
            },
        );
    };

    const adminFilteredBatches = useMemo(() => {
        const q = adminSearch.trim().toLowerCase();
        return batches.data.filter((b) => {
            if (adminStatusTab !== 'all' && b.status !== adminStatusTab) return false;
            if (!q) return true;
            const hay =
                `${b.file_name ?? ''} ${b.divisi?.code ?? ''} ${b.divisi?.name ?? ''} ${b.template?.name ?? ''} ${formatPeriodMonth(b.period_month)}`.toLowerCase();
            return hay.includes(q);
        });
    }, [batches.data, adminStatusTab, adminSearch]);

    const adminStatusCounts = useMemo(() => {
        const counts = { all: batches.data.length, draft: 0, submitted: 0, partially_published: 0, published: 0 };
        for (const b of batches.data) {
            if (b.status === 'draft') counts.draft++;
            else if (b.status === 'submitted') counts.submitted++;
            else if (b.status === 'partially_published') counts.partially_published++;
            else if (b.status === 'published') counts.published++;
        }
        return counts;
    }, [batches.data]);

    const mapBatchBadgeVariant = (status: string): 'neutral' | 'info' | 'warning' | 'success' | 'danger' => {
        if (status === 'published') return 'success';
        if (status === 'partially_published') return 'warning';
        if (status === 'submitted') return 'info';
        if (status === 'rejected') return 'danger';
        return 'neutral';
    };

    const pageTitle = isStatusView
        ? 'Status Pengajuan'
        : isAdminOrTI
          ? 'Unggah & Input Laporan'
          : 'Upload Laporan Baru';

    const standardFormDialog = (
        <Dialog open={formOpen} onOpenChange={setFormOpen}>
            <DialogContent className="sm:max-w-5xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Input Formulir Standar (Multi-Baris)</DialogTitle>
                    <DialogDescription>
                        Isi beberapa baris data sekaligus sesuai kolom Templat Dokumen sebelum disimpan ke draf.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={submitStandardForm} className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="admin-form-period">Periode Bulan</Label>
                        <Input
                            id="admin-form-period"
                            type="month"
                            value={formPeriod}
                            onChange={(e) => setFormPeriod(e.target.value)}
                            required
                            className="max-w-xs"
                        />
                    </div>

                    <div className="flex items-center justify-between">
                        <p className="text-xs text-muted-foreground">Total baris: {formRows.length}</p>
                        <HaluvaButton type="button" variant="secondary" size="sm" onClick={addRow}>
                            <Plus className="size-3.5" />
                            Tambah Baris
                        </HaluvaButton>
                    </div>

                    <div className="max-h-[45vh] overflow-auto rounded-lg border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-10">#</TableHead>
                                    {formColumns.map((col) => (
                                        <TableHead key={col.id} className="min-w-36 whitespace-nowrap">
                                            {col.display_label}
                                            {col.is_required && <span className="ml-0.5 text-destructive">*</span>}
                                        </TableHead>
                                    ))}
                                    <TableHead className="w-20 text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {formRows.map((row, rowIdx) => (
                                    <TableRow key={rowIdx}>
                                        <TableCell className="font-mono text-xs text-muted-foreground">
                                            {rowIdx + 1}
                                        </TableCell>
                                        {formColumns.map((col) => (
                                            <TableCell key={col.id} className="p-1.5">
                                                <Input
                                                    value={row[col.column_key] ?? ''}
                                                    onChange={(e) => updateCell(rowIdx, col.column_key, e.target.value)}
                                                    placeholder={col.display_label}
                                                    required={col.is_required}
                                                />
                                            </TableCell>
                                        ))}
                                        <TableCell className="text-right whitespace-nowrap">
                                            <div className="flex justify-end gap-1">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => duplicateRow(rowIdx)}
                                                    title="Duplikat baris"
                                                >
                                                    <Copy className="size-3.5" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    disabled={formRows.length <= 1}
                                                    onClick={() => removeRow(rowIdx)}
                                                    title="Hapus baris"
                                                >
                                                    <Trash2 className="size-3.5 text-destructive" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>

                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setFormOpen(false)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton
                            type="submit"
                            variant="primary"
                            disabled={formSubmitting || !activeTemplate || nonEmptyRows.length === 0}
                        >
                            {formSubmitting ? 'Menyimpan...' : 'Simpan ke Draf'}
                        </HaluvaButton>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );

    if (isAdminOrTI) {
        return (
            <AppLayout
                title="Pengajuan Data"
                workArea={
                    previewBatch ? (
                        <DocumentPreviewPanel batch={previewBatch} onClose={() => setPreviewBatch(null)} />
                    ) : undefined
                }
                workAreaLabel="Pratinjau dokumen pengajuan"
                workAreaResizable
                workAreaDefaultWidth={540}
                workAreaMinWidth={320}
                workAreaMaxWidth={920}
            >
                <Head title={pageTitle} />

                <HaluvaPageHeader
                    title="Pengajuan Data"
                    description={
                        isStatusView
                            ? 'Pantau status pengajuan, hasil validasi awal, dan progres penerbitan laporan setiap divisi.'
                            : 'Unggah berkas laporan, dokumen pindai, atau input data standar sesuai templat aktif.'
                    }
                />

                <SubmissionFlowTabs active={isStatusView ? 'status' : 'upload'} />

                {isStatusView ? (
                    <HaluvaDataGrid
                        label="Daftar Status Pengajuan Data"
                        toolbar={
                            <DataGridToolbar
                                left={
                                    <DataGridTabs
                                        ariaLabel="Filter status pengajuan"
                                        value={adminStatusTab}
                                        onChange={setAdminStatusTab}
                                        tabs={[
                                            { value: 'all', label: 'Semua', count: adminStatusCounts.all },
                                            { value: 'draft', label: 'Draf', count: adminStatusCounts.draft },
                                            {
                                                value: 'submitted',
                                                label: 'Menunggu Pemeriksaan',
                                                count: adminStatusCounts.submitted,
                                            },
                                            {
                                                value: 'partially_published',
                                                label: 'Terbit Sebagian',
                                                count: adminStatusCounts.partially_published,
                                            },
                                            { value: 'published', label: 'Terbit', count: adminStatusCounts.published },
                                        ]}
                                    />
                                }
                                right={
                                    <>
                                        <DataGridSearch
                                            value={adminSearch}
                                            onChange={setAdminSearch}
                                            placeholder="Cari berkas, divisi, atau templat..."
                                            tooltip="Cari pengajuan"
                                            clearLabel="Hapus pencarian"
                                        />
                                        {canSubmit && (
                                            <>
                                                <DataGridToolbarSeparator />
                                                <HaluvaButton
                                                    variant="primary"
                                                    size="md"
                                                    onClick={() => router.visit('/submissions')}
                                                >
                                                    <Upload className="size-3.5" />
                                                    Unggah Laporan
                                                </HaluvaButton>
                                            </>
                                        )}
                                    </>
                                }
                            />
                        }
                        footer={
                            <DataGridPagination
                                page={batches.current_page}
                                pageSize={batches.per_page || 15}
                                totalItems={batches.total}
                                onPageChange={(nextPage) =>
                                    router.get(
                                        '/submissions/status',
                                        { page: nextPage > 1 ? nextPage : undefined },
                                        { preserveState: true, replace: true },
                                    )
                                }
                                labels={{
                                    summary: ({ from, to, total }) =>
                                        total === 0
                                            ? '0 pengajuan'
                                            : `Menampilkan ${formatNumber(from)}–${formatNumber(to)} dari ${formatNumber(total)} pengajuan`,
                                    previous: 'Halaman sebelumnya',
                                    next: 'Halaman berikutnya',
                                    navigation: 'Navigasi halaman pengajuan',
                                }}
                            />
                        }
                    >
                        <thead>
                            <tr>
                                <th scope="col" className="w-36">
                                    Periode
                                </th>
                                <th scope="col">Divisi &amp; Sumber</th>
                                <th scope="col">Templat</th>
                                <th scope="col">Ringkasan Baris</th>
                                <th scope="col" className="w-40">
                                    Status
                                </th>
                                <th scope="col" className="haluva-data-grid__actions w-28">
                                    Aksi
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {adminFilteredBatches.length === 0 ? (
                                <DataGridEmptyRow
                                    colSpan={6}
                                    title={
                                        batches.data.length === 0
                                            ? 'Belum ada pengajuan data'
                                            : 'Pengajuan tidak ditemukan'
                                    }
                                    description={
                                        batches.data.length === 0
                                            ? 'Pengajuan laporan dari divisi akan tampil di sini.'
                                            : 'Coba ubah tab status atau gunakan kata kunci lain.'
                                    }
                                    action={
                                        adminSearch || adminStatusTab !== 'all' ? (
                                            <HaluvaButton
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => {
                                                    setAdminSearch('');
                                                    setAdminStatusTab('all');
                                                }}
                                            >
                                                Hapus filter
                                            </HaluvaButton>
                                        ) : undefined
                                    }
                                />
                            ) : (
                                adminFilteredBatches.map((batch) => {
                                    const meta = getBatchStatusMeta(batch.status);
                                    const isPreviewing = previewBatch?.id === batch.id;
                                    return (
                                        <tr
                                            key={batch.id}
                                            onClick={() => setPreviewBatch(isPreviewing ? null : batch)}
                                            className={cn(
                                                'cursor-pointer transition-colors',
                                                isPreviewing && 'bg-[var(--haluva-hover-surface)]',
                                            )}
                                        >
                                            <td className="whitespace-nowrap text-xs text-[var(--haluva-muted-text)]">
                                                {formatPeriodMonth(batch.period_month)}
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setPreviewBatch(isPreviewing ? null : batch);
                                                    }}
                                                    className="group flex items-center gap-1.5 text-left font-medium text-[var(--haluva-text-color)] hover:text-[var(--haluva-action)]"
                                                >
                                                    <FileSpreadsheet className="size-3.5 shrink-0 text-[var(--haluva-muted-text)] group-hover:text-[var(--haluva-action)]" />
                                                    <span className="truncate underline-offset-2 group-hover:underline">
                                                        {batch.file_name ||
                                                            SOURCE_TYPE_LABELS[batch.source_type] ||
                                                            'Input Formulir'}
                                                    </span>
                                                </button>
                                                <span className="haluva-data-grid__cell-secondary">
                                                    {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}{' '}
                                                    · {SOURCE_TYPE_LABELS[batch.source_type] ?? batch.source_type}
                                                </span>
                                            </td>
                                            <td className="whitespace-nowrap">
                                                <HaluvaBadge variant="neutral">
                                                    {batch.template?.name ?? batch.entity_type}
                                                </HaluvaBadge>
                                            </td>
                                            <td className="whitespace-nowrap text-xs tabular-nums">
                                                <span className="font-medium text-[var(--haluva-text-color)]">
                                                    {formatNumber(batch.total_rows)} total
                                                </span>
                                                <span className="text-[var(--haluva-muted-text)]"> · </span>
                                                <span className="text-emerald-700">
                                                    {formatNumber(batch.valid_rows)} lolos
                                                </span>
                                                {batch.flagged_rows > 0 && (
                                                    <>
                                                        <span className="text-[var(--haluva-muted-text)]"> · </span>
                                                        <span className="text-red-600">
                                                            {formatNumber(batch.flagged_rows)} perlu diperbaiki
                                                        </span>
                                                    </>
                                                )}
                                                <span className="text-[var(--haluva-muted-text)]"> · </span>
                                                <span className="text-emerald-800">
                                                    {formatNumber(batch.published_rows)} terbit
                                                </span>
                                            </td>
                                            <td className="whitespace-nowrap">
                                                <HaluvaBadge variant={mapBatchBadgeVariant(batch.status)}>
                                                    {meta.label}
                                                </HaluvaBadge>
                                            </td>
                                            <td className="haluva-data-grid__actions">
                                                <Link href={`/submissions/${batch.id}`} className="no-underline">
                                                    <HaluvaButton variant="ghost" size="sm">
                                                        <Eye className="size-3.5" />
                                                        Detail
                                                    </HaluvaButton>
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </HaluvaDataGrid>
                ) : (
                    <HaluvaCard
                        header={
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-0.5">
                                    <HaluvaText as="h3" variant="label" className="font-semibold">
                                        Sumber Data Laporan
                                    </HaluvaText>
                                    <HaluvaText as="p" variant="caption" muted>
                                        Pilih metode pengajuan: unggah berkas Excel/CSV, dokumen pindai (OCR), atau
                                        input formulir standar.
                                    </HaluvaText>
                                </div>
                                <HaluvaButton
                                    variant="secondary"
                                    size="md"
                                    onClick={() => {
                                        setFormRows([{}]);
                                        setFormOpen(true);
                                    }}
                                    disabled={!activeTemplate}
                                >
                                    <FileText className="size-3.5" />
                                    Input Formulir Standar
                                </HaluvaButton>
                            </div>
                        }
                    >
                        <div className="space-y-5">
                            <DataGridTabs
                                ariaLabel="Pilih metode unggah laporan"
                                value={adminSourceTab}
                                onChange={(val) => setAdminSourceTab(val as 'softfile' | 'hardfile')}
                                tabs={[
                                    { value: 'softfile', label: 'Berkas Excel / CSV' },
                                    { value: 'hardfile', label: 'Dokumen Pindai (OCR)' },
                                ]}
                            />

                            {adminSourceTab === 'softfile' && (
                                <form onSubmit={submitImport} className="space-y-4">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="admin-import-period">Periode Bulan</Label>
                                        <Input
                                            id="admin-import-period"
                                            type="month"
                                            value={importForm.data.period_month}
                                            onChange={(e) => importForm.setData('period_month', e.target.value)}
                                            required
                                            className="max-w-xs"
                                        />
                                        {importForm.errors.period_month && (
                                            <p className="text-xs text-destructive">{importForm.errors.period_month}</p>
                                        )}
                                    </div>

                                    {activeTemplate && (
                                        <div className="flex flex-col gap-3 rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                                            <div className="flex items-start gap-2.5 text-xs">
                                                <Info className="mt-0.5 size-4 shrink-0 text-[var(--haluva-action)]" />
                                                <div className="space-y-0.5">
                                                    <p className="font-medium text-[var(--haluva-text-color)]">
                                                        Templat aktif: {activeTemplate.name} (v
                                                        {activeTemplate.version})
                                                    </p>
                                                    <p className="text-[var(--haluva-muted-text)]">
                                                        {activeTemplate.description ||
                                                            `Struktur standar berisi ${activeTemplate.columns?.length ?? 0} kolom.`}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                                                <a
                                                    href={`/submissions/templates/${activeTemplate.id}/download?format=xlsx`}
                                                    className="no-underline"
                                                >
                                                    <HaluvaButton type="button" variant="secondary" size="sm">
                                                        <Download className="size-3.5" />
                                                        Unduh .XLSX
                                                    </HaluvaButton>
                                                </a>
                                                <a
                                                    href={`/submissions/templates/${activeTemplate.id}/download?format=csv`}
                                                    className="no-underline"
                                                >
                                                    <HaluvaButton type="button" variant="secondary" size="sm">
                                                        <Download className="size-3.5" />
                                                        Unduh .CSV
                                                    </HaluvaButton>
                                                </a>
                                            </div>
                                        </div>
                                    )}

                                    <div
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            setDragActive(true);
                                        }}
                                        onDragLeave={() => setDragActive(false)}
                                        onDrop={handleDrop}
                                        onClick={() => fileInputRef.current?.click()}
                                        className={cn(
                                            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-9 text-center transition-colors',
                                            dragActive
                                                ? 'border-[var(--haluva-action)] bg-[var(--haluva-action)]/5'
                                                : 'border-[var(--haluva-border)] hover:border-[var(--haluva-action)]/60 hover:bg-[var(--haluva-hover-surface)]',
                                        )}
                                    >
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                                            className="hidden"
                                            onChange={(e) => importForm.setData('file', e.target.files?.[0] ?? null)}
                                        />
                                        <div className="flex size-10 items-center justify-center rounded-full bg-[var(--haluva-shell-surface)] text-[var(--haluva-action)]">
                                            <Upload className="size-4" />
                                        </div>
                                        <p className="text-sm font-medium text-[var(--haluva-text-color)]">
                                            {importForm.data.file
                                                ? importForm.data.file.name
                                                : 'Seret dan lepas berkas CSV atau XLSX di sini, atau klik untuk memilih'}
                                        </p>
                                        <p className="text-xs text-[var(--haluva-muted-text)]">
                                            Mendukung format .csv (koma / titik koma) dan .xlsx
                                        </p>
                                    </div>
                                    {importForm.errors.file && (
                                        <p className="text-xs text-destructive">{importForm.errors.file}</p>
                                    )}

                                    <div className="flex justify-end">
                                        <HaluvaButton
                                            type="submit"
                                            variant="primary"
                                            size="md"
                                            disabled={!importForm.data.file || importForm.processing}
                                        >
                                            <Upload className="size-3.5" />
                                            {importForm.processing ? 'Mengunggah...' : 'Unggah & Lanjutkan'}
                                        </HaluvaButton>
                                    </div>
                                </form>
                            )}

                            {adminSourceTab === 'hardfile' && (
                                <form onSubmit={submitHardfile} className="space-y-4">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="admin-hf-period">Periode Bulan</Label>
                                        <Input
                                            id="admin-hf-period"
                                            type="month"
                                            value={hardfileForm.data.period_month}
                                            onChange={(e) => hardfileForm.setData('period_month', e.target.value)}
                                            required
                                            className="max-w-xs"
                                        />
                                    </div>

                                    <div
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            setDragActive(true);
                                        }}
                                        onDragLeave={() => setDragActive(false)}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            setDragActive(false);
                                            const dropped = e.dataTransfer.files?.[0];
                                            if (dropped) hardfileForm.setData('file', dropped);
                                        }}
                                        onClick={() => hardfileInputRef.current?.click()}
                                        className={cn(
                                            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-9 text-center transition-colors',
                                            dragActive
                                                ? 'border-[var(--haluva-action)] bg-[var(--haluva-action)]/5'
                                                : 'border-[var(--haluva-border)] hover:border-[var(--haluva-action)]/60 hover:bg-[var(--haluva-hover-surface)]',
                                        )}
                                    >
                                        <input
                                            id="admin-hf-file"
                                            ref={hardfileInputRef}
                                            type="file"
                                            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                                            className="hidden"
                                            onChange={(e) => hardfileForm.setData('file', e.target.files?.[0] ?? null)}
                                        />
                                        {photoPreviewUrl ? (
                                            <img
                                                src={photoPreviewUrl}
                                                alt="Pratinjau foto dokumen"
                                                className="max-h-40 rounded-md border border-[var(--haluva-border)] object-contain"
                                            />
                                        ) : (
                                            <div className="flex size-10 items-center justify-center rounded-full bg-[var(--haluva-shell-surface)] text-[var(--haluva-action)]">
                                                <ScanText className="size-4" />
                                            </div>
                                        )}
                                        <p className="text-sm font-medium text-[var(--haluva-text-color)]">
                                            {hardfileForm.data.file
                                                ? hardfileForm.data.file.name
                                                : 'Seret dan lepas foto dokumen kertas di sini, atau klik untuk memilih'}
                                        </p>
                                        <p className="text-xs text-[var(--haluva-muted-text)]">
                                            Format JPG atau PNG, satu halaman per foto. Tabel dibaca otomatis (OCR).
                                        </p>
                                    </div>
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <p className="text-xs text-[var(--haluva-muted-text)]">
                                            Tips: letakkan kertas di permukaan datar, foto tegak lurus dari atas dengan
                                            cahaya terang tanpa bayangan, dan pastikan seluruh tabel termasuk baris
                                            judul kolomnya ikut terfoto.
                                        </p>
                                        <input
                                            ref={cameraInputRef}
                                            type="file"
                                            accept="image/jpeg,image/png"
                                            capture="environment"
                                            className="hidden"
                                            onChange={(e) => hardfileForm.setData('file', e.target.files?.[0] ?? null)}
                                        />
                                        <HaluvaButton
                                            type="button"
                                            variant="secondary"
                                            size="md"
                                            onClick={() => cameraInputRef.current?.click()}
                                        >
                                            <Camera className="size-3.5" />
                                            Ambil Foto
                                        </HaluvaButton>
                                    </div>
                                    {hardfileForm.errors.file && (
                                        <p className="text-xs text-destructive">{hardfileForm.errors.file}</p>
                                    )}

                                    <div className="flex justify-end">
                                        <HaluvaButton
                                            type="submit"
                                            variant="primary"
                                            size="md"
                                            disabled={!hardfileForm.data.file || hardfileForm.processing}
                                        >
                                            <ScanText className="size-3.5" />
                                            {hardfileForm.processing ? 'Memproses...' : 'Unggah & Ekstrak OCR'}
                                        </HaluvaButton>
                                    </div>
                                </form>
                            )}
                        </div>
                    </HaluvaCard>
                )}

                {standardFormDialog}
            </AppLayout>
        );
    }

    return (
        <AppLayout title={pageTitle}>
            <Head title={pageTitle} />

            <SubmissionFlowTabs active={isStatusView ? 'status' : 'upload'} />

            {!isStatusView ? (
                <Card id="upload">
                    <CardHeader className="space-y-4">
                        <div>
                            <CardTitle>Tambah Pengajuan Data</CardTitle>
                            <CardDescription>
                                Pilih cara memasukkan data divisi sesuai format yang tersedia.
                            </CardDescription>
                        </div>

                        {/* 4 Method Cards */}
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            {SOURCE_METHODS.map((method) => {
                                const Icon = method.icon;
                                const isSelected = sourceMethod === method.id;
                                return (
                                    <button
                                        key={method.id}
                                        type="button"
                                        onClick={() => setSourceMethod(method.id)}
                                        className={cn(
                                            'flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors',
                                            isSelected
                                                ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                                : 'border-border bg-card hover:border-primary/50 hover:bg-muted/30',
                                        )}
                                    >
                                        <div
                                            className={cn(
                                                'flex size-9 items-center justify-center rounded-lg',
                                                isSelected
                                                    ? 'bg-primary text-primary-foreground'
                                                    : 'bg-muted text-muted-foreground',
                                            )}
                                        >
                                            <Icon className="size-4" />
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-sm font-semibold text-foreground">{method.title}</p>
                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                {method.description}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </CardHeader>

                    <CardContent className="border-t pt-6">
                        {sourceMethod === 'excel_csv' && (
                            <form onSubmit={submitImport} className="space-y-4">
                                <div className="max-w-xs space-y-1.5">
                                    <Label htmlFor="import-period">Periode Laporan</Label>
                                    <Input
                                        id="import-period"
                                        type="month"
                                        value={importForm.data.period_month}
                                        onChange={(e) => importForm.setData('period_month', e.target.value)}
                                        required
                                    />
                                    {importForm.errors.period_month && (
                                        <p className="text-xs text-destructive">{importForm.errors.period_month}</p>
                                    )}
                                </div>

                                <TemplatePreviewPanel template={activeTemplate} showDownloadButtons />

                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => fileInputRef.current?.click()}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            fileInputRef.current?.click();
                                        }
                                    }}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setDragActive(true);
                                    }}
                                    onDragLeave={() => setDragActive(false)}
                                    onDrop={handleDrop}
                                    className={cn(
                                        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors',
                                        dragActive
                                            ? 'border-primary bg-primary/5'
                                            : 'border-muted-foreground/25 hover:border-primary/60 hover:bg-muted/30',
                                    )}
                                >
                                    <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                                        <Upload className="size-5" />
                                    </div>
                                    {importForm.data.file ? (
                                        <div className="space-y-2">
                                            <p className="text-sm font-medium text-foreground">
                                                {importForm.data.file.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {(importForm.data.file.size / 1024).toFixed(1)} KB
                                            </p>
                                            <div className="flex items-center justify-center gap-2 pt-1">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        fileInputRef.current?.click();
                                                    }}
                                                >
                                                    <RefreshCw className="size-3.5" />
                                                    Ganti Berkas
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        clearImportFile();
                                                    }}
                                                >
                                                    <X className="size-3.5" />
                                                    Hapus
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-1">
                                            <p className="text-sm font-medium text-foreground">
                                                Seret dan lepas berkas Excel atau CSV di sini, atau klik untuk memilih
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Format didukung: .xlsx, .csv • Ukuran maksimal 10 MB
                                            </p>
                                        </div>
                                    )}
                                    <Input
                                        ref={fileInputRef}
                                        id="import-file"
                                        type="file"
                                        accept=".csv,.xlsx"
                                        className="hidden"
                                        onChange={(e) => {
                                            importForm.setData('file', e.target.files?.[0] ?? null);
                                            importForm.clearErrors('file');
                                        }}
                                    />
                                </div>

                                {importForm.progress && (
                                    <div className="space-y-1">
                                        <div className="flex justify-between text-xs text-muted-foreground">
                                            <span>Mengunggah berkas...</span>
                                            <span>{importForm.progress.percentage}%</span>
                                        </div>
                                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                            <div
                                                className="h-full bg-primary transition-all"
                                                style={{ width: `${importForm.progress.percentage}%` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                {importForm.recentlySuccessful && (
                                    <Alert>
                                        <CheckCircle2 className="size-4 text-emerald-600" />
                                        <AlertDescription>
                                            Berkas berhasil diunggah dan siap diperiksa.
                                        </AlertDescription>
                                    </Alert>
                                )}

                                {importForm.errors.file && (
                                    <Alert variant="destructive">
                                        <AlertCircle className="size-4" />
                                        <AlertDescription>{importForm.errors.file}</AlertDescription>
                                    </Alert>
                                )}

                                <div className="flex justify-end">
                                    <Button type="submit" disabled={importForm.processing || !importForm.data.file}>
                                        <Upload className="size-4" />
                                        {importForm.processing ? 'Mengunggah...' : 'Unggah dan Periksa Data'}
                                    </Button>
                                </div>
                            </form>
                        )}

                        {sourceMethod === 'photo_pdf' && (
                            <form onSubmit={submitHardfile} className="space-y-4">
                                <div className="max-w-xs space-y-1.5">
                                    <Label htmlFor="hardfile-period">Periode Laporan</Label>
                                    <Input
                                        id="hardfile-period"
                                        type="month"
                                        value={hardfileForm.data.period_month}
                                        onChange={(e) => hardfileForm.setData('period_month', e.target.value)}
                                        required
                                    />
                                </div>

                                <TemplatePreviewPanel template={activeTemplate} />

                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => hardfileInputRef.current?.click()}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            hardfileInputRef.current?.click();
                                        }
                                    }}
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setHardfileDragActive(true);
                                    }}
                                    onDragLeave={() => setHardfileDragActive(false)}
                                    onDrop={handleHardfileDrop}
                                    className={cn(
                                        'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors',
                                        hardfileDragActive
                                            ? 'border-primary bg-primary/5'
                                            : 'border-muted-foreground/25 hover:border-primary/60 hover:bg-muted/30',
                                    )}
                                >
                                    {photoPreviewUrl && hardfileForm.data.file?.type.startsWith('image/') ? (
                                        <img
                                            src={photoPreviewUrl}
                                            alt="Pratinjau foto dokumen"
                                            className="size-16 shrink-0 rounded-md border object-cover"
                                        />
                                    ) : (
                                        <div className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                                            <Camera className="size-5" />
                                        </div>
                                    )}
                                    {hardfileForm.data.file ? (
                                        <div className="space-y-2">
                                            <p className="text-sm font-medium text-foreground">
                                                {hardfileForm.data.file.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {(hardfileForm.data.file.size / 1024).toFixed(1)} KB
                                            </p>
                                            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        cameraInputRef.current?.click();
                                                    }}
                                                >
                                                    <Camera className="size-3.5" />
                                                    Ambil Foto
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        hardfileInputRef.current?.click();
                                                    }}
                                                >
                                                    <RefreshCw className="size-3.5" />
                                                    Ganti Berkas
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        clearHardfileFile();
                                                    }}
                                                >
                                                    <X className="size-3.5" />
                                                    Hapus
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            <p className="text-sm font-medium text-foreground">
                                                Pilih atau seret berkas Foto atau PDF dokumen Anda
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Format didukung: .jpg, .jpeg, .png, .pdf • Ukuran maksimal 10 MB
                                            </p>
                                            <div className="pt-1">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        cameraInputRef.current?.click();
                                                    }}
                                                >
                                                    <Camera className="size-3.5" />
                                                    Ambil Foto
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                    <Input
                                        ref={cameraInputRef}
                                        type="file"
                                        accept="image/jpeg,image/png"
                                        capture="environment"
                                        className="hidden"
                                        onChange={(e) => {
                                            hardfileForm.setData('file', e.target.files?.[0] ?? null);
                                            hardfileForm.clearErrors('file');
                                        }}
                                    />
                                    <Input
                                        ref={hardfileInputRef}
                                        id="hardfile-input"
                                        type="file"
                                        accept=".jpg,.jpeg,.png,.pdf"
                                        className="hidden"
                                        onChange={(e) => {
                                            hardfileForm.setData('file', e.target.files?.[0] ?? null);
                                            hardfileForm.clearErrors('file');
                                        }}
                                    />
                                </div>

                                {hardfileForm.progress && (
                                    <div className="space-y-1">
                                        <div className="flex justify-between text-xs text-muted-foreground">
                                            <span>Membaca dokumen...</span>
                                            <span>{hardfileForm.progress.percentage}%</span>
                                        </div>
                                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                            <div
                                                className="h-full bg-primary transition-all"
                                                style={{ width: `${hardfileForm.progress.percentage}%` }}
                                            />
                                        </div>
                                    </div>
                                )}

                                {hardfileForm.errors.file && (
                                    <Alert variant="destructive">
                                        <AlertCircle className="size-4" />
                                        <AlertDescription>{hardfileForm.errors.file}</AlertDescription>
                                    </Alert>
                                )}

                                <div className="flex justify-end">
                                    <Button type="submit" disabled={hardfileForm.processing || !hardfileForm.data.file}>
                                        <Camera className="size-4" />
                                        {hardfileForm.processing ? 'Membaca Dokumen...' : 'Baca Dokumen'}
                                    </Button>
                                </div>
                            </form>
                        )}

                        {sourceMethod === 'manual' && (
                            <form onSubmit={submitStandardForm} className="space-y-4">
                                <div className="max-w-xs space-y-1.5">
                                    <Label htmlFor="form-period">Periode Laporan</Label>
                                    <Input
                                        id="form-period"
                                        type="month"
                                        value={formPeriod}
                                        onChange={(e) => setFormPeriod(e.target.value)}
                                        required
                                    />
                                </div>

                                <TemplatePreviewPanel template={activeTemplate} />

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-muted-foreground">
                                        {nonEmptyRows.length} baris siap disimpan
                                    </span>
                                    <Button type="button" variant="outline" size="sm" onClick={addRow}>
                                        <Plus className="size-3.5" />
                                        Tambah Baris
                                    </Button>
                                </div>

                                {formColumns.length === 0 ? (
                                    <p className="py-6 text-center text-sm text-muted-foreground">
                                        Templat aktif ini belum memiliki kolom.
                                    </p>
                                ) : (
                                    <div className="max-h-96 overflow-auto rounded-md border">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="w-12 text-center">#</TableHead>
                                                    {formColumns.map((col) => (
                                                        <TableHead key={col.id} className="min-w-40 whitespace-nowrap">
                                                            {col.display_label}
                                                            {col.is_required && (
                                                                <span className="ml-1 text-destructive">*</span>
                                                            )}
                                                        </TableHead>
                                                    ))}
                                                    <TableHead className="w-24 text-right whitespace-nowrap">
                                                        Aksi
                                                    </TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {formRows.map((row, rowIndex) => (
                                                    <TableRow key={rowIndex}>
                                                        <TableCell className="text-center font-mono text-xs text-muted-foreground">
                                                            {rowIndex + 1}
                                                        </TableCell>
                                                        {formColumns.map((col) => (
                                                            <TableCell key={col.id} className="p-1.5">
                                                                <Input
                                                                    className="h-8 text-xs"
                                                                    type={
                                                                        col.data_type === 'date'
                                                                            ? 'date'
                                                                            : col.data_type === 'number'
                                                                              ? 'number'
                                                                              : 'text'
                                                                    }
                                                                    value={row[col.column_key] ?? ''}
                                                                    onChange={(e) =>
                                                                        updateCell(
                                                                            rowIndex,
                                                                            col.column_key,
                                                                            e.target.value,
                                                                        )
                                                                    }
                                                                />
                                                            </TableCell>
                                                        ))}
                                                        <TableCell className="p-1.5 text-right whitespace-nowrap">
                                                            <div className="flex justify-end gap-1">
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="size-7"
                                                                    onClick={() => duplicateRow(rowIndex)}
                                                                    title="Duplikat Baris"
                                                                    aria-label={`Duplikat baris ${rowIndex + 1}`}
                                                                >
                                                                    <Copy className="size-3.5" />
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="size-7 text-destructive"
                                                                    disabled={formRows.length <= 1}
                                                                    onClick={() => removeRow(rowIndex)}
                                                                    title="Hapus Baris"
                                                                    aria-label={`Hapus baris ${rowIndex + 1}`}
                                                                >
                                                                    <Trash2 className="size-3.5" />
                                                                </Button>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </div>
                                )}

                                <div className="flex flex-wrap justify-end gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => submitStandardForm()}
                                        disabled={
                                            formSubmitting ||
                                            !activeTemplate ||
                                            formColumns.length === 0 ||
                                            nonEmptyRows.length === 0
                                        }
                                    >
                                        Simpan sebagai Draf
                                    </Button>
                                    <Button
                                        type="submit"
                                        disabled={
                                            formSubmitting ||
                                            !activeTemplate ||
                                            formColumns.length === 0 ||
                                            nonEmptyRows.length === 0
                                        }
                                    >
                                        {formSubmitting ? 'Menyimpan...' : 'Simpan & Periksa Data'}
                                    </Button>
                                </div>
                            </form>
                        )}

                        {sourceMethod === 'integration' && (
                            <form onSubmit={submitIntegration} className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-1.5">
                                        <Label htmlFor="int-period">Periode Laporan</Label>
                                        <Input
                                            id="int-period"
                                            type="month"
                                            value={integrationPeriod}
                                            onChange={(e) => setIntegrationPeriod(e.target.value)}
                                            required
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="int-app">Nama Aplikasi Sumber</Label>
                                        <Input
                                            id="int-app"
                                            value={sourceApp}
                                            onChange={(e) => setSourceApp(e.target.value)}
                                            placeholder="SIM-ASET / ERP-KEU"
                                            required
                                        />
                                    </div>
                                </div>

                                <TemplatePreviewPanel template={activeTemplate} />

                                <div className="rounded-lg border p-3.5">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium">Impor Data JSON</p>
                                            <p className="text-xs text-muted-foreground">
                                                Opsi lanjutan untuk memasukkan data JSON secara langsung dari aplikasi
                                                divisi.
                                            </p>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => setShowJsonImport((prev) => !prev)}
                                        >
                                            {showJsonImport ? (
                                                <>
                                                    <ChevronUp className="size-3.5" />
                                                    Tutup
                                                </>
                                            ) : (
                                                <>
                                                    <ChevronDown className="size-3.5" />
                                                    Buka Impor Data JSON
                                                </>
                                            )}
                                        </Button>
                                    </div>

                                    {showJsonImport && (
                                        <div className="mt-3 space-y-2 border-t pt-3">
                                            <div className="flex items-center justify-between">
                                                <Label htmlFor="int-payload">Data JSON</Label>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => {
                                                        setPayloadJson(buildSamplePayload(activeTemplate));
                                                        setPayloadError(null);
                                                    }}
                                                >
                                                    Muat Contoh Data
                                                </Button>
                                            </div>
                                            <Textarea
                                                id="int-payload"
                                                rows={7}
                                                value={payloadJson}
                                                onChange={(e) => setPayloadJson(e.target.value)}
                                                className="p-3 font-mono text-xs"
                                            />
                                            {payloadError && <p className="text-xs text-destructive">{payloadError}</p>}
                                        </div>
                                    )}
                                </div>

                                <div className="flex justify-end">
                                    <Button type="submit" disabled={integrating}>
                                        <Plug className="size-4" />
                                        {integrating ? 'Menyinkronkan...' : 'Ambil & Periksa Data'}
                                    </Button>
                                </div>
                            </form>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-4">
                    {/* Summary Counts */}
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <Card>
                            <CardContent className="p-4">
                                <p className="text-xs text-muted-foreground">Data Valid</p>
                                <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                                    {formatNumberID(statusCounts.valid)}
                                </p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-4">
                                <p className="text-xs text-muted-foreground">Bermasalah</p>
                                <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">
                                    {formatNumberID(statusCounts.flagged)}
                                </p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-4">
                                <p className="text-xs text-muted-foreground">Dalam Pemeriksaan / Bukti</p>
                                <p className="mt-1 text-2xl font-bold text-sky-700 dark:text-sky-400">
                                    {formatNumberID(statusCounts.pendingReview)}
                                </p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-4">
                                <p className="text-xs text-muted-foreground">Data Terbit</p>
                                <p className="mt-1 text-2xl font-bold text-primary">
                                    {formatNumberID(statusCounts.published)}
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    <Card className="min-w-0">
                        <CardHeader className="space-y-4">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <CardTitle>Status Pengajuan</CardTitle>
                                    <CardDescription>
                                        Pantau status pemeriksaan, perbaikan, dan penerbitan setiap pengajuan data.
                                    </CardDescription>
                                </div>
                                {canSubmit && (
                                    <Button size="sm" asChild>
                                        <Link href="/submissions">
                                            <Plus className="size-4" />
                                            Tambah Pengajuan
                                        </Link>
                                    </Button>
                                )}
                            </div>

                            {/* Filters */}
                            <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
                                <div className="space-y-1">
                                    <Label htmlFor="filter-period" className="text-xs">
                                        Periode Laporan
                                    </Label>
                                    <Input
                                        id="filter-period"
                                        type="month"
                                        value={filterPeriod}
                                        onChange={(e) => setFilterPeriod(e.target.value)}
                                        className="h-9"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Status</Label>
                                    <SearchableSelect
                                        value={filterStatus}
                                        onValueChange={setFilterStatus}
                                        options={statusFilterOptions}
                                        placeholder="Semua Status"
                                    />
                                </div>
                                <div className="flex items-end">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-9"
                                        disabled={!filterPeriod && !filterStatus}
                                        onClick={() => {
                                            setFilterPeriod('');
                                            setFilterStatus('');
                                        }}
                                    >
                                        Atur Ulang Filter
                                    </Button>
                                </div>
                            </div>
                        </CardHeader>

                        <CardContent className="min-w-0">
                            <div className="w-full overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Periode Laporan</TableHead>
                                            <TableHead>Templat</TableHead>
                                            <TableHead>Sumber / Berkas</TableHead>
                                            <TableHead>Ringkasan Data</TableHead>
                                            <TableHead>Status</TableHead>
                                            <TableHead className="sticky right-0 bg-card/95 text-right whitespace-nowrap backdrop-blur-xs">
                                                Aksi
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {filteredBatches.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={6}
                                                    className="py-8 text-center text-muted-foreground"
                                                >
                                                    {batches.data.length === 0
                                                        ? 'Belum ada pengajuan data. Mulai melalui menu Tambah Pengajuan.'
                                                        : 'Tidak ada pengajuan yang sesuai dengan filter.'}
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            filteredBatches.map((batch) => {
                                                const badge = BATCH_STATUS_META[batch.status] ?? {
                                                    label: 'Dalam Proses',
                                                    variant: 'secondary' as const,
                                                };
                                                return (
                                                    <TableRow key={batch.id}>
                                                        <TableCell className="text-xs font-medium whitespace-nowrap">
                                                            {formatPeriodMonth(batch.period_month)}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <Badge variant="outline">
                                                                {batch.template?.name ??
                                                                    `Templat #${batch.template_id}`}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell className="text-sm">
                                                            <div className="flex items-center gap-1.5 font-medium">
                                                                <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" />
                                                                <span className="max-w-52 truncate">
                                                                    {batch.file_name ||
                                                                        SOURCE_TYPE_LABELS[batch.source_type] ||
                                                                        'Isi Secara Manual'}
                                                                </span>
                                                            </div>
                                                            <div className="text-xs text-muted-foreground">
                                                                {SOURCE_TYPE_LABELS[batch.source_type] ??
                                                                    batch.source_type}{' '}
                                                                •{' '}
                                                                {batch.divisi
                                                                    ? `${batch.divisi.code} — ${batch.divisi.name}`
                                                                    : '—'}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-xs whitespace-nowrap">
                                                            <span className="font-medium">
                                                                {formatNumberID(batch.total_rows)}
                                                            </span>{' '}
                                                            total •{' '}
                                                            <span className="text-emerald-700 dark:text-emerald-400">
                                                                {formatNumberID(batch.valid_rows)} valid
                                                            </span>{' '}
                                                            •{' '}
                                                            <span className="text-amber-700 dark:text-amber-400">
                                                                {formatNumberID(batch.flagged_rows)} bermasalah
                                                            </span>{' '}
                                                            •{' '}
                                                            <span className="text-primary">
                                                                {formatNumberID(batch.published_rows)} terbit
                                                            </span>
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            <Badge variant={badge.variant}>{badge.label}</Badge>
                                                        </TableCell>
                                                        <TableCell className="sticky right-0 bg-card/95 text-right whitespace-nowrap backdrop-blur-xs">
                                                            <div className="inline-flex items-center justify-end gap-1">
                                                                <Button variant="ghost" size="sm" asChild>
                                                                    <Link href={`/submissions/${batch.id}`}>
                                                                        <Eye className="size-4" />
                                                                        Periksa
                                                                    </Link>
                                                                </Button>
                                                                {canSubmit &&
                                                                    (batch.status === 'draft' ||
                                                                        batch.status === 'rejected') && (
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="sm"
                                                                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                                            onClick={() => setDeleteTarget(batch)}
                                                                        >
                                                                            <Trash2 className="size-4" />
                                                                            Hapus
                                                                        </Button>
                                                                    )}
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                            </div>

                            <Pagination paginator={batches} />
                        </CardContent>
                    </Card>
                </div>
            )}

            <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Draf Pengajuan?</DialogTitle>
                        <DialogDescription>
                            Pengajuan{' '}
                            <span className="font-medium text-foreground">
                                {deleteTarget?.file_name ||
                                    (deleteTarget ? SOURCE_TYPE_LABELS[deleteTarget.source_type] : '') ||
                                    `#${deleteTarget?.id ?? ''}`}
                            </span>{' '}
                            beserta seluruh baris datanya akan dihapus permanen dan tidak dapat dikembalikan.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                            Batal
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            disabled={deletingBatch}
                            onClick={() => {
                                if (!deleteTarget) return;
                                setDeletingBatch(true);
                                router.delete(`/submissions/${deleteTarget.id}`, {
                                    preserveScroll: true,
                                    onSuccess: () => setDeleteTarget(null),
                                    onFinish: () => setDeletingBatch(false),
                                });
                            }}
                        >
                            <Trash2 className="size-4" />
                            {deletingBatch ? 'Menghapus...' : 'Ya, Hapus Draf'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
