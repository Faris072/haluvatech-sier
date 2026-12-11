import { Head, router, useForm } from '@inertiajs/react';
import { ChevronDown, ChevronRight, Layers, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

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
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import {
    type ColumnDataType,
    type DataDictionaryColumn,
    type DataDictionaryTemplate,
    type Divisi,
    type Instansi,
} from '@/types';

interface TemplatesIndexProps {
    templates: DataDictionaryTemplate[];
    instansis: Instansi[];
    divisis: Divisi[];
    entityTypes?: string[];
    filters?: {
        entity_type?: string;
    };
}

const DATA_TYPE_OPTIONS: SearchableSelectOption[] = [
    { value: 'string', label: 'string (Teks)' },
    { value: 'number', label: 'number (Angka)' },
    { value: 'date', label: 'date (Tanggal)' },
    { value: 'boolean', label: 'boolean (Ya/Tidak)' },
    { value: 'enum', label: 'enum (Pilihan)' },
];

function formatFormatLabel(code: string): string {
    return code.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function Index({ templates, instansis, divisis, entityTypes, filters }: TemplatesIndexProps) {
    const availableFormats = useMemo(() => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of [...(entityTypes ?? []), ...templates.map((t) => t.entity_type)]) {
            const trimmed = item.trim();
            if (trimmed && !seen.has(trimmed)) {
                seen.add(trimmed);
                out.push(trimmed);
            }
        }
        return out;
    }, [entityTypes, templates]);

    const [formatFilter, setFormatFilter] = useState<string>(filters?.entity_type ?? 'all');
    const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(() => {
        const active = templates.find((t) => t.is_active);
        return active?.id ?? templates[0]?.id ?? null;
    });

    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [deletingTemplate, setDeletingTemplate] = useState<DataDictionaryTemplate | null>(null);

    const [columnDialogOpen, setColumnDialogOpen] = useState(false);
    const [activeTemplate, setActiveTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [editingColumn, setEditingColumn] = useState<DataDictionaryColumn | null>(null);

    const templateForm = useForm({
        entity_type: availableFormats[0] ?? 'standar_master',
        name: '',
        description: '',
        instansi_id: 'none',
    });

    const columnForm = useForm({
        column_key: '',
        display_label: '',
        data_type: 'string' as ColumnDataType,
        is_required: false,
        is_unique_key: false,
        is_sensitive: false,
        enum_values: '',
        owner_divisi_id: 'none',
        relation_target: 'none',
        sort_order: '0',
    });

    const instansiOptions = useMemo<SearchableSelectOption[]>(
        () => instansis.map((ins) => ({ value: String(ins.id), label: `${ins.code} — ${ins.name}` })),
        [instansis],
    );

    const divisiOptions = useMemo<SearchableSelectOption[]>(
        () => divisis.map((d) => ({ value: String(d.id), label: `${d.code} — ${d.name}` })),
        [divisis],
    );

    const relationOptions = useMemo<SearchableSelectOption[]>(
        () => availableFormats.map((code) => ({ value: code, label: formatFormatLabel(code) })),
        [availableFormats],
    );

    const filteredTemplates =
        formatFilter === 'all' ? templates : templates.filter((t) => t.entity_type === formatFilter);

    const groupedFormats = (formatFilter === 'all' ? availableFormats : [formatFilter]).filter((code) =>
        filteredTemplates.some((t) => t.entity_type === code),
    );

    const handleFormatFilterChange = (value: string) => {
        setFormatFilter(value);
        router.get(
            '/templates',
            { entity_type: value !== 'all' ? value : undefined },
            { preserveState: true, replace: true },
        );
    };

    const openCreateTemplate = () => {
        setEditingTemplate(null);
        templateForm.setData({
            entity_type: formatFilter !== 'all' ? formatFilter : (availableFormats[0] ?? ''),
            name: '',
            description: '',
            instansi_id: 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const openEditTemplate = (tpl: DataDictionaryTemplate) => {
        setEditingTemplate(tpl);
        templateForm.setData({
            entity_type: tpl.entity_type,
            name: tpl.name,
            description: tpl.description ?? '',
            instansi_id: tpl.instansi_id ? String(tpl.instansi_id) : 'none',
        });
        templateForm.clearErrors();
        setTemplateDialogOpen(true);
    };

    const submitTemplate = (e: FormEvent) => {
        e.preventDefault();
        const payload = {
            entity_type: templateForm.data.entity_type.trim(),
            name: templateForm.data.name,
            description: templateForm.data.description || null,
            instansi_id: templateForm.data.instansi_id === 'none' ? null : Number(templateForm.data.instansi_id),
        };

        if (editingTemplate) {
            router.put(`/templates/${editingTemplate.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => {
                    setTemplateDialogOpen(false);
                    setEditingTemplate(null);
                },
                onError: (errs) => templateForm.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post('/templates', payload, {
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
            onSuccess: () => {
                if (selectedTemplateId === deletingTemplate.id) {
                    setSelectedTemplateId(null);
                }
                setDeletingTemplate(null);
            },
        });
    };

    const activateTemplate = (template: DataDictionaryTemplate) => {
        router.post(`/templates/${template.id}/activate`, {}, { preserveScroll: true });
    };

    const openAddColumn = (template: DataDictionaryTemplate) => {
        setActiveTemplate(template);
        setEditingColumn(null);
        columnForm.setData({
            column_key: '',
            display_label: '',
            data_type: 'string',
            is_required: false,
            is_unique_key: false,
            is_sensitive: false,
            enum_values: '',
            owner_divisi_id: 'none',
            relation_target: 'none',
            sort_order: String((template.columns?.length ?? 0) + 1),
        });
        columnForm.clearErrors();
        setColumnDialogOpen(true);
    };

    const openEditColumn = (template: DataDictionaryTemplate, col: DataDictionaryColumn) => {
        setActiveTemplate(template);
        setEditingColumn(col);
        columnForm.setData({
            column_key: col.column_key,
            display_label: col.display_label,
            data_type: col.data_type,
            is_required: col.is_required,
            is_unique_key: col.is_unique_key,
            is_sensitive: col.is_sensitive,
            enum_values: col.validation_rules?.enum_values?.join(', ') ?? '',
            owner_divisi_id: col.owner_divisi_id ? String(col.owner_divisi_id) : 'none',
            relation_target: col.relation_target ?? 'none',
            sort_order: String(col.sort_order),
        });
        columnForm.clearErrors();
        setColumnDialogOpen(true);
    };

    const submitColumn = (e: FormEvent) => {
        e.preventDefault();
        if (!activeTemplate) return;

        const enumValues =
            columnForm.data.data_type === 'enum' && columnForm.data.enum_values.trim()
                ? columnForm.data.enum_values
                      .split(',')
                      .map((v) => v.trim())
                      .filter(Boolean)
                : undefined;

        const payload = {
            column_key: columnForm.data.column_key,
            display_label: columnForm.data.display_label,
            data_type: columnForm.data.data_type,
            is_required: columnForm.data.is_required,
            is_unique_key: columnForm.data.is_unique_key,
            is_sensitive: columnForm.data.is_sensitive,
            validation_rules: enumValues ? { enum_values: enumValues } : null,
            owner_divisi_id:
                columnForm.data.owner_divisi_id === 'none' ? null : Number(columnForm.data.owner_divisi_id),
            relation_target: columnForm.data.relation_target === 'none' ? null : columnForm.data.relation_target,
            sort_order: Number(columnForm.data.sort_order) || 0,
        };

        if (editingColumn) {
            router.put(`/templates/columns/${editingColumn.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setColumnDialogOpen(false),
                onError: (errs) => columnForm.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post(`/templates/${activeTemplate.id}/columns`, payload, {
            preserveScroll: true,
            onSuccess: () => setColumnDialogOpen(false),
            onError: (errs) => columnForm.setError(errs as Record<string, string>),
        });
    };

    const deleteColumn = (col: DataDictionaryColumn) => {
        router.delete(`/templates/columns/${col.id}`, { preserveScroll: true });
    };

    return (
        <AppLayout title="Template Format Standar">
            <Head title="Template Format Standar" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Template Format Standar Master Data</CardTitle>
                        <CardDescription>
                            Kelola versioning format standar Master Data, definisi kolom wajib, aturan validasi, dan
                            aktivasi versi template per instansi.
                        </CardDescription>
                    </div>
                    <Button size="sm" className="shrink-0" onClick={openCreateTemplate}>
                        <Plus className="size-4" />
                        Buat Versi Template
                    </Button>
                </CardHeader>
                {availableFormats.length > 0 && (
                    <CardContent>
                        {availableFormats.length > 5 ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <SearchableSelect
                                    value={formatFilter}
                                    onValueChange={handleFormatFilterChange}
                                    pinnedOptions={[{ value: 'all', label: 'Semua Format' }]}
                                    options={availableFormats.map((code) => ({
                                        value: code,
                                        label: formatFormatLabel(code),
                                    }))}
                                    placeholder="Semua Format"
                                    searchPlaceholder="Cari format..."
                                    className="w-60"
                                />
                                {formatFilter !== 'all' && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleFormatFilterChange('all')}
                                    >
                                        Reset Filter
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/30 p-1">
                                <Button
                                    variant={formatFilter === 'all' ? 'default' : 'ghost'}
                                    size="sm"
                                    className="h-7 px-3 text-xs"
                                    onClick={() => handleFormatFilterChange('all')}
                                >
                                    Semua Format
                                </Button>
                                {availableFormats.map((code) => (
                                    <Button
                                        key={code}
                                        variant={formatFilter === code ? 'default' : 'ghost'}
                                        size="sm"
                                        className="h-7 px-3 text-xs"
                                        onClick={() => handleFormatFilterChange(code)}
                                    >
                                        {formatFormatLabel(code)}
                                    </Button>
                                ))}
                            </div>
                        )}
                    </CardContent>
                )}
            </Card>

            {filteredTemplates.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-muted-foreground">
                        Belum ada versi template format standar untuk filter ini.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {groupedFormats.map((formatCode) => {
                        const groupTemplates = filteredTemplates.filter((t) => t.entity_type === formatCode);
                        return (
                            <div key={formatCode} className="space-y-3">
                                <div className="flex items-center gap-2">
                                    <Layers className="size-4 text-primary" />
                                    <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                                        {formatFormatLabel(formatCode)}
                                    </h2>
                                    <Badge variant="secondary">{groupTemplates.length} versi</Badge>
                                </div>

                                <div className="space-y-4">
                                    {groupTemplates.map((tpl) => {
                                        const isExpanded = selectedTemplateId === tpl.id;
                                        return (
                                            <Card key={tpl.id}>
                                                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        onClick={() =>
                                                            setSelectedTemplateId(isExpanded ? null : tpl.id)
                                                        }
                                                        className="h-auto flex-1 items-start justify-start gap-2 p-0 text-left font-normal hover:bg-transparent"
                                                    >
                                                        {isExpanded ? (
                                                            <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground" />
                                                        ) : (
                                                            <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" />
                                                        )}
                                                        <div>
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <CardTitle className="text-base">{tpl.name}</CardTitle>
                                                                <Badge variant="outline" className="font-mono text-xs">
                                                                    {tpl.entity_type}
                                                                </Badge>
                                                                <Badge variant="secondary">v{tpl.version}</Badge>
                                                                <Badge
                                                                    variant={tpl.is_active ? 'success' : 'secondary'}
                                                                >
                                                                    {tpl.is_active ? 'Aktif' : 'Arsip'}
                                                                </Badge>
                                                                {tpl.instansi ? (
                                                                    <Badge variant="outline">{tpl.instansi.code}</Badge>
                                                                ) : (
                                                                    <Badge variant="outline">Global</Badge>
                                                                )}
                                                                <Badge variant="outline">
                                                                    {tpl.columns?.length ?? 0} kolom
                                                                </Badge>
                                                            </div>
                                                            <CardDescription className="mt-1">
                                                                {tpl.description?.trim()
                                                                    ? tpl.description
                                                                    : 'Tidak ada keterangan tambahan.'}
                                                            </CardDescription>
                                                        </div>
                                                    </Button>

                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {!tpl.is_active && (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onClick={() => activateTemplate(tpl)}
                                                            >
                                                                <Power className="size-4" />
                                                                Aktifkan
                                                            </Button>
                                                        )}
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => {
                                                                setSelectedTemplateId(tpl.id);
                                                                openAddColumn(tpl);
                                                            }}
                                                        >
                                                            <Plus className="size-4" />
                                                            Tambah Kolom
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => openEditTemplate(tpl)}
                                                            aria-label={`Edit template ${tpl.name}`}
                                                        >
                                                            <Pencil className="size-4" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            onClick={() => setDeletingTemplate(tpl)}
                                                            aria-label={`Hapus template ${tpl.name}`}
                                                        >
                                                            <Trash2 className="size-4 text-destructive" />
                                                        </Button>
                                                    </div>
                                                </CardHeader>

                                                {isExpanded && (
                                                    <CardContent>
                                                        <Table>
                                                            <TableHeader>
                                                                <TableRow>
                                                                    <TableHead>Key Kolom</TableHead>
                                                                    <TableHead>Label Tampil</TableHead>
                                                                    <TableHead>Tipe</TableHead>
                                                                    <TableHead>Aturan</TableHead>
                                                                    <TableHead>Relasi</TableHead>
                                                                    <TableHead className="text-right">Aksi</TableHead>
                                                                </TableRow>
                                                            </TableHeader>
                                                            <TableBody>
                                                                {(tpl.columns ?? []).length === 0 ? (
                                                                    <TableRow>
                                                                        <TableCell
                                                                            colSpan={6}
                                                                            className="py-6 text-center text-muted-foreground"
                                                                        >
                                                                            Belum ada kolom pada versi template ini.
                                                                        </TableCell>
                                                                    </TableRow>
                                                                ) : (
                                                                    (tpl.columns ?? []).map((col) => (
                                                                        <TableRow key={col.id}>
                                                                            <TableCell className="font-mono text-xs">
                                                                                {col.column_key}
                                                                            </TableCell>
                                                                            <TableCell className="font-medium">
                                                                                {col.display_label}
                                                                            </TableCell>
                                                                            <TableCell>
                                                                                <Badge variant="outline">
                                                                                    {col.data_type}
                                                                                </Badge>
                                                                            </TableCell>
                                                                            <TableCell>
                                                                                <div className="flex flex-wrap gap-1">
                                                                                    {col.is_required && (
                                                                                        <Badge variant="secondary">
                                                                                            Wajib
                                                                                        </Badge>
                                                                                    )}
                                                                                    {col.is_unique_key && (
                                                                                        <Badge variant="default">
                                                                                            Unik
                                                                                        </Badge>
                                                                                    )}
                                                                                    {col.is_sensitive && (
                                                                                        <Badge variant="warning">
                                                                                            Sensitif
                                                                                        </Badge>
                                                                                    )}
                                                                                </div>
                                                                            </TableCell>
                                                                            <TableCell className="text-xs text-muted-foreground">
                                                                                {col.relation_target
                                                                                    ? formatFormatLabel(
                                                                                          col.relation_target,
                                                                                      )
                                                                                    : '—'}
                                                                            </TableCell>
                                                                            <TableCell className="text-right">
                                                                                <div className="flex justify-end gap-1">
                                                                                    <Button
                                                                                        variant="ghost"
                                                                                        size="icon"
                                                                                        onClick={() =>
                                                                                            openEditColumn(tpl, col)
                                                                                        }
                                                                                        aria-label={`Edit kolom ${col.column_key}`}
                                                                                    >
                                                                                        <Pencil className="size-4" />
                                                                                    </Button>
                                                                                    <Button
                                                                                        variant="ghost"
                                                                                        size="icon"
                                                                                        onClick={() =>
                                                                                            deleteColumn(col)
                                                                                        }
                                                                                        aria-label={`Hapus kolom ${col.column_key}`}
                                                                                    >
                                                                                        <Trash2 className="size-4 text-destructive" />
                                                                                    </Button>
                                                                                </div>
                                                                            </TableCell>
                                                                        </TableRow>
                                                                    ))
                                                                )}
                                                            </TableBody>
                                                        </Table>
                                                    </CardContent>
                                                )}
                                            </Card>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {editingTemplate ? 'Edit Template Format Standar' : 'Buat Versi Template Baru'}
                        </DialogTitle>
                        <DialogDescription>
                            {editingTemplate
                                ? 'Perbarui informasi template format standar Master Data.'
                                : 'Tambahkan versi template format standar Master Data baru.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitTemplate} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="tpl-format">Kode Format Standar</Label>
                            <Input
                                id="tpl-format"
                                value={templateForm.data.entity_type}
                                onChange={(e) => templateForm.setData('entity_type', e.target.value)}
                                placeholder="Contoh: tenant, aset, kontrak"
                                list="format-code-options"
                                required
                            />
                            <datalist id="format-code-options">
                                {availableFormats.map((code) => (
                                    <option key={code} value={code}>
                                        {formatFormatLabel(code)}
                                    </option>
                                ))}
                            </datalist>
                            {templateForm.errors.entity_type && (
                                <p className="text-xs text-destructive">{templateForm.errors.entity_type}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tpl-name">Nama Template</Label>
                            <Input
                                id="tpl-name"
                                value={templateForm.data.name}
                                onChange={(e) => templateForm.setData('name', e.target.value)}
                                placeholder="Contoh: Format Standar Tenant SIER v2"
                                required
                            />
                            {templateForm.errors.name && (
                                <p className="text-xs text-destructive">{templateForm.errors.name}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tpl-desc">Keterangan / Deskripsi (Opsional)</Label>
                            <Input
                                id="tpl-desc"
                                value={templateForm.data.description}
                                onChange={(e) => templateForm.setData('description', e.target.value)}
                                placeholder="Ringkasan perubahan atau cakupan format template"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Instansi (Opsional)</Label>
                            <SearchableSelect
                                value={templateForm.data.instansi_id}
                                onValueChange={(v) => templateForm.setData('instansi_id', v)}
                                pinnedOptions={[{ value: 'none', label: 'Berlaku Global (Semua Instansi)' }]}
                                options={instansiOptions}
                                placeholder="Pilih instansi..."
                                searchPlaceholder="Cari instansi..."
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setTemplateDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">{editingTemplate ? 'Simpan Perubahan' : 'Simpan'}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deletingTemplate)} onOpenChange={(open) => !open && setDeletingTemplate(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Versi Template</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus template{' '}
                            <span className="font-semibold">{deletingTemplate?.name}</span> (v
                            {deletingTemplate?.version})? Semua definisi kolom pada versi ini akan ikut terhapus.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setDeletingTemplate(null)}>
                            Batal
                        </Button>
                        <Button type="button" variant="destructive" onClick={confirmDeleteTemplate}>
                            Hapus Template
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={columnDialogOpen} onOpenChange={setColumnDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editingColumn ? 'Edit Kolom Template' : 'Tambah Kolom Template'}</DialogTitle>
                        <DialogDescription>Template: {activeTemplate?.name}</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitColumn} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="col-key">Key Kolom</Label>
                                <Input
                                    id="col-key"
                                    value={columnForm.data.column_key}
                                    onChange={(e) => columnForm.setData('column_key', e.target.value)}
                                    placeholder="kode_tenant"
                                    required
                                />
                                {columnForm.errors.column_key && (
                                    <p className="text-xs text-destructive">{columnForm.errors.column_key}</p>
                                )}
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="col-label">Label Tampil</Label>
                                <Input
                                    id="col-label"
                                    value={columnForm.data.display_label}
                                    onChange={(e) => columnForm.setData('display_label', e.target.value)}
                                    placeholder="Kode Tenant"
                                    required
                                />
                            </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Tipe Data</Label>
                                <SearchableSelect
                                    value={columnForm.data.data_type}
                                    onValueChange={(v) => columnForm.setData('data_type', v as ColumnDataType)}
                                    options={DATA_TYPE_OPTIONS}
                                    placeholder="Pilih tipe data..."
                                    searchPlaceholder="Cari tipe data..."
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>Relasi Format Induk</Label>
                                <SearchableSelect
                                    value={columnForm.data.relation_target}
                                    onValueChange={(v) => columnForm.setData('relation_target', v)}
                                    pinnedOptions={[{ value: 'none', label: 'Tidak ada relasi' }]}
                                    options={relationOptions}
                                    placeholder="Pilih format induk..."
                                    searchPlaceholder="Cari format..."
                                />
                            </div>
                        </div>

                        {columnForm.data.data_type === 'enum' && (
                            <div className="space-y-2">
                                <Label htmlFor="col-enum">Nilai Enum (pisahkan koma)</Label>
                                <Input
                                    id="col-enum"
                                    value={columnForm.data.enum_values}
                                    onChange={(e) => columnForm.setData('enum_values', e.target.value)}
                                    placeholder="aktif, nonaktif, sewa"
                                />
                            </div>
                        )}

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Divisi Pemilik (Opsional)</Label>
                                <SearchableSelect
                                    value={columnForm.data.owner_divisi_id}
                                    onValueChange={(v) => columnForm.setData('owner_divisi_id', v)}
                                    pinnedOptions={[{ value: 'none', label: 'Umum' }]}
                                    options={divisiOptions}
                                    placeholder="Pilih divisi..."
                                    searchPlaceholder="Cari divisi..."
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="col-order">Urutan</Label>
                                <Input
                                    id="col-order"
                                    type="number"
                                    value={columnForm.data.sort_order}
                                    onChange={(e) => columnForm.setData('sort_order', e.target.value)}
                                />
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-5 pt-1">
                            <div className="flex items-center gap-2">
                                <Checkbox
                                    id="col-required"
                                    checked={columnForm.data.is_required}
                                    onCheckedChange={(checked) => columnForm.setData('is_required', checked === true)}
                                />
                                <Label htmlFor="col-required" className="cursor-pointer font-normal">
                                    Wajib diisi
                                </Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <Checkbox
                                    id="col-unique"
                                    checked={columnForm.data.is_unique_key}
                                    onCheckedChange={(checked) => columnForm.setData('is_unique_key', checked === true)}
                                />
                                <Label htmlFor="col-unique" className="cursor-pointer font-normal">
                                    Kunci unik
                                </Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <Checkbox
                                    id="col-sensitive"
                                    checked={columnForm.data.is_sensitive}
                                    onCheckedChange={(checked) => columnForm.setData('is_sensitive', checked === true)}
                                />
                                <Label htmlFor="col-sensitive" className="cursor-pointer font-normal">
                                    Data sensitif
                                </Label>
                            </div>
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setColumnDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Simpan</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
