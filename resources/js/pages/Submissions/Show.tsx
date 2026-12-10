import { Head, Link, router } from '@inertiajs/react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Pencil, Save, Send, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { type DataDictionaryColumn, ENTITY_TYPE_LABELS, type ImportBatch, type SubmissionRow } from '@/types';

interface SubmissionsShowProps {
    batch: ImportBatch;
    columns: DataDictionaryColumn[];
    rows: SubmissionRow[];
}

export default function Show({ batch, columns, rows }: SubmissionsShowProps) {
    const [mapping, setMapping] = useState<Record<string, string>>(batch.column_mapping ?? {});
    const [savingMapping, setSavingMapping] = useState(false);
    const [suggestingAI, setSuggestingAI] = useState(false);
    const [submittingBatch, setSubmittingBatch] = useState(false);
    const [editingRow, setEditingRow] = useState<SubmissionRow | null>(null);
    const [rowValues, setRowValues] = useState<Record<string, string>>({});
    const [savingRow, setSavingRow] = useState(false);

    const headers = batch.source_headers ?? [];
    const isDraft = batch.status === 'draft';

    const saveMapping = () => {
        setSavingMapping(true);
        router.put(
            `/submissions/${batch.id}/mapping`,
            { column_mapping: mapping },
            {
                preserveScroll: true,
                onFinish: () => setSavingMapping(false),
            },
        );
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

    const openEditRow = (row: SubmissionRow) => {
        setEditingRow(row);
        const nextValues: Record<string, string> = {};
        Object.entries(row.raw_data ?? {}).forEach(([k, v]) => {
            nextValues[k] = String(v ?? '');
        });
        setRowValues(nextValues);
    };

    const submitRowEdit = (e: FormEvent) => {
        e.preventDefault();
        if (!editingRow) return;
        setSavingRow(true);
        router.put(
            `/submissions/${batch.id}/rows/${editingRow.id}`,
            { raw_data: rowValues },
            {
                preserveScroll: true,
                onSuccess: () => setEditingRow(null),
                onFinish: () => setSavingRow(false),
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
        <AppLayout title={`Detail Batch #${batch.id}`}>
            <Head title={`Detail Batch #${batch.id}`} />

            <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="outline" size="sm" asChild>
                    <Link href="/submissions">
                        <ArrowLeft className="size-4" />
                        Kembali ke Daftar
                    </Link>
                </Button>

                <div className="flex items-center gap-2">
                    {isDraft && (
                        <Button
                            size="sm"
                            disabled={submittingBatch || batch.valid_rows === 0}
                            onClick={submitToReconciliation}
                        >
                            <Send className="size-4" />
                            {submittingBatch ? 'Mengirim...' : 'Kirim ke Rekonsiliasi'}
                        </Button>
                    )}
                </div>
            </div>

            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <CardTitle>{batch.file_name || 'Input Form Standar'}</CardTitle>
                            <CardDescription>
                                Entitas: {ENTITY_TYPE_LABELS[batch.entity_type]} • Periode: {batch.period_month}
                            </CardDescription>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Badge variant="outline">{batch.total_rows} Total</Badge>
                            <Badge variant="success">{batch.valid_rows} Valid</Badge>
                            <Badge variant={batch.flagged_rows > 0 ? 'warning' : 'secondary'}>
                                {batch.flagged_rows} Ditandai
                            </Badge>
                        </div>
                    </div>
                </CardHeader>
            </Card>

            {(batch.source_type === 'csv' || batch.source_type === 'xlsx') && headers.length > 0 && (
                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle className="text-base">
                                Pemetaan Kolom {batch.source_type === 'xlsx' ? 'XLSX' : 'CSV'}
                            </CardTitle>
                            <CardDescription>
                                Cocokkan header file dengan kolom standar kamus data (otomatis terisi dari Kamus Saran).
                            </CardDescription>
                        </div>
                        {isDraft && (
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={requestAISuggestions}
                                    disabled={suggestingAI}
                                >
                                    <Sparkles className="size-4" />
                                    {suggestingAI ? 'Memproses AI...' : 'Saran Mapping AI (Mock)'}
                                </Button>
                                <Button size="sm" variant="outline" onClick={saveMapping} disabled={savingMapping}>
                                    <Save className="size-4" />
                                    {savingMapping ? 'Menyimpan...' : 'Simpan Pemetaan'}
                                </Button>
                            </div>
                        )}
                    </CardHeader>
                    <CardContent>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {headers.map((header) => (
                                <div key={header} className="space-y-1.5 rounded-lg border p-3">
                                    <Label className="font-mono text-xs text-muted-foreground">{header}</Label>
                                    <Select
                                        disabled={!isDraft}
                                        value={mapping[header] ?? 'ignore'}
                                        onValueChange={(val) =>
                                            setMapping((prev) => ({
                                                ...prev,
                                                [header]: val === 'ignore' ? '' : val,
                                            }))
                                        }
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="Abaikan kolom" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="ignore">— Abaikan —</SelectItem>
                                            {columns.map((col) => (
                                                <SelectItem key={col.id} value={col.column_key}>
                                                    {col.display_label} ({col.column_key})
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>
            )}

            {batch.flagged_rows > 0 && (
                <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertDescription>
                        Terdapat {batch.flagged_rows} baris yang ditandai. Perbaiki nilai yang ditandai sebelum mengirim
                        ke rekonsiliasi.
                    </AlertDescription>
                </Alert>
            )}

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Pratinjau & Validasi Baris</CardTitle>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-16">Baris</TableHead>
                                <TableHead>Data</TableHead>
                                <TableHead>Validasi</TableHead>
                                <TableHead>Rekonsiliasi</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                                        Tidak ada baris data pada batch ini.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                rows.map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell className="font-mono text-xs">#{row.row_number}</TableCell>
                                        <TableCell className="max-w-md text-xs">
                                            <div className="flex flex-wrap gap-x-3 gap-y-1">
                                                {Object.entries(row.normalized_data ?? row.raw_data ?? {}).map(
                                                    ([k, v]) => (
                                                        <span key={k}>
                                                            <span className="text-muted-foreground">{k}:</span>{' '}
                                                            <span className="font-medium">{String(v ?? '—')}</span>
                                                        </span>
                                                    ),
                                                )}
                                            </div>
                                            {row.validation_status === 'flagged' && row.validation_errors && (
                                                <p className="mt-1 text-destructive">
                                                    {formatErrors(row.validation_errors)}
                                                </p>
                                            )}
                                            {(row.ai_confidence != null || row.ai_reason) && (
                                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                                    {row.ai_confidence != null && (
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            AI {Math.round(row.ai_confidence * 100)}%
                                                        </Badge>
                                                    )}
                                                    {row.ai_reason && <span>{row.ai_reason}</span>}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={row.validation_status === 'valid' ? 'success' : 'warning'}>
                                                {row.validation_status === 'valid' ? (
                                                    <span className="flex items-center gap-1">
                                                        <CheckCircle2 className="size-3" /> Valid
                                                    </span>
                                                ) : (
                                                    'Ditandai'
                                                )}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline">{row.reconciliation_status}</Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            {isDraft && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => openEditRow(row)}
                                                    aria-label={`Edit baris ${row.row_number}`}
                                                >
                                                    <Pencil className="size-4" />
                                                </Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            <Dialog open={Boolean(editingRow)} onOpenChange={(open) => !open && setEditingRow(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Perbaiki Baris #{editingRow?.row_number}</DialogTitle>
                        <DialogDescription>Ubah nilai mentah baris ini lalu validasi ulang.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitRowEdit} className="space-y-4">
                        <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                            {Object.entries(rowValues).map(([key, val]) => (
                                <div key={key} className="space-y-1.5">
                                    <Label htmlFor={`row-edit-${key}`} className="font-mono text-xs">
                                        {key}
                                    </Label>
                                    <Input
                                        id={`row-edit-${key}`}
                                        value={val}
                                        onChange={(e) =>
                                            setRowValues((prev) => ({
                                                ...prev,
                                                [key]: e.target.value,
                                            }))
                                        }
                                    />
                                </div>
                            ))}
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setEditingRow(null)}>
                                Batal
                            </Button>
                            <Button type="submit" disabled={savingRow}>
                                {savingRow ? 'Menyimpan...' : 'Simpan & Validasi'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
