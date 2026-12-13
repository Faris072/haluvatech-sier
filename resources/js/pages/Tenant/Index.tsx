import { Head, router, useForm } from '@inertiajs/react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Pagination } from '@/components/Pagination';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import type { Paginator, Tenant } from '@/types';

interface TenantIndexProps {
    tenants: Paginator<Tenant>;
    filters?: {
        search?: string;
    };
}

export default function Index({ tenants, filters }: TenantIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Tenant | null>(null);
    const [deleting, setDeleting] = useState<Tenant | null>(null);

    const form = useForm({
        code: '',
        name: '',
        is_active: true,
    });

    const applySearch = (nextSearch: string) => {
        router.get(
            '/tenants',
            { search: nextSearch || undefined },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applySearch(search);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            code: '',
            name: '',
            is_active: true,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Tenant) => {
        setEditing(item);
        form.setData({
            code: item.code ?? '',
            name: item.name,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        form.transform((data) => ({
            code: data.code.trim() || null,
            name: data.name.trim(),
            is_active: data.is_active,
        }));

        if (editing) {
            form.put(`/tenants/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        } else {
            form.post('/tenants', {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        }
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/tenants/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Manajemen Tenant">
            <Head title="Manajemen Tenant" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Daftar Tenant</CardTitle>
                        <CardDescription>
                            Kelola data master perusahaan penyewa (tenant) resmi di kawasan SIER sebagai acuan validasi laporan divisi.
                        </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari kode atau nama..."
                                    className="w-52 pl-8"
                                />
                            </div>
                            <Button type="submit" variant="outline" size="sm">
                                Cari
                            </Button>
                        </form>
                        <Button size="sm" onClick={openCreate}>
                            <Plus className="size-4" />
                            Tambah Tenant
                        </Button>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kode</TableHead>
                                <TableHead>Nama Tenant</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="w-28 text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {tenants.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                                        Belum ada data tenant.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                tenants.data.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell className="font-mono text-xs">{item.code || '—'}</TableCell>
                                        <TableCell className="font-medium">{item.name}</TableCell>
                                        <TableCell>
                                            <Badge variant={item.is_active ? 'success' : 'secondary'}>
                                                {item.is_active ? 'Aktif' : 'Nonaktif'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="inline-flex items-center gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={() => openEdit(item)}
                                                    aria-label={`Ubah ${item.name}`}
                                                >
                                                    <Pencil className="size-4" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="text-destructive hover:text-destructive"
                                                    onClick={() => setDeleting(item)}
                                                    aria-label={`Hapus ${item.name}`}
                                                >
                                                    <Trash2 className="size-4" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={tenants} />
                </CardContent>
            </Card>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Tenant' : 'Tambah Tenant'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui data perusahaan penyewa (tenant).'
                                : 'Daftarkan tenant baru sebagai referensi master organisasi SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="tenant-code">Kode Tenant (Opsional)</Label>
                            <Input
                                id="tenant-code"
                                value={form.data.code}
                                onChange={(e) => form.setData('code', e.target.value)}
                                placeholder="Contoh: TEN-001"
                            />
                            {form.errors.code && <p className="text-xs text-destructive">{form.errors.code}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="tenant-name">Nama Tenant</Label>
                            <Input
                                id="tenant-name"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                placeholder="Contoh: PT Maju Bersama"
                                required
                            />
                            {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="tenant-active"
                                checked={form.data.is_active}
                                onCheckedChange={(checked) => form.setData('is_active', Boolean(checked))}
                            />
                            <Label htmlFor="tenant-active" className="cursor-pointer font-normal">
                                Tenant aktif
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
                <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Hapus Tenant</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus tenant <strong>{deleting?.name}</strong>?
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
