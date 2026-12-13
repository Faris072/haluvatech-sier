import { Link, router, usePage } from '@inertiajs/react';
import {
    AlertCircle,
    BarChart3,
    BookOpen,
    Building2,
    CheckCircle2,
    ChevronDown,
    Database,
    FileClock,
    FileSpreadsheet,
    GitCompareArrows,
    History,
    Layers,
    LayoutDashboard,
    LogOut,
    MapPin,
    Menu,
    TableProperties,
    Upload,
    User as UserIcon,
    Users,
    X,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { BrandMark } from '@/components/BrandMark';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import HaluvaAdminShell from '@/layouts/HaluvaAdminShell';
import { cn } from '@/lib/utils';
import { ROLE_LABELS, type SharedProps } from '@/types';

interface AppLayoutProps {
    title?: string;
    workArea?: ReactNode;
    workAreaLabel?: string;
    workAreaResizable?: boolean;
    workAreaDefaultWidth?: number;
    workAreaMinWidth?: number;
    workAreaMaxWidth?: number;
    children: ReactNode;
}

interface NavItem {
    label: string;
    href: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
}

function useMemoError(errors?: Record<string, string | string[]>): string | null {
    if (!errors) return null;
    for (const val of Object.values(errors)) {
        if (typeof val === 'string' && val.trim()) return val;
        if (Array.isArray(val) && val[0]) return String(val[0]);
    }
    return null;
}

function getInitials(name: string): string {
    return name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
}

export default function AppLayout({
    title,
    workArea,
    workAreaLabel,
    workAreaResizable,
    workAreaDefaultWidth,
    workAreaMinWidth,
    workAreaMaxWidth,
    children,
}: AppLayoutProps) {
    const page = usePage<SharedProps>();
    const { url, props, flash } = page;
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const user = props.auth?.user;
    const can = props.auth?.can;
    const appName = props.name || 'Sertemu by Haluvatech';
    const toastMessage = typeof flash?.toast === 'string' ? flash.toast : null;
    const statusMessage = typeof props.status === 'string' ? props.status : null;
    const firstErrorMessage = useMemoError(props.errors);
    const [dismissedMsg, setDismissedMsg] = useState<string | null>(null);

    const activeSuccess = toastMessage ?? statusMessage;
    const floatingAlert = firstErrorMessage
        ? { type: 'error' as const, message: firstErrorMessage }
        : activeSuccess
          ? { type: 'success' as const, message: activeSuccess }
          : null;

    useEffect(() => {
        if (!floatingAlert) return;
        setDismissedMsg(null);
        const timer = window.setTimeout(() => {
            setDismissedMsg(floatingAlert.message);
        }, 5000);
        return () => window.clearTimeout(timer);
    }, [floatingAlert?.type, floatingAlert?.message]);

    if (user?.role === 'admin' || user?.role === 'ti') {
        return (
            <HaluvaAdminShell
                title={title ?? appName}
                workArea={workArea}
                workAreaLabel={workAreaLabel}
                workAreaResizable={workAreaResizable}
                workAreaDefaultWidth={workAreaDefaultWidth}
                workAreaMinWidth={workAreaMinWidth}
                workAreaMaxWidth={workAreaMaxWidth}
            >
                {children}
            </HaluvaAdminShell>
        );
    }

    const isPicDivisi = user?.role === 'pic_divisi';
    const isPicMaster = user?.role === 'pic_master';
    const useTopbarOnly = isPicDivisi || isPicMaster;

    const topbarItems: NavItem[] = isPicDivisi
        ? [
              {
                  label: 'Dashboard',
                  href: '/dashboard',
                  icon: LayoutDashboard,
                  visible: true,
              },
              {
                  label: 'Tambah Pengajuan',
                  href: '/submissions',
                  icon: Upload,
                  visible: true,
              },
              {
                  label: 'Status Pengajuan',
                  href: '/submissions/status',
                  icon: FileSpreadsheet,
                  visible: true,
              },
              {
                  label: 'Data Terbit',
                  href: '/master-data',
                  icon: Database,
                  visible: true,
              },
              {
                  label: 'Profil',
                  href: '/profile',
                  icon: UserIcon,
                  visible: true,
              },
          ]
        : isPicMaster
          ? [
                {
                    label: 'Dashboard',
                    href: '/dashboard',
                    icon: LayoutDashboard,
                    visible: true,
                },
                {
                    label: 'Rekonsiliasi Data',
                    href: '/reconciliation',
                    icon: GitCompareArrows,
                    visible: true,
                },
                {
                    label: 'Data Terbit',
                    href: '/master-data',
                    icon: Database,
                    visible: true,
                },
                {
                    label: 'Rekapitulasi',
                    href: '/recap',
                    icon: BarChart3,
                    visible: true,
                },
                {
                    label: 'Profil',
                    href: '/profile',
                    icon: UserIcon,
                    visible: true,
                },
            ]
          : [];

    const navGroups: { title: string; items: NavItem[] }[] = [
        {
            title: 'Utama',
            items: [
                {
                    label: 'Dashboard',
                    href: '/dashboard',
                    icon: LayoutDashboard,
                    visible: true,
                },
            ],
        },
        {
            title: 'Alur & Data Utama',
            items: [
                {
                    label: 'Alur Pengajuan',
                    href: '/submissions/status',
                    icon: GitCompareArrows,
                    visible: Boolean(can?.viewSubmissionFlow ?? (can?.submitData || can?.reconcileData)),
                },
                {
                    label: 'Data Terbit',
                    href: '/master-data',
                    icon: Database,
                    visible: Boolean(can?.viewMasterData),
                },
                {
                    label: 'Rekapitulasi',
                    href: '/recap',
                    icon: BarChart3,
                    visible: Boolean(can?.viewRecap),
                },
            ],
        },
        {
            title: 'Konfigurasi & Referensi',
            items: [
                {
                    label: 'Templat Dokumen',
                    href: '/templates',
                    icon: TableProperties,
                    visible: Boolean(can?.manageTemplates ?? can?.manageDictionary),
                },
                {
                    label: 'Kamus Data',
                    href: '/dictionary',
                    icon: BookOpen,
                    visible: Boolean(can?.manageDictionary),
                },
            ],
        },
        {
            title: 'Master Data',
            items: [
                {
                    label: 'Divisi',
                    href: '/divisis',
                    icon: Layers,
                    visible: Boolean(can?.manageOrgs ?? can?.manageDivisi),
                },
                {
                    label: 'Tenant',
                    href: '/tenants',
                    icon: Building2,
                    visible: Boolean(can?.manageOrgs ?? can?.manageDivisi),
                },
                {
                    label: 'Kavling',
                    href: '/kavlings',
                    icon: MapPin,
                    visible: Boolean(can?.manageOrgs ?? can?.manageDivisi),
                },
            ],
        },
        {
            title: 'Riwayat & Audit',
            items: [
                {
                    label: 'Riwayat Unggahan Divisi',
                    href: '/division-uploads',
                    icon: History,
                    visible: Boolean(can?.manageDictionary || can?.manageUsers || can?.viewAuditLogs),
                },
                {
                    label: 'Log Aktivitas',
                    href: '/audit-logs',
                    icon: FileClock,
                    visible: Boolean(can?.viewAuditLogs),
                },
            ],
        },
        {
            title: 'Akses',
            items: [
                {
                    label: 'Pengguna',
                    href: '/users',
                    icon: Users,
                    visible: Boolean(can?.manageUsers),
                },
            ],
        },
    ];

    const isActive = (href: string) => {
        if (useTopbarOnly) {
            if (href === '/submissions') {
                return (
                    url === '/submissions' ||
                    url.startsWith('/submissions?') ||
                    (url.startsWith('/submissions/') && !url.startsWith('/submissions/status'))
                );
            }
            if (href === '/submissions/status') {
                return (
                    url === '/submissions/status' ||
                    url.startsWith('/submissions/status?') ||
                    url.startsWith('/submissions/status/')
                );
            }
        } else if (href === '/submissions/status') {
            return url.startsWith('/submissions') || url.startsWith('/reconciliation');
        }
        return url === href || url.startsWith(`${href}/`) || url.startsWith(`${href}?`);
    };

    const handleLogout = () => {
        router.post('/logout');
    };

    const sidebarContent = (
        <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
            <div className="flex h-16 items-center gap-3 px-5">
                <BrandMark size="md" onDark />
                <div className="min-w-0">
                    <p className="truncate text-sm font-semibold tracking-tight">Sertemu</p>
                    <p className="truncate text-xs text-sidebar-foreground/65">by Haluvatech</p>
                </div>
            </div>
            <Separator className="bg-sidebar-border" />
            <nav className="flex-1 space-y-2 overflow-y-auto p-3">
                {navGroups.map((group) => {
                    const visibleItems = group.items.filter((item) => item.visible);
                    if (visibleItems.length === 0) return null;
                    return (
                        <div key={group.title} className="space-y-1">
                            <p className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                                {group.title}
                            </p>
                            {visibleItems.map((item) => {
                                const Icon = item.icon;
                                const active = isActive(item.href);
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        onClick={() => setSidebarOpen(false)}
                                        className={cn(
                                            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                                            active
                                                ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                                                : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                                        )}
                                    >
                                        <Icon className="size-4 shrink-0" />
                                        <span>{item.label}</span>
                                    </Link>
                                );
                            })}
                        </div>
                    );
                })}
            </nav>
            {user && (
                <div className="border-t border-sidebar-border p-4">
                    <div className="rounded-lg bg-sidebar-accent/50 p-3 text-xs">
                        <p className="font-medium text-sidebar-foreground">{user.instansi?.name ?? 'SIER'}</p>
                        <p className="mt-0.5 text-sidebar-foreground/70">
                            {user.divisi ? `${user.divisi.code} — ${user.divisi.name}` : 'Lintas Divisi'}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );

    return (
        <div className="min-h-screen overflow-x-hidden bg-background">
            {!useTopbarOnly && (
                <>
                    {/* Mobile drawer */}
                    {sidebarOpen && (
                        <div className="fixed inset-0 z-50 flex lg:hidden">
                            <div className="fixed inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} />
                            <div className="relative z-10 w-64 max-w-[80vw]">
                                {sidebarContent}
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="absolute top-3 right-3 text-sidebar-foreground hover:bg-sidebar-accent"
                                    onClick={() => setSidebarOpen(false)}
                                >
                                    <X className="size-5" />
                                </Button>
                            </div>
                        </div>
                    )}

                    {/* Desktop sidebar */}
                    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:block lg:w-64">
                        {sidebarContent}
                    </aside>
                </>
            )}

            <div className={cn('min-w-0', !useTopbarOnly && 'lg:pl-64')}>
                <header className="sticky top-0 z-30 border-b bg-card">
                    <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
                        <div className="flex shrink-0 items-center gap-3">
                            {!useTopbarOnly && (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="lg:hidden"
                                    onClick={() => setSidebarOpen(true)}
                                    aria-label="Buka menu"
                                >
                                    <Menu className="size-5" />
                                </Button>
                            )}

                            {useTopbarOnly ? (
                                <Link
                                    href={isPicDivisi ? '/submissions' : '/reconciliation'}
                                    aria-label="Sertemu by Haluvatech"
                                    className="flex items-center gap-2"
                                >
                                    <BrandMark size="md" />
                                    <div className="hidden leading-tight sm:block">
                                        <span className="block text-sm font-semibold tracking-tight">Sertemu</span>
                                        <span className="block text-[11px] text-muted-foreground">by Haluvatech</span>
                                    </div>
                                </Link>
                            ) : (
                                <h1 className="text-base font-semibold text-foreground sm:text-lg">
                                    {title ?? appName}
                                </h1>
                            )}
                        </div>

                        {useTopbarOnly && (
                            <nav className="hidden min-w-0 flex-1 items-center justify-center gap-1 md:flex">
                                {topbarItems
                                    .filter((item) => item.visible)
                                    .map((item) => {
                                        const Icon = item.icon;
                                        const active = isActive(item.href);
                                        return (
                                            <Link
                                                key={item.href}
                                                href={item.href}
                                                className={cn(
                                                    'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
                                                    active
                                                        ? 'bg-primary text-primary-foreground'
                                                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                                )}
                                            >
                                                <Icon className="size-4 shrink-0" />
                                                <span>{item.label}</span>
                                            </Link>
                                        );
                                    })}
                            </nav>
                        )}

                        {user && (
                            <div className="flex shrink-0 items-center gap-3">
                                <Badge variant="secondary" className="hidden sm:inline-flex">
                                    {ROLE_LABELS[user.role] ?? user.role}
                                </Badge>

                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" className="flex items-center gap-2 px-2">
                                            <Avatar className="size-8">
                                                <AvatarFallback className="bg-primary/10 text-primary">
                                                    {getInitials(user.name)}
                                                </AvatarFallback>
                                            </Avatar>
                                            <span className="hidden max-w-36 truncate text-sm font-medium md:inline">
                                                {user.name}
                                            </span>
                                            <ChevronDown className="size-4 text-muted-foreground" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        <DropdownMenuLabel>
                                            <div className="flex flex-col">
                                                <span className="truncate font-medium">{user.name}</span>
                                                <span className="truncate text-xs font-normal text-muted-foreground">
                                                    {user.email}
                                                </span>
                                            </div>
                                        </DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem asChild>
                                            <Link href="/profile" className="flex w-full items-center gap-2">
                                                <UserIcon className="size-4" />
                                                <span>Profil &amp; Kata Sandi</span>
                                            </Link>
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem variant="destructive" onClick={handleLogout}>
                                            <LogOut className="size-4" />
                                            <span>Keluar</span>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        )}
                    </div>

                    {useTopbarOnly && (
                        <nav className="flex items-center gap-1 overflow-x-auto border-t px-4 py-2 md:hidden">
                            {topbarItems
                                .filter((item) => item.visible)
                                .map((item) => {
                                    const Icon = item.icon;
                                    const active = isActive(item.href);
                                    return (
                                        <Link
                                            key={item.href}
                                            href={item.href}
                                            className={cn(
                                                'flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors',
                                                active
                                                    ? 'bg-primary text-primary-foreground'
                                                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                                            )}
                                        >
                                            <Icon className="size-3.5 shrink-0" />
                                            <span>{item.label}</span>
                                        </Link>
                                    );
                                })}
                        </nav>
                    )}
                </header>

                <main className="mx-auto min-w-0 max-w-7xl space-y-6 p-4 sm:p-6">{children}</main>

                {floatingAlert && dismissedMsg !== floatingAlert.message && (
                    <div className="fixed inset-x-4 top-4 z-[200] animate-in fade-in slide-in-from-top-2 sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm">
                        <Alert
                            variant={floatingAlert.type === 'error' ? 'destructive' : 'success'}
                            className="pr-9 shadow-lg"
                        >
                            {floatingAlert.type === 'error' ? (
                                <AlertCircle className="size-4" />
                            ) : (
                                <CheckCircle2 className="size-4" />
                            )}
                            <AlertDescription>{floatingAlert.message}</AlertDescription>
                            <button
                                type="button"
                                onClick={() => setDismissedMsg(floatingAlert.message)}
                                className="absolute top-2.5 right-2.5 rounded p-0.5 opacity-70 hover:opacity-100"
                                aria-label="Tutup notifikasi"
                            >
                                <X className="size-3.5" />
                            </button>
                        </Alert>
                    </div>
                )}
            </div>
        </div>
    );
}
