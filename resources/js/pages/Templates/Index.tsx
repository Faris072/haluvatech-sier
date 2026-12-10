import { Head, router, useForm } from '@inertiajs/react';
import { Layers, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import {
    type ColumnDataType,
    type DataDictionaryColumn,
    type DataDictionaryTemplate,
    type Divisi,
    ENTITY_TYPE_LABELS,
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

const DEFAULT_ENTITY_TYPES = ['tenant', 'aset', 'lokasi', 'utilitas'];
const DATA_TYPES: ColumnDataType[] = ['string', 'number', 'date', 'boolean', 'enum'];

function formatEntityLabel(type: string): string {
    const known = (ENTITY_TYPE_LABELS as Record<string, string>)[type];
    if (known) return known;
    return type.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function Index({ templates, instansis, divisis, entityTypes, filters }: TemplatesIndexProps) {
    const availableEntities = entityTypes && entityTypes.length > 0 ? entityTypes : DEFAULT_ENTITY_TYPES;

    const [entityFilter, setEntityFilter] = useState<string>(filters?.entity_type ?? 'all');
    const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
    const [columnDialogOpen, setColumnDialogOpen] = useState(false);
    const [activeTemplate, setActiveTemplate] = useState<DataDictionaryTemplate | null>(null);
    const [editingColumn, setEditingColumn] = useState<DataDictionaryColumn | null>(null);

    const templateForm = useForm({
        entity_type: availableEntities[0] ?? 'tenant',
        custom_entity_type: '',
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

    const filteredTemplates =
        entityFilter === 'all' ? templates : templates.filter((t) => t.entity_type === entityFilter);

    const groupedEntities = (entityFilter === 'all' ? availableEntities : [entityFilter]).filter((et) =>
        filteredTemplates.some((t) => t.entity_type === et),
    );

    const handleEntityFilterChange = (value: string) => {
        setEntityFilter(value);
        router.get(
            '/templates',
            { entity_type: value !== 'all' ? value : undefined },
            { preserveState: true, replace: true },
        );
    };

    const submitTemplate = (e: FormEvent) => {
        e.preventDefault();
        const chosenEntity =
            templateForm.data.entity_type === '__custom__'
                ? templateForm.data.custom_entity_type.trim()
                : templateForm.data.entity_type;

        router.post(
            '/templates',
            {
                entity_type: chosenEntity,
                name: templateForm.data.name,
                description: templateForm.data.description || null,
                instansi_id: templateForm.data.instansi_id === 'none' ? null : Number(templateForm.data.instansi_id),
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    setTemplateDialogOpen(false);
                    templateForm.reset();
                },
                onError: (errs) => templateForm.setError(errs as Record<string, string>),
            },
        );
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
        <AppLayout title="Template & Versi Master Data">
            <Head title="Template & Versi Master Data" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Template &amp; Versi Master Data</CardTitle>
                        <CardDescription>
                            Versioning format standar Master Data untuk setiap kategori entitas dan instansi.
                        </CardDescription>
                    </div>
                    <Button
                        size="sm"
                        onClick={() => {
                            templateForm.clearErrors();
                            setTemplateDialogOpen(true);
                        }}
                    >
                        <Plus className="size-4" />
                        Buat Versi Template
                    </Button>
                </CardHeader>
                <CardContent>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant={entityFilter === 'all' ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => handleEntityFilterChange('all')}
                        >
                            Semua Entitas
                        </Button>
                        {availableEntities.map((type) => (
                            <Button
                                key={type}
                                variant={entityFilter === type ? 'default' : 'outline'}
                                size="sm"
                                onClick={() => handleEntityFilterChange(type)}
                            >
                                {formatEntityLabel(type)}
                            </Button>
                        ))}
                    </div>
                </CardContent>
            </Card>

            {filteredTemplates.length === 0 ? (
                <Card>
                    <CardContent className="py-10 text-center text-muted-foreground">
                        Belum ada versi template Master Data untuk entitas ini.
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {groupedEntities.map((entity) => {
                        const groupTemplates = filteredTemplates.filter((t) => t.entity_type === entity);
                        return (
                            <div key={entity} className="space-y-3">
                                <div className="flex items-center gap-2">
                                    <Layers className="size-4 text-primary" />
                                    <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                                        {formatEntityLabel(entity)}
                                    </h2>
                                    <Badge variant="secondary">{groupTemplates.length} versi</Badge>
                                </div>

                                <div className="space-y-4">
                                    {groupTemplates.map((tpl) => (
                                        <Card key={tpl.id}>
                                            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <CardTitle className="text-base">{tpl.name}</CardTitle>
                                                        <Badge variant="outline">
                                                            {formatEntityLabel(tpl.entity_type)}
                                                        </Badge>
                                                        <Badge variant="secondary">v{tpl.version}</Badge>
                                                        <Badge variant={tpl.is_active ? 'success' : 'secondary'}>
                                                            {tpl.is_active ? 'Aktif' : 'Arsip'}
                                                        </Badge>
                                                        {tpl.instansi && (
                                                            <Badge variant="outline">{tpl.instansi.code}</Badge>
                                                        )}
                                                    </div>
                                                    {tpl.description && (
                                                        <CardDescription className="mt-1">
                                                            {tpl.description}
                                                        </CardDescription>
                                                    )}
                                                </div>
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
                                                    <Button size="sm" onClick={() => openAddColumn(tpl)}>
                                                        <Plus className="size-4" />
                                                        Tambah Kolom
                                                    </Button>
                                                </div>
                                            </CardHeader>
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
                                                                        <Badge variant="outline">{col.data_type}</Badge>
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        <div className="flex flex-wrap gap-1">
                                                                            {col.is_required && (
                                                                                <Badge variant="secondary">Wajib</Badge>
                                                                            )}
                                                                            {col.is_unique_key && (
                                                                                <Badge variant="default">Unik</Badge>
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
                                                                            ? formatEntityLabel(col.relation_target)
                                                                            : '—'}
                                                                    </TableCell>
                                                                    <TableCell className="text-right">
                                                                        <div className="flex justify-end gap-1">
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                onClick={() => openEditColumn(tpl, col)}
                                                                                aria-label={`Edit kolom ${col.column_key}`}
                                                                            >
                                                                                <Pencil className="size-4" />
                                                                            </Button>
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                onClick={() => deleteColumn(col)}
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
                                        </Card>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Buat Versi Template Baru</DialogTitle>
                        <DialogDescription>
                            Tambahkan versi format standar Master Data untuk suatu kategori entitas.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitTemplate} className="space-y-4">
                        <div className="space-y-2">
                            <Label>Entitas</Label>
                            <Select
                                value={templateForm.data.entity_type}
                                onValueChange={(v) => templateForm.setData('entity_type', v)}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {availableEntities.map((type) => (
                                        <SelectItem key={type} value={type}>
                                            {formatEntityLabel(type)}
                                        </SelectItem>
                                    ))}
                                    <SelectItem value="__custom__">+ Entitas Baru...</SelectItem>
                                </SelectContent>
                            </Select>
                            {templateForm.data.entity_type === '__custom__' && (
                                <Input
                                    value={templateForm.data.custom_entity_type}
                                    onChange={(e) => templateForm.setData('custom_entity_type', e.target.value)}
                                    placeholder="contoh: kontrak"
                                    required
                                />
                            )}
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
                                placeholder="Contoh: Standar Tenant SIER v2"
                                required
                            />
                            {templateForm.errors.name && (
                                <p className="text-xs text-destructive">{templateForm.errors.name}</p>
                            )}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tpl-desc">Deskripsi (Opsional)</Label>
                            <Input
                                id="tpl-desc"
                                value={templateForm.data.description}
                                onChange={(e) => templateForm.setData('description', e.target.value)}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Kawasan / Instansi (Opsional)</Label>
                            <Select
                                value={templateForm.data.instansi_id}
                                onValueChange={(v) => templateForm.setData('instansi_id', v)}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">Berlaku Global (Semua Kawasan / Instansi)</SelectItem>
                                    {instansis.map((ins) => (
                                        <SelectItem key={ins.id} value={String(ins.id)}>
                                            {ins.code} — {ins.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setTemplateDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit">Simpan</Button>
                        </DialogFooter>
                    </form>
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
                                <Select
                                    value={columnForm.data.data_type}
                                    onValueChange={(v) => columnForm.setData('data_type', v as ColumnDataType)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {DATA_TYPES.map((dt) => (
                                            <SelectItem key={dt} value={dt}>
                                                {dt}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-2">
                                <Label>Relasi Entitas Induk</Label>
                                <Select
                                    value={columnForm.data.relation_target}
                                    onValueChange={(v) => columnForm.setData('relation_target', v)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="none">Tidak ada relasi</SelectItem>
                                        {availableEntities.map((et) => (
                                            <SelectItem key={et} value={et}>
                                                {formatEntityLabel(et)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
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
                                <Select
                                    value={columnForm.data.owner_divisi_id}
                                    onValueChange={(v) => columnForm.setData('owner_divisi_id', v)}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="none">Umum</SelectItem>
                                        {divisis.map((d) => (
                                            <SelectItem key={d.id} value={String(d.id)}>
                                                {d.code} — {d.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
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
