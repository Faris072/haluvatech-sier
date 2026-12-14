import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface SearchableSelectOption {
    value: string;
    label: string;
    disabled?: boolean;
}

interface SearchableSelectProps {
    value: string;
    onValueChange: (value: string) => void;
    options?: SearchableSelectOption[];
    pinnedOptions?: SearchableSelectOption[];
    searchEndpoint?: string;
    searchParams?: Record<string, string | number | undefined>;
    placeholder?: string;
    searchPlaceholder?: string;
    disabled?: boolean;
    className?: string;
    limit?: number;
    debounceMs?: number;
    'aria-invalid'?: boolean;
}

export function SearchableSelect({
    value,
    onValueChange,
    options = [],
    pinnedOptions = [],
    searchEndpoint,
    searchParams,
    placeholder = 'Pilih...',
    searchPlaceholder = 'Cari...',
    disabled = false,
    className,
    limit = 15,
    debounceMs = 300,
    'aria-invalid': ariaInvalid,
}: SearchableSelectProps) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const dropdownRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    const [open, setOpen] = useState(false);
    const [inDialog, setInDialog] = useState(false);
    const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
    const [query, setQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [fetchedOptions, setFetchedOptions] = useState<SearchableSelectOption[]>([]);
    const [loading, setLoading] = useState(false);
    const [labelCache, setLabelCache] = useState<Record<string, string>>({});

    // Sync known labels from props
    useEffect(() => {
        setLabelCache((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const opt of pinnedOptions) {
                if (next[opt.value] !== opt.label) {
                    next[opt.value] = opt.label;
                    changed = true;
                }
            }
            for (const opt of options) {
                if (next[opt.value] !== opt.label) {
                    next[opt.value] = opt.label;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [options, pinnedOptions]);

    // Debounce search query
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedQuery(query.trim());
        }, debounceMs);
        return () => window.clearTimeout(timer);
    }, [query, debounceMs]);

    const updatePosition = useCallback(() => {
        const el = containerRef.current;
        if (!el) return;
        const dialogParent = el.closest('[role="dialog"]');
        setInDialog(Boolean(dialogParent));
        const rect = el.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        const flip = spaceBelow < 260 && spaceAbove > spaceBelow;
        setCoords({
            top: flip ? undefined : rect.bottom + 4,
            bottom: flip ? window.innerHeight - rect.top + 4 : undefined,
            left: rect.left,
            width: Math.max(rect.width, 192),
        });
    }, []);

    // Focus search input & position dropdown when opened, reset query when closed
    useEffect(() => {
        if (open) {
            updatePosition();
            window.setTimeout(() => inputRef.current?.focus(), 0);
            window.addEventListener('scroll', updatePosition, true);
            window.addEventListener('resize', updatePosition);
            return () => {
                window.removeEventListener('scroll', updatePosition, true);
                window.removeEventListener('resize', updatePosition);
            };
        }
        setCoords(null);
        setQuery('');
        setDebouncedQuery('');
    }, [open, updatePosition]);

    // Close on outside click or Escape
    useEffect(() => {
        if (!open) return;

        const handlePointerDown = (e: MouseEvent) => {
            const target = e.target as Node;
            const inContainer = Boolean(containerRef.current?.contains(target));
            const inDropdown = Boolean(dropdownRef.current?.contains(target));
            if (!inContainer && !inDropdown) {
                setOpen(false);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open]);

    const serializedParams = useMemo(() => {
        const params = new URLSearchParams();
        if (searchParams) {
            for (const [k, v] of Object.entries(searchParams)) {
                if (v !== undefined && v !== '') {
                    params.set(k, String(v));
                }
            }
        }
        return params.toString();
    }, [searchParams]);

    // Remote fetch when searchEndpoint is set
    useEffect(() => {
        if (!open || !searchEndpoint) return;

        const controller = new AbortController();
        setLoading(true);

        const params = new URLSearchParams(serializedParams);
        params.set('q', debouncedQuery);
        params.set('limit', String(limit));

        fetch(`${searchEndpoint}?${params.toString()}`, {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
        })
            .then((res) => (res.ok ? res.json() : []))
            .then((payload: unknown) => {
                const rawList = Array.isArray(payload)
                    ? payload
                    : ((payload as { items?: unknown; data?: unknown; options?: unknown })?.items ??
                      (payload as { data?: unknown })?.data ??
                      (payload as { options?: unknown })?.options ??
                      []);
                const parsed: SearchableSelectOption[] = Array.isArray(rawList)
                    ? rawList
                          .filter(
                              (item): item is { value: string | number; label: string } =>
                                  Boolean(item) && typeof item === 'object' && 'value' in item && 'label' in item,
                          )
                          .map((item) => ({
                              value: String(item.value),
                              label: String(item.label),
                          }))
                    : [];

                setFetchedOptions(parsed);
                setLabelCache((prev) => {
                    const next = { ...prev };
                    for (const opt of parsed) {
                        next[opt.value] = opt.label;
                    }
                    return next;
                });
            })
            .catch(() => {
                // Ignore abort / network errors silently in UI
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [open, searchEndpoint, debouncedQuery, limit, serializedParams]);

    const visibleOptions = useMemo(() => {
        if (searchEndpoint) {
            return fetchedOptions.slice(0, limit);
        }
        const needle = debouncedQuery.toLowerCase();
        const filtered = needle
            ? options.filter(
                  (opt) => opt.label.toLowerCase().includes(needle) || opt.value.toLowerCase().includes(needle),
              )
            : options;
        return filtered.slice(0, limit);
    }, [searchEndpoint, fetchedOptions, options, debouncedQuery, limit]);

    const selectedLabel = labelCache[value] ?? (value ? value : undefined);

    const handleSelect = (nextValue: string) => {
        onValueChange(nextValue);
        setOpen(false);
    };

    return (
        <div ref={containerRef} className={cn('relative', className)}>
            <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                aria-invalid={ariaInvalid}
                disabled={disabled}
                onClick={() => setOpen((prev) => !prev)}
                className={cn(
                    'w-full justify-between px-3 font-normal',
                    !selectedLabel && 'text-muted-foreground',
                    ariaInvalid && 'border-destructive',
                )}
            >
                <span className="truncate">{selectedLabel ?? placeholder}</span>
                <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
            </Button>

            {open &&
                (() => {
                    const dropdownNode = (
                        <div
                            ref={dropdownRef}
                            onWheel={(e) => e.stopPropagation()}
                            onTouchMove={(e) => e.stopPropagation()}
                            style={
                                inDialog
                                    ? undefined
                                    : {
                                          top: coords?.top,
                                          bottom: coords?.bottom,
                                          left: coords?.left,
                                          width: coords?.width,
                                      }
                            }
                            className={cn(
                                'bg-popover text-popover-foreground pointer-events-auto rounded-md border shadow-md',
                                inDialog ? 'absolute top-full left-0 z-50 mt-1 w-full min-w-[220px]' : 'fixed z-[100]',
                            )}
                        >
                            <div className="flex items-center border-b px-2.5 py-1.5">
                                <Search className="mr-2 size-3.5 shrink-0 text-muted-foreground" />
                                <Input
                                    ref={inputRef}
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder={searchPlaceholder}
                                    className="h-7 border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0"
                                />
                                {loading && (
                                    <Loader2 className="ml-2 size-3.5 shrink-0 animate-spin text-muted-foreground" />
                                )}
                            </div>

                            <div className="max-h-60 overflow-y-auto overscroll-contain p-1">
                                {pinnedOptions.map((opt) => {
                                    const selected = value === opt.value;
                                    return (
                                        <Button
                                            key={`pinned-${opt.value}`}
                                            type="button"
                                            variant="ghost"
                                            onClick={() => handleSelect(opt.value)}
                                            className={cn(
                                                'h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-normal',
                                                selected && 'bg-accent/60 font-medium',
                                            )}
                                        >
                                            <Check
                                                className={cn(
                                                    'size-3.5 shrink-0',
                                                    selected ? 'opacity-100' : 'opacity-0',
                                                )}
                                            />
                                            <span className="truncate">{opt.label}</span>
                                        </Button>
                                    );
                                })}

                                {pinnedOptions.length > 0 && visibleOptions.length > 0 && (
                                    <div className="bg-border my-1 h-px" />
                                )}

                                {visibleOptions.length === 0 ? (
                                    <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                                        {loading ? 'Memuat...' : 'Tidak ada hasil ditemukan.'}
                                    </div>
                                ) : (
                                    visibleOptions.map((opt) => {
                                        const selected = value === opt.value;
                                        return (
                                            <Button
                                                key={opt.value}
                                                type="button"
                                                variant="ghost"
                                                disabled={opt.disabled}
                                                onClick={() => handleSelect(opt.value)}
                                                className={cn(
                                                    'h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-normal',
                                                    selected && 'bg-accent/60 font-medium',
                                                    opt.disabled && 'cursor-not-allowed opacity-50',
                                                )}
                                            >
                                                <Check
                                                    className={cn(
                                                        'size-3.5 shrink-0',
                                                        selected ? 'opacity-100' : 'opacity-0',
                                                    )}
                                                />
                                                <span className="truncate">{opt.label}</span>
                                            </Button>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    );

                    if (inDialog) {
                        return dropdownNode;
                    }
                    if (coords && typeof document !== 'undefined') {
                        return createPortal(dropdownNode, document.body);
                    }
                    return null;
                })()}
        </div>
    );
}
