import '@haluvatech/design-system/styles.css';
import '../../css/haluva-admin.css';

import { Avatar as HaluvaAvatar } from '@haluvatech/design-system/affect/avatar';
import { Breadcrumb as HaluvaBreadcrumb, type BreadcrumbItem } from '@haluvatech/design-system/affect/breadcrumb';
import {
    AppShell,
    Badge as HaluvaBadge,
    Button as HaluvaButton,
    NavGroup,
    NavItem,
    Separator,
    Text,
} from '@haluvatech/design-system/react';
import { Link, router, usePage } from '@inertiajs/react';
import {
    BarChart3,
    BookOpen,
    Building2,
    ChevronDown,
    Database,
    FileClock,
    GitCompareArrows,
    History,
    Layers,
    LayoutDashboard,
    LogOut,
    type LucideIcon,
    MapPin,
    TableProperties,
    User as UserIcon,
    Users,
    X,
} from 'lucide-react';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';

import { BrandMark } from '@/components/BrandMark';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { ROLE_LABELS, type SharedProps } from '@/types';

interface HaluvaAdminShellProps {
    title: string;
    children: ReactNode;
}

interface NavEntry {
    label: string;
    href: string;
    icon: LucideIcon;
    visible: boolean;
}

function getShortOrgName(fullName?: string | null): string {
    if (!fullName) return 'PT SIER';
    const lower = fullName.toLowerCase();
    if (lower.includes('surabaya industrial estate rungkut')) {
        return 'PT SIER';
    }
    return fullName.length > 22 ? `${fullName.slice(0, 20).trim()}…` : fullName;
}

export default function HaluvaAdminShell({ title, children }: HaluvaAdminShellProps) {
    const { url, props, flash } = usePage<SharedProps>();
    const [mobileOpen, setMobileOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

    // Apply data-haluva-theme="sier" on <html> so Radix portals (Dialog, Dropdown, Popover)
    // inherit Inter typography and SIER theme tokens while staying isolated to Admin/TI.
    useEffect(() => {
        if (typeof document === 'undefined') return undefined;
        const root = document.documentElement;
        root.dataset.haluvaTheme = 'sier';
        return () => {
            delete root.dataset.haluvaTheme;
        };
    }, []);

    const user = props.auth?.user;
    const can = props.auth?.can;
    const toastMessage = typeof flash?.toast === 'string' ? flash.toast : null;
    const statusMessage = typeof props.status === 'string' ? props.status : null;
    const errors = props.errors as Record<string, string | string[]> | undefined;
    const firstErrorMessage = (() => {
        if (!errors) return null;
        for (const val of Object.values(errors)) {
            if (typeof val === 'string' && val.trim()) return val;
            if (Array.isArray(val) && val[0]) return String(val[0]);
        }
        return null;
    })();

    const navGroups: { title: string; items: NavEntry[] }[] = [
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
            title: 'Pengelolaan Data',
            items: [
                {
                    label: 'Pengajuan Data',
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
            title: 'Standardisasi Data',
            items: [
                {
                    label: 'Templat Dokumen',
                    href: '/templates',
                    icon: TableProperties,
                    visible: Boolean(can?.manageTemplates ?? can?.manageDictionary),
                },
                {
                    label: 'Kamus Data & Saran',
                    href: '/dictionary',
                    icon: BookOpen,
                    visible: Boolean(can?.manageDictionary),
                },
            ],
        },
        {
            title: 'Data Referensi',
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
            title: 'Pengaturan',
            items: [
                {
                    label: 'Manajemen Pengguna',
                    href: '/users',
                    icon: Users,
                    visible: Boolean(can?.manageUsers),
                },
            ],
        },
    ];

    const isActive = (href: string) => {
        if (href === '/submissions/status') {
            return url.startsWith('/submissions') || url.startsWith('/reconciliation');
        }
        return url === href || url.startsWith(`${href}/`) || url.startsWith(`${href}?`);
    };

    const handleNavClick = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        setMobileOpen(false);
        router.visit(href);
    };

    const fullOrgName = user?.instansi?.name ?? 'PT Surabaya Industrial Estate Rungkut';
    const shortOrgName = getShortOrgName(fullOrgName);

    const brandNode = (
        <Link
            href="/dashboard"
            aria-label="Sertemu by Haluvatech"
            className="flex min-w-0 items-center gap-2.5 no-underline"
        >
            <BrandMark size="md" />
            <div className="haluva-shell__brand-text min-w-0 leading-tight">
                <Text as="div" variant="label" className="truncate font-semibold">
                    Sertemu
                </Text>
                <Text as="div" variant="caption" muted className="truncate">
                    by Haluvatech
                </Text>
            </div>
        </Link>
    );

    const drawerHeaderNode = (
        <>
            {brandNode}
            <HaluvaButton
                variant="ghost"
                size="sm"
                onClick={() => setMobileOpen(false)}
                aria-label="Tutup menu navigasi"
            >
                <X className="size-4" />
            </HaluvaButton>
        </>
    );

    const renderNavList = (isDrawer = false) => (
        <div className="flex h-full flex-col justify-between gap-4">
            <div>
                {navGroups.map((group) => {
                    const visibleItems = group.items.filter((i) => i.visible);
                    if (visibleItems.length === 0) return null;
                    return (
                        <NavGroup key={group.title} label={group.title}>
                            {visibleItems.map((item) => {
                                const Icon = item.icon;
                                const navEl = (
                                    <NavItem
                                        key={item.href}
                                        href={item.href}
                                        active={isActive(item.href)}
                                        icon={<Icon className="size-4" />}
                                        onClick={handleNavClick(item.href)}
                                        title={!isDrawer && sidebarCollapsed ? item.label : undefined}
                                    >
                                        {item.label}
                                    </NavItem>
                                );
                                return navEl;
                            })}
                        </NavGroup>
                    );
                })}
            </div>

            {user && (
                <div className="haluva-shell__sidebar-footer-expanded pt-2">
                    <Separator className="mb-3" />
                    <IconTooltip label={fullOrgName}>
                        <div className="w-full rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-surface)] px-3 py-2">
                            <Text as="p" variant="caption" className="truncate font-semibold">
                                {shortOrgName}
                            </Text>
                            <Text as="p" variant="caption" muted className="mt-0.5 truncate">
                                {user.divisi ? `${user.divisi.code} — ${user.divisi.name}` : 'Lintas Divisi'}
                            </Text>
                        </div>
                    </IconTooltip>
                </div>
            )}
        </div>
    );

    const pathOnly = url.split('?')[0] || '/';

    const breadcrumbItems: BreadcrumbItem[] = (() => {
        const makeLink = (label: string, href: string): BreadcrumbItem => ({
            label,
            href,
            onClick: (e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                router.visit(href);
            },
        });

        for (const group of navGroups) {
            for (const item of group.items) {
                if (item.href === pathOnly) {
                    return [{ label: group.title }, { label: item.label }];
                }
                if (
                    item.href === '/submissions/status' &&
                    (pathOnly.startsWith('/submissions') || pathOnly.startsWith('/reconciliation'))
                ) {
                    return [{ label: group.title }, makeLink(item.label, item.href), { label: title }];
                }
                if (item.href !== '/dashboard' && pathOnly.startsWith(`${item.href}/`)) {
                    return [{ label: group.title }, makeLink(item.label, item.href), { label: title }];
                }
            }
        }

        if (pathOnly.startsWith('/profile')) {
            return [{ label: 'Akun' }, { label: title }];
        }
        if (pathOnly.startsWith('/instansis')) {
            return [{ label: 'Data Referensi' }, { label: title }];
        }
        if (pathOnly.startsWith('/roles')) {
            return [{ label: 'Pengaturan' }, { label: title }];
        }

        return [{ label: title }];
    })();

    const breadcrumbsNode = <HaluvaBreadcrumb items={breadcrumbItems} separator="chevron" />;

    const actionsNode = user ? (
        <div className="flex shrink-0 items-center gap-2.5">
            <span className="hidden sm:inline-flex">
                <HaluvaBadge variant="success">{ROLE_LABELS[user.role] ?? user.role}</HaluvaBadge>
            </span>

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button
                        type="button"
                        className="flex items-center gap-2 rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-surface)] px-2 py-1 text-sm transition-colors hover:bg-[var(--haluva-hover-surface)]"
                    >
                        <HaluvaAvatar name={user.name} size={24} seed={String(user.id)} />
                        <span className="hidden max-w-36 truncate text-[13px] font-medium md:inline">{user.name}</span>
                        <ChevronDown className="size-3.5 text-[var(--haluva-muted-text)]" />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel>
                        <div className="flex flex-col">
                            <span className="truncate font-medium">{user.name}</span>
                            <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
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
                    <DropdownMenuItem variant="destructive" onClick={() => router.post('/logout')}>
                        <LogOut className="size-4" />
                        <span>Keluar</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    ) : null;

    return (
        <div data-haluva-theme="sier" className="haluva-theme min-h-screen">
            <AppShell
                variant="flat"
                brand={brandNode}
                navigation={renderNavList(false)}
                mobileNavigation={renderNavList(true)}
                drawerHeader={drawerHeaderNode}
                sidebarCollapsed={sidebarCollapsed}
                onSidebarCollapsedChange={setSidebarCollapsed}
                mobileOpen={mobileOpen}
                onMobileOpenChange={setMobileOpen}
                breadcrumbs={breadcrumbsNode}
                actions={actionsNode}
            >
                <div className="mx-auto max-w-6xl space-y-5">
                    {firstErrorMessage && (
                        <div className="rounded-lg border border-[var(--haluva-danger-text)]/20 bg-[var(--haluva-danger-surface)] px-3.5 py-2.5 text-sm text-[var(--haluva-danger-text)]">
                            {firstErrorMessage}
                        </div>
                    )}
                    {!firstErrorMessage && (toastMessage || statusMessage) && (
                        <div className="rounded-lg border border-[var(--haluva-success-text)]/20 bg-[var(--haluva-success-surface)] px-3.5 py-2.5 text-sm text-[var(--haluva-success-text)]">
                            {toastMessage ?? statusMessage}
                        </div>
                    )}
                    {children}
                </div>
            </AppShell>
        </div>
    );
}
