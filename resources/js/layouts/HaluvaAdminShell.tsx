import '@haluvatech/design-system/styles.css';
import '../../css/haluva-admin.css';

import { Avatar as HaluvaAvatar } from '@haluvatech/design-system/affect/avatar';
import { Breadcrumb as HaluvaBreadcrumb, type BreadcrumbItem } from '@haluvatech/design-system/affect/breadcrumb';
import {
    LogoutIcon,
    ProfileMenu as HaluvaProfileMenu,
    type ProfileMenuItem,
    SettingsIcon,
} from '@haluvatech/design-system/affect/profile-menu';
import { Tooltip as HaluvaTooltip } from '@haluvatech/design-system/affect/tooltip';
import { AppShell, Button as HaluvaButton, NavGroup, NavItem, Text } from '@haluvatech/design-system/react';
import { Link, router, usePage } from '@inertiajs/react';
import {
    BarChart3,
    BookOpen,
    Building2,
    ChevronsUpDown,
    Database,
    FileClock,
    GitCompareArrows,
    History,
    Layers,
    LayoutDashboard,
    type LucideIcon,
    MapPin,
    TableProperties,
    Users,
    X,
} from 'lucide-react';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';

import { BrandMark } from '@/components/BrandMark';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ROLE_LABELS, type SharedProps } from '@/types';

interface HaluvaAdminShellProps {
    title: string;
    workArea?: ReactNode;
    workAreaLabel?: string;
    workAreaResizable?: boolean;
    workAreaDefaultWidth?: number;
    workAreaMinWidth?: number;
    workAreaMaxWidth?: number;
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

export default function HaluvaAdminShell({
    title,
    workArea,
    workAreaLabel,
    workAreaResizable,
    workAreaDefaultWidth,
    workAreaMinWidth,
    workAreaMaxWidth,
    children,
}: HaluvaAdminShellProps) {
    const { url, props, flash } = usePage<SharedProps>();
    const [mobileOpen, setMobileOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [desktopProfileOpen, setDesktopProfileOpen] = useState(false);
    const [mobileProfileOpen, setMobileProfileOpen] = useState(false);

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
                    label: 'Kamus Data',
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
    const roleLabel = user ? (ROLE_LABELS[user.role] ?? user.role) : '';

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
        <div>
            {navGroups.map((group) => {
                const visibleItems = group.items.filter((i) => i.visible);
                if (visibleItems.length === 0) return null;
                return (
                    <NavGroup key={group.title} label={group.title}>
                        {visibleItems.map((item) => {
                            const Icon = item.icon;
                            return (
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
                        })}
                    </NavGroup>
                );
            })}
        </div>
    );

    const renderProfileFooter = (isDrawer: boolean) => {
        if (!user) return null;
        const collapsed = !isDrawer && sidebarCollapsed;
        const open = isDrawer ? mobileProfileOpen : desktopProfileOpen;
        const setOpen = isDrawer ? setMobileProfileOpen : setDesktopProfileOpen;

        const profileItems: ProfileMenuItem[] = [
            {
                id: 'profile',
                label: 'Profil & Akun',
                icon: <SettingsIcon />,
                badge: roleLabel,
                onSelect: () => {
                    setOpen(false);
                    setMobileOpen(false);
                    router.visit('/profile');
                },
            },
            {
                id: 'organization',
                label: shortOrgName,
                icon: <Building2 className="size-4" />,
                badge: user.divisi ? user.divisi.code : 'Lintas Divisi',
                onSelect: () => {
                    setOpen(false);
                    setMobileOpen(false);
                    router.visit('/profile');
                },
            },
            {
                id: 'logout',
                label: 'Keluar',
                icon: <LogoutIcon />,
                onSelect: () => {
                    setOpen(false);
                    setMobileOpen(false);
                    router.post('/logout');
                },
            },
        ];

        const triggerButton = (
            <button
                type="button"
                aria-label={`Menu akun ${user.name}`}
                className={
                    collapsed
                        ? 'flex size-9 items-center justify-center rounded-lg transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--haluva-focus)]'
                        : 'flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--haluva-hover-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--haluva-focus)]'
                }
            >
                <HaluvaAvatar name={user.name} size={32} seed={String(user.id)} />
                {!collapsed && (
                    <>
                        <div className="min-w-0 flex-1 leading-tight">
                            <Text as="div" variant="label" className="truncate font-medium">
                                {user.name}
                            </Text>
                            <Text as="div" variant="caption" muted className="truncate">
                                {roleLabel} · {shortOrgName}
                            </Text>
                        </div>
                        <ChevronsUpDown className="size-4 shrink-0 text-[var(--haluva-muted-text)]" />
                    </>
                )}
            </button>
        );

        return (
            <DropdownMenu open={open} onOpenChange={setOpen}>
                {collapsed ? (
                    <HaluvaTooltip content={`${user.name} · ${roleLabel}`} side="right">
                        <DropdownMenuTrigger asChild>{triggerButton}</DropdownMenuTrigger>
                    </HaluvaTooltip>
                ) : (
                    <DropdownMenuTrigger asChild>{triggerButton}</DropdownMenuTrigger>
                )}
                <DropdownMenuContent
                    side={collapsed ? 'right' : 'top'}
                    align="start"
                    sideOffset={8}
                    className="w-[272px] overflow-visible border-0 bg-transparent p-0 shadow-none"
                >
                    <HaluvaProfileMenu
                        name={user.name}
                        email={user.email}
                        avatar={<HaluvaAvatar name={user.name} size={40} seed={String(user.id)} />}
                        items={profileItems}
                    />
                </DropdownMenuContent>
            </DropdownMenu>
        );
    };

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

    return (
        <div data-haluva-theme="sier" className="haluva-theme min-h-screen">
            <AppShell
                variant="flat"
                brand={brandNode}
                navigation={renderNavList(false)}
                mobileNavigation={renderNavList(true)}
                sidebarFooter={renderProfileFooter(false)}
                mobileSidebarFooter={renderProfileFooter(true)}
                drawerHeader={drawerHeaderNode}
                sidebarCollapsed={sidebarCollapsed}
                onSidebarCollapsedChange={setSidebarCollapsed}
                mobileOpen={mobileOpen}
                onMobileOpenChange={setMobileOpen}
                breadcrumbs={breadcrumbsNode}
                workArea={workArea}
                workAreaLabel={workAreaLabel}
                workAreaResizable={workAreaResizable}
                workAreaDefaultWidth={workAreaDefaultWidth}
                workAreaMinWidth={workAreaMinWidth}
                workAreaMaxWidth={workAreaMaxWidth}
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
