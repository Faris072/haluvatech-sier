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

    const hasActiveFilters = Boolean(filters?.search || (filters?.instansi_id && filters.instansi_id !== 'all'));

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
        <AppLayout title="Divisi">
            <Head title="Divisi" />

            <HaluvaPageHeader
                title="Data Referensi Divisi"
                description="Kelola daftar divisi resmi di bawah kawasan atau instansi sebagai acuan pengajuan dan hak akses."
                actions={
                    <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                        <Plus className="size-3.5" />
                        Tambah Divisi
                    </HaluvaButton>
                }
            />

            <div className="flex flex-wrap items-center gap-2">
                <SearchableSelect
                    value={instansiFilter}
                    onValueChange={(value) => {
                        setInstansiFilter(value);
                        applyFilters(search, value);
                    }}
                    pinnedOptions={[{ value: 'all', label: 'Semua Kawasan / Instansi' }]}
                    options={instansis.map((ins) => ({
                        value: String(ins.id),
                        label: `${ins.code} — ${ins.name}`,
                    }))}
                    searchEndpoint="/lookups/instansis"
                    placeholder="Semua Kawasan / Instansi"
                    className="w-56"
                />

                <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-[var(--haluva-muted-text)]" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Cari kode atau nama..."
                            className="haluva-control w-52 pl-8"
                        />
                    </div>
                    <HaluvaButton type="submit" variant="secondary" size="md">
                        Cari
                    </HaluvaButton>
                </form>

                {hasActiveFilters && (
                    <HaluvaButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setSearch('');
                            setInstansiFilter('all');
                            applyFilters('', 'all');
                        }}
                    >
                        Reset Filter
                    </HaluvaButton>
                )}
            </div>

            {divisis.data.length === 0 ? (
                <HaluvaCard>
                    <HaluvaEmptyState
                        title={hasActiveFilters ? 'Pencarian tidak ditemukan' : 'Belum ada data divisi'}
                        description={
                            hasActiveFilters
                                ? 'Tidak ada divisi yang cocok dengan pencarian atau filter yang dipilih.'
                                : 'Tambahkan divisi pertama untuk mulai mengelola unit kerja.'
                        }
                        action={
                            !hasActiveFilters ? (
                                <HaluvaButton variant="primary" size="md" onClick={openCreate}>
                                    <Plus className="size-3.5" />
                                    Tambah Divisi
                                </HaluvaButton>
                            ) : undefined
                        }
                    />
                </HaluvaCard>
            ) : (
                <HaluvaDataGrid
                    label="Daftar Divisi"
                    footer={
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <HaluvaText as="span" variant="caption" muted>
                                Menampilkan {formatNumber(divisis.data.length)} dari {formatNumber(divisis.total)}{' '}
                                divisi
                            </HaluvaText>
                            <Pagination paginator={divisis} />
                        </div>
                    }
                >
                    <thead>
                        <tr>
                            <th scope="col">Kawasan / Instansi</th>
                            <th scope="col">Kode</th>
                            <th scope="col">Nama Divisi</th>
                            <th scope="col">Status</th>
                            <th scope="col" className="text-right">
                                Aksi
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {divisis.data.map((item) => (
                            <tr key={item.id}>
                                <td>
                                    <HaluvaBadge variant="neutral">
                                        {item.instansi?.code ?? `#${item.instansi_id}`}
                                    </HaluvaBadge>
                                </td>
                                <td className="font-mono font-medium">{item.code}</td>
                                <td>{item.name}</td>
                                <td>
                                    <HaluvaBadge variant={item.is_active ? 'success' : 'neutral'}>
                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                    </HaluvaBadge>
                                </td>
                                <td className="text-right whitespace-nowrap">
                                    <div className="flex justify-end gap-1">
                                        <IconTooltip label="Edit divisi">
                                            <HaluvaButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => openEdit(item)}
                                                aria-label={`Edit ${item.name}`}
                                            >
                                                <Pencil className="size-3.5" />
                                            </HaluvaButton>
                                        </IconTooltip>
                                        <IconTooltip label="Hapus divisi">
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
                        <DialogTitle>{editing ? 'Edit Divisi' : 'Tambah Divisi'}</DialogTitle>
                        <DialogDescription>
                            Pilih kawasan atau instansi induk dan masukkan kode serta nama divisi.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={submitForm} className="space-y-4">
                        <div className="space-y-1.5">
                            <Label>Kawasan / Instansi</Label>
                            <SearchableSelect
                                value={form.data.instansi_id}
                                onValueChange={(value) => form.setData('instansi_id', value)}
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

                        <HaluvaInput
                            id="divisi-code"
                            label="Kode Divisi"
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                            placeholder="TI"
                            error={form.errors.code}
                            required
                        />

                        <HaluvaInput
                            id="divisi-name"
                            label="Nama Divisi"
                            value={form.data.name}
                            onChange={(e) => form.setData('name', e.target.value)}
                            placeholder="Teknologi Informasi"
                            error={form.errors.name}
                            required
                        />

                        <HaluvaCheckbox
                            checked={form.data.is_active}
                            onChange={(e) => form.setData('is_active', e.target.checked)}
                            label="Divisi aktif"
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
                        <DialogTitle>Hapus Divisi</DialogTitle>
                        <DialogDescription>
                            Yakin ingin menghapus divisi <span className="font-semibold">{deleting?.name}</span> (
                            <span className="font-mono">{deleting?.code}</span>)?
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
