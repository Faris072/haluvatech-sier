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
import { Head, router, useForm } from '@inertiajs/react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Pagination } from '@/components/Pagination';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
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

    const hasSearch = Boolean(filters?.search);

    const form = useForm({
        code: '',
        name: '',
        is_active: true,
    });

    const applySearch = (nextSearch: string) => {
        router.get('/tenants', { search: nextSearch || undefined }, { preserveState: true, replace: true });
    };

    const handleSearch = (e: FormEvent) => {
        e.preventDefault();
        applySearch(search);
    };

    const openCreate = () => {
        setEditing(null);
        form.setData({ code: '', name: '', is_active: true });
        form.clearErrors();
        setDialogOpen(true);
    };

    const openEdit = (item: Tenant) => {
        setEditing(item);
        form.setData({ code: item.code ?? '', name: item.name, is_active: item.is_active });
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
        <AppLayout title="Tenant">
            <Head title="Tenant" />

            <HaluvaPageHeader
                title="Data Referensi Tenant"
                description="Kelola daftar perusahaan penyewa (tenant) resmi di kawasan SIER sebagai acuan validasi laporan divisi."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                        <Plus className="size-3.5" />
                        Tambah Tenant
                    </HaluvaButton>
                }
            />

            <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari kode atau nama tenant..."
                        className="haluva-control pl-8"
                    />
                </div>
                <HaluvaButton type="submit" variant="secondary" size="md">
                    Cari
                </HaluvaButton>
                {hasSearch && (
                    <HaluvaButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setSearch('');
                            applySearch('');
                        }}
                    >
                        Reset
                    </HaluvaButton>
                )}
            </form>

            {tenants.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasSearch ? 'Pencarian tidak ditemukan' : 'Belum ada data tenant'}
                        description={
                            hasSearch
                                ? `Tidak ada tenant yang cocok dengan kata kunci "${filters?.search}".`
                                : 'Daftarkan tenant resmi pertama untuk acuan validasi laporan divisi.'
                        }
                        action={
                            !hasSearch ? (
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Tenant
                                </HaluvaButton>
                            ) : undefined
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Tenant"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(tenants.data.length)} dari {formatNumber(tenants.total)}{' '}
                                tenant
                            </HaluvaText>
                            <Pagination paginator={tenants} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Kode</th>
                            <th scope="col">Nama Tenant</th>
                            <th scope="col">Status</th>
                            <th scope="col" className="w-28 text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {tenants.data.map((item) => (
                            <tr key={item.id}>
                                <td className="font-mono text-xs">{item.code || '—'}</td>
                                <td className="font-medium">{item.name}</td>
                                <td>
                                    <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                    </HaluvaBadge>
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                        <IconTooltip label="Edit tenant">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEdit(item)}
                                                aria-label={`Ubah ${item.name}`}
                                            >
                                                <Pencil className="size-3.5" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                        <IconTooltip label="Hapus tenant">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setDeleting(item)}
                                                aria-label={`Hapus ${item.name}`}
                                            >
                                                <Trash2 className="size-3.5 text-[var(--haluva-danger-text)]" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </HaluvaDataGrid>
            )}

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Tenant' : 'Tambah Tenant'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui data perusahaan penyewa (tenant).'
                                : 'Daftarkan tenant baru sebagai referensi data organisasi SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="tenant-code"
                            label="Kode Tenant (Opsional)"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value)}
                            placeholder="Contoh: TEN-001"
                            error={form.errors.code}
                        />
                        <HaluvaInput
                            id="tenant-name"
                            label="Nama Tenant"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Contoh: PT Maju Bersama"
                            error={form.errors.name}
                            required
                        />
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Tenant aktif"
                        />
                        <DialogFooter>
                            <HaluvaButton variant="secondary" onClick={() => setDialogOpen(false)}>
                                Batal
                            </HaluvaButton>
                            <HaluvaButton type="submit" variant="primary" disabled={form.processing}>
                                {form.processing ? 'Menyimpan...' : 'Simpan'}
                            </HaluvaButton>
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
                        <HaluvaButton variant="secondary" onClick={() => setDeleting(null)}>
                            Batal
                        </HaluvaButton>
                        <HaluvaButton variant="destructive" onClick={confirmDelete}>
                            Hapus
                        </HaluvaButton>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AppLayout>
    );
}
