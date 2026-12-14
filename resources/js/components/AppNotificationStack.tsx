import {
    NotificationStack,
    type Notice,
    type NoticePattern,
} from '@haluvatech/design-system/affect/notification-stack';
import { usePage } from '@inertiajs/react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { SharedProps } from '@/types';

type NoticeTone = 'success' | 'deleted' | 'danger';

interface ManagedNotice extends Notice {
    tone: NoticeTone;
    durationMs: number;
}

type Listener = (items: ManagedNotice[]) => void;

const store: {
    items: ManagedNotice[];
    listeners: Set<Listener>;
    seq: number;
} = {
    items: [],
    listeners: new Set(),
    seq: 0,
};

function emit() {
    const snapshot = [...store.items];
    store.listeners.forEach((fn) => fn(snapshot));
}

export function pushAppNotice(input: {
    title: string;
    text: string;
    badge?: string;
    tone?: NoticeTone;
    pattern?: NoticePattern;
    durationMs?: number;
    action?: Notice['action'];
}) {
    const id = `sier-notice-${Date.now()}-${++store.seq}`;
    const tone: NoticeTone = input.tone ?? 'success';
    const next: ManagedNotice = {
        id,
        title: input.title,
        text: input.text,
        badge: input.badge,
        pattern: input.pattern ?? (tone === 'danger' ? 'rays' : tone === 'deleted' ? 'grid' : 'orbit'),
        action: input.action,
        tone,
        durationMs: input.durationMs ?? (tone === 'danger' ? 6500 : 4500),
    };
    // Prepend newest notice to top of stack, cap at 5 active notices
    store.items = [next, ...store.items].slice(0, 5);
    emit();
}

function removeNotice(id: string) {
    const prevLen = store.items.length;
    store.items = store.items.filter((n) => n.id !== id);
    if (store.items.length !== prevLen) {
        emit();
    }
}

function classifySuccessMessage(msg: string): {
    title: string;
    badge: string;
    tone: NoticeTone;
    pattern: NoticePattern;
} {
    const lower = msg.toLowerCase();
    if (lower.includes('dihapus') || lower.includes('hapus')) {
        return { title: 'Berhasil dihapus', badge: 'Dihapus', tone: 'deleted', pattern: 'grid' };
    }
    if (lower.includes('dinonaktifkan')) {
        return { title: 'Berhasil dinonaktifkan', badge: 'Dinonaktifkan', tone: 'deleted', pattern: 'grid' };
    }
    if (lower.includes('ditolak')) {
        return { title: 'Usulan ditolak', badge: 'Ditolak', tone: 'deleted', pattern: 'grid' };
    }
    if (lower.includes('digabung')) {
        return { title: 'Aturan digabungkan', badge: 'Berhasil', tone: 'success', pattern: 'orbit' };
    }
    if (lower.includes('diterbitkan') || lower.includes('dipublikasikan')) {
        return { title: 'Data diterbitkan', badge: 'Terbit', tone: 'success', pattern: 'orbit' };
    }
    if (lower.includes('disetujui')) {
        return { title: 'Berhasil disetujui', badge: 'Disetujui', tone: 'success', pattern: 'orbit' };
    }
    if (lower.includes('diperbarui') || lower.includes('dikoreksi') || lower.includes('diubah')) {
        return { title: 'Perubahan disimpan', badge: 'Diperbarui', tone: 'success', pattern: 'orbit' };
    }
    if (lower.includes('ditambahkan') || lower.includes('dibuat') || lower.includes('diunggah')) {
        return { title: 'Berhasil ditambahkan', badge: 'Berhasil', tone: 'success', pattern: 'orbit' };
    }
    return { title: 'Berhasil', badge: 'Berhasil', tone: 'success', pattern: 'orbit' };
}

function extractFirstError(errors: Record<string, string | string[]> | undefined): string | null {
    if (!errors) return null;
    for (const val of Object.values(errors)) {
        if (typeof val === 'string' && val.trim()) return val.trim();
        if (Array.isArray(val) && val[0]) return String(val[0]).trim();
    }
    return null;
}

export function AppNotificationStack() {
    const page = usePage<SharedProps>();
    const { props, flash } = page;
    const [items, setItems] = useState<ManagedNotice[]>(() => [...store.items]);
    const [paused, setPaused] = useState(false);

    // Deduplicate rapid re-renders of the exact same Inertia flash object
    const lastFlashKeyRef = useRef<string | null>(null);

    useEffect(() => {
        const listener: Listener = (next) => setItems(next);
        store.listeners.add(listener);
        return () => {
            store.listeners.delete(listener);
        };
    }, []);

    const toastMessage = typeof flash?.toast === 'string' && flash.toast.trim() ? flash.toast.trim() : null;
    const statusMessage = typeof props.status === 'string' && props.status.trim() ? props.status.trim() : null;
    const firstError = extractFirstError(props.errors as Record<string, string | string[]> | undefined);

    useEffect(() => {
        const raw = firstError
            ? { kind: 'error' as const, msg: firstError }
            : toastMessage
              ? { kind: 'success' as const, msg: toastMessage }
              : statusMessage
                ? { kind: 'success' as const, msg: statusMessage }
                : null;

        if (!raw) {
            lastFlashKeyRef.current = null;
            return;
        }

        // Use page version + url + message so repeated identical actions across new responses still trigger
        const key = `${raw.kind}::${raw.msg}::${page.url}::${JSON.stringify(flash ?? {})}`;
        if (lastFlashKeyRef.current === key) return;
        lastFlashKeyRef.current = key;

        if (raw.kind === 'error') {
            pushAppNotice({
                title: 'Tindakan belum dapat diproses',
                text: raw.msg,
                badge: 'Gagal',
                tone: 'danger',
                pattern: 'rays',
                durationMs: 6500,
            });
        } else {
            const meta = classifySuccessMessage(raw.msg);
            pushAppNotice({
                title: meta.title,
                text: raw.msg,
                badge: meta.badge,
                tone: meta.tone,
                pattern: meta.pattern,
                durationMs: 4500,
            });
        }
    }, [firstError, toastMessage, statusMessage, page.url, flash]);

    // Auto-dismiss the top notice after its duration (paused while hovered)
    const topNotice = items[0];
    useEffect(() => {
        if (!topNotice || paused) return;
        const timer = window.setTimeout(() => {
            removeNotice(topNotice.id);
        }, topNotice.durationMs);
        return () => window.clearTimeout(timer);
    }, [topNotice?.id, topNotice?.durationMs, paused]);

    const handleDismiss = useCallback((notice: Notice) => {
        // Delay removal slightly so Haluva NotificationStack exit animation completes cleanly
        window.setTimeout(() => {
            removeNotice(notice.id);
        }, 320);
    }, []);

    if (items.length === 0) return null;

    const topTone: NoticeTone = items[0]?.tone ?? 'success';

    return (
        <div
            className="sier-notification-stack pointer-events-none fixed z-[60] w-[320px] max-w-[calc(100vw-2rem)]"
            style={{ right: '16px', bottom: '6px' }}
            data-tone={topTone}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
        >
            <style>{`
                .sier-notification-stack .ui-nsc {
                    pointer-events: auto;
                    width: 100%;
                }
                .sier-notification-stack .ui-nsc__card {
                    box-shadow: 0 10px 24px -8px rgba(15, 23, 42, 0.14), 0 2px 6px -1px rgba(15, 23, 42, 0.06);
                }
                .sier-notification-stack .ui-nsc__body {
                    padding: 7px 10px 8px 12px;
                }
                .sier-notification-stack .ui-nsc__top {
                    margin-bottom: 3px;
                }
                .sier-notification-stack .ui-nsc__badge {
                    font-size: 11px;
                    line-height: 16px;
                    padding: 1px 7px;
                    height: auto;
                    text-transform: none;
                    letter-spacing: normal;
                }
                .sier-notification-stack .ui-nsc__close {
                    width: 24px;
                    height: 24px;
                }
                .sier-notification-stack .ui-nsc__title {
                    font-size: 13px;
                    font-weight: 600;
                    line-height: 18px;
                }
                .sier-notification-stack .ui-nsc__text {
                    font-size: 12px;
                    line-height: 17px;
                    margin-top: 2px;
                }
                .sier-notification-stack .ui-nsc__btn {
                    font-size: 12px;
                    height: 28px;
                    padding: 0 10px;
                    margin-top: 8px;
                }
                .sier-notification-stack[data-tone="success"] .ui-nsc__card[data-depth="0"] {
                    border-color: rgba(20, 108, 67, 0.28);
                }
                .sier-notification-stack[data-tone="success"] .ui-nsc__card[data-depth="0"] .ui-nsc__badge {
                    background: #e6f4ec;
                    color: #146c43;
                    border-color: rgba(20, 108, 67, 0.22);
                }
                .sier-notification-stack[data-tone="deleted"] .ui-nsc__card[data-depth="0"] {
                    border-color: rgba(220, 38, 38, 0.32);
                }
                .sier-notification-stack[data-tone="deleted"] .ui-nsc__card[data-depth="0"] .ui-nsc__badge {
                    background: #fef2f2;
                    color: #b91c1c;
                    border-color: rgba(220, 38, 38, 0.28);
                }
                .sier-notification-stack[data-tone="deleted"] .ui-nsc__card[data-depth="0"] .ui-nsc__text {
                    color: #15803d;
                    font-weight: 500;
                }
                .sier-notification-stack[data-tone="danger"] .ui-nsc__card[data-depth="0"] {
                    border-color: rgba(220, 38, 38, 0.4);
                }
                .sier-notification-stack[data-tone="danger"] .ui-nsc__card[data-depth="0"] .ui-nsc__badge {
                    background: #fee2e2;
                    color: #991b1b;
                    border-color: rgba(220, 38, 38, 0.32);
                }
                .sier-notification-stack[data-tone="danger"] .ui-nsc__card[data-depth="0"] .ui-nsc__title {
                    color: #991b1b;
                }
            `}</style>
            <NotificationStack notices={items} onDismiss={handleDismiss} />
        </div>
    );
}
