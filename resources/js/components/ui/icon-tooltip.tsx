import type { ReactNode } from 'react';

interface IconTooltipProps {
    label: string;
    children: ReactNode;
}

export function IconTooltip({ label, children }: IconTooltipProps) {
    return (
        <span className="group/tooltip relative inline-flex" title={label}>
            {children}
            <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 hidden -translate-x-1/2 rounded-md bg-foreground px-2 py-1 text-[11px] font-medium whitespace-nowrap text-background shadow-sm group-focus-within/tooltip:block group-hover/tooltip:block"
            >
                {label}
            </span>
        </span>
    );
}
