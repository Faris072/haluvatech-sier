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
import type { Instansi, Paginator } from '@/types';

const CATEGORY_OPTIONS = ['Kawasan Industri', 'Instansi', 'Unit Pengelola', 'Organisasi', 'Lainnya'] as const;

interface InstansiIndexProps {
    instansis: Paginator<Instansi>;
    filters?: {
        search?: string;
    };
}

export default function Index({ instansis, filters }: InstansiIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Instansi | null>(null);
    const [deleting, setDeleting] = useState<Instansi | null>(null);

    const form = useForm({
        code: '',
        name: '',
        category: 'Kawasan Industri',
        is_active: true,
    });

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        router.get('/instansis', { search: search || undefined }, { preserveState: true, replace: true });
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({ code: '', name: '', category: 'Kawasan Industri', is_active: true });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Instansi) => {
        setEditing(item);
        form.setData({
            code: item.code,
            name: item.name,
            category: item.category || 'Kawasan Industri',
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        if (editing) {
            form.put(`/instansis/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
            return;
        }
        form.post('/instansis', {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
        });
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/instansis/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Manajemen Kawasan / Instansi">
            <Head title="Manajemen Kawasan / Instansi" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <CardTitle>Daftar Kawasan / Instansi</CardTitle>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari kode atau nama..."
                                    className="w-56 pl-8"
                                />
                            </div>
                            <Button type="submit" variant="outline" size="sm">
                                Cari
                            </Button>
                        </form>
                        <Button onClick={openCreate} size="sm">
                            <Plus className="size-4" />
                            Tambah Kawasan / Instansi
                        </Button>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kode</TableHead>
                                <TableHead>Nama Kawasan / Instansi</TableHead>
                                <TableHead>Tipe / Kategori</TableHead>
                                <TableHead>Jumlah Divisi</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {instansis.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        Tidak ada data kawasan / instansi.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                instansis.data.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell className="font-mono font-medium">{item.code}</TableCell>
                                        <TableCell>{item.name}</TableCell>
                                        <TableCell>
                                            <Badge variant="outline">{item.category || 'Kawasan Industri'}</Badge>
                                        </TableCell>
                                        <TableCell>{item.divisis_count ?? 0}</TableCell>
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

                    <Pagination paginator={instansis} />
                </CardContent>
            </Card>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Kawasan / Instansi' : 'Tambah Kawasan / Instansi'}</DialogTitle>
                        <DialogDescription>Lengkapi kode unik, nama, dan tipe kawasan / instansi.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="instansi-code">Kode</Label>
                            <Input
                                id="instansi-code"
                                value={form.data.code}
                                onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                                placeholder="SIER"
                                required
                                aria-invalid={Boolean(form.errors.code)}
                            />
                            {form.errors.code && <p className="text-xs text-destructive">{form.errors.code}</p>}
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="instansi-name">Nama Kawasan / Instansi</Label>
                            <Input
                                id="instansi-name"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                placeholder="PT Surabaya Industrial Estate Rungkut"
                                required
                                aria-invalid={Boolean(form.errors.name)}
                            />
                            {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                        </div>

                        <div className="space-y-2">
                            <Label>Tipe / Kategori</Label>
                            <Select value={form.data.category} onValueChange={(v) => form.setData('category', v)}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {CATEGORY_OPTIONS.map((opt) => (
                                        <SelectItem key={opt} value={opt}>
                                            {opt}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {form.errors.category && <p className="text-xs text-destructive">{form.errors.category}</p>}
                        </div>

                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="instansi-active"
                                checked={form.data.is_active}
                                onCheckedChange={(checked) => form.setData('is_active', checked === true)}
                            />
                            <Label htmlFor="instansi-active" className="cursor-pointer font-normal">
                                Kawasan / Instansi aktif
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
                        <DialogTitle>Hapus Kawasan / Instansi</DialogTitle>
                        <DialogDescription>
                            Apakah Anda yakin ingin menghapus kawasan / instansi{' '}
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
