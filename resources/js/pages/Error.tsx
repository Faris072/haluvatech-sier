import { Button as HaluvaButton, Text as HaluvaText } from '@haluvatech/design-system/react';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeft, Home, ShieldAlert } from 'lucide-react';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

function getErrorCopy(status: number, fallback: string): { title: string; description: string } {
    switch (status) {
        case 403:
            return {
                title: 'Anda tidak memiliki akses ke halaman ini.',
                description: 'Hubungi administrator apabila Anda memerlukan akses tambahan.',
            };
        case 404:
            return {
                title: 'Halaman tidak ditemukan.',
                description: 'Tautan yang Anda buka mungkin sudah berubah atau tidak tersedia.',
            };
        case 405:
            return {
                title: 'Tindakan tidak diizinkan pada alamat ini.',
                description: 'Kembali ke halaman sebelumnya lalu muat ulang aplikasi.',
            };
        case 500:
            return {
                title: 'Terjadi gangguan pada sistem.',
                description: 'Silakan coba beberapa saat lagi atau hubungi tim TI apabila masalah berlanjut.',
            };
        default:
            return {
                title: fallback || 'Terjadi kesalahan saat memuat halaman.',
                description: 'Silakan kembali ke halaman sebelumnya atau menuju Dashboard.',
            };
    }
}

export default function Error({ error }: Props) {
    const copy = getErrorCopy(error.status, error.message);

    return (
        <div
            data-haluva-theme="sier"
            className="flex min-h-screen items-center justify-center bg-[var(--haluva-shell-surface)] px-6 py-12"
        >
            <Head title={`${error.status} — Sertemu`} />
            <main className="w-full max-w-md rounded-xl border border-[var(--haluva-border)] bg-[var(--haluva-surface)] p-6 text-center shadow-xs">
                <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-full bg-[var(--haluva-danger-surface)] text-[var(--haluva-danger-text)]">
                    <ShieldAlert className="size-5" />
                </div>
                <HaluvaText as="p" variant="caption" muted className="font-mono font-semibold">
                    Kode {error.status}
                </HaluvaText>
                <HaluvaText as="h1" variant="title" className="mt-1 font-semibold">
                    {copy.title}
                </HaluvaText>
                <HaluvaText as="p" variant="body" muted className="mt-2">
                    {copy.description}
                </HaluvaText>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                    <HaluvaButton variant="secondary" size="md" onClick={() => window.history.back()}>
                        <ArrowLeft className="size-3.5" />
                        Kembali
                    </HaluvaButton>
                    <Link href="/dashboard" className="no-underline">
                        <HaluvaButton variant="primary" size="md">
                            <Home className="size-3.5" />
                            Kembali ke Dashboard
                        </HaluvaButton>
                    </Link>
                </div>
            </main>
        </div>
    );
}
