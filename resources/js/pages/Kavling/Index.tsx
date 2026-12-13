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
import type { Kavling, Paginator } from '@/types';

interface KavlingIndexProps {
    kavlings: Paginator<Kavling>;
    filters?: {
        search?: string;
    };
}

export default function Index({ kavlings, filters }: KavlingIndexProps) {
    const [search, setSearch] = useState(filters?.search ?? '');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<Kavling | null>(null);
    const [deleting, setDeleting] = useState<Kavling | null>(null);

    const form = useForm({
        code: '',
        name: '',
        is_active: true,
    });

    const applySearch = (nextSearch: string) => {
        router.get(
            '/kavlings',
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

    const openEdit = (item: Kavling) => {
        setEditing(item);
        form.setData({
            code: item.code,
            name: item.name ?? '',
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        form.transform((data) => ({
            code: data.code.trim(),
            name: data.name.trim() || null,
            is_active: data.is_active,
        }));

        if (editing) {
            form.put(`/kavlings/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        } else {
            form.post('/kavlings', {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
            });
        }
    };

    const confirmDelete = () => {
        if (!deleting) return;
        router.delete(`/kavlings/${deleting.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeleting(null),
        });
    };

    return (
        <AppLayout title="Manajemen Kavling">
            <Head title="Manajemen Kavling" />

            <Card>
                <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <CardTitle>Daftar Kavling</CardTitle>
                        <CardDescription>
                            Kelola data master kavling dan lokasi di kawasan SIER sebagai referensi validasi laporan divisi.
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
                            Tambah Kavling
                        </Button>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Kode Kavling</TableHead>
                                <TableHead>Nama / Lokasi</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="w-28 text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {kavlings.data.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                                        Belum ada data kavling.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                kavlings.data.map((item) => (
                                    <TableRow key={item.id}>
                                        <TableCell className="font-mono text-xs">{item.code}</TableCell>
                                        <TableCell className="font-medium">{item.name || '—'}</TableCell>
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
                                                    aria-label={`Ubah ${item.code}`}
                                                >
                                                    <Pencil className="size-4" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="text-destructive hover:text-destructive"
                                                    onClick={() => setDeleting(item)}
                                                    aria-label={`Hapus ${item.code}`}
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

                    <Pagination paginator={kavlings} />
                </CardContent>
            </Card>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Kavling' : 'Tambah Kavling'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui informasi kavling dan lokasi.'
                                : 'Daftarkan kavling baru pada kawasan SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="kavling-code">Kode Kavling</Label>
                            <Input
                                id="kavling-code"
                                value={form.data.code}
                                onChange={(e) => form.setData('code', e.target.value)}
                                placeholder="Contoh: K-08"
                                required
                            />
                            {form.errors.code && <p className="text-xs text-destructive">{form.errors.code}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="kavling-name">Nama / Lokasi Kavling (Opsional)</Label>
                            <Input
                                id="kavling-name"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                placeholder="Contoh: Kavling Industri K-08"
                            />
                            {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                        </div>
                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="kavling-active"
                                checked={form.data.is_active}
                                onCheckedChange={(checked) => form.setData('is_active', Boolean(checked))}
                            />
                            <Label htmlFor="kavling-active" className="cursor-pointer font-normal">
                                Kavling aktif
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
                        <DialogTitle>Hapus Kavling</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus kavling <strong>{deleting?.code}</strong>?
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
