import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

const MONTH_NAMES_ID = [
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

export function formatPeriodMonth(ym?: string | null): string {
    if (!ym) return '—';
    const parts = ym.trim().split('-');
    if (parts.length !== 2) return ym;
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        return ym;
    }
    return `${MONTH_NAMES_ID[month - 1]} ${year}`;
}

export function formatNumberID(val?: number | string | null): string {
    if (val === null || val === undefined || val === '') return '—';
    const num = typeof val === 'number' ? val : Number(val);
    if (Number.isNaN(num)) return String(val);
    return new Intl.NumberFormat('id-ID').format(num);
}

export function formatCurrencyID(val?: number | string | null): string {
    if (val === null || val === undefined || val === '') return '—';
    const num = typeof val === 'number' ? val : Number(val);
    if (Number.isNaN(num)) return String(val);
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0,
    }).format(num);
}

export function formatDateID(val?: string | Date | null, withTime = false): string {
    if (!val) return '—';
    const date = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(date.getTime())) return String(val);
    return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
}
