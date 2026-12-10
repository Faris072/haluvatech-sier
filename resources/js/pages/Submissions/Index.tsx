import { Head, Link, router, useForm } from '@inertiajs/react';
import { Eye, FileSpreadsheet, FileText, Upload } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
    type BatchStatus,
    type DataDictionaryTemplate,
    ENTITY_TYPE_LABELS,
    type EntityType,
    type ImportBatch,
    type Paginator,
} from '@/types';

interface SubmissionsIndexProps {
    batches: Paginator<ImportBatch>;
    templates: DataDictionaryTemplate[];
}

const ENTITY_TYPES: EntityType[] = ['tenant', 'aset', 'lokasi', 'utilitas'];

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

export default function Index({ batches, templates }: SubmissionsIndexProps) {
    const [importOpen, setImportOpen] = useState(false);
    const [formOpen, setFormOpen] = useState(false);

    const importForm = useForm<{
        entity_type: EntityType;
        period_month: string;
        file: File | null;
    }>({
        entity_type: 'tenant',
        period_month: currentMonth(),
        file: null,
    });

    const [formEntity, setFormEntity] = useState<EntityType>('tenant');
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
        importForm.post('/submissions/import', {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                setImportOpen(false);
                importForm.reset();
            },
        });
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
        <AppLayout title="Import & Form Standar">
            <Head title="Import & Form Standar" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <CardTitle>Riwayat Batch Pengajuan Data</CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setFormValues({});
                                setFormOpen(true);
                            }}
                        >
                            <FileText className="size-4" />
                            Form Standar
                        </Button>
                        <Button
                            size="sm"
                            onClick={() => {
                                importForm.clearErrors();
                                setImportOpen(true);
                            }}
                        >
                            <Upload className="size-4" />
                            Import CSV / XLSX
                        </Button>
                    </div>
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
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {batches.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Belum ada pengajuan data. Mulai dengan Import CSV / XLSX atau Form Standar.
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
                                            <TableCell className="font-mono text-xs">{batch.period_month}</TableCell>
                                            <TableCell>
                                                <Badge variant="outline">{ENTITY_TYPE_LABELS[batch.entity_type]}</Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                <div className="flex items-center gap-1.5 font-medium">
                                                    <FileSpreadsheet className="size-3.5 text-muted-foreground" />
                                                    <span>{batch.file_name || 'Input Form Standar'}</span>
                                                </div>
                                                <div className="text-xs text-muted-foreground">
                                                    {batch.divisi ? `${batch.divisi.code} — ${batch.divisi.name}` : '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                <span className="font-medium">{batch.total_rows}</span> total •{' '}
                                                <span className="text-emerald-700">{batch.valid_rows} valid</span> •{' '}
                                                <span className="text-amber-700">{batch.flagged_rows} ditandai</span> •{' '}
                                                <span className="text-primary">{batch.published_rows} terbit</span>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={badge.variant}>{badge.label}</Badge>
                                            </TableCell>
                                            <TableCell className="text-right">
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

            <Dialog open={importOpen} onOpenChange={setImportOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Import File CSV / XLSX</DialogTitle>
                        <DialogDescription>
                            Unggah file CSV (pemisah koma atau titik koma) atau Excel (.xlsx). Header akan dipetakan
                            otomatis lewat Kamus Saran.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitImport} className="space-y-4">
                        <div className="space-y-2">
                            <Label>Entitas</Label>
                            <Select
                                value={importForm.data.entity_type}
                                onValueChange={(v) => importForm.setData('entity_type', v as EntityType)}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {ENTITY_TYPES.map((type) => (
                                        <SelectItem key={type} value={type}>
                                            {ENTITY_TYPE_LABELS[type]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-2">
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

                        <div className="space-y-2">
                            <Label htmlFor="import-file">Berkas CSV / XLSX</Label>
                            <Input
                                id="import-file"
                                type="file"
                                accept=".csv,.xlsx"
                                onChange={(e) => importForm.setData('file', e.target.files?.[0] ?? null)}
                                required
                            />
                            {importForm.errors.file && (
                                <p className="text-xs text-destructive">{importForm.errors.file}</p>
                            )}
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit" disabled={importForm.processing}>
                                {importForm.processing ? 'Mengunggah...' : 'Unggah & Petakan'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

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
                                        {ENTITY_TYPES.map((type) => (
                                            <SelectItem key={type} value={type}>
                                                {ENTITY_TYPE_LABELS[type]}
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
