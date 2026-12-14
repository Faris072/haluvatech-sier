import type { VariantProps } from 'class-variance-authority';
import type { badgeVariants } from '@/components/ui/badge';
import type { AuditLog, BatchStatus, ReconciliationStatus, RowValidationStatus } from '@/types';

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

export interface StatusMeta {
    label: string;
    variant: BadgeVariant;
    meaning: string;
}

export const BATCH_STATUS_META: Record<BatchStatus, StatusMeta> = {
    draft: {
        label: 'Draf',
        variant: 'secondary',
        meaning: 'Belum dikirim',
    },
    submitted: {
        label: 'Menunggu Pemeriksaan',
        variant: 'info',
        meaning: 'Sudah dikirim ke PIC Master, belum mulai diperiksa',
    },
    partially_published: {
        label: 'Terbit Sebagian',
        variant: 'teal',
        meaning: 'Sebagian baris sudah terbit, sebagian masih perlu penyelesaian',
    },
    published: {
        label: 'Terbit',
        variant: 'published',
        meaning: 'Sudah tersedia sebagai data bersama',
    },
    rejected: {
        label: 'Ditolak',
        variant: 'destructive',
        meaning: 'Ditolak pada pemeriksaan',
    },
};

export const ROW_VALIDATION_META: Record<RowValidationStatus, StatusMeta> = {
    valid: {
        label: 'Lolos Validasi',
        variant: 'successLight',
        meaning: 'Memenuhi aturan templat',
    },
    flagged: {
        label: 'Perlu Diperbaiki',
        variant: 'destructive',
        meaning: 'Belum lolos validasi awal',
    },
};

export const RECONCILIATION_STATUS_META: Record<ReconciliationStatus, StatusMeta> = {
    pending: {
        label: 'Menunggu Pemeriksaan',
        variant: 'info',
        meaning: 'Sudah dikirim ke PIC Master',
    },
    clean: {
        label: 'Tanpa Konflik',
        variant: 'successLight',
        meaning: 'Tidak ditemukan konflik',
    },
    conflict: {
        label: 'Konflik',
        variant: 'orange',
        meaning: 'Membutuhkan keputusan',
    },
    needs_evidence: {
        label: 'Menunggu Bukti',
        variant: 'warning',
        meaning: 'Membutuhkan dokumen pendukung',
    },
    approved: {
        label: 'Disetujui',
        variant: 'success',
        meaning: 'Siap diterbitkan',
    },
    rejected: {
        label: 'Ditolak',
        variant: 'destructive',
        meaning: 'Tidak diterbitkan ke data bersama',
    },
    published: {
        label: 'Terbit',
        variant: 'published',
        meaning: 'Sudah tersedia sebagai data bersama',
    },
};

export function getBatchStatusMeta(status: string): StatusMeta {
    return (
        BATCH_STATUS_META[status as BatchStatus] ?? {
            label: status,
            variant: 'secondary',
            meaning: status,
        }
    );
}

export function getRowValidationMeta(status: string): StatusMeta {
    return (
        ROW_VALIDATION_META[status as RowValidationStatus] ?? {
            label: status,
            variant: 'secondary',
            meaning: status,
        }
    );
}

export function getReconciliationStatusMeta(status: string): StatusMeta {
    return (
        RECONCILIATION_STATUS_META[status as ReconciliationStatus] ?? {
            label: status,
            variant: 'outline',
            meaning: status,
        }
    );
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
    'auth.login': 'Masuk ke sistem',
    'auth.logout': 'Keluar dari sistem',
    'profile.updated': 'Memperbarui profil akun',
    'profile.password_updated': 'Mengubah kata sandi akun',
    'user.created': 'Menambahkan pengguna baru',
    'user.updated': 'Memperbarui data pengguna',
    'user.deactivated': 'Menonaktifkan akun pengguna',
    'instansi.created': 'Menambahkan kawasan atau instansi',
    'instansi.updated': 'Memperbarui data kawasan atau instansi',
    'divisi.created': 'Menambahkan divisi baru',
    'divisi.updated': 'Memperbarui data divisi',
    'tenant.created': 'Menambahkan data tenant',
    'tenant.updated': 'Memperbarui data tenant',
    'kavling.created': 'Menambahkan data kavling',
    'kavling.updated': 'Memperbarui data kavling',
    'dictionary_template.created': 'Membuat versi templat dokumen baru',
    'dictionary_template.updated': 'Memperbarui informasi templat dokumen',
    'dictionary_template.activated': 'Mengaktifkan templat data',
    'dictionary_template.cloned': 'Menyalin templat ke versi baru',
    'dictionary_template.deleted': 'Menghapus versi templat dokumen',
    'dictionary_column.created': 'Menambahkan kolom pada templat dokumen',
    'dictionary_column.updated': 'Memperbarui kolom pada templat dokumen',
    'dictionary_column.deleted': 'Menghapus kolom dari templat dokumen',
    'dictionary_category.created': 'Menambahkan kategori kolom standar',
    'suggestion.created': 'Menambahkan aturan kamus data',
    'suggestion.updated': 'Memperbarui aturan kamus data',
    'suggestion.approved': 'Menyetujui aturan kamus data',
    'suggestion.rejected': 'Menolak aturan kamus data',
    'suggestion.disabled': 'Menonaktifkan aturan kamus data',
    'suggestion.merged': 'Menggabungkan aturan kamus data',
    'suggestion.status_updated': 'Mengubah status aturan kamus data',
    'suggestion.deleted': 'Menghapus aturan kamus data',
    'recap.send_reminders': 'Mengirim pengingat pengajuan data',
    'submission.created': 'Mengunggah laporan pengajuan baru',
    'submission.submitted': 'Mengirim pengajuan ke pemeriksaan',
    'reconciliation.request_evidence': 'Meminta dokumen bukti kepada PIC Divisi',
    'reconciliation.submit_evidence': 'Mengunggah bukti klarifikasi',
    'reconciliation.approved': 'Menyetujui baris data untuk diterbitkan',
    'reconciliation.rejected': 'Menolak baris data pada rekonsiliasi',
    'reconciliation.corrected': 'Memperbarui nilai data pada rekonsiliasi',
    'reconciliation.published': 'Menerbitkan data ke data bersama',
    'submission_row.division_updated': 'Penyesuaian nilai oleh PIC Divisi (Draf)',
    'submission_row.auto_standardized': 'Standardisasi otomatis sesuai kamus',
    'submission_row.request_evidence': 'Meminta bukti klarifikasi kepada PIC Divisi',
    'submission_row.evidence_submitted': 'Mengunggah bukti klarifikasi',
    'submission_row.approved': 'Menyetujui baris data untuk diterbitkan',
    'submission_row.rejected': 'Menolak baris data pada rekonsiliasi',
    'submission_row.corrected': 'Memperbarui nilai baris pada rekonsiliasi',
    'submission_row.published': 'Menerbitkan baris data ke data bersama',
    'submission_row.references_reverified': 'Memeriksa ulang kesesuaian Data Referensi',
    'import_batch.submitted': 'Mengirim pengajuan ke pemeriksaan',
    'import_batch.cancelled': 'Membatalkan pengajuan dan mengembalikan ke Draf',
    'import_batch.review_started': 'Memulai pemeriksaan pengajuan',
    'divisi.archived': 'Mengarsipkan divisi',
    'divisi.activated': 'Mengaktifkan kembali divisi',
    'divisi.deleted': 'Menghapus divisi secara permanen',
    'tenant.archived': 'Mengarsipkan tenant',
    'tenant.activated': 'Mengaktifkan kembali tenant',
    'tenant.deleted': 'Menghapus tenant secara permanen',
    'kavling.archived': 'Mengarsipkan kavling',
    'kavling.activated': 'Mengaktifkan kembali kavling',
    'kavling.deleted': 'Menghapus kavling secara permanen',
};

const TARGET_TYPE_LABELS: Record<string, string> = {
    user: 'Pengguna',
    instansi: 'Kawasan / Instansi',
    divisi: 'Divisi',
    tenant: 'Tenant',
    kavling: 'Kavling',
    auth: 'Sesi Masuk',
    profile: 'Profil Akun',
    dictionary_template: 'Templat Dokumen',
    data_dictionary_template: 'Templat Dokumen',
    dictionary_column: 'Kolom Templat',
    data_dictionary_column: 'Kolom Templat',
    dictionary_category: 'Kategori Kolom Standar',
    suggestion_dictionary: 'Kamus Data',
    period_reminder: 'Pengingat Periode',
    import_batch: 'Pengajuan Laporan',
    submission_row: 'Baris Pengajuan',
    master_record: 'Data Bersama',
};

export function formatAuditActionLabel(action: string): string {
    if (AUDIT_ACTION_LABELS[action]) {
        return AUDIT_ACTION_LABELS[action];
    }
    const normalized = action.replace(/[._]/g, ' ').trim();
    return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : 'Aktivitas sistem';
}

export function formatAuditTargetLabel(targetType: string, targetId?: number | null): string {
    const label = TARGET_TYPE_LABELS[targetType] ?? targetType.replace(/_/g, ' ');
    return targetId ? `${label} #${targetId}` : label;
}

export function formatAuditSummary(log: AuditLog): string {
    const actor = log.actor?.name ?? 'Sistem';
    const actionLabel = formatAuditActionLabel(log.action);
    const target = formatAuditTargetLabel(log.target_type, log.target_id);
    return `${actor} — ${actionLabel} (${target})`;
}
