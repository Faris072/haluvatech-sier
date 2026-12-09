# Flow Diagram — Platform Data Bersama SIER (SIER-04)

## 1. Alur End-to-End Platform (Fase 1 & Fase 2)

```mermaid
flowchart TD
    Start(["Pengguna Mengakses /"]) --> Public["Landing Page (Welcome.tsx)"]
    Public --> Login["POST /login (Sesi Aktif & is_active = true)"]
    Login --> Dashboard["Dashboard (/dashboard)"]

    Dashboard -->|"Admin / TI"| F1["Fondasi Organisasi & RBAC"]
    F1 --> Instansi["Kelola Instansi & Divisi (/instansis, /divisis)"]
    F1 --> Users["Kelola User & Flag can_view_sensitive (/users)"]
    F1 --> Dict["Kamus Data, Versi Template & Kamus Saran (/dictionary)"]
    F1 --> Audit["Lihat Audit Log (/audit-logs)"]

    Dashboard -->|"PIC Divisi / Admin / TI"| Sub["Import CSV atau Form Standar (/submissions)"]
    Dict -.->|"Template Aktif & Kamus Saran"| Sub

    Sub -->|"Upload CSV"| Parse["ParseCSV (UTF-8 BOM, deteksi , atau ;)"]
    Sub -->|"Input Form"| FormRow["Buat ImportBatch 1 Baris (draft)"]
    Parse --> AutoMap["SuggestColumnMapping via Kamus Saran"]
    AutoMap --> Validate["ValidateBatchRows (Cek Wajib, Tipe, Enum, Duplikat Unik)"]
    FormRow --> Validate

    Validate -->|"Ada Error (flagged_rows > 0)"| DraftEdit["Edit Mapping atau Baris Draft (/submissions/{batch})"]
    DraftEdit --> Validate
    Validate -->|"Semua Valid (flagged_rows = 0)"| Submit["POST /submissions/{batch}/submit"]

    Submit --> Reconcile["ReconcileBatch (Exact master_code + Levenshtein >= 0.80)"]
    Reconcile --> Queue["Antrean Rekonsiliasi (/reconciliation)"]

    Queue -->|"Status: clean / approved"| Publish["Publish Parsial / Batch Aman Dependensi (C.4)"]
    Queue -->|"Status: conflict"| Review["PIC Master Review Diff"]
    Review -->|"Minta Klarifikasi"| NeedEv["Status: needs_evidence"]
    NeedEv -->|"PIC Divisi Kirim Bukti"| Review
    Review -->|"Setujui"| Approve["Status: approved"] --> Publish
    Review -->|"Tolak"| Reject["Status: rejected"]

    Publish --> Master["Master Data Resmi (/master-data)"]
    Master --> Recap["Rekap Bulanan Resmi (/recap) & Export CSV (/recap/export)"]
```

---

## 2. Alur Detail Rekonsiliasi, Masking `F.2`, dan Publish `C.4`

```mermaid
flowchart LR
    RowIn["Baris Valid Masuk ReconcileBatch"] --> Exact{"Cocok Exact master_code?"}
    Exact -->|"Ya, tanpa beda nilai"| CleanUpd["operation: update, status: clean"]
    Exact -->|"Ya, ada beda nilai"| ConflictUpd["operation: update, status: conflict + diff_summary"]
    Exact -->|"Tidak"| Fuzzy{"Kemiripan Nama >= 0.80?"}
    Fuzzy -->|"Ya"| ConflictNew["status: conflict + conflict_master_id"]
    Fuzzy -->|"Tidak"| CleanNew["operation: new, status: clean"]

    ConflictUpd --> Mask{"User can_view_sensitive = true?"}
    ConflictNew --> Mask
    Mask -->|"Tidak (F.2)"| Masked["Tampilkan '[Sensitif - perlu pemeriksaan]'"]
    Mask -->|"Ya"| Unmasked["Tampilkan Nilai Asli & Diff"]

    CleanNew --> DepCheck{"Cek Dependensi Induk (C.4)"}
    CleanUpd --> DepCheck
    Masked --> Decision["Aksi PIC Master / PIC Divisi"]
    Unmasked --> Decision
    Decision -->|"Approve"| DepCheck

    DepCheck -->|"Induk Belum Published"| Hold["Tahan Baris (Clean Lain Tetap Jalan)"]
    DepCheck -->|"Induk Tersedia"| FreshCheck{"Freshness Re-check master_records"}
    FreshCheck -->|"Record Baru Ternyata Sudah Ada"| ConflictStale["Ubah ke status: conflict"]
    FreshCheck -->|"Aman"| Upsert["Upsert master_records + master_relations + RecordAudit"]
    Upsert --> Published["status: published & Hitung Status Batch"]
```

---

## 3. Alur Hak Akses per Peran (RBAC)

```mermaid
flowchart TD
    Role{"Peran Pengguna"} --> TI["ti / admin"]
    Role --> PM["pic_master"]
    Role --> PD["pic_divisi"]

    TI -->|"manageInstansi, manageDivisi, manageUsers, manageDictionary, viewAuditLogs"| Full["Kelola Organisasi, User, Kamus Data & Audit"]
    TI -->|"submitData, reconcileData, viewMasterData, viewRecap"| OpsAll["Semua Fitur Operasional Data"]

    PM -->|"reconcileData (scoped instansi)"| PMOps["Review Konflik, Minta Bukti, Approve/Reject, Publish"]
    PM -->|"viewMasterData, viewRecap"| PMView["Lihat Master Data & Rekap Instansi"]

    PD -->|"submitData (scoped divisi)"| PDOps["Import CSV, Form Standar, Edit Draft, Kirim Bukti Klarifikasi"]
    PD -->|"viewMasterData, viewRecap"| PDView["Lihat Master Data & Rekap Instansi"]
```