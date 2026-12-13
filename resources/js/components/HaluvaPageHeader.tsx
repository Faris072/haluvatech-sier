import { Text } from '@haluvatech/design-system/react';
import type { ReactNode } from 'react';

interface HaluvaPageHeaderProps {
    title: string;
    description?: string;
    actions?: ReactNode;
}

export function HaluvaPageHeader({ title, description, actions }: HaluvaPageHeaderProps) {
    return (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-0.5">
                <Text as="h2" variant="title" className="font-semibold">
                    {title}
                </Text>
                {description && (
                    <Text as="p" variant="body" muted>
                        {description}
                    </Text>
                )}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
    );
}
