import { Head, Link, usePage } from '@inertiajs/react';
import { ArrowRight, FileSpreadsheet, GitCompareArrows, LayoutDashboard, LogIn, ShieldCheck } from 'lucide-react';

import { BrandMark } from '@/components/BrandMark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type { SharedProps } from '@/types';

const WORKFLOW_STEPS = [
    {
        step: '01',
        title: 'Unggah & Standardisasi',
        description: 'Setiap divisi mengunggah berkas data sesuai templat baku agar struktur kolom dan format seragam.',
        icon: FileSpreadsheet,
    },
    {
        step: '02',
        title: 'Rekonsiliasi Lintas Divisi',
        description:
            'PIC Master meninjau, membandingkan, dan menyelesaikan selisih data antar unit kerja secara terpusat.',
        icon: GitCompareArrows,
    },
    {
        step: '03',
        title: 'Terbitan Master & Audit Trail',
        description:
            'Data terverifikasi diterbitkan sebagai rujukan resmi dengan jejak audit lengkap untuk setiap perubahan.',
        icon: ShieldCheck,
    },
];

export default function Welcome() {
    const { props } = usePage<SharedProps>();
    const isAuthenticated = Boolean(props.auth?.user);

    return (
        <>
            <Head title="Sertemu by Haluvatech" />

            <div className="flex min-h-screen flex-col bg-background text-foreground">
                <header className="border-b bg-card">
                    <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
                        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
                            <BrandMark size="md" />
                            <span className="leading-tight">
                                <span className="block text-sm font-semibold">Sertemu</span>
                                <span className="block text-[11px] font-normal text-muted-foreground">
                                    by Haluvatech
                                </span>
                            </span>
                        </Link>

                        <Button asChild size="sm">
                            {isAuthenticated ? (
                                <Link href="/dashboard">
                                    <LayoutDashboard className="mr-1.5 size-4" />
                                    Dashboard
                                </Link>
                            ) : (
                                <Link href="/login">
                                    <LogIn className="mr-1.5 size-4" />
                                    Masuk
                                </Link>
                            )}
                        </Button>
                    </div>
                </header>

                <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-12 sm:px-6 lg:py-16">
                    <section className="max-w-3xl space-y-5">
                        <Badge variant="secondary">Sistem Informasi &amp; Rekonsiliasi Data Terpadu</Badge>

                        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                            Satu Rujukan Data Terverifikasi untuk Seluruh Divisi SIER
                        </h1>

                        <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                            Sertemu by Haluvatech memfasilitasi pengumpulan, standardisasi, dan rekonsiliasi data lintas
                            instansi serta divisi secara terkendali dan dapat diaudit.
                        </p>

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                            <Button asChild size="lg">
                                <Link href={isAuthenticated ? '/dashboard' : '/login'}>
                                    {isAuthenticated ? 'Buka Dashboard' : 'Masuk ke Platform'}
                                    <ArrowRight className="ml-2 size-4" />
                                </Link>
                            </Button>
                        </div>
                    </section>

                    <Separator className="my-10 lg:my-12" />

                    <section className="space-y-6">
                        <div className="space-y-1">
                            <h2 className="text-xl font-semibold tracking-tight">Alur Pengelolaan Data</h2>
                            <p className="text-sm text-muted-foreground">
                                Tiga tahapan utama dari pengunggahan divisi hingga penerbitan data master.
                            </p>
                        </div>

                        <div className="grid gap-4 md:grid-cols-3">
                            {WORKFLOW_STEPS.map(({ step, title, description, icon: Icon }) => (
                                <Card key={step}>
                                    <CardHeader className="space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="flex size-9 items-center justify-center rounded-md border bg-muted/50 text-primary">
                                                <Icon className="size-4" />
                                            </span>
                                            <Badge variant="outline">Tahap {step}</Badge>
                                        </div>
                                        <CardTitle className="text-base">{title}</CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <CardDescription className="text-sm leading-relaxed">
                                            {description}
                                        </CardDescription>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </section>
                </main>

                <footer className="border-t bg-card">
                    <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:px-6">
                        <span>PT Surabaya Industrial Estate Rungkut (SIER)</span>
                        <span>Sertemu by Haluvatech &middot; Akses Internal Terkendali</span>
                    </div>
                </footer>
            </div>
        </>
    );
}
