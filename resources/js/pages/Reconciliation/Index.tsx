import { Head, router, usePage } from '@inertiajs/react';
import { Check, Eye, FileQuestion, FileText, Lock, Rocket, Send, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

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
    ENTITY_TYPE_LABELS,
    type ImportBatch,
    type Paginator,
    type ReconciliationStatus,
    type SharedProps,
    type SubmissionRow,
} from '@/types';

interface ReconciliationIndexProps {
    rows: Paginator<SubmissionRow>;
    batches?: ImportBatch[];
    filters?: {
        status?: string;
        batch_id?: string;
    };
}

const STATUS_OPTIONS: { value: ReconciliationStatus; label: string }[] = [
    { value: 'clean', label: 'Bersih (Clean)' },
    { value: 'conflict', label: 'Konflik' },
    { value: 'needs_evidence', label: 'Butuh Bukti' },
    { value: 'approved', label: 'Disetujui' },
    { value: 'rejected', label: 'Ditolak' },
    { value: 'published', label: 'Terpublikasi' },
];

const STATUS_BADGE: Record<
    ReconciliationStatus,
    { label: string; variant: 'secondary' | 'warning' | 'success' | 'destructive' | 'outline' }
> = {
    pending: { label: 'Menunggu', variant: 'outline' },
    clean: { label: 'Bersih', variant: 'success' },
    conflict: { label: 'Konflik', variant: 'warning' },
    needs_evidence: { label: 'Butuh Bukti', variant: 'warning' },
    approved: { label: 'Disetujui', variant: 'success' },
    rejected: { label: 'Ditolak', variant: 'destructive' },
    published: { label: 'Terpublikasi', variant: 'secondary' },
};

type ActionType = 'request_evidence' | 'submit_evidence' | 'approve' | 'reject' | 'publish';

export default function Index({ rows, batches = [], filters }: ReconciliationIndexProps) {
    const { props } = usePage<SharedProps>();
    const canReconcile = Boolean(props.auth?.can?.reconcileData);
    const canSubmit = Boolean(props.auth?.can?.submitData);

    const [statusFilter, setStatusFilter] = useState(filters?.status ?? 'all');
    const [batchFilter, setBatchFilter] = useState(filters?.batch_id ?? 'all');
    const [diffRow, setDiffRow] = useState<SubmissionRow | null>(null);
    const [actionTarget, setActionTarget] = useState<{ row: SubmissionRow; type: ActionType } | null>(null);
    const [note, setNote] = useState('');
    const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
    const [processing, setProcessing] = useState(false);

    const applyFilters = (nextStatus: string, nextBatch: string) => {
        router.get(
            '/reconciliation',
            {
                status: nextStatus !== 'all' ? nextStatus : undefined,
                batch_id: nextBatch !== 'all' ? nextBatch : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const openAction = (row: SubmissionRow, type: ActionType) => {
        setActionTarget({ row, type });
        setNote('');
        setEvidenceFile(null);
    };

    const submitAction = (e: FormEvent) => {
        e.preventDefault();
        if (!actionTarget) return;

        const { row, type } = actionTarget;
        setProcessing(true);

        const endpointMap: Record<ActionType, string> = {
            request_evidence: `/reconciliation/rows/${row.id}/request-evidence`,
            submit_evidence: `/reconciliation/rows/${row.id}/evidence`,
            approve: `/reconciliation/rows/${row.id}/approve`,
            reject: `/reconciliation/rows/${row.id}/reject`,
            publish: `/reconciliation/rows/${row.id}/publish`,
        };

        const payload =
            type === 'submit_evidence'
                ? {
                      evidence_note: note,
                      ...(evidenceFile ? { evidence_file: evidenceFile } : {}),
                  }
                : type === 'publish'
                  ? {}
                  : { reviewer_note: note || undefined };

        router.post(endpointMap[type], payload, {
            forceFormData: type === 'submit_evidence',
            preserveScroll: true,
            onSuccess: () => setActionTarget(null),
            onFinish: () => setProcessing(false),
        });
    };

    const publishCleanBatch = (batchId: number) => {
        router.post(`/reconciliation/batches/${batchId}/publish-clean`, {}, { preserveScroll: true });
    };

    const actionMeta: Record<ActionType, { title: string; desc: string; noteLabel?: string; required?: boolean }> = {
        request_evidence: {
            title: 'Minta Bukti ke PIC Divisi',
            desc: 'Tandai baris ini membutuhkan klarifikasi atau dokumen bukti tambahan.',
            noteLabel: 'Catatan Pemeriksa',
            required: true,
        },
        submit_evidence: {
            title: 'Kirim Bukti Klarifikasi',
            desc: 'Berikan penjelasan atau referensi bukti untuk menyelesaikan konflik.',
            noteLabel: 'Catatan Bukti',
            required: true,
        },
        approve: {
            title: 'Setujui Baris Data',
            desc: 'Setujui pembaruan atau entri baru ini agar siap dipublikasikan ke Master Data.',
            noteLabel: 'Catatan Persetujuan (Opsional)',
        },
        reject: {
            title: 'Tolak Baris Data',
            desc: 'Tolak baris ini agar tidak masuk ke Master Data kanonikal.',
            noteLabel: 'Alasan Penolakan',
            required: true,
        },
        publish: {
            title: 'Publikasikan ke Master Data',
            desc: 'Terapkan baris ini ke tabel master_records kanonikal.',
        },
    };

    return (
        <AppLayout title="Rekonsiliasi Data">
            <Head title="Rekonsiliasi Data" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <CardTitle>Antrean Rekonsiliasi</CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={statusFilter}
                            onValueChange={(val) => {
                                setStatusFilter(val);
                                applyFilters(val, batchFilter);
                            }}
                        >
                            <SelectTrigger className="w-44">
                                <SelectValue placeholder="Semua Status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Status</SelectItem>
                                {STATUS_OPTIONS.map((opt) => (
                                    <SelectItem key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        {batches.length > 0 && (
                            <Select
                                value={batchFilter}
                                onValueChange={(val) => {
                                    setBatchFilter(val);
                                    applyFilters(statusFilter, val);
                                }}
                            >
                                <SelectTrigger className="w-52">
                                    <SelectValue placeholder="Semua Batch" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Batch</SelectItem>
                                    {batches.map((b) => (
                                        <SelectItem key={b.id} value={String(b.id)}>
                                            #{b.id} • {ENTITY_TYPE_LABELS[b.entity_type]} ({b.period_month})
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}

                        {canReconcile && batchFilter !== 'all' && (
                            <Button size="sm" onClick={() => publishCleanBatch(Number(batchFilter))}>
                                <Rocket className="size-4" />
                                Publikasikan Semua Baris Clean
                            </Button>
                        )}
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Batch / Baris</TableHead>
                                <TableHead>Entitas</TableHead>
                                <TableHead>Operasi & Kemiripan</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Catatan</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Tidak ada baris pada antrean rekonsiliasi.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                rows.data.map((row) => {
                                    const badge = STATUS_BADGE[row.reconciliation_status] ?? {
                                        label: row.reconciliation_status,
                                        variant: 'outline' as const,
                                    };
                                    return (
                                        <TableRow key={row.id}>
                                            <TableCell className="text-xs">
                                                <div className="font-mono font-medium">
                                                    Batch #{row.batch_id} • Baris #{row.row_number}
                                                </div>
                                                <div className="text-muted-foreground">
                                                    {row.batch?.period_month ?? '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                {row.batch ? (
                                                    <Badge variant="outline">
                                                        {ENTITY_TYPE_LABELS[row.batch.entity_type]}
                                                    </Badge>
                                                ) : (
                                                    '—'
                                                )}
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                <Badge variant="secondary">
                                                    {row.operation_type === 'update' ? 'Pembaruan' : 'Baru'}
                                                </Badge>
                                                {row.similarity_score != null && (
                                                    <span className="ml-2 text-muted-foreground">
                                                        {Math.round(row.similarity_score * 100)}% mirip
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={badge.variant}>{badge.label}</Badge>
                                            </TableCell>
                                            <TableCell className="max-w-xs text-xs text-muted-foreground">
                                                {row.reviewer_note && <p>Pemeriksa: {row.reviewer_note}</p>}
                                                {row.evidence_note && <p>Bukti: {row.evidence_note}</p>}
                                                {!row.reviewer_note && !row.evidence_note && '—'}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => setDiffRow(row)}
                                                        aria-label="Lihat perbedaan"
                                                    >
                                                        <Eye className="size-4" />
                                                    </Button>

                                                    {canSubmit && row.reconciliation_status === 'needs_evidence' && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => openAction(row, 'submit_evidence')}
                                                            aria-label="Kirim bukti"
                                                        >
                                                            <Send className="size-4 text-primary" />
                                                        </Button>
                                                    )}

                                                    {canReconcile &&
                                                        (row.reconciliation_status === 'conflict' ||
                                                            row.reconciliation_status === 'needs_evidence') && (
                                                            <>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openAction(row, 'request_evidence')}
                                                                    aria-label="Minta bukti"
                                                                >
                                                                    <FileQuestion className="size-4 text-amber-600" />
                                                                </Button>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openAction(row, 'approve')}
                                                                    aria-label="Setujui"
                                                                >
                                                                    <Check className="size-4 text-emerald-600" />
                                                                </Button>
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    onClick={() => openAction(row, 'reject')}
                                                                    aria-label="Tolak"
                                                                >
                                                                    <X className="size-4 text-destructive" />
                                                                </Button>
                                                            </>
                                                        )}

                                                    {canReconcile &&
                                                        (row.reconciliation_status === 'clean' ||
                                                            row.reconciliation_status === 'approved') && (
                                                            <Button
                                                                variant="ghost"
                                                                size="icon"
                                                                onClick={() => openAction(row, 'publish')}
                                                                aria-label="Publikasikan"
                                                            >
                                                                <Rocket className="size-4 text-primary" />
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

                    <Pagination paginator={rows} />
                </CardContent>
            </Card>

            <Dialog open={Boolean(diffRow)} onOpenChange={(open) => !open && setDiffRow(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Perbandingan Data Baris #{diffRow?.row_number}</DialogTitle>
                        <DialogDescription>
                            {diffRow?.conflict_master
                                ? `Konflik dengan Master: ${diffRow.conflict_master.master_code} (${diffRow.conflict_master.name})`
                                : 'Rincian nilai terpetakan untuk baris pengajuan ini.'}
                        </DialogDescription>
                    </DialogHeader>

                    {diffRow && (
                        <div className="max-h-80 space-y-3 overflow-y-auto text-sm">
                            {(diffRow.diff_summary ?? []).length > 0 ? (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Kolom</TableHead>
                                            <TableHead>Nilai Master</TableHead>
                                            <TableHead>Nilai Baru</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {(diffRow.diff_summary ?? []).map((diff) => (
                                            <TableRow key={diff.column_key}>
                                                <TableCell className="font-medium">
                                                    {diff.label}
                                                    {diff.is_sensitive && (
                                                        <Lock className="ml-1 inline size-3 text-amber-600" />
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-xs text-muted-foreground">
                                                    {String(diff.old_value ?? '—')}
                                                </TableCell>
                                                <TableCell className="text-xs font-medium">
                                                    {String(diff.new_value ?? '—')}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            ) : (
                                <div className="rounded-lg border p-3">
                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                                        {Object.entries(diffRow.normalized_data ?? diffRow.raw_data ?? {}).map(
                                            ([k, v]) => (
                                                <div key={k}>
                                                    <dt className="text-xs text-muted-foreground">{k}</dt>
                                                    <dd className="font-medium">{String(v ?? '—')}</dd>
                                                </div>
                                            ),
                                        )}
                                    </dl>
                                </div>
                            )}
                            {(diffRow.evidence_file_name || diffRow.ocr_extracted_text) && (
                                <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                                    {diffRow.evidence_file_name && (
                                        <div className="flex items-center gap-2 text-xs">
                                            <FileText className="size-3.5 text-primary" />
                                            <span className="text-muted-foreground">Lampiran Bukti:</span>
                                            <span className="font-medium">{diffRow.evidence_file_name}</span>
                                        </div>
                                    )}
                                    {diffRow.ocr_extracted_text && (
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                {diffRow.ocr_extracted_text === '[Sensitif - perlu pemeriksaan]' && (
                                                    <Lock className="size-3 text-amber-600" />
                                                )}
                                                <span>Hasil Ekstraksi OCR:</span>
                                            </div>
                                            <p className="whitespace-pre-wrap rounded border bg-background p-2 font-mono text-xs">
                                                {diffRow.ocr_extracted_text}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDiffRow(null)}>
                            Tutup
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(actionTarget)} onOpenChange={(open) => !open && setActionTarget(null)}>
                <DialogContent>
                    {actionTarget && (
                        <>
                            <DialogHeader>
                                <DialogTitle>{actionMeta[actionTarget.type].title}</DialogTitle>
                                <DialogDescription>{actionMeta[actionTarget.type].desc}</DialogDescription>
                            </DialogHeader>
                            <form onSubmit={submitAction} className="space-y-4">
                                {actionMeta[actionTarget.type].noteLabel && (
                                    <div className="space-y-2">
                                        <Label htmlFor="recon-note">{actionMeta[actionTarget.type].noteLabel}</Label>
                                        <Input
                                            id="recon-note"
                                            value={note}
                                            onChange={(e) => setNote(e.target.value)}
                                            required={actionMeta[actionTarget.type].required}
                                        />
                                    </div>
                                )}
                                {actionTarget.type === 'submit_evidence' && (
                                    <div className="space-y-2">
                                        <Label htmlFor="recon-evidence-file">Lampiran Bukti (Opsional)</Label>
                                        <Input
                                            id="recon-evidence-file"
                                            type="file"
                                            accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
                                            onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            Format: PDF, PNG, JPG, TXT, atau CSV (maks. 5 MB).
                                        </p>
                                    </div>
                                )}
                                <DialogFooter>
                                    <Button type="button" variant="outline" onClick={() => setActionTarget(null)}>
                                        Batal
                                    </Button>
                                    <Button
                                        type="submit"
                                        variant={actionTarget.type === 'reject' ? 'destructive' : 'default'}
                                        disabled={processing}
                                    >
                                        {processing ? 'Memproses...' : 'Konfirmasi'}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
