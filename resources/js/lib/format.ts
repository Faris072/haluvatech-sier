const INDONESIAN_MONTHS = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
];

/**
 * Formats "YYYY-MM" into Indonesian month-year, e.g. "2026-12" -> "Desember 2026".
 */
export function formatPeriodMonth(period?: string | null): string {
    if (!period) return '—';
    const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
    if (!match) return period;
    const year = match[1];
    const monthIndex = Number(match[2]) - 1;
    const monthName = INDONESIAN_MONTHS[monthIndex];
    return monthName ? `${monthName} ${year}` : period;
}

export function formatNumber(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') return '0';
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return String(value);
    return new Intl.NumberFormat('id-ID').format(num);
}

export function formatCurrencyIDR(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') return 'Rp 0';
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return String(value);
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0,
    }).format(num);
}

export function formatDateTime(iso?: string | null): string {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}
