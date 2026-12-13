import { cn } from '@/lib/utils';

interface BrandMarkProps {
    size?: 'sm' | 'md' | 'lg';
    /** Adds a clean white tile behind the dark-green mark for dark surfaces */
    onDark?: boolean;
    className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandMarkProps['size']>, string> = {
    sm: 'size-7',
    md: 'size-8',
    lg: 'size-10',
};

export function BrandMark({ size = 'md', onDark = false, className }: BrandMarkProps) {
    if (onDark) {
        return (
            <span
                className={cn(
                    'flex shrink-0 items-center justify-center rounded-lg bg-white p-1 shadow-xs',
                    SIZE_CLASSES[size],
                    className,
                )}
            >
                <img src="/images/sertemu-logo.png" alt="Logo Sertemu" className="size-full object-contain" />
            </span>
        );
    }

    return (
        <img
            src="/images/sertemu-logo.png"
            alt="Logo Sertemu"
            className={cn('shrink-0 object-contain', SIZE_CLASSES[size], className)}
        />
    );
}
