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

    const hasSearch = Boolean(filters?.search);

    const form = useForm({
        code: '',
        name: '',
        is_active: true,
    });

    const applySearch = (nextSearch: string) => {
        router.get('/kavlings', { search: nextSearch || undefined }, { preserveState: true, replace: true });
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

    const openEdit = (item: Kavling) => {
        setEditing(item);
        form.setData({ code: item.code, name: item.name ?? '', is_active: item.is_active });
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
        <AppLayout title="Kavling">
            <Head title="Kavling" />

            <HaluvaPageHeader
                title="Data Referensi Kavling"
                description="Kelola daftar kavling dan lokasi di kawasan SIER sebagai acuan validasi laporan divisi."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                        <Plus className="size-3.5" />
                        Tambah Kavling
                    </HaluvaButton>
                }
            />

            <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari kode atau nama kavling..."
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

            {kavlings.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasSearch ? 'Pencarian tidak ditemukan' : 'Belum ada data kavling'}
                        description={
                            hasSearch
                                ? `Tidak ada kavling yang cocok dengan kata kunci "${filters?.search}".`
                                : 'Daftarkan kavling pertama untuk acuan validasi laporan divisi.'
                        }
                        action={
                            !hasSearch ? (
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Kavling
                                </HaluvaButton>
                            ) : undefined
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Kavling"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(kavlings.data.length)} dari {formatNumber(kavlings.total)}{' '}
                                kavling
                            </HaluvaText>
                            <Pagination paginator={kavlings} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Kode Kavling</th>
                            <th scope="col">Nama / Lokasi</th>
                            <th scope="col">Status</th>
                            <th scope="col" className="w-28 text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {kavlings.data.map((item) => (
                            <tr key={item.id}>
                                <td className="font-mono text-xs">{item.code}</td>
                                <td className="font-medium">{item.name || '—'}</td>
                                <td>
                                    <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                    </HaluvaBadge>
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                        <IconTooltip label="Edit kavling">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEdit(item)}
                                                aria-label={`Ubah ${item.code}`}
                                            >
                                                <Pencil className="size-3.5" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                        <IconTooltip label="Hapus kavling">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setDeleting(item)}
                                                aria-label={`Hapus ${item.code}`}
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
                        <DialogTitle>{editing ? 'Edit Kavling' : 'Tambah Kavling'}</DialogTitle>
                        <DialogDescription>
                            {editing
                                ? 'Perbarui informasi kavling dan lokasi.'
                                : 'Daftarkan kavling baru pada kawasan SIER.'}
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <HaluvaInput
                            id="kavling-code"
                            label="Kode Kavling"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value)}
                            placeholder="Contoh: K-08"
                            error={form.errors.code}
                            required
                        />
                        <HaluvaInput
                            id="kavling-name"
                            label="Nama / Lokasi Kavling (Opsional)"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Contoh: Kavling Industri K-08"
                            error={form.errors.name}
                        />
                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Kavling aktif"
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
                        <DialogTitle>Hapus Kavling</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus kavling <strong>{deleting?.code}</strong>?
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
