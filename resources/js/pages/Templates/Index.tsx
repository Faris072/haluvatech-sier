import { Head, Link, router, useForm } from '@inertiajs/react';
import {
    CheckCircle2,
    Columns3,
    FileSpreadsheet,
    Pencil,
    Plus,
    Power,
    Search,
    SlidersHorizontal,
    Trash2,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime } from '@/lib/format';
import { type DataDictionaryTemplate } from '@/types';

interface TemplatesIndexProps {
    templates: DataDictionaryTemplate[];
}

export default function Index({ templates }: TemplatesIndexProps) {
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
    const [searchQuery, setSearchQuery] = useState('');

    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [deletingTemplate, setDeletingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [activatingTemplate, setActivatingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [activateConfirmed, setActivateConfirmed] = useState(false);

    const templateForm = useForm({
        name: '',
        description: '',
        source_template_id: 'none',
    });

    const sourceTemplateOptions = useMemo<SearchableSelectOption[]>(
        () =>
            templates.map((t) => ({
                value: String(t.id),
                label: `v${t.version} — ${t.name} (${t.columns?.length ?? 0} kolom)`,
            })),
        [templates],
    );

    const filteredTemplates = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return templates.filter((t) => {
            if (statusFilter === 'active' && !t.is_active) return false;
            if (statusFilter === 'archived' && t.is_active) return false;
            if (q) {
                const hay = `${t.name} ${t.description ?? ''} v${t.version}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [templates, statusFilter, searchQuery]);

    const stats = useMemo(() => {
        const activeCount = templates.filter((t) => t.is_active).length;
        return {
            total: templates.length,
            active: activeCount,
            archived: templates.length - activeCount,
        };
    }, [templates]);

    const openCreateTemplate = () => {
        setEditingTemplate(null);
        templateForm.setData({
            name: '',
            description: '',
            source_template_id: 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const openEditTemplate = (tpl: DataDictionaryTemplate) => {
        setEditingTemplate(tpl);
        templateForm.setData({
            name: tpl.name,
            description: tpl.description ?? '',
            source_template_id: 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const submitTemplate = (e: FormEvent) => {
        e.preventDefault();
        const basePayload = {
            entity_type: editingTemplate ? editingTemplate.entity_type : 'master',
            name: templateForm.data.name,
            description: templateForm.data.description || null,
            instansi_id: editingTemplate ? (editingTemplate.instansi_id ?? null) : null,
        };

        if (editingTemplate) {
            router.put(`/templates/${editingTemplate.id}`, basePayload, {
                preserveScroll: true,
                onSuccess: () => {
                    setTemplateDialogOpen(false);
                    setEditingTemplate(null);
                },
                onError: (errs) => templateForm.setError(errs as Record<string, string>),
            });
            return;
        }

        const createPayload =
            templateForm.data.source_template_id !== 'none'
                ? { ...basePayload, source_template_id: Number(templateForm.data.source_template_id) }
                : basePayload;

        router.post('/templates', createPayload, {
            preserveScroll: true,
            onSuccess: () => {
                setTemplateDialogOpen(false);
                templateForm.reset();
            },
            onError: (errs) => templateForm.setError(errs as Record<string, string>),
        });
    };

    const confirmDeleteTemplate = () => {
        if (!deletingTemplate) return;
        router.delete(`/templates/${deletingTemplate.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeletingTemplate(null),
        });
    };

    const openActivateTemplate = (template: DataDictionaryTemplate) => {
        setActivateConfirmed(false);
        setActivatingTemplate(template);
    };

    const confirmActivateTemplate = () => {
        if (!activatingTemplate || !activateConfirmed) return;
        router.post(
            `/templates/${activatingTemplate.id}/activate`,
            {},
            {
                preserveScroll: true,
                onSuccess: () => {
                    setActivatingTemplate(null);
                    setActivateConfirmed(false);
                },
            },
        );
    };

    return (
        <AppLayout title="Templat Dokumen">
            <Head title="Templat Dokumen" />

            <div className="space-y-6">
                <Card>
                    <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle>Versi Templat Dokumen</CardTitle>
                            <CardDescription>
                                Kelola daftar versi templat dokumen data bersama dan tentukan versi aktif. Pergantian
                                versi aktif hanya berlaku untuk pengajuan baru dan tidak menghapus akses ke data
                                terdahulu.
                            </CardDescription>
                        </div>
                        <Button size="sm" className="shrink-0" onClick={openCreateTemplate}>
                            <Plus className="size-4" />
                            Buat Versi Baru
                        </Button>
                    </CardHeader>

                    <CardContent className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="flex items-center gap-3 rounded-lg border bg-muted/20 px-4 py-3">
                                <FileSpreadsheet className="size-5 text-primary" />
                                <div>
                                    <p className="text-xs text-muted-foreground">Total Versi Templat</p>
                                    <p className="text-lg font-semibold">{stats.total}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3 rounded-lg border bg-muted/20 px-4 py-3">
                                <CheckCircle2 className="size-5 text-emerald-600" />
                                <div>
                                    <p className="text-xs text-muted-foreground">Versi Aktif</p>
                                    <p className="text-lg font-semibold">{stats.active}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3 rounded-lg border bg-muted/20 px-4 py-3">
                                <Columns3 className="size-5 text-muted-foreground" />
                                <div>
                                    <p className="text-xs text-muted-foreground">Versi Arsip</p>
                                    <p className="text-lg font-semibold">{stats.archived}</p>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="relative flex-1 sm:max-w-sm">
                                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                                <Input
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Cari nama versi atau keterangan..."
                                    className="pl-9"
                                />
                            </div>

                            <div className="inline-flex items-center gap-1 self-start rounded-lg border bg-muted/30 p-1">
                                {(
                                    [
                                        { key: 'all', label: 'Semua' },
                                        { key: 'active', label: 'Aktif' },
                                        { key: 'archived', label: 'Arsip' },
                                    ] as const
                                ).map((tab) => (
                                    <Button
                                        key={tab.key}
                                        variant={statusFilter === tab.key ? 'default' : 'ghost'}
                                        size="sm"
                                        className="h-7 px-2.5 text-xs"
                                        onClick={() => setStatusFilter(tab.key)}
                                    >
                                        {tab.label}
                                    </Button>
                                ))}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className="p-0">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-20">Versi</TableHead>
                                    <TableHead>Nama Templat &amp; Riwayat</TableHead>
                                    <TableHead>Kolom</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredTemplates.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={5} className="py-12 text-center text-muted-foreground">
                                            {templates.length === 0 ? (
                                                <>
                                                    Belum ada versi templat dokumen. Klik{' '}
                                                    <span className="font-medium text-foreground">Buat Versi Baru</span>{' '}
                                                    untuk memulai.
                                                </>
                                            ) : (
                                                'Tidak ada versi templat yang cocok dengan pencarian atau filter.'
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    filteredTemplates.map((tpl) => (
                                        <TableRow key={tpl.id}>
                                            <TableCell>
                                                <Badge variant="secondary" className="font-mono">
                                                    v{tpl.version}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                <Link
                                                    href={`/templates/${tpl.id}`}
                                                    className="font-medium text-foreground hover:text-primary hover:underline"
                                                >
                                                    {tpl.name}
                                                </Link>
                                                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                                    {tpl.description?.trim()
                                                        ? tpl.description
                                                        : 'Tidak ada catatan perubahan.'}
                                                </p>
                                                <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                                                    Diperbarui {formatDateTime(tpl.updated_at || tpl.created_at)}
                                                </p>
                                            </TableCell>
                                            <TableCell>
                                                <Link
                                                    href={`/templates/${tpl.id}`}
                                                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary"
                                                >
                                                    <Columns3 className="size-3.5" />
                                                    <span>{tpl.columns?.length ?? 0} kolom</span>
                                                </Link>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={tpl.is_active ? 'success' : 'secondary'}>
                                                    {tpl.is_active ? 'Aktif' : 'Arsip'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <Button asChild variant="outline" size="sm">
                                                        <Link href={`/templates/${tpl.id}`}>
                                                            <SlidersHorizontal className="size-3.5" />
                                                            Detail & Kolom
                                                        </Link>
                                                    </Button>
                                                    {!tpl.is_active && (
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => openActivateTemplate(tpl)}
                                                        >
                                                            <Power className="size-3.5" />
                                                            Aktifkan
                                                        </Button>
                                                    )}
                                                    <IconTooltip label="Edit informasi versi">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => openEditTemplate(tpl)}
                                                            aria-label={`Edit versi ${tpl.name}`}
                                                        >
                                                            <Pencil className="size-4" />
                                                        </Button>
                                                    </IconTooltip>
                                                    <IconTooltip
                                                        label={
                                                            tpl.is_active
                                                                ? 'Versi aktif tidak dapat dihapus'
                                                                : 'Hapus versi'
                                                        }
                                                    >
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            disabled={tpl.is_active}
                                                            onClick={() => setDeletingTemplate(tpl)}
                                                            aria-label={`Hapus versi ${tpl.name}`}
                                                        >
                                                            <Trash2
                                                                className={
                                                                    tpl.is_active
                                                                        ? 'size-4 text-muted-foreground/40'
                                                                        : 'size-4 text-destructive'
                                                                }
                                                            />
                                                        </Button>
                                                    </IconTooltip>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </div>

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {editingTemplate ? 'Edit Versi Template' : 'Buat Versi Template Baru'}
                        </DialogTitle>
                        <DialogDescription>
                            {editingTemplate
                                ? 'Perbarui informasi versi template dokumen Master Data.'
                                : 'Buat versi baru template dokumen. Pengaturan kolom dilakukan di halaman detail versi.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitTemplate} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="tpl-name">Nama Versi Template</Label>
                            <Input
                                id="tpl-name"
                                value={templateForm.data.name}
                                onChange={(e) => templateForm.setData('name', e.target.value)}
                                placeholder="Contoh: Template Dokumen v1"
                                required
                            />
                            {templateForm.errors.name && (
                                <p className="text-xs text-destructive">{templateForm.errors.name}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tpl-desc">Keterangan / Catatan Versi (Opsional)</Label>
                            <Input
                                id="tpl-desc"
                                value={templateForm.data.description}
                                onChange={(e) => templateForm.setData('description', e.target.value)}
                                placeholder="Ringkasan perubahan atau cakupan versi template"
                            />
                        </div>
                        {!editingTemplate && templates.length > 0 && (
                            <div className="space-y-2">
                                <Label>Salin Kolom dari Versi Sebelumnya (Opsional)</Label>
                                <SearchableSelect
                                    value={templateForm.data.source_template_id}
                                    onValueChange={(v) => templateForm.setData('source_template_id', v)}
                                    pinnedOptions={[
                                        {
                                            value: 'none',
                                            label: 'Mulai dengan 3 kolom default (Divisi, Kavling, Tenant)',
                                        },
                                    ]}
                                    options={sourceTemplateOptions}
                                    placeholder="Pilih versi sumber..."
                                    searchPlaceholder="Cari versi template..."
                                />
                            </div>
                        )}
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setTemplateDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">{editingTemplate ? 'Simpan Perubahan' : 'Simpan Versi'}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deletingTemplate)} onOpenChange={(open) => !open && setDeletingTemplate(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Versi Template</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus versi <span className="font-semibold">{deletingTemplate?.name}</span>{' '}
                            (v
                            {deletingTemplate?.version})? Semua pengaturan kolom pada versi ini akan ikut terhapus.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeletingTemplate(null)}>
                            Batal
                        </Button>
                        <Button type="button" variant="destructive" onClick={confirmDeleteTemplate}>
                            Hapus Versi
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog
                open={Boolean(activatingTemplate)}
                onOpenChange={(open) => {
                    if (!open) {
                        setActivatingTemplate(null);
                        setActivateConfirmed(false);
                    }
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Konfirmasi Aktivasi Versi Templat</DialogTitle>
                        <DialogDescription>
                            Anda akan mengaktifkan{' '}
                            <span className="font-semibold text-foreground">{activatingTemplate?.name}</span> (v
                            {activatingTemplate?.version}). Versi templat yang sedang aktif saat ini akan otomatis
                            diarsipkan, sedangkan data pengajuan dan data bersama terdahulu tetap tersimpan dan dapat
                            diakses.
                        </DialogDescription>
                    </DialogHeader>
                    {(activatingTemplate?.columns?.length ?? 0) === 0 && (
                        <Alert variant="destructive">
                            <AlertDescription>
                                <strong>Peringatan:</strong> Templat ini belum memiliki kolom. Mengaktifkan templat
                                kosong akan membuat divisi tidak memiliki struktur kolom standar saat mengunggah
                                laporan.
                            </AlertDescription>
                        </Alert>
                    )}
                    <div className="flex items-start gap-2.5 rounded-md border bg-muted/30 p-3">
                        <Checkbox
                            id="confirm-activate-index"
                            checked={activateConfirmed}
                            onCheckedChange={(checked) => setActivateConfirmed(checked === true)}
                        />
                        <Label htmlFor="confirm-activate-index" className="cursor-pointer text-xs leading-relaxed">
                            Saya memahami bahwa versi templat aktif sebelumnya akan diarsipkan dan versi ini akan
                            digunakan sebagai standar aktif untuk pengajuan berikutnya.
                        </Label>
                    </div>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                                setActivatingTemplate(null);
                                setActivateConfirmed(false);
                            }}
                        >
                            Batal
                        </Button>
                        <Button type="button" disabled={!activateConfirmed} onClick={confirmActivateTemplate}>
                            Ya, Aktifkan Versi Ini
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
