import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    Checkbox as HaluvaCheckbox,
    DataGrid as HaluvaDataGrid,
    EmptyState as HaluvaEmptyState,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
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

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatDateTime, formatNumber } from '@/lib/format';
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

            <HaluvaPageHeader
                title="Versi Templat Dokumen"
                description="Kelola versi templat standar dan tentukan versi aktif. Pergantian versi hanya berlaku untuk pengajuan baru dan tidak menghilangkan akses ke data terdahulu."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreateTemplate}>
                        <Plus className="size-3.5" />
                        Buat Versi Baru
                    </HaluvaButton>
                }
            />

            {/* KPI Strip with vertical dividers */}
            <HaluvaCard className="overflow-hidden [&_.haluva-card__body]:p-0">
                <div className="grid divide-y divide-[var(--haluva-border)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="flex items-center gap-3 p-4">
                        <FileSpreadsheet className="size-5 shrink-0 text-[var(--haluva-action)]" />
                        <div>
                            <HaluvaText as="p" variant="caption" muted>
                                Total Versi Templat
                            </HaluvaText>
                            <HaluvaText as="p" variant="title" className="font-semibold">
                                {formatNumber(stats.total)}
                            </HaluvaText>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 p-4">
                        <CheckCircle2 className="size-5 shrink-0 text-emerald-700" />
                        <div>
                            <HaluvaText as="p" variant="caption" muted>
                                Versi Aktif
                            </HaluvaText>
                            <HaluvaText as="p" variant="title" className="font-semibold">
                                {formatNumber(stats.active)}
                            </HaluvaText>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 p-4">
                        <Columns3 className="size-5 shrink-0 text-[var(--haluva-muted-text)]" />
                        <div>
                            <HaluvaText as="p" variant="caption" muted>
                                Versi Arsip
                            </HaluvaText>
                            <HaluvaText as="p" variant="title" className="font-semibold">
                                {formatNumber(stats.archived)}
                            </HaluvaText>
                        </div>
                    </div>
                </div>
            </HaluvaCard>

            {/* Filter & Search Toolbar */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-sm">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                    <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama versi atau catatan..."
                        className="haluva-control pl-8"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    {(
                        [
                            { key: 'all', label: 'Semua' },
                            { key: 'active', label: 'Aktif' },
                            { key: 'archived', label: 'Arsip' },
                        ] as const
                    ).map((tab) => (
                        <HaluvaButton
                            key={tab.key}
                            variant={statusFilter === tab.key ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setStatusFilter(tab.key)}
                        >
                            {tab.label}
                        </HaluvaButton>
                    ))}
                </div>
            </div>

            {filteredTemplates.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={templates.length === 0 ? 'Belum ada versi templat' : 'Pencarian tidak ditemukan'}
                        description={
                            templates.length === 0
                                ? 'Buat versi templat dokumen pertama untuk menentukan struktur kolom standar.'
                                : 'Tidak ada versi templat yang cocok dengan pencarian atau filter yang dipilih.'
                        }
                        action={
                            templates.length === 0 ? (
                                <HaluvaButton variant="primary" size="md" onClick={openCreateTemplate}>
                                    <Plus className="size-3.5" />
                                    Buat Versi Baru
                                </HaluvaButton>
                            ) : (
                                <HaluvaButton
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setStatusFilter('all');
                                    }}
                                >
                                    Reset Filter
                                </HaluvaButton>
                            )
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Versi Templat Dokumen"
                    footer={
                        <HaluvaText as="span" variant="caption" muted>
                            Menampilkan {formatNumber(filteredTemplates.length)} dari {formatNumber(templates.length)}{' '}
                            versi templat
                        </HaluvaText>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col" className="w-20">
                                Versi
                            </th>
                            <th scope="col">Nama Templat &amp; Riwayat</th>
                            <th scope="col">Kolom</th>
                            <th scope="col">Status</th>
                            <th scope="col" className="text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredTemplates.map((tpl) => (
                            <tr key={tpl.id}>
                                <td>
                                    <HaluvaBadge variant="neutral" className="font-mono">
                                        v{tpl.version}
                                    </HaluvaBadge>
                                </td>
                                <td>
                                    <Link
                                        href={`/templates/${tpl.id}`}
                                        className="font-medium text-[var(--haluva-text-color)] hover:text-[var(--haluva-action)] hover:underline"
                                    >
                                        {tpl.name}
                                    </Link>
                                    <p className="mt-0.5 line-clamp-1 text-xs text-[var(--haluva-muted-text)]">
                                        {tpl.description?.trim() ? tpl.description : 'Tidak ada catatan perubahan.'}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-[var(--haluva-muted-text)]">
                                        Diperbarui {formatDateTime(tpl.updated_at || tpl.created_at)}
                                    </p>
                                </td>
                                <td className="whitespace-nowrap">
                                    <Link
                                        href={`/templates/${tpl.id}`}
                                        className="inline-flex items-center gap-1.5 text-xs text-[var(--haluva-muted-text)] hover:text-[var(--haluva-action)]"
                                    >
                                        <Columns3 className="size-3.5" />
                                        <span>{formatNumber(tpl.columns?.length ?? 0)} kolom</span>
                                    </Link>
                                </td>
                                <td className="whitespace-nowrap">
                                    <HaluvaBadge variant={tpl.is_active ? 'success' : 'neutral'}>
                                        {tpl.is_active ? 'Aktif' : 'Arsip'}
                                    </HaluvaBadge>
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <div className="flex items-center justify-end gap-1.5">
                                        <Link href={`/templates/${tpl.id}`} className="no-underline">
                                            <HaluvaButton variant="secondary" size="sm">
                                                <SlidersHorizontal className="size-3.5" />
                                                Detail &amp; Kolom
                                            </HaluvaButton>
                                        </Link>
                                        {!tpl.is_active && (
                                            <HaluvaButton
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => openActivateTemplate(tpl)}
                                            >
                                                <Power className="size-3.5" />
                                                Aktifkan
                                            </HaluvaButton>
                                        )}
                                        <IconTooltip label="Edit informasi versi">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEditTemplate(tpl)}
                                                aria-label={`Edit versi ${tpl.name}`}
                                            >
                                                <Pencil className="size-3.5" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                        <IconTooltip
                                            label={tpl.is_active ? 'Versi aktif tidak dapat dihapus' : 'Hapus versi'}
                                        >
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                disabled={tpl.is_active}
                                                onClick={() => setDeletingTemplate(tpl)}
                                                aria-label={`Hapus versi ${tpl.name}`}
                                            >
                                                <Trash2
                                                    className={
                                                        tpl.is_active
                                                            ? 'size-3.5 text-[var(--haluva-muted-text)]/40'
                                                            : 'size-3.5 text-[var(--haluva-danger-text)]'
                                                    }
                                                />
                                            </HaluvaButton>
                                        </IconTooltip>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </HaluvaDataGrid>
            )}

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editingTemplate ? 'Edit Versi Templat' : 'Buat Versi Templat Baru'}</DialogTitle>
                        <DialogDescription>
                            {editingTemplate
                                ? 'Perbarui informasi versi templat dokumen.'
                                : 'Buat versi baru templat dokumen. Pengaturan kolom dilakukan di halaman detail versi.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitTemplate} className="space-y-4">
                        <HaluvaInput
                            id="tpl-name"
                            label="Nama Versi Templat"
                            value={templateForm.data.name}
                            onChange={(e) => templateForm.setData('name', e.target.value)}
                            placeholder="Contoh: Templat Dokumen v1"
                            error={templateForm.errors.name}
                            required
                        />
                        <HaluvaInput
                            id="tpl-desc"
                            label="Catatan Perubahan (Opsional)"
                            value={templateForm.data.description}
                            onChange={(e) => templateForm.setData('description', e.target.value)}
                            placeholder="Ringkasan perubahan atau cakupan versi templat"
                        />
                        {!editingTemplate && templates.length > 0 && (
                            <div className="space-y-1.5">
                                <Label>Salin Kolom dari Versi Sebelumnya (Opsional)</Label>
                                <SearchableSelect
                                    value={templateForm.data.source_template_id}
                                    onValueChange={(v) => templateForm.setData('source_template_id', v)}
                                    pinnedOptions={[
                                        {
                                            value: 'none',
                                            label: 'Mulai dengan 3 kolom bawaan (Divisi, Kavling, Tenant)',
                                        },
                                    ]}
                                    options={sourceTemplateOptions}
                                    placeholder="Pilih versi sumber..."
                                    searchPlaceholder="Cari versi templat..."
                                />
                            </div>
                        )}
                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setTemplateDialogOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton type="submit" variant="primary">
                                {editingTemplate ? 'Simpan Perubahan' : 'Simpan Versi'}
                            </HaluvaButton>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deletingTemplate)} onOpenChange={(open) => !open && setDeletingTemplate(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Versi Templat</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus versi{' '}
                            <span className="font-semibold text-foreground">{deletingTemplate?.name}</span> (v
                            {deletingTemplate?.version})? Semua pengaturan kolom pada versi ini akan ikut terhapus.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <HaluvaButton variant="secondary" onClick={() => setDeletingTemplate(null)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="destructive" onClick={confirmDeleteTemplate}>
                            Hapus Versi
                        </HaluvaButton>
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
                            {activatingTemplate?.version}). Versi templat aktif saat ini akan otomatis diarsipkan,
                            sedangkan data pengajuan dan data terbit terdahulu tetap tersimpan dan dapat diakses.
                        </DialogDescription>
                    </DialogHeader>
                    {(activatingTemplate?.columns?.length ?? 0) === 0 && (
                        <Alert variant="destructive">
                            <AlertDescription>
                                <p className="leading-relaxed">
                                    <strong>Peringatan:</strong> Templat ini belum memiliki kolom. Mengaktifkan templat
                                    kosong akan membuat divisi tidak memiliki struktur kolom standar saat mengunggah
                                    laporan.
                                </p>
                            </AlertDescription>
                        </Alert>
                    )}
                    <HaluvaCheckbox
                        variant="card"
                        checked={activateConfirmed}
                        onChange={(e) => setActivateConfirmed(e.target.checked)}
                        label="Konfirmasi pergantian versi aktif"
                        description="Saya memahami bahwa versi templat aktif sebelumnya akan diarsipkan dan versi ini digunakan sebagai standar aktif untuk pengajuan berikutnya."
                    />
                    <DialogFooter>
                        <HaluvaButton
                            variant="secondary"
                            onClick={() => {
                                setActivatingTemplate(null);
                                setActivateConfirmed(false);
                            }}
                        >
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="primary" disabled={!activateConfirmed} onClick={confirmActivateTemplate}>
                            Ya, Aktifkan Versi Ini
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
