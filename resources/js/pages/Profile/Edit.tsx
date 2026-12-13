import {
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    Card as HaluvaCard,
    Input as HaluvaInput,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Head, useForm, usePage } from '@inertiajs/react';
import { Eye, Shield } from 'lucide-react';
import { type FormEvent } from 'react';

import { HaluvaPageHeader } from '@/components/HaluvaPageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import AppLayout from '@/layouts/AppLayout';
import { ROLE_LABELS, type SharedProps } from '@/types';

export default function Edit() {
    const { props } = usePage<SharedProps>();
    const user = props.auth?.user;
    const isAdminOrTI = user?.role === 'admin' || user?.role === 'ti';

    const profileForm = useForm({
        name: user?.name ?? '',
        email: user?.email ?? '',
    });

    const passwordForm = useForm({
        current_password: '',
        password: '',
        password_confirmation: '',
    });

    const submitProfile = (e: FormEvent) => {
        e.preventDefault();
        profileForm.put('/profile', { preserveScroll: true });
    };

    const submitPassword = (e: FormEvent) => {
        e.preventDefault();
        passwordForm.put('/profile/password', {
            preserveScroll: true,
            onSuccess: () => passwordForm.reset(),
        });
    };

    if (isAdminOrTI) {
        return (
            <AppLayout title="Profil & Kata Sandi">
                <Head title="Profil & Kata Sandi" />

                <HaluvaPageHeader
                    title="Profil & Pengaturan Akun"
                    description="Kelola identitas akun, peran, izin data sensitif, dan kata sandi Anda."
                />

                {/* Single Identity Card with vertical dividers */}
                <HaluvaCard
                    className="overflow-hidden [&_.haluva-card__body]:p-0"
                    header={
                        <HaluvaText as="h3" variant="label" className="flex items-center gap-2 font-semibold">
                            <Shield className="size-4 text-[var(--haluva-action)]" />
                            Identitas Akun &amp; Akses Data Sensitif
                        </HaluvaText>
                    }
                >
                    <div className="grid divide-y divide-[var(--haluva-border)] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
                        <div className="p-4">
                            <HaluvaText as="p" variant="caption" muted>
                                Peran Akun
                            </HaluvaText>
                            <div className="mt-1.5">
                                <HaluvaBadge variant="success">
                                    {user ? (ROLE_LABELS[user.role] ?? user.role) : '—'}
                                </HaluvaBadge>
                            </div>
                        </div>
                        <div className="border-[var(--haluva-border)] p-4 sm:border-l lg:border-l-0">
                            <HaluvaText as="p" variant="caption" muted>
                                Kawasan / Instansi
                            </HaluvaText>
                            <HaluvaText as="p" variant="body" className="mt-1 font-medium">
                                {user?.instansi
                                    ? `${user.instansi.code} — ${user.instansi.name}`
                                    : 'Semua / Lintas Instansi'}
                            </HaluvaText>
                        </div>
                        <div className="border-[var(--haluva-border)] p-4 sm:border-t lg:border-t-0">
                            <HaluvaText as="p" variant="caption" muted>
                                Divisi
                            </HaluvaText>
                            <HaluvaText as="p" variant="body" className="mt-1 font-medium">
                                {user?.divisi ? `${user.divisi.code} — ${user.divisi.name}` : 'Semua / Lintas Divisi'}
                            </HaluvaText>
                        </div>
                        <div className="border-[var(--haluva-border)] p-4 sm:border-t sm:border-l lg:border-t-0 lg:border-l-0">
                            <HaluvaText as="p" variant="caption" muted className="flex items-center gap-1.5">
                                <Eye className="size-3.5" />
                                Akses Data Sensitif
                            </HaluvaText>
                            <div className="mt-1.5">
                                <HaluvaBadge variant={user?.can_view_sensitive ? 'success' : 'neutral'}>
                                    {user?.can_view_sensitive ? 'Diizinkan' : 'Terbatas'}
                                </HaluvaBadge>
                            </div>
                            <HaluvaText as="p" variant="caption" muted className="mt-1">
                                {user?.can_view_sensitive
                                    ? 'Nilai kolom sensitif tampil tanpa sensor.'
                                    : 'Kolom sensitif ditampilkan tersensor.'}
                            </HaluvaText>
                        </div>
                    </div>
                </HaluvaCard>

                <div className="grid gap-4 lg:grid-cols-2">
                    <HaluvaCard
                        header={
                            <div>
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Informasi Profil
                                </HaluvaText>
                                <HaluvaText as="p" variant="caption" muted>
                                    Perbarui nama tampilan dan alamat email akun Anda.
                                </HaluvaText>
                            </div>
                        }
                    >
                        <form onSubmit={submitProfile} className="space-y-4">
                            <HaluvaInput
                                id="name"
                                label="Nama Lengkap"
                                value={profileForm.data.name}
                                onChange={(e) => profileForm.setData('name', e.target.value)}
                                error={profileForm.errors.name}
                                required
                            />
                            <HaluvaInput
                                id="email"
                                label="Email"
                                type="email"
                                value={profileForm.data.email}
                                onChange={(e) => profileForm.setData('email', e.target.value)}
                                error={profileForm.errors.email}
                                required
                            />
                            <HaluvaButton type="submit" variant="primary" size="md" disabled={profileForm.processing}>
                                {profileForm.processing ? 'Menyimpan...' : 'Simpan Profil'}
                            </HaluvaButton>
                        </form>
                    </HaluvaCard>

                    <HaluvaCard
                        header={
                            <div>
                                <HaluvaText as="h3" variant="label" className="font-semibold">
                                    Ubah Kata Sandi
                                </HaluvaText>
                                <HaluvaText as="p" variant="caption" muted>
                                    Gunakan minimal 8 karakter untuk menjaga keamanan akun.
                                </HaluvaText>
                            </div>
                        }
                    >
                        <form onSubmit={submitPassword} className="space-y-4">
                            <div className="space-y-1.5">
                                <Label htmlFor="current_password">Kata Sandi Saat Ini</Label>
                                <PasswordInput
                                    id="current_password"
                                    value={passwordForm.data.current_password}
                                    onChange={(e) => passwordForm.setData('current_password', e.target.value)}
                                    required
                                    aria-invalid={Boolean(passwordForm.errors.current_password)}
                                />
                                {passwordForm.errors.current_password && (
                                    <p className="text-xs text-destructive">{passwordForm.errors.current_password}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="password">Kata Sandi Baru</Label>
                                <PasswordInput
                                    id="password"
                                    value={passwordForm.data.password}
                                    onChange={(e) => passwordForm.setData('password', e.target.value)}
                                    required
                                    aria-invalid={Boolean(passwordForm.errors.password)}
                                />
                                {passwordForm.errors.password && (
                                    <p className="text-xs text-destructive">{passwordForm.errors.password}</p>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="password_confirmation">Konfirmasi Kata Sandi Baru</Label>
                                <PasswordInput
                                    id="password_confirmation"
                                    value={passwordForm.data.password_confirmation}
                                    onChange={(e) => passwordForm.setData('password_confirmation', e.target.value)}
                                    required
                                />
                            </div>
                            <HaluvaButton type="submit" variant="primary" size="md" disabled={passwordForm.processing}>
                                {passwordForm.processing ? 'Memperbarui...' : 'Ubah Kata Sandi'}
                            </HaluvaButton>
                        </form>
                    </HaluvaCard>
                </div>
            </AppLayout>
        );
    }

    // Preserved untouched view for PIC Divisi, PIC Master, and Viewer
    return (
        <AppLayout title="Profil & Kata Sandi">
            <Head title="Profil & Kata Sandi" />

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                        <Shield className="size-4 text-primary" />
                        Identitas Akun &amp; Akses Data Sensitif
                    </CardTitle>
                    <CardDescription>
                        Ringkasan peran, unit organisasi, dan hak lihat kolom sensitif pada akun Anda.
                    </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border p-3">
                        <p className="text-xs text-muted-foreground">Peran Akun</p>
                        <div className="mt-1.5">
                            <Badge>{user ? (ROLE_LABELS[user.role] ?? user.role) : '—'}</Badge>
                        </div>
                    </div>
                    <div className="rounded-lg border p-3">
                        <p className="text-xs text-muted-foreground">Kawasan / Instansi</p>
                        <p className="mt-1 font-medium">
                            {user?.instansi
                                ? `${user.instansi.code} — ${user.instansi.name}`
                                : 'Semua / Lintas Instansi'}
                        </p>
                    </div>
                    <div className="rounded-lg border p-3">
                        <p className="text-xs text-muted-foreground">Divisi</p>
                        <p className="mt-1 font-medium">
                            {user?.divisi ? `${user.divisi.code} — ${user.divisi.name}` : 'Semua / Lintas Divisi'}
                        </p>
                    </div>
                    <div className="rounded-lg border p-3">
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Eye className="size-3.5" />
                            Akses Data Sensitif
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                            <Badge variant={user?.can_view_sensitive ? 'success' : 'secondary'}>
                                {user?.can_view_sensitive ? 'Diizinkan' : 'Terbatas'}
                            </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {user?.can_view_sensitive
                                ? 'Dapat melihat nilai kolom sensitif tanpa sensor.'
                                : 'Kolom sensitif ditampilkan tersensor.'}
                        </p>
                    </div>
                </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>Informasi Profil</CardTitle>
                        <CardDescription>Perbarui nama tampilan dan alamat email akun Anda.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={submitProfile} className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="name">Nama Lengkap</Label>
                                <Input
                                    id="name"
                                    value={profileForm.data.name}
                                    onChange={(e) => profileForm.setData('name', e.target.value)}
                                    required
                                    aria-invalid={Boolean(profileForm.errors.name)}
                                />
                                {profileForm.errors.name && (
                                    <p className="text-xs text-destructive">{profileForm.errors.name}</p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="email">Email</Label>
                                <Input
                                    id="email"
                                    type="email"
                                    value={profileForm.data.email}
                                    onChange={(e) => profileForm.setData('email', e.target.value)}
                                    required
                                    aria-invalid={Boolean(profileForm.errors.email)}
                                />
                                {profileForm.errors.email && (
                                    <p className="text-xs text-destructive">{profileForm.errors.email}</p>
                                )}
                            </div>

                            <Button type="submit" disabled={profileForm.processing}>
                                {profileForm.processing ? 'Menyimpan...' : 'Simpan Profil'}
                            </Button>
                        </form>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Ubah Kata Sandi</CardTitle>
                        <CardDescription>Gunakan minimal 8 karakter untuk menjaga keamanan akun.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={submitPassword} className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="current_password">Kata Sandi Saat Ini</Label>
                                <PasswordInput
                                    id="current_password"
                                    value={passwordForm.data.current_password}
                                    onChange={(e) => passwordForm.setData('current_password', e.target.value)}
                                    required
                                    aria-invalid={Boolean(passwordForm.errors.current_password)}
                                />
                                {passwordForm.errors.current_password && (
                                    <p className="text-xs text-destructive">{passwordForm.errors.current_password}</p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="password">Kata Sandi Baru</Label>
                                <PasswordInput
                                    id="password"
                                    value={passwordForm.data.password}
                                    onChange={(e) => passwordForm.setData('password', e.target.value)}
                                    required
                                    aria-invalid={Boolean(passwordForm.errors.password)}
                                />
                                {passwordForm.errors.password && (
                                    <p className="text-xs text-destructive">{passwordForm.errors.password}</p>
                                )}
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="password_confirmation">Konfirmasi Kata Sandi Baru</Label>
                                <PasswordInput
                                    id="password_confirmation"
                                    value={passwordForm.data.password_confirmation}
                                    onChange={(e) => passwordForm.setData('password_confirmation', e.target.value)}
                                    required
                                />
                            </div>

                            <Button type="submit" disabled={passwordForm.processing}>
                                {passwordForm.processing ? 'Memperbarui...' : 'Ubah Kata Sandi'}
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
