import {
    Badge as HaluvaBadge,
    EmptyState as HaluvaEmptyState,
    Skeleton as HaluvaSkeleton,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Link } from '@inertiajs/react';
import { Clock, ExternalLink, FileSpreadsheet, History, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatDateTime } from '@/lib/format';
import { formatAuditActionLabel } from '@/lib/status';
import { cn } from '@/lib/utils';

export interface TraceFieldComparison {
    column_key: string;
    raw_header: string;
    standard_label: string;
    raw_value: unknown;
    final_value: unknown;
    is_sensitive: boolean;
}

export interface TraceSourceInfo {
    row_id: number;
    batch_id: number;
    file_name: string;
    source_type: string;
    period_month: string;
    divisi_code: string;
    divisi_name: string;
    uploader_name: string;
    uploaded_at: string;
    published_at?: string | null;
    row_number: number;
    template_name: string;
    template_version: number;
    original_is_backfilled?: boolean;
    raw_fields: TraceFieldComparison[];
}

export interface TraceFieldChange {
    column_key: string;
    label: string;
    old_value: unknown;
    new_value: unknown;
    is_sensitive: boolean;
}

export interface TraceHistoryEntry {
    id: number;
    action: string;
    stage?: string;
    actor_name: string;
    actor_role: string;
    divisi_code?: string;
    divisi_name?: string;
    row_id?: number;
    batch_id?: number;
    reason?: string;
    created_at: string;
    changes?: TraceFieldChange[];
}

interface TracePayload {
    source?: TraceSourceInfo;
    sources?: TraceSourceInfo[];
    change_history: TraceHistoryEntry[];
}

interface DataTraceabilitySectionProps {
    endpoint: string;
    defaultTab?: 'original' | 'history';
}

function roleLabel(role: string): string {
    switch (role) {
        case 'ti':
            return 'Superadmin TI';
        case 'admin':
            return 'Admin';
        case 'pic_master':
            return 'PIC Master';
        case 'pic_divisi':
            return 'PIC Divisi';
        case 'viewer':
            return 'Viewer';
        default:
            return role || 'Sistem';
    }
}

function formatTraceVal(val: unknown): string {
    if (val === undefined || val === null || val === '') return '—';
    if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
}

export function DataTraceabilitySection({ endpoint, defaultTab = 'history' }: DataTraceabilitySectionProps) {
    const [tab, setTab] = useState<'original' | 'history'>(defaultTab);
    const [data, setData] = useState<TracePayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        fetch(endpoint, {
            headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            credentials: 'same-origin',
        })
            .then(async (res) => {
                if (!res.ok) {
                    throw new Error(
                        res.status === 403
                            ? 'Anda tidak memiliki izin untuk melihat riwayat dan data asli ini.'
                            : 'Gagal memuat riwayat perubahan dan sumber data.',
                    );
                }
                return (await res.json()) as TracePayload;
            })
            .then((json) => {
                if (!cancelled) setData(json);
            })
            .catch((err: unknown) => {
                if (!cancelled) setError(err instanceof Error ? err.message : 'Gagal memuat data.');
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [endpoint]);

    const sources: TraceSourceInfo[] = data?.sources ?? (data?.source ? [data.source] : []);
    const history: TraceHistoryEntry[] = data?.change_history ?? [];

    return (
        <div className="space-y-3 border-t border-[var(--haluva-border)] pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
                <button
                    type="button"
                    onClick={() => setTab('history')}
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                        tab === 'history'
                            ? 'bg-[var(--haluva-color-primary-50)] text-[var(--haluva-color-primary-700)] ring-1 ring-[var(--haluva-color-primary-200)]'
                            : 'text-[var(--haluva-muted-text)] hover:bg-[var(--haluva-hover-surface)] hover:text-[var(--haluva-text-color)]',
                    )}
                >
                    <History className="size-3.5" />
                    Riwayat perubahan
                    <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums">{history.length}</span>
                </button>
                <button
                    type="button"
                    onClick={() => setTab('original')}
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                        tab === 'original'
                            ? 'bg-[var(--haluva-color-primary-50)] text-[var(--haluva-color-primary-700)] ring-1 ring-[var(--haluva-color-primary-200)]'
                            : 'text-[var(--haluva-muted-text)] hover:bg-[var(--haluva-hover-surface)] hover:text-[var(--haluva-text-color)]',
                    )}
                >
                    <FileSpreadsheet className="size-3.5" />
                    Lihat data asli
                    {sources.length > 0 && (
                        <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums">
                            {sources.length} sumber
                        </span>
                    )}
                </button>
            </div>

            {loading ? (
                <div className="space-y-2 py-2">
                    <HaluvaSkeleton className="h-12 w-full" />
                    <HaluvaSkeleton className="h-12 w-full" />
                </div>
            ) : error ? (
                <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800">
                    <ShieldAlert className="size-4 shrink-0" />
                    <span>{error}</span>
                </div>
            ) : tab === 'history' ? (
                history.length === 0 ? (
                    <HaluvaEmptyState
                        title="Belum ada riwayat perubahan"
                        description="Belum terdapat perbaikan manual atau catatan keputusan pada data ini."
                    />
                ) : (
                    <ol className="space-y-2.5">
                        {history.map((item) => (
                            <li
                                key={item.id}
                                className="rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-surface)] p-3 text-xs"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-[var(--haluva-text-color)]">
                                            {formatAuditActionLabel(item.action)}
                                        </span>
                                        {item.stage && <HaluvaBadge variant="info">{item.stage}</HaluvaBadge>}
                                        {item.divisi_code && (
                                            <HaluvaBadge variant="neutral">{item.divisi_code}</HaluvaBadge>
                                        )}
                                    </div>
                                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--haluva-muted-text)]">
                                        <Clock className="size-3" />
                                        {formatDateTime(item.created_at)}
                                    </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-[var(--haluva-muted-text)]">
                                    Oleh {item.actor_name} ({roleLabel(item.actor_role)})
                                </p>

                                {item.changes && item.changes.length > 0 && (
                                    <div className="mt-2 space-y-1.5 rounded-md bg-[var(--haluva-shell-surface)] p-2">
                                        {item.changes.map((chg, idx) => (
                                            <div key={`${chg.column_key}-${idx}`} className="space-y-0.5">
                                                <p className="font-medium text-[var(--haluva-text-color)]">
                                                    {chg.label}
                                                </p>
                                                <div className="grid grid-cols-2 gap-2 text-[11px]">
                                                    <div>
                                                        <span className="text-[var(--haluva-muted-text)]">
                                                            Nilai sebelumnya:{' '}
                                                        </span>
                                                        <span className="font-medium text-rose-700">
                                                            {formatTraceVal(chg.old_value)}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <span className="text-[var(--haluva-muted-text)]">
                                                            Nilai setelah perbaikan:{' '}
                                                        </span>
                                                        <span className="font-medium text-emerald-700">
                                                            {formatTraceVal(chg.new_value)}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {item.reason && (
                                    <div className="mt-2 border-l-2 border-[var(--haluva-color-primary-500)] pl-2.5 text-[11.5px] text-[var(--haluva-text-color)]">
                                        <span className="font-medium text-[var(--haluva-muted-text)]">
                                            Catatan keputusan:{' '}
                                        </span>
                                        {item.reason}
                                    </div>
                                )}
                            </li>
                        ))}
                    </ol>
                )
            ) : sources.length === 0 ? (
                <HaluvaEmptyState
                    title="Informasi data asli tidak tersedia"
                    description="Data historis ini tidak memiliki catatan berkas sumber yang terhubung."
                />
            ) : (
                <div className="space-y-3">
                    {sources.map((src) => (
                        <div
                            key={src.row_id}
                            className="rounded-lg border border-[var(--haluva-border)] bg-[var(--haluva-surface)] p-3 text-xs"
                        >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <HaluvaBadge variant="neutral">
                                            {src.divisi_code ? `${src.divisi_code} — ${src.divisi_name}` : 'Divisi'}
                                        </HaluvaBadge>
                                        <span className="font-semibold text-[var(--haluva-text-color)]">
                                            {src.file_name}
                                        </span>
                                    </div>
                                    <HaluvaText as="p" variant="caption" muted>
                                        Baris ke-{src.row_number} · Diunggah oleh {src.uploader_name || 'Pengguna'} pada{' '}
                                        {formatDateTime(src.uploaded_at)}
                                        {src.template_name
                                            ? ` · Templat ${src.template_name} (v${src.template_version})`
                                            : ''}
                                    </HaluvaText>
                                </div>
                                <Link
                                    href={`/submissions/${src.batch_id}`}
                                    className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--haluva-action)] hover:underline"
                                >
                                    Buka pengajuan
                                    <ExternalLink className="size-3" />
                                </Link>
                            </div>

                            {src.original_is_backfilled && (
                                <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                                    Data ini berasal dari riwayat yang tersimpan sebelum fitur pencatatan data asli
                                    diterapkan.
                                </div>
                            )}

                            {src.raw_fields.length > 0 && (
                                <div className="mt-2.5 overflow-x-auto rounded border border-[var(--haluva-border)]">
                                    <table className="w-full text-left text-[11.5px]">
                                        <thead className="bg-[var(--haluva-shell-surface)] text-[var(--haluva-muted-text)]">
                                            <tr>
                                                <th className="px-2.5 py-1.5 font-medium">Kolom asli</th>
                                                <th className="px-2.5 py-1.5 font-medium">Nilai asli</th>
                                                <th className="px-2.5 py-1.5 font-medium">Nilai akhir</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--haluva-border)]">
                                            {src.raw_fields.map((f) => {
                                                const rawStr = formatTraceVal(f.raw_value);
                                                const finalStr = formatTraceVal(f.final_value);
                                                const changed =
                                                    rawStr !== finalStr && rawStr !== '—' && finalStr !== '—';
                                                return (
                                                    <tr key={`${src.row_id}-${f.column_key}`}>
                                                        <td className="px-2.5 py-1.5">
                                                            <div className="font-medium text-[var(--haluva-text-color)]">
                                                                {f.raw_header}
                                                            </div>
                                                            {f.standard_label !== f.raw_header && (
                                                                <div className="text-[10.5px] text-[var(--haluva-muted-text)]">
                                                                    Standar: {f.standard_label}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-2.5 py-1.5 text-[var(--haluva-muted-text)]">
                                                            {rawStr}
                                                        </td>
                                                        <td
                                                            className={cn(
                                                                'px-2.5 py-1.5 font-medium',
                                                                changed
                                                                    ? 'text-emerald-700'
                                                                    : 'text-[var(--haluva-text-color)]',
                                                            )}
                                                        >
                                                            {finalStr}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
