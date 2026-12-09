import { Link, router, usePage } from '@inertiajs/react';
import {
    BarChart3,
    BookOpen,
    Building2,
    CheckCircle2,
    ChevronDown,
    Database,
    FileClock,
    GitCompareArrows,
    Layers,
    LayoutDashboard,
    LogOut,
    Menu,
    ShieldCheck,
    Upload,
    User as UserIcon,
    Users,
    X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';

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
import { cn } from '@/lib/utils';
import { ROLE_LABELS, type SharedProps } from '@/types';

interface AppLayoutProps {
    title?: string;
    children: ReactNode;
}

interface NavItem {
    label: string;
    href: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
}

function getInitials(name: string): string {
    return name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');
}

export default function AppLayout({ title, children }: AppLayoutProps) {
    const page = usePage<SharedProps>();
    const { url, props, flash } = page;
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const user = props.auth?.user;
    const can = props.auth?.can;
    const appName = props.name || 'Platform Data Bersama SIER';
    const toastMessage = typeof flash?.toast === 'string' ? flash.toast : null;
    const statusMessage = typeof props.status === 'string' ? props.status : null;

    const navItems: NavItem[] = [
        {
            label: 'Dashboard',
            href: '/dashboard',
            icon: LayoutDashboard,
            visible: true,
        },
        {
            label: 'Kamus Data',
            href: '/dictionary',
            icon: BookOpen,
            visible: Boolean(can?.manageDictionary),
        },
        {
            label: 'Master Data',
            href: '/master-data',
            icon: Database,
            visible: Boolean(can?.viewMasterData),
        },
        {
            label: 'Import & Form',
            href: '/submissions',
            icon: Upload,
            visible: Boolean(can?.submitData),
        },
        {
            label: 'Rekonsiliasi',
            href: '/reconciliation',
            icon: GitCompareArrows,
            visible: Boolean(can?.reconcileData || can?.submitData),
        },
        {
            label: 'Rekap Bulanan',
            href: '/recap',
            icon: BarChart3,
            visible: Boolean(can?.viewRecap),
        },
        {
            label: 'Instansi',
            href: '/instansis',
            icon: Building2,
            visible: Boolean(can?.manageInstansi),
        },
        {
            label: 'Divisi',
            href: '/divisis',
            icon: Layers,
            visible: Boolean(can?.manageDivisi),
        },
        {
            label: 'Pengguna',
            href: '/users',
            icon: Users,
            visible: Boolean(can?.manageUsers),
        },
        {
            label: 'Audit Log',
            href: '/audit-logs',
            icon: FileClock,
            visible: Boolean(can?.viewAuditLogs),
        },
    ];

    const isActive = (href: string) => url === href || url.startsWith(`${href}/`) || url.startsWith(`${href}?`);

    const handleLogout = () => {
        router.post('/logout');
    };

    const sidebarContent = (
        <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
            <div className="flex h-16 items-center gap-3 px-5">
                <div className="flex size-9 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                    <ShieldCheck className="size-5" />
                </div>
                <div className="min-w-0">
                    <p className="truncate text-sm font-semibold tracking-tight">SIER Data Hub</p>
                    <p className="truncate text-xs text-sidebar-foreground/65">Platform Data Bersama</p>
                </div>
            </div>
            <Separator className="bg-sidebar-border" />
            <nav className="flex-1 space-y-1 p-3">
                {navItems
                    .filter((item) => item.visible)
                    .map((item) => {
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
        <div className="min-h-screen bg-background">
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
            <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:block lg:w-64">{sidebarContent}</aside>

            <div className="lg:pl-64">
                <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-card px-4 sm:px-6">
                    <div className="flex items-center gap-3">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="lg:hidden"
                            onClick={() => setSidebarOpen(true)}
                            aria-label="Buka menu"
                        >
                            <Menu className="size-5" />
                        </Button>
                        <div>
                            <h1 className="text-base font-semibold text-foreground sm:text-lg">{title ?? appName}</h1>
                        </div>
                    </div>

                    {user && (
                        <div className="flex items-center gap-3">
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
                                            <span>Profil & Password</span>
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
                </header>

                <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
                    {(toastMessage || statusMessage) && (
                        <Alert variant="success">
                            <CheckCircle2 className="size-4" />
                            <AlertDescription>{toastMessage ?? statusMessage}</AlertDescription>
                        </Alert>
                    )}
                    {children}
                </main>
            </div>
        </div>
    );
}
