import { Head, useForm, usePage } from '@inertiajs/react';
import { Eye, Shield } from 'lucide-react';
import { type FormEvent } from 'react';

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
