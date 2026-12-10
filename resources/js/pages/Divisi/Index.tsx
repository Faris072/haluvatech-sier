import { Head, router, useForm } from '@inertiajs/react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import type { Divisi, Instansi, Paginator } from '@/types';

interface DivisiIndexProps {
    divisis: Paginator<Divisi>;
    instansis: Instansi[];
    filters?: {
        search?: string;
        instansi_id?: string;
    };
}

export default function Index({ divisis, instansis, filters }: DivisiIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id ?? 'all');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Divisi | null>(null);
    const [deleting, setDeleting] = useState<Divisi | null>(null);

    const form = useForm({
        instansi_id: instansis[0] ? String(instansis[0].id) : '',
        code: '',
        name: '',
        is_active: true,
    });

    const applyFilters = (nextSearch: string, nextInstansi: string) => {
        router.get(
            '/divisis',
            {
                search: nextSearch || undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilters(search, instansiFilter);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            instansi_id: instansis[0] ? String(instansis[0].id) : '',
            code: '',
            name: '',
            is_active: true,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Divisi) => {
        setEditing(item);
        form.setData({
            instansi_id: String(item.instansi_id),
            code: item.code,
            name: item.name,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        const payload = {
            ...form.data,
            instansi_id: Number(form.data.instansi_id),
        };
        if (editing) {
            router.put(`/divisis/${editing.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
                onError: (errs) => form.setError(errs as Record<string, string>),
            });
            return;
        }
        router.post('/divisis', payload, {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
            onError: (errs) => form.setError(errs as Record<string, string>),
        });
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/divisis/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Manajemen Divisi">
            <Head title="Manajemen Divisi" />

            <Card>
                <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <CardTitle>Daftar Divisi</CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={instansiFilter}
                            onValueChange={(value) => {
                                setInstansiFilter(value);
                                applyFilters(search, value);
                            }}
                        >
                            <SelectTrigger className="w-48">
                                <SelectValue placeholder="Semua Kawasan / Instansi" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Kawasan / Instansi</SelectItem>
                                {instansis.map((ins) => (
                                    <SelectItem key={ins.id} value={String(ins.id)}>
                                        {ins.code} — {ins.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari kode atau nama..."
                                    className="w-48 pl-8"
                                />
                            </div>
                            <Button type="submit" variant="outline" size="sm">
                                Cari
                            </Button>
                        </form>

                        <Button onClick={openCreate} size="sm">
                            <Plus className="size-4" />
                            Tambah Divisi
                        </Button>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kawasan / Instansi</TableHead>
                                <TableHead>Kode</TableHead>
                                <TableHead>Nama Divisi</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {divisis.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                                        Tidak ada data divisi.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                divisis.data.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell>
                                            <Badge variant="outline">
                                                {item.instansi?.code ?? `#${item.instansi_id}`}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="font-mono font-medium">{item.code}</TableCell>
                                        <TableCell>{item.name}</TableCell>
                                        <TableCell>
                                            <Badge variant={item.is_active ? 'success' : 'secondary'}>
                                                {item.is_active ? 'Aktif' : 'Nonaktif'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => openEdit(item)}
                                                    aria-label={`Edit ${item.name}`}
                                                >
                                                    <Pencil className="size-4" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => setDeleting(item)}
                                                    aria-label={`Hapus ${item.name}`}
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

                    <Pagination paginator={divisis} />
                </CardContent>
            </Card>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Divisi' : 'Tambah Divisi'}</DialogTitle>
                        <DialogDescription>
                            Pilih kawasan / instansi induk dan masukkan kode serta nama divisi.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-2">
                            <Label>Kawasan / Instansi</Label>
                            <Select
                                value={form.data.instansi_id}
                                onValueChange={(value) => form.setData('instansi_id', value)}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue placeholder="Pilih kawasan / instansi" />
                                </SelectTrigger>
                                <SelectContent>
                                    {instansis.map((ins) => (
                                        <SelectItem key={ins.id} value={String(ins.id)}>
                                            {ins.code} — {ins.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {form.errors.instansi_id && (
                                <p className="text-xs text-destructive">{form.errors.instansi_id}</p>
                            )}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="divisi-code">Kode</Label>
                            <Input
                                id="divisi-code"
                                value={form.data.code}
                                onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                                placeholder="TI"
                                required
                                aria-invalid={Boolean(form.errors.code)}
                            />
                            {form.errors.code && <p className="text-xs text-destructive">{form.errors.code}</p>}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="divisi-name">Nama Divisi</Label>
                            <Input
                                id="divisi-name"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                placeholder="Teknologi Informasi"
                                required
                                aria-invalid={Boolean(form.errors.name)}
                            />
                            {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                        </div>

                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="divisi-active"
                                checked={form.data.is_active}
                                onCheckedChange={(checked) => form.setData('is_active', checked === true)}
                            />
                            <Label htmlFor="divisi-active" className="cursor-pointer font-normal">
                                Divisi aktif
                            </Label>
                        </div>

                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                                Batal
                            </Button>
                            <Button type="submit" disabled={form.processing}>
                                {form.processing ? 'Menyimpan...' : 'Simpan'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Divisi</DialogTitle>
                        <DialogDescription>
                            Apakah Anda yakin ingin menghapus divisi{' '}
                            <span className="font-semibold text-foreground">{deleting?.name}</span>?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeleting(null)}>
                            Batal
                        </Button>
                        <Button variant="destructive" onClick={confirmDelete}>
                            Hapus
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
