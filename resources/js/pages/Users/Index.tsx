import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Pencil, Plus, Search, UserX } from 'lucide-react';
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
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import AppLayout from '@/layouts/AppLayout';
import {
    type Divisi,
    type Instansi,
    type Paginator,
    ROLE_LABELS,
    type Role,
    type SharedProps,
    type User,
} from '@/types';

const ROLE_DESCRIPTIONS: Record<Role, string> = {
    pic_divisi: 'Mengunggah laporan divisi, melengkapi wizard pemetaan kolom, serta mengirim bukti klarifikasi.',
    pic_master: 'Memeriksa pengajuan divisi, menangani konflik rekonsiliasi, dan menerbitkan data ke data bersama.',
    admin: 'Mengelola organisasi, templat dokumen, kamus data, pengguna, serta memantau laporan tanpa aksi mutasi pengajuan.',
    ti: 'Akses penuh seluruh fitur sistem termasuk konfigurasi templat, manajemen pengguna TI, pengajuan, dan rekonsiliasi.',
};

interface UsersIndexProps {
    users: Paginator<User>;
    instansis: Instansi[];
    divisis: Divisi[];
    filters?: {
        search?: string;
        role?: string;
        instansi_id?: string;
    };
}

const ALL_ROLES: Role[] = ['pic_divisi', 'pic_master', 'admin', 'ti'];

export default function Index({ users, instansis, divisis, filters }: UsersIndexProps) {
    const { props } = usePage<SharedProps>();
    const currentUser = props.auth?.user;
    const isTI = currentUser?.role === 'ti';

    const [search, setSearch] = useState(filters?.search ?? '');
    const [roleFilter, setRoleFilter] = useState(filters?.role ?? 'all');
    const [instansiFilter, setInstansiFilter] = useState(filters?.instansi_id ?? 'all');
    const [viewTab, setViewTab] = useState<'all' | 'admin'>('all');
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState<User | null>(null);
    const [deactivating, setDeactivating] = useState<User | null>(null);

    const form = useForm({
        name: '',
        email: '',
        password: '',
        role: 'pic_divisi' as Role,
        instansi_id: 'none',
        divisi_id: 'none',
        can_view_sensitive: false,
        is_active: true,
    });

    const filteredDivisis =
        form.data.instansi_id === 'none' ? [] : divisis.filter((d) => String(d.instansi_id) === form.data.instansi_id);

    const applyFilters = (nextSearch: string, nextRole: string, nextInstansi: string) => {
        router.get(
            '/users',
            {
                search: nextSearch || undefined,
                role: nextRole !== 'all' ? nextRole : undefined,
                instansi_id: nextInstansi !== 'all' ? nextInstansi : undefined,
            },
            { preserveState: true, replace: true },
        );
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applyFilters(search, roleFilter, instansiFilter);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({
            name: '',
            email: '',
            password: '',
            role: 'pic_divisi',
            instansi_id: 'none',
            divisi_id: 'none',
            can_view_sensitive: false,
            is_active: true,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: User) => {
        setEditing(item);
        form.setData({
            name: item.name,
            email: item.email,
            password: '',
            role: item.role,
            instansi_id: item.instansi_id ? String(item.instansi_id) : 'none',
            divisi_id: item.divisi_id ? String(item.divisi_id) : 'none',
            can_view_sensitive: item.can_view_sensitive,
            is_active: item.is_active,
        });
        form.clearErrors();
        setDialogOpen(true);
    };

    const handleInstansiChange = (value: string) => {
        form.setData((prev) => ({
            ...prev,
            instansi_id: value,
            divisi_id: 'none',
        }));
    };

    const submitForm = (e: FormEvent) => {
        e.preventDefault();
        const payload = {
            name: form.data.name,
            email: form.data.email,
            password: form.data.password || undefined,
            role: form.data.role,
            instansi_id: form.data.instansi_id === 'none' ? null : Number(form.data.instansi_id),
            divisi_id: form.data.divisi_id === 'none' ? null : Number(form.data.divisi_id),
            can_view_sensitive: form.data.can_view_sensitive,
            is_active: form.data.is_active,
        };

        if (editing) {
            router.put(`/users/${editing.id}`, payload, {
                preserveScroll: true,
                onSuccess: () => setDialogOpen(false),
                onError: (errs) => form.setError(errs as Record<string, string>),
            });
            return;
        }

        router.post('/users', payload, {
            preserveScroll: true,
            onSuccess: () => setDialogOpen(false),
            onError: (errs) => form.setError(errs as Record<string, string>),
        });
    };

    const confirmDeactivate = () => {
        if (!deactivating) return;
        router.delete(`/users/${deactivating.id}`, {
            preserveScroll: true,
            onSuccess: () => setDeactivating(null),
        });
    };

    const availableRoles = isTI ? ALL_ROLES : ALL_ROLES.filter((r) => r !== 'ti');
    const displayedUsers =
        viewTab === 'admin' ? users.data.filter((u) => u.role === 'admin' || u.role === 'ti') : users.data;

    return (
        <AppLayout title="Manajemen Pengguna">
            <Head title="Manajemen Pengguna" />

            <Card>
                <CardHeader className="space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle>Daftar Pengguna</CardTitle>
                            <CardDescription>
                                Kelola akun pengguna, peran dan hak akses, izin data sensitif, serta unit organisasi.
                            </CardDescription>
                        </div>
                        <Button onClick={openCreate} size="sm" className="self-start sm:self-auto">
                            <Plus className="size-4" />
                            Tambah Pengguna
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center rounded-md border p-0.5">
                            <Button
                                type="button"
                                size="sm"
                                variant={viewTab === 'all' ? 'default' : 'ghost'}
                                className="h-7 px-2.5 text-xs"
                                onClick={() => setViewTab('all')}
                            >
                                Semua Pengguna
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={viewTab === 'admin' ? 'default' : 'ghost'}
                                className="h-7 px-2.5 text-xs"
                                onClick={() => {
                                    setViewTab('admin');
                                    if (roleFilter !== 'all' && roleFilter !== 'admin' && roleFilter !== 'ti') {
                                        setRoleFilter('all');
                                        applyFilters(search, 'all', instansiFilter);
                                    }
                                }}
                            >
                                Manajemen Admin
                            </Button>
                        </div>
                        <SearchableSelect
                            value={roleFilter}
                            onValueChange={(value) => {
                                setRoleFilter(value);
                                applyFilters(search, value, instansiFilter);
                            }}
                            pinnedOptions={[{ value: 'all', label: 'Semua Peran' }]}
                            options={ALL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                            placeholder="Semua Peran"
                            className="w-40"
                        />

                        <SearchableSelect
                            value={instansiFilter}
                            onValueChange={(value) => {
                                setInstansiFilter(value);
                                applyFilters(search, roleFilter, value);
                            }}
                            pinnedOptions={[{ value: 'all', label: 'Semua Kawasan / Instansi' }]}
                            options={instansis.map((ins) => ({
                                value: String(ins.id),
                                label: `${ins.code} — ${ins.name}`,
                            }))}
                            searchEndpoint="/lookups/instansis"
                            placeholder="Semua Kawasan / Instansi"
                            className="w-52"
                        />

                        <form onSubmit={handleSearch} className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                                <Input
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Cari nama atau email..."
                                    className="w-48 pl-8"
                                />
                            </div>
                            <Button type="submit" variant="outline" size="sm">
                                Cari
                            </Button>
                        </form>
                    </div>
                </CardHeader>

                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Nama & Email</TableHead>
                                <TableHead>Peran</TableHead>
                                <TableHead>Kawasan / Instansi / Divisi</TableHead>
                                <TableHead>Data Sensitif</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {displayedUsers.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        {search ||
                                        roleFilter !== 'all' ||
                                        instansiFilter !== 'all' ||
                                        viewTab === 'admin'
                                            ? 'Tidak ada pengguna yang cocok dengan pencarian atau filter yang dipilih.'
                                            : 'Belum ada data pengguna yang terdaftar.'}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                displayedUsers.map((item) => {
                                    const canModify = isTI || item.role !== 'ti';
                                    const isSelf = item.id === currentUser?.id;
                                    return (
                                        <TableRow key={item.id}>
                                            <TableCell>
                                                <div className="font-medium">{item.name}</div>
                                                <div className="text-xs text-muted-foreground">{item.email}</div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={item.role === 'ti' ? 'default' : 'secondary'}>
                                                    {ROLE_LABELS[item.role] ?? item.role}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                <div>{item.instansi?.code ?? '—'}</div>
                                                <div className="text-xs text-muted-foreground">
                                                    {item.divisi ? `${item.divisi.code} — ${item.divisi.name}` : '—'}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={item.can_view_sensitive ? 'warning' : 'outline'}>
                                                    {item.can_view_sensitive ? 'Sensitif' : 'Standar'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant={item.is_active ? 'success' : 'secondary'}>
                                                    {item.is_active ? 'Aktif' : 'Nonaktif'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    <IconTooltip
                                                        label={
                                                            canModify ? 'Edit pengguna' : 'Tidak dapat mengubah akun TI'
                                                        }
                                                    >
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            disabled={!canModify}
                                                            onClick={() => openEdit(item)}
                                                            aria-label={`Edit ${item.name}`}
                                                        >
                                                            <Pencil className="size-4" />
                                                        </Button>
                                                    </IconTooltip>
                                                    <IconTooltip
                                                        label={
                                                            isSelf
                                                                ? 'Tidak dapat menonaktifkan akun sendiri'
                                                                : !item.is_active
                                                                  ? 'Akun sudah nonaktif'
                                                                  : 'Nonaktifkan pengguna'
                                                        }
                                                    >
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            disabled={!canModify || isSelf || !item.is_active}
                                                            onClick={() => setDeactivating(item)}
                                                            aria-label={`Nonaktifkan ${item.name}`}
                                                        >
                                                            <UserX className="size-4 text-destructive" />
                                                        </Button>
                                                    </IconTooltip>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>

                    <Pagination paginator={users} />
                </CardContent>
            </Card>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Pengguna' : 'Tambah Pengguna'}</DialogTitle>
                        <DialogDescription>
                            Atur identitas, peran dan hak akses, serta unit organisasi pengguna.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="user-name">Nama Lengkap</Label>
                                <Input
                                    id="user-name"
                                    value={form.data.name}
                                    onChange={(e) => form.setData('name', e.target.value)}
                                    required
                                    aria-invalid={Boolean(form.errors.name)}
                                />
                                {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="user-email">Email</Label>
                                <Input
                                    id="user-email"
                                    type="email"
                                    value={form.data.email}
                                    onChange={(e) => form.setData('email', e.target.value)}
                                    required
                                    aria-invalid={Boolean(form.errors.email)}
                                />
                                {form.errors.email && <p className="text-xs text-destructive">{form.errors.email}</p>}
                            </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="user-password">
                                    {editing ? 'Kata Sandi Baru (Opsional)' : 'Kata Sandi'}
                                </Label>
                                <PasswordInput
                                    id="user-password"
                                    value={form.data.password}
                                    onChange={(e) => form.setData('password', e.target.value)}
                                    required={!editing}
                                    placeholder={editing ? 'Kosongkan jika tidak diubah' : 'Minimal 8 karakter'}
                                    aria-invalid={Boolean(form.errors.password)}
                                />
                                {form.errors.password && (
                                    <p className="text-xs text-destructive">{form.errors.password}</p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label>Peran dan Hak Akses</Label>
                                <SearchableSelect
                                    value={form.data.role}
                                    onValueChange={(value) => form.setData('role', value as Role)}
                                    options={availableRoles.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
                                    placeholder="Pilih peran"
                                />
                                {form.errors.role && <p className="text-xs text-destructive">{form.errors.role}</p>}
                            </div>
                        </div>

                        {form.data.role && ROLE_DESCRIPTIONS[form.data.role] && (
                            <div className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                                <span className="font-semibold text-foreground">
                                    Hak akses {ROLE_LABELS[form.data.role]}:
                                </span>{' '}
                                {ROLE_DESCRIPTIONS[form.data.role]}
                            </div>
                        )}

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label>Kawasan / Instansi</Label>
                                <SearchableSelect
                                    value={form.data.instansi_id}
                                    onValueChange={handleInstansiChange}
                                    pinnedOptions={[{ value: 'none', label: 'Tidak terikat kawasan / instansi' }]}
                                    options={instansis.map((ins) => ({
                                        value: String(ins.id),
                                        label: `${ins.code} — ${ins.name}`,
                                    }))}
                                    searchEndpoint="/lookups/instansis"
                                    placeholder="Pilih kawasan / instansi"
                                />
                                {form.errors.instansi_id && (
                                    <p className="text-xs text-destructive">{form.errors.instansi_id}</p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label>Divisi</Label>
                                <SearchableSelect
                                    value={form.data.divisi_id}
                                    onValueChange={(value) => form.setData('divisi_id', value)}
                                    disabled={form.data.instansi_id === 'none'}
                                    pinnedOptions={[{ value: 'none', label: 'Tidak terikat divisi' }]}
                                    options={filteredDivisis.map((div) => ({
                                        value: String(div.id),
                                        label: `${div.code} — ${div.name}`,
                                    }))}
                                    searchEndpoint="/lookups/divisis"
                                    searchParams={{
                                        instansi_id:
                                            form.data.instansi_id !== 'none' ? form.data.instansi_id : undefined,
                                    }}
                                    placeholder="Pilih divisi"
                                />
                                {form.errors.divisi_id && (
                                    <p className="text-xs text-destructive">{form.errors.divisi_id}</p>
                                )}
                            </div>
                        </div>

                        <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                            <div className="flex items-start gap-2.5">
                                <Checkbox
                                    id="user-sensitive"
                                    className="mt-0.5"
                                    checked={form.data.can_view_sensitive}
                                    onCheckedChange={(checked) => form.setData('can_view_sensitive', checked === true)}
                                />
                                <div className="space-y-0.5">
                                    <Label htmlFor="user-sensitive" className="cursor-pointer font-medium">
                                        Izinkan melihat data sensitif
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        Konsekuensi: pengguna dapat melihat nilai asli kolom sensitif (seperti nilai
                                        kontrak atau data rahasia) tanpa sensor pada halaman yang dapat diaksesnya.
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2.5 border-t pt-2.5">
                                <Checkbox
                                    id="user-active"
                                    checked={form.data.is_active}
                                    onCheckedChange={(checked) => form.setData('is_active', checked === true)}
                                />
                                <Label htmlFor="user-active" className="cursor-pointer font-normal">
                                    Akun aktif (dapat masuk ke sistem)
                                </Label>
                            </div>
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

            <Dialog open={Boolean(deactivating)} onOpenChange={(open) => !open && setDeactivating(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Nonaktifkan Pengguna</DialogTitle>
                        <DialogDescription>
                            Pengguna <span className="font-semibold text-foreground">{deactivating?.name}</span> tidak
                            akan dapat masuk ke sistem setelah dinonaktifkan.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDeactivating(null)}>
                            Batal
                        </Button>
                        <Button variant="destructive" onClick={confirmDeactivate}>
                            Nonaktifkan
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
