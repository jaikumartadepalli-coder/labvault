# LabVault — QR-Based Lab Equipment & Library Asset Lifecycle System

A full-stack, real-time campus lab equipment and library asset lifecycle management platform built with **React (Vite + Tailwind CSS + Lucide Icons)**, **FastAPI (Async SQLAlchemy + WebSockets)**, and **MySQL** (with automatic SQLite fallback for frictionless local development).

---

## Key Features

- **Real-Time Live Sync (WebSockets `/ws`):** Instant updates across all connected Student, Lab Assistant, and Admin sessions for inventory counts, reservations, FIFO waitlist promotions, loan handovers, and fine waivers.
- **Cryptographic Dual-QR Handshake:**
  - Every physical asset carries a permanent HMAC-SHA256 signed `asset_qr_token` (`LV1:ASSET:...`).
  - Every student dashboard generates a time-bound HMAC-SHA256 `user_qr_token` (`LV1:USER:...`) rotating every **60 seconds** with a live countdown bar to block screenshot spoofing.
  - Checkouts execute inside an ACID database transaction with row-level locking (`SELECT ... FOR UPDATE` on MySQL InnoDB) to prevent double-booking.
- **Composite Hardware Kits:** Parent-child BOM support (e.g., *IoT Starter Kit* with ESP32, Breadboard, DHT11, USB Cable) requiring sub-component verification on return. Damaged/missing parts automatically route the unit to maintenance instead of available stock.
- **FIFO Waitlist & Automated Fines:** Out-of-stock assets support FIFO waitlists that automatically promote #1 in queue to an active reservation on intact return. Overdue fines compute dynamically from category rules (`loan_duration_hours`, `daily_fine_rate`).
- **Presigned-Style Condition Photo Storage:** `POST /api/uploads/presign` issues short-lived signed upload URLs (`PUT /api/uploads/direct/{token}`) backed by `uploads/` and abstracted via `StorageBackend` in `backend/app/storage.py` for drop-in AWS S3 / Cloudinary replacement.
- **Immutable Audit Logs:** Append-only `audit_logs` table storing actor ID, role, timestamp, and before/after JSON snapshots for every state transition.

---

## Project Structure

```text
├── docker-compose.yml          # MySQL 8.0 service
├── README.md
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   ├── uploads/                # Condition photo storage
│   └── app/
│       ├── main.py             # FastAPI entrypoint, CORS, /uploads, /ws
│       ├── config.py           # Pydantic settings
│       ├── database.py         # Async MySQL engine + clean SQLite fallback
│       ├── models.py           # SQLAlchemy 2.0 ORM schema
│       ├── schemas.py          # Pydantic v2 request/response schemas
│       ├── security.py         # JWT, bcrypt, RBAC guards, Dual-QR HMAC-SHA256
│       ├── storage.py          # Presigned-style upload backend
│       ├── ws.py               # WebSocket ConnectionManager
│       ├── audit.py            # Append-only audit log helper
│       ├── seed.py             # Campus equipment, books, loans & demo users
│       └── routers/            # auth, assets, loans, fines, uploads, audit
└── frontend/
    ├── package.json
    ├── vite.config.js          # Proxies /api, /uploads, /ws to FastAPI
    └── src/
        ├── App.jsx             # Auth, WebSocket live sync, role routing
        ├── api.js              # Fetch client + presigned upload helper
        └── components/
            ├── AuthPage.jsx
            ├── StudentDashboard.jsx
            ├── DynamicUserQrPass.jsx
            ├── AssistantKiosk.jsx
            ├── QrCameraScanner.jsx
            ├── AdminConsole.jsx
            └── QrLabelModal.jsx
```

---

## Quick Setup

### 1. Database (MySQL via Docker, or Automatic SQLite Fallback)
```bash
docker-compose up -d
```
Configure `backend/.env` (copy from `backend/.env.example`). If MySQL is not running locally and `ALLOW_SQLITE_FALLBACK=true`, the backend falls back cleanly to `labvault_fallback.db` and automatically creates tables + seed data on startup.

### 2. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:5173` in your browser.

---

## Seeded Demo Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| **Student** | `student@campus.edu` | `Student@123` |
| **Student (Secondary)** | `ananya@campus.edu` | `Student@123` |
| **Lab Assistant** | `assistant@campus.edu` | `Assist@123` |
| **Admin** | `admin@campus.edu` | `Admin@123` |
