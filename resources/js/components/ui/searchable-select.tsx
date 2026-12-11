import { Check, ChevronDown, Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface SearchableSelectOption {
    value: string;
    label: string;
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
    const inputRef = useRef<HTMLInputElement | null>(null);

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [fetchedOptions, setFetchedOptions] = useState<SearchableSelectOption[]>([]);
    const [loading, setLoading] = useState(false);
    const [labelCache, setLabelCache] = useState<Record<string, string>>({});

    // Sync known labels from props
    useEffect(() => {
        setLabelCache((prev) => {
            const next = { ...prev };
            for (const opt of pinnedOptions) {
                next[opt.value] = opt.label;
            }
            for (const opt of options) {
                next[opt.value] = opt.label;
            }
            return next;
        });
    }, [options, pinnedOptions]);

    // Debounce search query
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedQuery(query.trim());
        }, debounceMs);
        return () => window.clearTimeout(timer);
    }, [query, debounceMs]);

    // Focus search input when opened, reset query when closed
    useEffect(() => {
        if (open) {
            window.setTimeout(() => inputRef.current?.focus(), 0);
        } else {
            setQuery('');
            setDebouncedQuery('');
        }
    }, [open]);

    // Close on outside click or Escape
    useEffect(() => {
        if (!open) return;

        const handlePointerDown = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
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
                    : ((payload as { data?: unknown; options?: unknown })?.data ??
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

            {open && (
                <div className="bg-popover text-popover-foreground absolute z-50 mt-1 w-full min-w-[12rem] rounded-md border shadow-md">
                    <div className="flex items-center border-b px-2.5 py-1.5">
                        <Search className="mr-2 size-3.5 shrink-0 text-muted-foreground" />
                        <Input
                            ref={inputRef}
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={searchPlaceholder}
                            className="h-7 border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0"
                        />
                        {loading && <Loader2 className="ml-2 size-3.5 shrink-0 animate-spin text-muted-foreground" />}
                    </div>

                    <div className="max-h-60 overflow-y-auto p-1">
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
                                    <Check className={cn('size-3.5 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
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
                                        onClick={() => handleSelect(opt.value)}
                                        className={cn(
                                            'h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-normal',
                                            selected && 'bg-accent/60 font-medium',
                                        )}
                                    >
                                        <Check
                                            className={cn('size-3.5 shrink-0', selected ? 'opacity-100' : 'opacity-0')}
                                        />
                                        <span className="truncate">{opt.label}</span>
                                    </Button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
