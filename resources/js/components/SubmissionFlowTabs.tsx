import { Link, usePage } from '@inertiajs/react';
import { Eye, FileSpreadsheet, GitCompareArrows, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { SharedProps } from '@/types';

interface SubmissionFlowTabsProps {
    active: 'upload' | 'status' | 'reconciliation';
}

export default function SubmissionFlowTabs({ active }: SubmissionFlowTabsProps) {
    const { props } = usePage<SharedProps>();
    const can = props.auth?.can;
    const canSubmit = Boolean(can?.submitData);
    const canReconcile = Boolean(can?.reconcileData);
    const isReadOnlyViewer = !canSubmit && !canReconcile;

    const steps = [
        {
            key: 'upload' as const,
            label: '1. Upload & Input',
            href: '/submissions',
            icon: Upload,
            visible: canSubmit,
        },
        {
            key: 'status' as const,
            label: canSubmit ? '2. Status Pengajuan' : '1. Daftar & Status Pengajuan',
            href: '/submissions/status',
            icon: FileSpreadsheet,
            visible: true,
        },
        {
            key: 'reconciliation' as const,
            label: canSubmit ? '3. Rekonsiliasi & Terbit' : '2. Rekonsiliasi & Terbit',
            href: '/reconciliation',
            icon: GitCompareArrows,
            visible: true,
        },
    ].filter((step) => step.visible);

    return (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
            <nav aria-label="Alur Pengajuan Data" className="flex flex-wrap items-center gap-1.5">
                {steps.map((step) => {
                    const Icon = step.icon;
                    const isCurrent = active === step.key;
                    return (
                        <Link
                            key={step.key}
                            href={step.href}
                            className={cn(
                                'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                                isCurrent
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            )}
                        >
                            <Icon className="size-4 shrink-0" />
                            <span>{step.label}</span>
                        </Link>
                    );
                })}
            </nav>

            {isReadOnlyViewer && (
                <Badge variant="secondary" className="gap-1.5">
                    <Eye className="size-3.5" />
                    Mode Pelihat (Admin)
                </Badge>
            )}
        </div>
    );
}
