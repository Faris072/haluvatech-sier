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
    Camera,
    Copy,
    Download,
    Eye,
    FileSpreadsheet,
    FileText,
    Info,
    Plug,
    Plus,
    ScanText,
    Trash2,
    Upload,
} from 'lucide-react';
import { type DragEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { DocumentPreviewPanel } from '@/components/DocumentPreviewPanel';
import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import SubmissionFlowTabs from '@/components/SubmissionFlowTabs';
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
    type DataDictionaryTemplate,
    type EntityTypeOption,
    formatEntityTypeLabel,
    type ImportBatch,
    type Paginator,
    type SharedProps,
} from '@/types';

interface SubmissionsIndexProps {
    batches: Paginator<ImportBatch>;
    templates: DataDictionaryTemplate[];
    entityTypes?: EntityTypeOption[];
    view?: string;
}

type SourceTab = 'softfile' | 'hardfile' | 'integration';

const SOURCE_TYPE_LABELS: Record<ImportBatch['source_type'], string> = {
    csv: 'Softfile CSV',
    xlsx: 'Softfile XLSX',
    form: 'Form Standar',
    hardfile: 'Hardfile OCR',
    integration: 'Integrasi Divisi',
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

export default function Index({ batches, templates, entityTypes, view }: SubmissionsIndexProps) {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';
    const canSubmit = Boolean(props.auth?.can?.submitData);
    const isStatusView = view === 'status';
    const [adminStatusTab, setAdminStatusTab] = useState<string>('all');
    const [adminSearch, setAdminSearch] = useState<string>('');
    const [previewBatch, setPreviewBatch] = useState<ImportBatch | null>(null);
    const activeTemplates = useMemo(() => {
        const active = templates.filter((t) => t.is_active);
        return active.length > 0 ? active : templates;
    }, [templates]);

    const templateOptions = useMemo(
        () =>
            activeTemplates.map((t) => ({
                value: String(t.id),
                label: `${t.name} (${formatEntityTypeLabel(t.entity_type, entityTypes)} • v${t.version})`,
            })),
        [activeTemplates, entityTypes],
    );

    const defaultTemplate = activeTemplates[0];

    const [sourceTab, setSourceTab] = useState<SourceTab>('softfile');

    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const hardfileInputRef = useRef<HTMLInputElement | null>(null);
    const cameraInputRef = useRef<HTMLInputElement | null>(null);
    const [dragActive, setDragActive] = useState(false);
    const [formOpen, setFormOpen] = useState(false);

    const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
        defaultTemplate ? String(defaultTemplate.id) : '',
    );

    const selectedTemplate = useMemo(
        () => activeTemplates.find((t) => String(t.id) === selectedTemplateId) ?? defaultTemplate,
        [activeTemplates, selectedTemplateId, defaultTemplate],
    );

    // Tab 1: Softfile CSV / XLSX
    const importForm = useForm<{
        template_id: string;
        entity_type: string;
        period_month: string;
        file: File | null;
    }>({
        template_id: defaultTemplate ? String(defaultTemplate.id) : '',
        entity_type: defaultTemplate?.entity_type ?? '',
        period_month: currentMonth(),
        file: null,
    });

    // Tab 2: Hardfile OCR
    const hardfileForm = useForm<{
        template_id: string;
        entity_type: string;
        period_month: string;
        file: File | null;
    }>({
        template_id: defaultTemplate ? String(defaultTemplate.id) : '',
        entity_type: defaultTemplate?.entity_type ?? '',
        period_month: currentMonth(),
        file: null,
    });

    // Tab 3: Integrasi Aplikasi Divisi
    const [integrationTemplateId, setIntegrationTemplateId] = useState<string>(
        defaultTemplate ? String(defaultTemplate.id) : '',
    );
    const [integrationPeriod, setIntegrationPeriod] = useState(currentMonth());
    const [sourceApp, setSourceApp] = useState('SIM-DIVISI');
    const [payloadJson, setPayloadJson] = useState(() => buildSamplePayload(defaultTemplate));
    const [payloadError, setPayloadError] = useState<string | null>(null);
    const [integrating, setIntegrating] = useState(false);

    const integrationTemplate = useMemo(
        () => activeTemplates.find((t) => String(t.id) === integrationTemplateId) ?? defaultTemplate,
        [activeTemplates, integrationTemplateId, defaultTemplate],
    );

    // Standard Form Dialog
    const [formTemplateId, setFormTemplateId] = useState<string>(defaultTemplate ? String(defaultTemplate.id) : '');
    const [formPeriod, setFormPeriod] = useState(currentMonth());
    const [formRows, setFormRows] = useState<Record<string, string>[]>([{}]);
    const [formSubmitting, setFormSubmitting] = useState(false);

    const formTemplate = useMemo(
        () => activeTemplates.find((t) => String(t.id) === formTemplateId) ?? defaultTemplate,
        [activeTemplates, formTemplateId, defaultTemplate],
    );

    const formColumns = formTemplate?.columns ?? [];

    const handleUploadTemplateChange = (tplId: string) => {
        setSelectedTemplateId(tplId);
        const tpl = activeTemplates.find((t) => String(t.id) === tplId);
        importForm.setData((prev) => ({
            ...prev,
            template_id: tplId,
            entity_type: tpl?.entity_type ?? prev.entity_type,
        }));
    };

    const handleHardfileTemplateChange = (tplId: string) => {
        const tpl = activeTemplates.find((t) => String(t.id) === tplId);
        hardfileForm.setData((prev) => ({
            ...prev,
            template_id: tplId,
            entity_type: tpl?.entity_type ?? prev.entity_type,
        }));
    };

    const handleIntegrationTemplateChange = (tplId: string) => {
        setIntegrationTemplateId(tplId);
        const tpl = activeTemplates.find((t) => String(t.id) === tplId);
        setPayloadJson(buildSamplePayload(tpl));
        setPayloadError(null);
    };

    const submitImport = (e: FormEvent) => {
        e.preventDefault();
        if (!importForm.data.file || !selectedTemplate) return;
        importForm.post('/submissions/import', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                importForm.reset('file');
                if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                }
            },
        });
    };

    const submitHardfile = (e: FormEvent) => {
        e.preventDefault();
        if (!hardfileForm.data.file || !hardfileForm.data.template_id) return;
        hardfileForm.post('/submissions/hardfile', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                hardfileForm.reset('file');
                [hardfileInputRef, cameraInputRef].forEach((ref) => {
                    if (ref.current) ref.current.value = '';
                });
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
        if (!integrationTemplate) return;

        let parsedRows: unknown;
        try {
            parsedRows = JSON.parse(payloadJson);
            if (!Array.isArray(parsedRows) || parsedRows.length === 0) {
                setPayloadError('Payload JSON harus berupa array berisi minimal 1 baris objek.');
                return;
            }
        } catch {
            setPayloadError('Format JSON tidak valid. Periksa kembali sintaks payload.');
            return;
        }

        setPayloadError(null);
        setIntegrating(true);
        router.post(
            '/submissions/integrate',
            {
                template_id: integrationTemplate.id,
                entity_type: integrationTemplate.entity_type,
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
        }
    };

    const openStandardForm = () => {
        setFormTemplateId(
            selectedTemplate ? String(selectedTemplate.id) : defaultTemplate ? String(defaultTemplate.id) : '',
        );
        setFormRows([{}]);
        setFormOpen(true);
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

    const submitStandardForm = (e: FormEvent) => {
        e.preventDefault();
        if (!formTemplate) return;
        setFormSubmitting(true);
        router.post(
            '/submissions/manual',
            {
                template_id: formTemplate.id,
                entity_type: formTemplate.entity_type,
                period_month: formPeriod,
                rows: formRows,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setFormOpen(false);
                    setFormRows([{}]);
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

    const mapBatchBadgeVariant = (status: string): 'neutral' | 'info' | 'success' | 'danger' => {
        if (status === 'published') return 'success';
        if (status === 'submitted' || status === 'partially_published') return 'info';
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
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label>Templat Dokumen</Label>
                            <SearchableSelect
                                value={formTemplate ? String(formTemplate.id) : ''}
                                onValueChange={(v) => {
                                    setFormTemplateId(v);
                                    setFormRows([{}]);
                                }}
                                options={templateOptions}
                                placeholder="Pilih templat dokumen..."
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="admin-form-period">Periode Bulan</Label>
                            <Input
                                id="admin-form-period"
                                type="month"
                                value={formPeriod}
                                onChange={(e) => setFormPeriod(e.target.value)}
                                required
                            />
                        </div>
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
                        <HaluvaButton type="submit" variant="primary" disabled={formSubmitting || !formTemplate}>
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
                                                label: 'Dalam Pemeriksaan',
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
                                                    {batch.template?.name ??
                                                        formatEntityTypeLabel(batch.entity_type, entityTypes)}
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
                                    onClick={openStandardForm}
                                    disabled={!defaultTemplate}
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
                                value={sourceTab === 'integration' ? 'softfile' : sourceTab}
                                onChange={(val) => setSourceTab(val as SourceTab)}
                                tabs={[
                                    { value: 'softfile', label: 'Berkas Excel / CSV' },
                                    { value: 'hardfile', label: 'Dokumen Pindai (OCR)' },
                                ]}
                            />

                            {sourceTab === 'softfile' && (
                                <form onSubmit={submitImport} className="space-y-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Templat Dokumen</Label>
                                            <SearchableSelect
                                                value={selectedTemplate ? String(selectedTemplate.id) : ''}
                                                onValueChange={handleUploadTemplateChange}
                                                options={templateOptions}
                                                placeholder="Pilih templat dokumen..."
                                            />
                                            {importForm.errors.entity_type && (
                                                <p className="text-xs text-destructive">
                                                    {importForm.errors.entity_type}
                                                </p>
                                            )}
                                        </div>

                                        <div className="space-y-1.5">
                                            <Label htmlFor="admin-import-period">Periode Bulan</Label>
                                            <Input
                                                id="admin-import-period"
                                                type="month"
                                                value={importForm.data.period_month}
                                                onChange={(e) => importForm.setData('period_month', e.target.value)}
                                                required
                                            />
                                            {importForm.errors.period_month && (
                                                <p className="text-xs text-destructive">
                                                    {importForm.errors.period_month}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    {selectedTemplate && (
                                        <div className="flex flex-col gap-3 rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-shell-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                                            <div className="flex items-start gap-2.5 text-xs">
                                                <Info className="mt-0.5 size-4 shrink-0 text-[var(--haluva-action)]" />
                                                <div className="space-y-0.5">
                                                    <p className="font-medium text-[var(--haluva-text-color)]">
                                                        Templat aktif: {selectedTemplate.name} (v
                                                        {selectedTemplate.version})
                                                    </p>
                                                    <p className="text-[var(--haluva-muted-text)]">
                                                        {selectedTemplate.description ||
                                                            `Struktur standar berisi ${selectedTemplate.columns?.length ?? 0} kolom.`}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                                                <a
                                                    href={`/submissions/templates/${selectedTemplate.id}/download?format=xlsx`}
                                                    className="no-underline"
                                                >
                                                    <HaluvaButton type="button" variant="secondary" size="sm">
                                                        <Download className="size-3.5" />
                                                        Unduh .XLSX
                                                    </HaluvaButton>
                                                </a>
                                                <a
                                                    href={`/submissions/templates/${selectedTemplate.id}/download?format=csv`}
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
                                            disabled={
                                                !importForm.data.file || !selectedTemplate || importForm.processing
                                            }
                                        >
                                            <Upload className="size-3.5" />
                                            {importForm.processing ? 'Mengunggah...' : 'Unggah & Lanjutkan'}
                                        </HaluvaButton>
                                    </div>
                                </form>
                            )}

                            {sourceTab === 'hardfile' && (
                                <form onSubmit={submitHardfile} className="space-y-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Templat Dokumen</Label>
                                            <SearchableSelect
                                                value={hardfileForm.data.template_id}
                                                onValueChange={handleHardfileTemplateChange}
                                                options={templateOptions}
                                                placeholder="Pilih templat dokumen..."
                                            />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label htmlFor="admin-hf-period">Periode Bulan</Label>
                                            <Input
                                                id="admin-hf-period"
                                                type="month"
                                                value={hardfileForm.data.period_month}
                                                onChange={(e) => hardfileForm.setData('period_month', e.target.value)}
                                                required
                                            />
                                        </div>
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
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <CardTitle>Sumber Data Laporan (Step 1)</CardTitle>
                                <CardDescription>
                                    Pilih kanal sumber data divisi: Softfile Excel/CSV &amp; Form Standar, Hardfile
                                    (foto dokumen kertas via OCR), atau Integrasi Aplikasi Divisi.
                                </CardDescription>
                            </div>
                            <Button variant="outline" size="sm" onClick={openStandardForm} disabled={!defaultTemplate}>
                                <FileText className="size-4" />
                                Input Form Standar
                            </Button>
                        </div>

                        <div className="flex flex-wrap gap-2 border-b pb-3">
                            <Button
                                type="button"
                                size="sm"
                                variant={sourceTab === 'softfile' ? 'default' : 'outline'}
                                onClick={() => setSourceTab('softfile')}
                            >
                                <FileSpreadsheet className="size-4" />
                                Softfile (Excel / CSV) &amp; Form Standar
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={sourceTab === 'hardfile' ? 'default' : 'outline'}
                                onClick={() => setSourceTab('hardfile')}
                            >
                                <ScanText className="size-4" />
                                Hardfile (Foto Dokumen Kertas → OCR)
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={sourceTab === 'integration' ? 'default' : 'outline'}
                                onClick={() => setSourceTab('integration')}
                            >
                                <Plug className="size-4" />
                                Integrasi Aplikasi Divisi
                            </Button>
                        </div>
                    </CardHeader>

                    <CardContent>
                        {sourceTab === 'softfile' && (
                            <form onSubmit={submitImport} className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-1.5">
                                        <Label>Template Format Standar</Label>
                                        <SearchableSelect
                                            value={selectedTemplate ? String(selectedTemplate.id) : ''}
                                            onValueChange={handleUploadTemplateChange}
                                            options={templateOptions}
                                            placeholder="Pilih template format standar..."
                                        />
                                        {importForm.errors.entity_type && (
                                            <p className="text-xs text-destructive">{importForm.errors.entity_type}</p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <Label htmlFor="import-period">Periode Bulan (YYYY-MM)</Label>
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
                                </div>

                                {selectedTemplate && (
                                    <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="flex items-start gap-2.5 text-xs">
                                            <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                                            <div className="space-y-0.5">
                                                <p className="font-medium text-foreground">
                                                    Keterangan Template: {selectedTemplate.name}
                                                </p>
                                                <p className="text-muted-foreground">
                                                    {selectedTemplate.description ||
                                                        `Template standar untuk ${formatEntityTypeLabel(selectedTemplate.entity_type, entityTypes)} (${selectedTemplate.columns?.length ?? 0} kolom).`}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                                            <Button variant="outline" size="sm" asChild>
                                                <a
                                                    href={`/submissions/templates/${selectedTemplate.id}/download?format=xlsx`}
                                                >
                                                    <Download className="size-3.5" />
                                                    Download .XLSX
                                                </a>
                                            </Button>
                                            <Button variant="outline" size="sm" asChild>
                                                <a
                                                    href={`/submissions/templates/${selectedTemplate.id}/download?format=csv`}
                                                >
                                                    <Download className="size-3.5" />
                                                    Download .CSV
                                                </a>
                                            </Button>
                                        </div>
                                    </div>
                                )}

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
                                        <div className="space-y-0.5">
                                            <p className="text-sm font-medium text-foreground">
                                                {importForm.data.file.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                {(importForm.data.file.size / 1024).toFixed(1)} KB • Klik untuk
                                                mengganti file
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-0.5">
                                            <p className="text-sm font-medium text-foreground">
                                                Seret &amp; lepas file CSV atau XLSX di sini, atau klik untuk memilih
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Mendukung .csv (koma / titik koma) dan .xlsx
                                            </p>
                                        </div>
                                    )}
                                    <Input
                                        ref={fileInputRef}
                                        id="import-file"
                                        type="file"
                                        accept=".csv,.xlsx"
                                        className="hidden"
                                        onChange={(e) => importForm.setData('file', e.target.files?.[0] ?? null)}
                                    />
                                </div>
                                {importForm.errors.file && (
                                    <p className="text-xs text-destructive">{importForm.errors.file}</p>
                                )}

                                <div className="flex justify-end">
                                    <Button
                                        type="submit"
                                        disabled={importForm.processing || !importForm.data.file || !selectedTemplate}
                                    >
                                        <Upload className="size-4" />
                                        {importForm.processing ? 'Mengunggah...' : 'Unggah & Lanjut ke Wizard'}
                                    </Button>
                                </div>
                            </form>
                        )}

                        {sourceTab === 'hardfile' && (
                            <form onSubmit={submitHardfile} className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-1.5">
                                        <Label>Template Format Standar</Label>
                                        <SearchableSelect
                                            value={hardfileForm.data.template_id}
                                            onValueChange={handleHardfileTemplateChange}
                                            options={templateOptions}
                                            placeholder="Pilih template format standar..."
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="hardfile-period">Periode Bulan (YYYY-MM)</Label>
                                        <Input
                                            id="hardfile-period"
                                            type="month"
                                            value={hardfileForm.data.period_month}
                                            onChange={(e) => hardfileForm.setData('period_month', e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <Label htmlFor="hardfile-input">Foto Dokumen Kertas</Label>
                                    <div className="flex flex-col gap-3 rounded-xl border border-dashed p-5 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="flex items-center gap-3">
                                            {photoPreviewUrl ? (
                                                <img
                                                    src={photoPreviewUrl}
                                                    alt="Pratinjau foto dokumen"
                                                    className="size-16 shrink-0 rounded-md border object-cover"
                                                />
                                            ) : (
                                                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                                    <ScanText className="size-5" />
                                                </div>
                                            )}
                                            <div>
                                                <p className="text-sm font-medium">
                                                    {hardfileForm.data.file
                                                        ? hardfileForm.data.file.name
                                                        : 'Foto tabel di dokumen kertas, atau pilih hasil scan'}
                                                </p>
                                                <p className="text-xs text-muted-foreground">
                                                    Format JPG atau PNG, satu halaman per foto. Tabel dibaca otomatis
                                                    lalu bisa diperiksa di wizard review.
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex gap-2">
                                            <Input
                                                ref={cameraInputRef}
                                                type="file"
                                                accept="image/jpeg,image/png"
                                                capture="environment"
                                                className="hidden"
                                                onChange={(e) =>
                                                    hardfileForm.setData('file', e.target.files?.[0] ?? null)
                                                }
                                            />
                                            <Input
                                                ref={hardfileInputRef}
                                                id="hardfile-input"
                                                type="file"
                                                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                                                className="hidden"
                                                onChange={(e) =>
                                                    hardfileForm.setData('file', e.target.files?.[0] ?? null)
                                                }
                                            />
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => cameraInputRef.current?.click()}
                                            >
                                                <Camera className="size-4" />
                                                Ambil Foto
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => hardfileInputRef.current?.click()}
                                            >
                                                Pilih Berkas
                                            </Button>
                                        </div>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Tips: letakkan kertas di permukaan datar, foto tegak lurus dari atas dengan
                                        cahaya terang tanpa bayangan, dan pastikan seluruh tabel termasuk baris judul
                                        kolomnya ikut terfoto.
                                    </p>
                                    {hardfileForm.errors.file && (
                                        <p className="text-xs text-destructive">{hardfileForm.errors.file}</p>
                                    )}
                                </div>

                                <div className="flex justify-end">
                                    <Button
                                        type="submit"
                                        disabled={
                                            hardfileForm.processing ||
                                            !hardfileForm.data.file ||
                                            !hardfileForm.data.template_id
                                        }
                                    >
                                        <ScanText className="size-4" />
                                        {hardfileForm.processing ? 'Memproses OCR...' : 'Proses OCR & Lanjut ke Wizard'}
                                    </Button>
                                </div>
                            </form>
                        )}

                        {sourceTab === 'integration' && (
                            <form onSubmit={submitIntegration} className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-3">
                                    <div className="space-y-1.5">
                                        <Label>Template Format Standar</Label>
                                        <SearchableSelect
                                            value={integrationTemplate ? String(integrationTemplate.id) : ''}
                                            onValueChange={handleIntegrationTemplateChange}
                                            options={templateOptions}
                                            placeholder="Pilih template..."
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="int-period">Periode Bulan (YYYY-MM)</Label>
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

                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor="int-payload">Payload JSON Baris Data</Label>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => {
                                                setPayloadJson(buildSamplePayload(integrationTemplate));
                                                setPayloadError(null);
                                            }}
                                        >
                                            Muat Contoh Payload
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

                                <div className="flex justify-end">
                                    <Button type="submit" disabled={integrating || !integrationTemplate}>
                                        <Plug className="size-4" />
                                        {integrating ? 'Menyinkronkan...' : 'Sinkronisasi & Lanjut ke Wizard'}
                                    </Button>
                                </div>
                            </form>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle>Status Pengajuan Laporan</CardTitle>
                            <CardDescription>
                                Pantau status validasi, rekonsiliasi, dan publikasi setiap laporan yang telah diunggah.
                            </CardDescription>
                        </div>
                        {canSubmit && (
                            <Button size="sm" asChild>
                                <Link href="/submissions">
                                    <Upload className="size-4" />
                                    Upload Baru
                                </Link>
                            </Button>
                        )}
                    </CardHeader>

                    <CardContent>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Periode</TableHead>
                                    <TableHead>Kategori / Template</TableHead>
                                    <TableHead>Sumber / Berkas</TableHead>
                                    <TableHead>Ringkasan Baris</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right whitespace-nowrap">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {batches.data.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                            Belum ada pengajuan laporan. Unggah data melalui menu Upload Baru.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    batches.data.map((batch) => {
                                        const badge = getBatchStatusMeta(batch.status);
                                        return (
                                            <TableRow key={batch.id}>
                                                <TableCell className="text-xs whitespace-nowrap">
                                                    {formatPeriodMonth(batch.period_month)}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <Badge variant="outline">
                                                        {batch.template?.name ??
                                                            formatEntityTypeLabel(batch.entity_type, entityTypes)}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="text-sm">
                                                    <div className="flex items-center gap-1.5 font-medium">
                                                        <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" />
                                                        <span className="truncate">
                                                            {batch.file_name ||
                                                                SOURCE_TYPE_LABELS[batch.source_type] ||
                                                                'Input Form Standar'}
                                                        </span>
                                                    </div>
                                                    <div className="text-xs text-muted-foreground">
                                                        {SOURCE_TYPE_LABELS[batch.source_type] ?? batch.source_type} •{' '}
                                                        {batch.divisi
                                                            ? `${batch.divisi.code} — ${batch.divisi.name}`
                                                            : '—'}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-xs whitespace-nowrap">
                                                    <span className="font-medium">
                                                        {formatNumber(batch.total_rows)}
                                                    </span>{' '}
                                                    total ·{' '}
                                                    <span className="text-emerald-700">
                                                        {formatNumber(batch.valid_rows)} lolos validasi
                                                    </span>{' '}
                                                    ·{' '}
                                                    <span className="text-destructive">
                                                        {formatNumber(batch.flagged_rows)} perlu diperbaiki
                                                    </span>{' '}
                                                    ·{' '}
                                                    <span className="text-emerald-800">
                                                        {formatNumber(batch.published_rows)} terbit
                                                    </span>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <Badge variant={badge.variant}>{badge.label}</Badge>
                                                </TableCell>
                                                <TableCell className="text-right whitespace-nowrap">
                                                    <Button variant="ghost" size="sm" asChild>
                                                        <Link href={`/submissions/${batch.id}`}>
                                                            <Eye className="size-4" />
                                                            Periksa
                                                        </Link>
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })
                                )}
                            </TableBody>
                        </Table>

                        <Pagination paginator={batches} />
                    </CardContent>
                </Card>
            )}

            <Dialog open={formOpen} onOpenChange={setFormOpen}>
                <DialogContent className="sm:max-w-5xl">
                    <DialogHeader>
                        <DialogTitle>Input Form Standar (Tabel Multi-Baris)</DialogTitle>
                        <DialogDescription>
                            Isi beberapa baris data sekaligus sesuai kolom Template Format Standar sebelum disimpan ke
                            draf.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitStandardForm} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Template Format Standar</Label>
                                <SearchableSelect
                                    value={formTemplate ? String(formTemplate.id) : ''}
                                    onValueChange={(v) => {
                                        setFormTemplateId(v);
                                        setFormRows([{}]);
                                    }}
                                    options={templateOptions}
                                    placeholder="Pilih template format standar..."
                                />
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="form-period">Periode Bulan</Label>
                                <Input
                                    id="form-period"
                                    type="month"
                                    value={formPeriod}
                                    onChange={(e) => setFormPeriod(e.target.value)}
                                    required
                                />
                            </div>
                        </div>

                        {formTemplate?.description && (
                            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                                <span className="font-medium text-foreground">Keterangan: </span>
                                {formTemplate.description}
                            </div>
                        )}

                        <div className="flex items-center justify-between">
                            <span className="text-xs text-muted-foreground">{formRows.length} baris siap disimpan</span>
                            <Button type="button" variant="outline" size="sm" onClick={addRow}>
                                <Plus className="size-3.5" />
                                Tambah Baris
                            </Button>
                        </div>

                        {formColumns.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                                Template aktif ini belum memiliki kolom.
                            </p>
                        ) : (
                            <div className="max-h-80 overflow-auto rounded-md border">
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
                                            <TableHead className="w-24 text-right whitespace-nowrap">Aksi</TableHead>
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
                                                                updateCell(rowIndex, col.column_key, e.target.value)
                                                            }
                                                            required={col.is_required}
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

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                                Batal
                            </Button>
                            <Button
                                type="submit"
                                disabled={formSubmitting || !formTemplate || formColumns.length === 0}
                            >
                                {formSubmitting ? 'Menyimpan...' : 'Simpan Semua'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
