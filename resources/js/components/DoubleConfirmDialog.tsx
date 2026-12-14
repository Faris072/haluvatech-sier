import { Button as HaluvaButton, Checkbox as HaluvaCheckbox, Input as HaluvaInput } from '@haluvatech/design-system/react';
import { AlertTriangle, Archive, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

interface DoubleConfirmDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    mode: 'archive' | 'delete';
    title: string;
    itemLabel: string;
    warningMessage: string;
    usageCount?: number;
    expectedText?: string;
    confirmLabel: string;
    processing?: boolean;
    onConfirm: (payload: { confirm_understood?: boolean; confirm_code?: string }) => void;
}

export function DoubleConfirmDialog({
    open,
    onOpenChange,
    mode,
    title,
    itemLabel,
    warningMessage,
    usageCount = 0,
    expectedText = '',
    confirmLabel,
    processing = false,
    onConfirm,
}: DoubleConfirmDialogProps) {
    const [understood, setUnderstood] = useState(false);
    const [typedText, setTypedText] = useState('');

    useEffect(() => {
        if (open) {
            setUnderstood(false);
            setTypedText('');
        }
    }, [open]);

    const isArchive = mode === 'archive';
    const canConfirm = isArchive
        ? understood
        : expectedText.trim() !== '' && typedText.trim() === expectedText.trim();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        {isArchive ? (
                            <Archive className="size-5 text-amber-600" aria-hidden="true" />
                        ) : (
                            <Trash2 className="size-5 text-red-600" aria-hidden="true" />
                        )}
                        <span>{title}</span>
                    </DialogTitle>
                    <DialogDescription>
                        Target: <strong className="text-foreground">{itemLabel}</strong>
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div
                        role="alert"
                        className={
                            isArchive
                                ? 'rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950'
                                : 'rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-950'
                        }
                    >
                        <div className="flex items-start gap-2.5">
                            <AlertTriangle
                                className={
                                    isArchive
                                        ? 'mt-0.5 size-4 shrink-0 text-amber-600'
                                        : 'mt-0.5 size-4 shrink-0 text-red-600'
                                }
                                aria-hidden="true"
                            />
                            <div className="space-y-1">
                                <p className="font-semibold">{isArchive ? 'Peringatan Pengarsipan' : 'Peringatan Penghapusan Permanen'}</p>
                                <p className="text-xs leading-relaxed">{warningMessage}</p>
                                {usageCount > 0 && (
                                    <p className="text-xs font-medium">
                                        Jumlah data/riwayat terkait yang ditemukan: <strong>{usageCount}</strong>
                                    </p>
                                )}
                            </div>
                        </div>
                    </div>

                    {isArchive ? (
                        <HaluvaCheckbox
                            checked={understood}
                            onChange={(e) => setUnderstood(e.target.checked)}
                            label="Saya memahami konsekuensi pengarsipan ini dan ingin melanjutkan."
                        />
                    ) : (
                        <div className="space-y-1.5">
                            <HaluvaInput
                                id="double-confirm-input"
                                label={`Ketik "${expectedText}" untuk mengonfirmasi`}
                                value={typedText}
                                onChange={(e) => setTypedText(e.target.value)}
                                placeholder={expectedText}
                                autoComplete="off"
                            />
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <HaluvaButton variant="secondary" onClick={() => onOpenChange(false)} disabled={processing}>
                        Batal
                    </HaluvaButton>
                    <HaluvaButton
                        variant={isArchive ? 'primary' : 'destructive'}
                        className={isArchive ? 'bg-amber-600 hover:bg-amber-700 text-white' : undefined}
                        disabled={!canConfirm || processing}
                        onClick={() =>
                            onConfirm(
                                isArchive
                                    ? { confirm_understood: true }
                                    : { confirm_code: typedText.trim() },
                            )
                        }
                    >
                        {processing ? 'Memproses...' : confirmLabel}
                    </HaluvaButton>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
