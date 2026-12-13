import {
    Button as HaluvaButton,
    Skeleton as HaluvaSkeleton,
    Text as HaluvaText,
} from '@haluvatech/design-system/react';
import { Link } from '@inertiajs/react';
import {
    AlertTriangle,
    Download,
    ExternalLink,
    FileSpreadsheet,
    FileText,
    Image as ImageIcon,
    RefreshCw,
    RotateCw,
    X,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { cn } from '@/lib/utils';
import type { ImportBatch } from '@/types';

interface PreviewColumn {
    key: string;
    label: string;
}

interface PreviewRow {
    id: number;
    row_number: number;
    cells: Record<string, unknown>;
    validation_status: string;
    reconciliation_status: string;
    validation_errors?: string[];
}

interface PreviewSheet {
    name: string;
    headers: string[];
    rows: string[][];
}

interface PreviewPayload {
    batch_id: number;
    file_name: string;
    file_mime: string;
    viewer_type: 'pdf' | 'image' | 'spreadsheet';
    has_original_file: boolean;
    file_url: string;
    download_url: string;
    source_type: string;
    period_month: string;
    status: string;
    total_rows: number;
    preview_rows: number;
    columns: PreviewColumn[];
    rows: PreviewRow[];
    sheets?: PreviewSheet[];
}

interface DocumentPreviewPanelProps {
    batch: ImportBatch;
    onClose: () => void;
}

const MIN_DISPLAY_ROWS = 32;
const MIN_DISPLAY_COLS = 7;

function columnLetter(index: number): string {
    let label = '';
    let n = index;
    while (n >= 0) {
        label = String.fromCharCode((n % 26) + 65) + label;
        n = Math.floor(n / 26) - 1;
    }
    return label;
}

function formatCellValue(val: unknown): string {
    if (val === undefined || val === null) return '';
    if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
}

export function DocumentPreviewPanel({ batch, onClose }: DocumentPreviewPanelProps) {
    const [data, setData] = useState<PreviewPayload | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [activeSheetIdx, setActiveSheetIdx] = useState(0);
    const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
    const [zoom, setZoom] = useState(100);
    const [rotation, setRotation] = useState(0);

    const loadPreview = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/division-uploads/${batch.id}/preview`, {
                headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                credentials: 'same-origin',
            });
            if (!res.ok) {
                throw new Error(
                    res.status === 403
                        ? 'Anda tidak memiliki akses untuk melihat isi dokumen ini.'
                        : 'Gagal memuat dokumen. Silakan coba lagi.',
                );
            }
            const json = (await res.json()) as PreviewPayload;
            setData(json);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Gagal memuat dokumen.');
        } finally {
            setLoading(false);
        }
    }, [batch.id]);

    useEffect(() => {
        setActiveSheetIdx(0);
        setSelectedCell({ row: 0, col: 0 });
        setZoom(100);
        setRotation(0);
        void loadPreview();
    }, [loadPreview]);

    const viewerType = data?.viewer_type ?? 'spreadsheet';

    // Normalize spreadsheet data into unified sheets structure (whether real multi-sheet XLSX or CSV/Form)
    const sheets = useMemo<PreviewSheet[]>(() => {
        if (!data) return [];
        if (data.sheets && data.sheets.length > 0) {
            return data.sheets;
        }
        const headers = data.columns.map((c) => c.label);
        const rows = data.rows.map((r) =>
            data.columns.map((c) => formatCellValue(r.cells[c.key])),
        );
        const sheetName = data.file_name
            ? data.file_name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Sheet1'
            : 'Sheet1';
        return [{ name: sheetName, headers, rows }];
    }, [data]);

    const activeSheet = sheets[Math.min(activeSheetIdx, Math.max(0, sheets.length - 1))] ?? null;

    const totalCols = Math.max(activeSheet?.headers.length ?? 0, MIN_DISPLAY_COLS);
    const totalDataRows = Math.max(activeSheet?.rows.length ?? 0, MIN_DISPLAY_ROWS - 1);

    const selectedCellRef = `${columnLetter(selectedCell.col)}${selectedCell.row + 1}`;
    const selectedCellValue = useMemo(() => {
        if (!activeSheet) return '';
        if (selectedCell.row === 0) {
            return activeSheet.headers[selectedCell.col] ?? '';
        }
        return activeSheet.rows[selectedCell.row - 1]?.[selectedCell.col] ?? '';
    }, [activeSheet, selectedCell]);

    const title = data?.file_name || batch.file_name || 'Input Form Standar';
    const downloadUrl = data?.download_url ?? `/division-uploads/${batch.id}/file?download=1`;
    const fileUrl = data?.file_url ?? `/division-uploads/${batch.id}/file`;

    const HeaderIcon =
        viewerType === 'pdf' ? FileText : viewerType === 'image' ? ImageIcon : FileSpreadsheet;

    return (
        <div className="flex h-full min-h-0 flex-col bg-[var(--haluva-color-surface)]">
            {/* Clean 56px Top Bar aligned with Brand & App Header */}
            <div className="haluva-shell__work-area-header">
                <div className="flex min-w-0 items-center gap-2">
                    <HeaderIcon
                        className={cn(
                            'h-4 w-4 shrink-0',
                            viewerType === 'spreadsheet'
                                ? 'text-[var(--haluva-color-primary-600)]'
                                : viewerType === 'pdf'
                                  ? 'text-rose-600'
                                  : 'text-sky-600',
                        )}
                    />
                    <span
                        className="truncate text-[13.5px] font-medium text-[var(--haluva-color-text)]"
                        title={title}
                    >
                        {title}
                    </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                    {!loading && !error && (viewerType === 'spreadsheet' || viewerType === 'image') && (
                        <div className="mr-1 flex items-center rounded-[var(--haluva-radius-md)] border border-[var(--haluva-color-border)] bg-[var(--haluva-color-surface)]">
                            <button
                                type="button"
                                onClick={() => setZoom((z) => Math.max(60, z - 10))}
                                title="Perkecil"
                                aria-label="Perkecil"
                                className="inline-flex h-7 w-7 items-center justify-center text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                            >
                                <ZoomOut className="h-3.5 w-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setZoom(100)}
                                title="Reset zoom ke 100%"
                                className="h-7 min-w-[44px] border-x border-[var(--haluva-color-border)] px-1.5 text-[11.5px] font-medium tabular-nums text-[var(--haluva-color-text)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)]"
                            >
                                {zoom}%
                            </button>
                            <button
                                type="button"
                                onClick={() => setZoom((z) => Math.min(200, z + 10))}
                                title="Perbesar"
                                aria-label="Perbesar"
                                className="inline-flex h-7 w-7 items-center justify-center text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                            >
                                <ZoomIn className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    )}

                    {!loading && !error && viewerType === 'image' && (
                        <button
                            type="button"
                            onClick={() => setRotation((r) => (r + 90) % 360)}
                            title="Putar 90°"
                            aria-label="Putar 90 derajat"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--haluva-radius-md)] text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                        >
                            <RotateCw className="h-4 w-4" />
                        </button>
                    )}

                    <a
                        href={downloadUrl}
                        download
                        title="Unduh dokumen"
                        aria-label="Unduh dokumen"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--haluva-radius-md)] text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                    >
                        <Download className="h-4 w-4" />
                    </a>

                    <Link
                        href={`/submissions/${batch.id}`}
                        title="Buka halaman detail pengajuan"
                        aria-label="Buka halaman detail pengajuan"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--haluva-radius-md)] text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                    >
                        <ExternalLink className="h-4 w-4" />
                    </Link>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Tutup panel dokumen"
                        title="Tutup"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--haluva-radius-md)] text-[var(--haluva-color-text-muted)] transition-colors hover:bg-[var(--haluva-color-surface-subtle)] hover:text-[var(--haluva-color-text)]"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Excel Formula Bar (only for spreadsheet mode) */}
            {!loading && !error && viewerType === 'spreadsheet' && activeSheet && (
                <div className="flex h-8 shrink-0 items-center border-b border-[#e5e7eb] bg-[var(--haluva-color-surface)] text-[12px]">
                    <div className="flex h-full w-14 shrink-0 items-center justify-center border-r border-[#e5e7eb] font-medium tabular-nums text-[var(--haluva-color-text-muted)]">
                        {selectedCellRef}
                    </div>
                    <div className="flex h-full w-9 shrink-0 items-center justify-center border-r border-[#e5e7eb] font-serif text-[12px] italic text-[var(--haluva-color-text-muted)]">
                        fx
                    </div>
                    <div
                        className="min-w-0 flex-1 truncate px-3 text-[var(--haluva-color-text)]"
                        title={selectedCellValue}
                    >
                        {selectedCellValue}
                    </div>
                </div>
            )}

            {/* Full-Height Document Canvas */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {loading ? (
                    <div className="space-y-2.5 p-5">
                        <HaluvaSkeleton className="h-8 w-full" />
                        <HaluvaSkeleton className="h-7 w-full" />
                        <HaluvaSkeleton className="h-7 w-full" />
                        <HaluvaSkeleton className="h-7 w-full" />
                        <HaluvaSkeleton className="h-7 w-full" />
                        <HaluvaSkeleton className="h-7 w-full" />
                    </div>
                ) : error ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                        <AlertTriangle className="h-8 w-8 text-[var(--haluva-color-danger-500)]" />
                        <HaluvaText variant="body" muted>
                            {error}
                        </HaluvaText>
                        <HaluvaButton size="md" variant="secondary" onClick={() => void loadPreview()}>
                            <RefreshCw className="h-4 w-4" />
                            Muat Ulang
                        </HaluvaButton>
                    </div>
                ) : viewerType === 'pdf' && data?.has_original_file ? (
                    <iframe
                        src={fileUrl}
                        title={title}
                        className="h-full w-full flex-1 border-0 bg-[#f3f4f6]"
                    />
                ) : viewerType === 'image' && data?.has_original_file ? (
                    <div className="flex flex-1 items-start justify-center overflow-auto bg-[#f3f4f6] p-6">
                        <div className="rounded-xl bg-white p-2 shadow-sm ring-1 ring-black/5">
                            <img
                                src={fileUrl}
                                alt={title}
                                style={{
                                    width: `${zoom}%`,
                                    maxWidth: zoom <= 100 ? '100%' : 'none',
                                    transform: `rotate(${rotation}deg)`,
                                    transition: 'transform 150ms ease',
                                }}
                                className="block rounded-lg"
                            />
                        </div>
                    </div>
                ) : activeSheet ? (
                    <>
                        <div className="min-h-0 flex-1 overflow-auto bg-white">
                            <table
                                className="w-max min-w-full border-collapse text-left select-text"
                                style={{ fontSize: `${Math.round((12.5 * zoom) / 100)}px` }}
                            >
                                <thead className="sticky top-0 z-10">
                                    {/* Column letters row: A, B, C, ... */}
                                    <tr className="bg-[#f8fafc]">
                                        <th className="sticky left-0 z-20 h-6 w-11 min-w-[44px] border-r border-b border-[#e5e7eb] bg-[#f8fafc]" />
                                        {Array.from({ length: totalCols }).map((_, cIdx) => {
                                            const isColActive = selectedCell.col === cIdx;
                                            return (
                                                <th
                                                    key={cIdx}
                                                    className={cn(
                                                        'h-6 min-w-[130px] border-r border-b border-[#e5e7eb] px-2.5 text-center text-[11px] font-medium select-none',
                                                        isColActive
                                                            ? 'bg-[#e6f4ec] text-[#146c43]'
                                                            : 'text-[#64748b]',
                                                    )}
                                                >
                                                    {columnLetter(cIdx)}
                                                </th>
                                            );
                                        })}
                                    </tr>
                                </thead>
                                <tbody>
                                    {/* Row 1: Document Header Row (Excel styled SIER Green) */}
                                    <tr>
                                        <td
                                            className={cn(
                                                'sticky left-0 z-10 h-8 w-11 border-r border-b border-[#e5e7eb] text-center text-[11px] tabular-nums select-none',
                                                selectedCell.row === 0
                                                    ? 'bg-[#e6f4ec] font-semibold text-[#146c43]'
                                                    : 'bg-[#f8fafc] text-[#64748b]',
                                            )}
                                        >
                                            1
                                        </td>
                                        {Array.from({ length: totalCols }).map((_, cIdx) => {
                                            const headerText = activeSheet.headers[cIdx] ?? '';
                                            const hasHeader = cIdx < activeSheet.headers.length;
                                            const isSelected =
                                                selectedCell.row === 0 && selectedCell.col === cIdx;
                                            return (
                                                <td
                                                    key={cIdx}
                                                    onClick={() => setSelectedCell({ row: 0, col: cIdx })}
                                                    className={cn(
                                                        'h-8 max-w-[260px] cursor-cell truncate border-r border-b px-2.5 font-semibold whitespace-nowrap',
                                                        hasHeader
                                                            ? 'border-[#1f7a51]/40 bg-[#146c43] text-white'
                                                            : 'border-[#e5e7eb] bg-white text-[#0f172a]',
                                                        isSelected &&
                                                            'ring-2 ring-inset ring-[#10b981]',
                                                    )}
                                                    title={headerText}
                                                >
                                                    {headerText}
                                                </td>
                                            );
                                        })}
                                    </tr>

                                    {/* Data Rows + Filler Rows so the sheet fills the canvas */}
                                    {Array.from({ length: totalDataRows }).map((_, rIdx) => {
                                        const rowCells = activeSheet.rows[rIdx];
                                        const isDataRow = rIdx < activeSheet.rows.length;
                                        const isZebra = isDataRow && rIdx % 2 === 1;
                                        const excelRowNum = rIdx + 2;
                                        const isRowActive = selectedCell.row === rIdx + 1;
                                        return (
                                            <tr key={rIdx}>
                                                <td
                                                    className={cn(
                                                        'sticky left-0 z-10 h-7 w-11 border-r border-b border-[#e5e7eb] text-center text-[11px] tabular-nums select-none',
                                                        isRowActive
                                                            ? 'bg-[#e6f4ec] font-semibold text-[#146c43]'
                                                            : 'bg-[#f8fafc] text-[#64748b]',
                                                    )}
                                                >
                                                    {excelRowNum}
                                                </td>
                                                {Array.from({ length: totalCols }).map((__, cIdx) => {
                                                    const val = rowCells?.[cIdx] ?? '';
                                                    const isSelected =
                                                        selectedCell.row === rIdx + 1 &&
                                                        selectedCell.col === cIdx;
                                                    return (
                                                        <td
                                                            key={cIdx}
                                                            onClick={() =>
                                                                setSelectedCell({
                                                                    row: rIdx + 1,
                                                                    col: cIdx,
                                                                })
                                                            }
                                                            className={cn(
                                                                'h-7 max-w-[280px] cursor-cell truncate border-r border-b border-[#e5e7eb] px-2.5 whitespace-nowrap text-[#1e293b]',
                                                                isZebra ? 'bg-[#f1f7f4]/60' : 'bg-white',
                                                                isSelected &&
                                                                    'relative z-[1] ring-2 ring-inset ring-[#146c43]',
                                                            )}
                                                            title={val}
                                                        >
                                                            {val}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        {/* Excel Bottom Sheet Tab Bar */}
                        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-[#e5e7eb] bg-[#f8fafc] px-2.5">
                            <div className="flex items-center gap-1 overflow-x-auto">
                                {sheets.map((sheet, idx) => (
                                    <button
                                        key={`${sheet.name}-${idx}`}
                                        type="button"
                                        onClick={() => {
                                            setActiveSheetIdx(idx);
                                            setSelectedCell({ row: 0, col: 0 });
                                        }}
                                        className={cn(
                                            'rounded-[var(--haluva-radius-sm)] px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors',
                                            idx === activeSheetIdx
                                                ? 'bg-white text-[#146c43] shadow-2xs ring-1 ring-[#e2e8f0]'
                                                : 'text-[#64748b] hover:text-[#0f172a]',
                                        )}
                                    >
                                        {sheet.name}
                                    </button>
                                ))}
                            </div>
                            {data && data.total_rows > data.preview_rows && (
                                <span className="shrink-0 text-[11px] text-[#64748b]">
                                    {data.preview_rows} dari {data.total_rows} baris
                                </span>
                            )}
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
