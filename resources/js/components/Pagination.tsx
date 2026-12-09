import { Link } from '@inertiajs/react';

import { Button } from '@/components/ui/button';
import type { Paginator } from '@/types';

interface PaginationProps<T> {
    paginator: Paginator<T>;
}

export function Pagination<T>({ paginator }: PaginationProps<T>) {
    if (paginator.last_page <= 1) {
        return null;
    }

    return (
        <div className="flex flex-col items-center justify-between gap-3 pt-4 sm:flex-row">
            <p className="text-muted-foreground text-sm">
                Menampilkan <span className="font-medium text-foreground">{paginator.from ?? 0}</span>–
                <span className="font-medium text-foreground">{paginator.to ?? 0}</span> dari{' '}
                <span className="font-medium text-foreground">{paginator.total}</span> data
            </p>
            <div className="flex flex-wrap items-center gap-1">
                {paginator.links.map((link, idx) => {
                    const label = link.label
                        .replace('&laquo; Previous', 'Sebelumnya')
                        .replace('Next &raquo;', 'Berikutnya');

                    if (!link.url) {
                        return (
                            <Button key={idx} variant="outline" size="sm" disabled>
                                {label}
                            </Button>
                        );
                    }

                    return (
                        <Button key={idx} variant={link.active ? 'default' : 'outline'} size="sm" asChild>
                            <Link href={link.url} preserveScroll>
                                {label}
                            </Link>
                        </Button>
                    );
                })}
            </div>
        </div>
    );
}
