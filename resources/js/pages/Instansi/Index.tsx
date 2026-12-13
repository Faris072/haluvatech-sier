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
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import AppLayout from '@/layouts/AppLayout';
import { formatNumber } from '@/lib/format';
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

    const hasSearch = Boolean(filters?.search);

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
        <AppLayout title="Kawasan & Instansi">
            <Head title="Kawasan & Instansi" />

            <HaluvaPageHeader
                title="Daftar Kawasan & Instansi"
                description="Kelola daftar kawasan industri, instansi, atau unit pengelola yang terdaftar."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                        <Plus className="size-3.5" />
                        Tambah Kawasan / Instansi
                    </HaluvaButton>
                }
            />

            <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari kode atau nama..."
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
                            router.get('/instansis', {}, { preserveState: true, replace: true });
                        }}
                    >
                        Reset
                    </HaluvaButton>
                )}
            </form>

            {instansis.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasSearch ? 'Pencarian tidak ditemukan' : 'Belum ada kawasan atau instansi'}
                        description={
                            hasSearch
                                ? `Tidak ada kawasan atau instansi yang cocok dengan kata kunci "${filters?.search}".`
                                : 'Tambahkan kawasan atau instansi pertama untuk mengelola unit organisasi.'
                        }
                        action={
                            !hasSearch ? (
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Kawasan / Instansi
                                </HaluvaButton>
                            ) : undefined
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Kawasan dan Instansi"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(instansis.data.length)} dari {formatNumber(instansis.total)}{' '}
                                kawasan / instansi
                            </HaluvaText>
                            <Pagination paginator={instansis} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Kode</th>
                            <th scope="col">Nama Kawasan / Instansi</th>
                            <th scope="col">Kategori</th>
                            <th scope="col" className="haluva-data-grid__number">
                                Jumlah Divisi
                            </th>
                            <th scope="col">Status</th>
                            <th scope="col" className="text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {instansis.data.map((item) => (
                            <tr key={item.id}>
                                <td className="font-mono font-medium">{item.code}</td>
                                <td>{item.name}</td>
                                <td>
                                    <HaluvaBadge variant="neutral">{item.category || 'Kawasan Industri'}</HaluvaBadge>
                                </td>
                                <td className="haluva-data-grid__number">{formatNumber(item.divisis_count ?? 0)}</td>
                                <td>
                                    <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                    </HaluvaBadge>
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <div className="flex justify-end gap-1">
                                        <IconTooltip label="Edit kawasan / instansi">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEdit(item)}
                                                aria-label={`Edit ${item.name}`}
                                            >
                                                <Pencil className="size-3.5" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                        <IconTooltip label="Hapus kawasan / instansi">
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? 'Edit Kawasan / Instansi' : 'Tambah Kawasan / Instansi'}</DialogTitle>
                        <DialogDescription>
                            Lengkapi kode unik, nama, dan kategori kawasan atau instansi.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="instansi-code"
                            label="Kode"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                            placeholder="SIER"
                            error={form.errors.code}
                            required
                        />
                        <HaluvaInput
                            id="instansi-name"
                            label="Nama Kawasan / Instansi"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="PT Surabaya Industrial Estate Rungkut"
                            error={form.errors.name}
                            required
                        />
                        <div className="space-y-1.5">
                            <Label>Kategori</Label>
                            <SearchableSelect
                                value={form.data.category}
                                onValueChange={(v) => form.setData('category', v)}
                                options={CATEGORY_OPTIONS.map((opt) => ({ value: opt, label: opt }))}
                                placeholder="Pilih kategori"
                            />
                            {form.errors.category && <p className="text-xs text-destructive">{form.errors.category}</p>}
                        </div>
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Kawasan / instansi aktif"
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
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Hapus Kawasan / Instansi</DialogTitle>
                        <DialogDescription>
                            Apakah Anda yakin ingin menghapus kawasan / instansi{' '}
                            <span className="font-semibold text-foreground">{deleting?.name}</span>?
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
