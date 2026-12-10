import { Head, Link, router, useForm } from '@inertiajs/react';
import { Eye, FileSpreadsheet, FileText, Upload } from 'lucide-react';
import { type DragEvent, type FormEvent, useMemo, useRef, useState } from 'react';

import { Pagination } from '@/components/Pagination';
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
import { cn } from '@/lib/utils';
import {
    type BatchStatus,
    type DataDictionaryTemplate,
    type EntityType,
    type EntityTypeOption,
    formatEntityTypeLabel,
    type ImportBatch,
    type Paginator,
} from '@/types';

interface SubmissionsIndexProps {
    batches: Paginator<ImportBatch>;
    templates: DataDictionaryTemplate[];
    entityTypes?: EntityTypeOption[];
}

const DEFAULT_ENTITY_TYPES: EntityTypeOption[] = [
    { value: 'tenant', label: 'Tenant' },
    { value: 'aset', label: 'Aset' },
    { value: 'lokasi', label: 'Lokasi' },
    { value: 'utilitas', label: 'Utilitas' },
];

const BATCH_STATUS_MAP: Record<
    BatchStatus,
    { label: string; variant: 'secondary' | 'warning' | 'success' | 'destructive' }
> = {
    draft: { label: 'Draf', variant: 'secondary' },
    submitted: { label: 'Dikirim', variant: 'warning' },
    partially_published: { label: 'Terbit Sebagian', variant: 'warning' },
    published: { label: 'Terpublikasi', variant: 'success' },
    rejected: { label: 'Ditolak', variant: 'destructive' },
};

function currentMonth(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export default function Index({ batches, templates, entityTypes }: SubmissionsIndexProps) {
    const entityOptions = entityTypes && entityTypes.length > 0 ? entityTypes : DEFAULT_ENTITY_TYPES;
    const defaultEntity = entityOptions[0]?.value ?? 'tenant';

    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [dragActive, setDragActive] = useState(false);
    const [formOpen, setFormOpen] = useState(false);

    const importForm = useForm<{
        entity_type: EntityType;
        period_month: string;
        file: File | null;
    }>({
        entity_type: defaultEntity,
        period_month: currentMonth(),
        file: null,
    });

    const [formEntity, setFormEntity] = useState<EntityType>(defaultEntity);
    const [formPeriod, setFormPeriod] = useState(currentMonth());
    const [formValues, setFormValues] = useState<Record<string, string>>({});
    const [formSubmitting, setFormSubmitting] = useState(false);

    const activeTemplate = useMemo(
        () =>
            templates.find((t) => t.entity_type === formEntity && t.is_active) ??
            templates.find((t) => t.entity_type === formEntity),
        [templates, formEntity],
    );

    const submitImport = (e: FormEvent) => {
        e.preventDefault();
        if (!importForm.data.file) return;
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

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragActive(false);
        const droppedFile = e.dataTransfer.files?.[0];
        if (droppedFile) {
            importForm.setData('file', droppedFile);
        }
    };

    const submitStandardForm = (e: FormEvent) => {
        e.preventDefault();
        setFormSubmitting(true);
        router.post(
            '/submissions/form',
            {
                entity_type: formEntity,
                period_month: formPeriod,
                data: formValues,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setFormOpen(false);
                    setFormValues({});
                },
                onFinish: () => setFormSubmitting(false),
            },
        );
    };

    return (
        <AppLayout title="Pengajuan Laporan">
            <Head title="Pengajuan Laporan" />

            <Card id="upload">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Upload Laporan Baru (CSV / XLSX)</CardTitle>
                        <CardDescription>
                            Pilih kategori data dan periode, lalu seret atau pilih file untuk dipetakan dan divalidasi.
                        </CardDescription>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setFormValues({});
                            setFormOpen(true);
                        }}
                    >
                        <FileText className="size-4" />
                        Input Form Standar
                    </Button>
                </CardHeader>

                <CardContent>
                    <form onSubmit={submitImport} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <Label>Entitas</Label>
                                <Select
                                    value={importForm.data.entity_type}
                                    onValueChange={(v) => importForm.setData('entity_type', v as EntityType)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {entityOptions.map((opt) => (
                                            <SelectItem key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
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
                                    <p className="text-sm font-medium text-foreground">{importForm.data.file.name}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {(importForm.data.file.size / 1024).toFixed(1)} KB • Klik untuk mengganti file
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-0.5">
                                    <p className="text-sm font-medium text-foreground">
                                        Seret & lepas file CSV atau XLSX di sini, atau klik untuk memilih
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        Mendukung .csv (koma / titik koma) dan .xlsx
                                    </p>
                                </div>
                            )}
                            <input
                                ref={fileInputRef}
                                id="import-file"
                                type="file"
                                accept=".csv,.xlsx"
                                className="hidden"
                                onChange={(e) => importForm.setData('file', e.target.files?.[0] ?? null)}
                            />
                        </div>
                        {importForm.errors.file && <p className="text-xs text-destructive">{importForm.errors.file}</p>}

                        <div className="flex justify-end">
                            <Button type="submit" disabled={importForm.processing || !importForm.data.file}>
                                <Upload className="size-4" />
                                {importForm.processing ? 'Mengunggah...' : 'Unggah & Periksa'}
                            </Button>
                        </div>
                    </form>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Status Pengajuan Laporan</CardTitle>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Periode</TableHead>
                                <TableHead>Entitas</TableHead>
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
                                        Belum ada pengajuan laporan. Unggah file CSV / XLSX di atas untuk memulai.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                batches.data.map((batch) => {
                                    const badge = BATCH_STATUS_MAP[batch.status] ?? {
                                        label: batch.status,
                                        variant: 'secondary' as const,
                                    };
                                    return (
                                        <TableRow key={batch.id}>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {batch.period_month}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <Badge variant="outline">
                                                    {formatEntityTypeLabel(batch.entity_type, entityOptions)}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                <div className="flex items-center gap-1.5 font-medium">
                                                    <FileSpreadsheet className="size-3.5 shrink-0 text-muted-foreground" />
                                                    <span className="truncate">
                                                        {batch.file_name || 'Input Form Standar'}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-muted-foreground">
                                                    {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs whitespace-nowrap">
                                                <span className="font-medium">{batch.total_rows}</span> total •{' '}
                                                <span className="text-emerald-700">{batch.valid_rows} valid</span> •{' '}
                                                <span className="text-amber-700">{batch.flagged_rows} ditandai</span> •{' '}
                                                <span className="text-primary">{batch.published_rows} terbit</span>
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

            <Dialog open={formOpen} onOpenChange={setFormOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Input Form Standar</DialogTitle>
                        <DialogDescription>
                            Masukkan satu baris data sesuai kolom aktif pada kamus data.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitStandardForm} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Entitas</Label>
                                <Select
                                    value={formEntity}
                                    onValueChange={(v) => {
                                        setFormEntity(v as EntityType);
                                        setFormValues({});
                                    }}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {entityOptions.map((opt) => (
                                            <SelectItem key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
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

                        <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                            {(activeTemplate?.columns ?? []).length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Template aktif untuk entitas ini belum memiliki kolom.
                                </p>
                            ) : (
                                (activeTemplate?.columns ?? []).map((col) => (
                                    <div key={col.id} className="space-y-1.5">
                                        <Label htmlFor={`field-${col.column_key}`}>
                                            {col.display_label}
                                            {col.is_required && <span className="ml-1 text-destructive">*</span>}
                                        </Label>
                                        <Input
                                            id={`field-${col.column_key}`}
                                            type={
                                                col.data_type === 'date'
                                                    ? 'date'
                                                    : col.data_type === 'number'
                                                      ? 'number'
                                                      : 'text'
                                            }
                                            value={formValues[col.column_key] ?? ''}
                                            onChange={(e) =>
                                                setFormValues((prev) => ({
                                                    ...prev,
                                                    [col.column_key]: e.target.value,
                                                }))
                                            }
                                            required={col.is_required}
                                        />
                                    </div>
                                ))
                            )}
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit" disabled={formSubmitting}>
                                {formSubmitting ? 'Menyimpan...' : 'Simpan Draf'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
