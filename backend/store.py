"""Penyimpanan data KosKu di memori.

TIDAK menggunakan database, SQLite, file JSON permanen, atau ORM.
Semua data adalah Python list berisi dictionary. Konsekuensinya:
data kembali ke kondisi awal setiap kali aplikasi di-restart.
"""

import os
import secrets

from werkzeug.security import generate_password_hash


# ---------------------------------------------------------------------------
# DATA AWAL (hardcoded)
# ---------------------------------------------------------------------------

# Kredensial Admin demo tidak ditulis di source/frontend: diambil dari
# environment variable. Password yang tidak diset akan dibuat acak agar
# tidak ada password demo yang ikut terpublikasi bersama kode.
ADMIN_DEMO_EMAIL = os.environ.get("KOSKU_ADMIN_EMAIL")
if not ADMIN_DEMO_EMAIL:
    ADMIN_DEMO_EMAIL = f"admin-{secrets.token_hex(4)}@kosku.local"
    print("[KosKu] KOSKU_ADMIN_EMAIL belum diset; email Admin demo dibuat acak.")

ADMIN_DEMO_PASSWORD = os.environ.get("KOSKU_ADMIN_PASSWORD")
if not ADMIN_DEMO_PASSWORD:
    ADMIN_DEMO_PASSWORD = secrets.token_urlsafe(16)
    print(
        "[KosKu] KOSKU_ADMIN_PASSWORD belum diset. Password Admin demo dibuat acak. "
        "Set KOSKU_ADMIN_EMAIL dan KOSKU_ADMIN_PASSWORD sebelum menjalankan backend "
        "untuk menggunakan akun Admin demo."
    )

# Password Penghuni demo juga tidak ditulis di source; diambil dari
# environment variable. Jika tidak diset, dibuat acak agar tidak ada password
# demo yang ikut terpublikasi bersama kode.
TENANT_DEMO_PASSWORD = os.environ.get("KOSKU_TENANT_PASSWORD")
if not TENANT_DEMO_PASSWORD:
    TENANT_DEMO_PASSWORD = secrets.token_urlsafe(16)
    print(
        "[KosKu] KOSKU_TENANT_PASSWORD belum diset. Password Penghuni demo dibuat acak. "
        "Set KOSKU_TENANT_PASSWORD sebelum menjalankan backend untuk menggunakan "
        "akun Penghuni demo."
    )

# Entitas Room
rooms = [
    {
        "id": 1,
        "room_number": "K-101",
        "type": "Single",
        "price": 800000,
        "facilities": ["Kasur", "Lemari", "WiFi"],
        "status": "occupied",
    },
    {
        "id": 2,
        "room_number": "K-102",
        "type": "Single",
        "price": 800000,
        "facilities": ["Kasur", "Lemari", "WiFi"],
        "status": "available",
    },
    {
        "id": 3,
        "room_number": "K-103",
        "type": "Single",
        "price": 800000,
        "facilities": ["Kasur", "WiFi"],
        "status": "maintenance",
    },
    {
        "id": 4,
        "room_number": "K-201",
        "type": "Double",
        "price": 1200000,
        "facilities": ["Kasur", "Lemari", "WiFi", "AC"],
        "status": "available",
    },
]

# Entitas Tenant
# room_id diisi saat check-in. Untuk penghuni yang sudah check-out,
# room_id tetap disimpan sebagai riwayat (status kamar sudah dikembalikan).
tenants = [
    {
        "id": 1,
        "name": "Andi",
        "phone": "081234567890",
        "id_number": "3273010101990001",
        "room_id": 1,
        "check_in_date": "2026-09-01",
        "status": "active",
    },
    {
        "id": 2,
        "name": "Budi",
        "phone": "081234567891",
        "id_number": "3273020202990002",
        "room_id": 2,
        "check_in_date": "2026-08-15",
        "status": "checked_out",
    },
]

# Entitas Payment
payments = [
    {
        "id": 1,
        "tenant_id": 1,
        "room_id": 1,
        "period": "2026-11",
        "amount": 800000,
        "paid_date": "2026-11-03",
        "status": "paid",
    },
]

# Akun pengguna untuk Register / Login sederhana.
# Admin demo dibuat dari konfigurasi environment, bukan registrasi publik.
# Password seed lama tetap diterima lalu dimigrasikan ke hash saat startup.
users = [
    {
        "id": 1,
        "name": "Admin KosKu",
        "email": ADMIN_DEMO_EMAIL,
        "password": ADMIN_DEMO_PASSWORD,
        "role": "admin",
        "tenant_id": None,
    },
    {
        "id": 2,
        "name": "Andi",
        "email": "andi@kosku.test",
        "password": generate_password_hash(TENANT_DEMO_PASSWORD),
        "role": "tenant",
        "tenant_id": 1,
    },
]


def migrate_plain_passwords():
    """Ubah password plaintext pada seed lama menjadi hash Werkzeug."""
    for user in users:
        password = user.get("password")
        if not isinstance(password, str):
            continue
        if password.startswith(("scrypt:", "pbkdf2:")):
            continue
        user["password"] = generate_password_hash(password)


migrate_plain_passwords()

# Token aktif disimpan sementara di memori. Token hilang saat backend di-restart.
tokens = {}


# ---------------------------------------------------------------------------
# HELPER SEDERHANA
# ---------------------------------------------------------------------------

def next_id(items):
    """Buat id baru = id terbesar saat ini + 1."""
    if not items:
        return 1
    return max(item["id"] for item in items) + 1


def find_by_id(items, item_id):
    """Cari dictionary berdasarkan id."""
    for item in items:
        if item["id"] == item_id:
            return item
    return None


def find_room(room_id):
    return find_by_id(rooms, room_id)


def find_tenant(tenant_id):
    return find_by_id(tenants, tenant_id)


def find_payment(payment_id):
    return find_by_id(payments, payment_id)


def find_user_by_email(email):
    for user in users:
        if user["email"].lower() == email.lower():
            return user
    return None


def find_user_by_id(user_id):
    return find_by_id(users, user_id)
