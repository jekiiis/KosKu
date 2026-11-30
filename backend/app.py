"""KosKu - Backend REST API (Flask).

Catatan penting:
- Penyimpanan memakai list/dictionary di memori (lihat store.py).
- Tidak ada database, SQLite, file JSON permanen, atau ORM.
- Semua request/response berformat JSON melalui HTTP.
- CORS aktif supaya frontend (port/host berbeda) bisa memanggil API ini.
"""

from datetime import date
from functools import wraps
import os
import re
import secrets

from flask import Flask, g, jsonify, request
from flask_cors import CORS
from werkzeug.security import check_password_hash, generate_password_hash

import store

app = Flask(__name__)


def cors_origins():
    """Origin frontend yang diizinkan; default untuk pengembangan lokal."""
    configured = os.environ.get("KOSKU_CORS_ORIGINS")
    if configured:
        return [origin.strip() for origin in configured.split(",") if origin.strip()]
    return ["http://127.0.0.1:8080", "http://localhost:8080"]


def server_port():
    """PORT dari platform deployment (Render), fallback 5000 untuk lokal."""
    try:
        return int(os.environ.get("PORT", "5000"))
    except (TypeError, ValueError):
        return 5000


# Header Authorization perlu diizinkan agar frontend bisa mengirim token.
# Daftar origin bisa diganti lewat KOSKU_CORS_ORIGINS (dipisah koma).
CORS(app, origins=cors_origins(), allow_headers=["Content-Type", "Authorization"])


# ---------------------------------------------------------------------------
# HELPER UMUM
# ---------------------------------------------------------------------------

def error(message, status):
    """Buat response error JSON yang konsisten."""
    return jsonify({"error": message}), status


# Error bawaan Flask (404/405/500) formatnya HTML. Handlers ini menjaga
# seluruh respons API tetap JSON, termasuk saat route tidak ditemukan,
# method salah, atau terjadi exception yang tidak tertangani.
@app.errorhandler(404)
def handle_not_found(exc):
    return error("Endpoint tidak ditemukan", 404)


@app.errorhandler(405)
def handle_method_not_allowed(exc):
    return error("Method tidak diizinkan untuk endpoint ini", 405)


@app.errorhandler(500)
def handle_internal_error(exc):
    return error("Terjadi kesalahan pada server", 500)


def today():
    return date.today().isoformat()


MIN_PERIOD_YEAR = 2000
MAX_PERIOD_YEAR = 2100
PERIOD_ERROR_MESSAGE = (
    f"period harus berformat YYYY-MM dengan tahun {MIN_PERIOD_YEAR}-{MAX_PERIOD_YEAR} "
    "dan bulan 01-12"
)


def current_period():
    """Periode default = bulan berjalan, contoh: 2026-11."""
    return date.today().strftime("%Y-%m")


def valid_period(value):
    """Terima hanya YYYY-MM dengan tahun wajar dan bulan 01-12."""
    if not isinstance(value, str):
        return False
    match = re.fullmatch(r"(\d{4})-(\d{2})", value)
    if not match:
        return False
    year, month = (int(part) for part in match.groups())
    return MIN_PERIOD_YEAR <= year <= MAX_PERIOD_YEAR and 1 <= month <= 12


def period_arg(default=None):
    """Ambil period dari query string; kembalikan (nilai, response_error)."""
    if "period" not in request.args:
        return default, None
    value = request.args.get("period")
    if not valid_period(value):
        return None, error(PERIOD_ERROR_MESSAGE, 400)
    return value, None


def read_body():
    """Ambil body JSON. Mengembalikan (body, error_response)."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return None, error("Body harus berupa JSON object", 400)
    if not body:
        return None, error("Body JSON tidak boleh kosong", 400)
    return body, None


def require(body, fields):
    """Kembalikan nama field wajib yang kosong, atau None jika lengkap."""
    for field in fields:
        if field not in body or body[field] in (None, ""):
            return field
    return None


def validate_credentials(body):
    """Email dan password wajib berupa teks tidak kosong."""
    for field in ("email", "password"):
        value = body.get(field)
        if not isinstance(value, str) or not value.strip():
            return f"{field} harus berupa teks tidak kosong"
    return None


def password_is_hashed(value):
    """Kenali format hash Werkzeug (scrypt/pbkdf2)."""
    return isinstance(value, str) and value.startswith(("scrypt:", "pbkdf2:"))


def verify_password(user, supplied):
    """Cek password hash; migrasi password plaintext lama saat login pertama."""
    stored = user.get("password")
    if not isinstance(stored, str) or not isinstance(supplied, str):
        return False

    if password_is_hashed(stored):
        try:
            return check_password_hash(stored, supplied)
        except (TypeError, ValueError):
            return False

    # Kompatibilitas dengan seed lama yang masih menyimpan plaintext.
    if stored == supplied:
        user["password"] = generate_password_hash(supplied)
        return True
    return False


def public_user(user):
    """Salin data user tanpa password."""
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        # Role berasal dari data backend, bukan dari email atau input frontend.
        "role": user.get("role", "tenant"),
        "tenant_id": user.get("tenant_id"),
    }


# ---------------------------------------------------------------------------
# AUTENTIKASI & OTORISASI
# ---------------------------------------------------------------------------

def bearer_token():
    """Ambil token dari header Authorization: Bearer <token>."""
    header = request.headers.get("Authorization", "")
    parts = header.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


def current_user():
    """User yang sudah tervalidasi oleh decorator pada request ini."""
    return getattr(g, "current_user", None)


def require_auth(view):
    """Terima hanya token yang dibuat backend saat login."""
    @wraps(view)
    def wrapper(*args, **kwargs):
        token = bearer_token()
        if not token:
            return error("Autentikasi diperlukan. Silakan login.", 401)

        user_id = store.tokens.get(token)
        user = store.find_user_by_id(user_id) if user_id is not None else None
        if not user:
            return error("Token tidak valid atau sudah tidak berlaku. Silakan login kembali.", 401)

        g.current_user = user
        g.auth_token = token
        return view(*args, **kwargs)
    return wrapper


def require_admin(view):
    """Auth + pemeriksaan role Admin untuk endpoint khusus Admin."""
    @wraps(view)
    def wrapper(*args, **kwargs):
        if current_user().get("role") != "admin":
            return error("Akses ditolak. Hanya Admin yang dapat melakukan ini.", 403)
        return view(*args, **kwargs)
    return require_auth(wrapper)


def require_tenant(view):
    """Auth + pemeriksaan role Penghuni untuk endpoint khusus Penghuni."""
    @wraps(view)
    def wrapper(*args, **kwargs):
        if current_user().get("role") != "tenant":
            return error("Akses ditolak. Hanya Penghuni yang dapat melakukan ini.", 403)
        return view(*args, **kwargs)
    return require_auth(wrapper)


def is_tenant():
    return current_user().get("role") == "tenant"


def deny_other_tenant(tenant_id):
    """Penghuni hanya boleh mengakses data tenant yang tertaut ke akunnya."""
    if not is_tenant():
        return None
    if current_user().get("tenant_id") != tenant_id:
        return error("Akses ditolak. Data ini bukan milik Anda.", 403)
    return None


def deny_other_room(room_id):
    """Penghuni hanya boleh melihat kamar yang ditempatinya."""
    if not is_tenant():
        return None

    tenant = store.find_tenant(current_user().get("tenant_id"))
    if not tenant or tenant.get("room_id") != room_id:
        return error("Akses ditolak. Kamar ini bukan milik Anda.", 403)
    return None


def visible_tenant_ids():
    if not is_tenant():
        return None
    tenant_id = current_user().get("tenant_id")
    return {tenant_id} if tenant_id is not None else set()


def visible_room_ids():
    if not is_tenant():
        return None
    tenant = store.find_tenant(current_user().get("tenant_id"))
    return {tenant["room_id"]} if tenant and tenant.get("room_id") is not None else set()


# ---------------------------------------------------------------------------
# VALIDASI
# ---------------------------------------------------------------------------

def validate_room(body, partial=False):
    allowed = {"room_number", "type", "price", "facilities", "status"}
    for key in body:
        if key not in allowed:
            return f"Field tidak dikenal: {key}"

    if not partial:
        missing = require(body, ["room_number", "type", "price"])
        if missing:
            return f"Field wajib kosong: {missing}"

    if "room_number" in body:
        value = body["room_number"]
        if not isinstance(value, str) or not value.strip():
            return "room_number harus berupa teks"
    if "type" in body:
        value = body["type"]
        if not isinstance(value, str) or not value.strip():
            return "type harus berupa teks"
    if "price" in body:
        value = body["price"]
        if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
            return "price harus angka >= 0"
    if "facilities" in body:
        value = body["facilities"]
        if not isinstance(value, list) or not all(isinstance(x, str) for x in value):
            return "facilities harus berupa list of string"
    if "status" in body and body["status"] not in ("available", "occupied", "maintenance"):
        return "status harus available / occupied / maintenance"
    return None


def validate_tenant(body, partial=False):
    # room_id dan status sengaja diubah lewat endpoint check-in / check-out.
    allowed = {"name", "phone", "id_number", "check_in_date"}
    for key in body:
        if key not in allowed:
            return f"Field tidak dikenal: {key} (gunakan check-in/check-out untuk kamar & status)"

    if not partial:
        missing = require(body, ["name", "phone", "id_number"])
        if missing:
            return f"Field wajib kosong: {missing}"

    for field in ("name", "phone", "id_number"):
        if field in body:
            value = body[field]
            if not isinstance(value, str) or not value.strip():
                return f"{field} harus berupa teks"
    if "check_in_date" in body and body["check_in_date"] is not None:
        if not isinstance(body["check_in_date"], str):
            return "check_in_date harus berupa teks tanggal"
    return None


def validate_payment(body, partial=False):
    allowed = {"tenant_id", "period", "amount", "paid_date", "status"}
    for key in body:
        if key not in allowed:
            return f"Field tidak dikenal: {key}"

    if not partial:
        missing = require(body, ["tenant_id"])
        if missing:
            return f"Field wajib kosong: {missing}"
        if "period" not in body:
            return "Field wajib kosong: period"

    if "tenant_id" in body:
        value = body["tenant_id"]
        if not isinstance(value, int) or isinstance(value, bool):
            return "tenant_id harus berupa angka"
    if "period" in body and not valid_period(body["period"]):
        return PERIOD_ERROR_MESSAGE
    if "amount" in body:
        value = body["amount"]
        if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
            return "amount harus angka >= 0"
    if "status" in body and body["status"] not in ("paid", "pending", "overdue"):
        return "status harus paid / pending / overdue"
    if "paid_date" in body and body["paid_date"] is not None:
        if not isinstance(body["paid_date"], str):
            return "paid_date harus berupa teks tanggal"
    return None


# ---------------------------------------------------------------------------
# HALAMAN INFORMASI SINGKAT
# ---------------------------------------------------------------------------

@app.get("/")
def index():
    return jsonify({
        "app": "KosKu Backend",
        "description": "REST API manajemen kos (Room, Tenant, Payment)",
        "storage": "in-memory list/dictionary (tanpa database)",
        "period_default": current_period(),
    }), 200


# ---------------------------------------------------------------------------
# REGISTER & LOGIN
# ---------------------------------------------------------------------------

@app.post("/register")
def register():
    body, err = read_body()
    if err:
        return err

    missing = require(body, ["name", "email", "password"])
    if missing:
        return error(f"Field wajib kosong: {missing}", 400)
    problem = validate_credentials(body)
    if problem:
        return error(problem, 400)
    if "@" not in body["email"] or "." not in body["email"].split("@")[-1]:
        return error("Format email tidak valid", 400)
    if store.find_user_by_email(body["email"]):
        return error("Email sudah terdaftar", 409)

    # Field role / is_admin dari frontend sengaja tidak dibaca.
    # Semua registrasi publik menjadi tenant dan belum tertaut ke data penghuni.
    user = {
        "id": store.next_id(store.users),
        "name": body["name"],
        "email": body["email"],
        "password": generate_password_hash(body["password"]),
        "role": "tenant",
        "tenant_id": None,
    }
    store.users.append(user)
    return jsonify({
        "message": "Register berhasil",
        "user": public_user(user),
    }), 201


@app.post("/login")
def login():
    body, err = read_body()
    if err:
        return err

    missing = require(body, ["email", "password"])
    if missing:
        return error(f"Field wajib kosong: {missing}", 400)
    problem = validate_credentials(body)
    if problem:
        return error(problem, 400)

    user = store.find_user_by_email(body["email"])
    if not user or not verify_password(user, body["password"]):
        return error("Email atau password salah", 401)

    # Token dibuat di server dan hanya token inilah yang diterima endpoint lain.
    token = secrets.token_urlsafe(32)
    store.tokens[token] = user["id"]

    return jsonify({
        "message": "Login berhasil",
        "user": public_user(user),
        "token": token,
    }), 200


@app.post("/logout")
@require_auth
def logout():
    """Cabut token aktif saat pengguna keluar."""
    store.tokens.pop(g.auth_token, None)
    return jsonify({"message": "Logout berhasil"}), 200


# ---------------------------------------------------------------------------
# CRUD ROOM
# ---------------------------------------------------------------------------

@app.get("/rooms")
@require_auth
def get_rooms():
    result = store.rooms
    if is_tenant():
        allowed = visible_room_ids()
        result = [room for room in result if room["id"] in allowed]
    return jsonify(result), 200


@app.get("/rooms/<int:room_id>")
@require_auth
def get_room(room_id):
    room = store.find_room(room_id)
    if not room:
        return error("Room tidak ditemukan", 404)

    denied = deny_other_room(room_id)
    if denied:
        return denied
    return jsonify(room), 200


@app.post("/rooms")
@require_admin
def create_room():
    body, err = read_body()
    if err:
        return err

    problem = validate_room(body)
    if problem:
        return error(problem, 400)

    room = {
        "id": store.next_id(store.rooms),
        "room_number": body["room_number"],
        "type": body["type"],
        "price": body["price"],
        "facilities": body.get("facilities", []),
        "status": body.get("status", "available"),
    }
    store.rooms.append(room)
    return jsonify(room), 201


@app.put("/rooms/<int:room_id>")
@require_admin
def update_room(room_id):
    room = store.find_room(room_id)
    if not room:
        return error("Room tidak ditemukan", 404)

    body, err = read_body()
    if err:
        return err

    problem = validate_room(body, partial=True)
    if problem:
        return error(problem, 400)

    for key in ("room_number", "type", "price", "facilities", "status"):
        if key in body:
            room[key] = body[key]
    return jsonify(room), 200


@app.delete("/rooms/<int:room_id>")
@require_admin
def delete_room(room_id):
    room = store.find_room(room_id)
    if not room:
        return error("Room tidak ditemukan", 404)

    # Kamar yang masih ditempati penghuni aktif tidak boleh dihapus.
    occupied = any(
        t["status"] == "active" and t["room_id"] == room_id
        for t in store.tenants
    )
    if occupied:
        return error("Kamar masih ditempati penghuni aktif. Lakukan check-out dulu.", 409)

    store.rooms.remove(room)
    return jsonify({"message": "Room berhasil dihapus", "room": room}), 200


# ---------------------------------------------------------------------------
# CRUD TENANT
# ---------------------------------------------------------------------------

@app.get("/tenants")
@require_auth
def get_tenants():
    result = store.tenants
    if is_tenant():
        allowed = visible_tenant_ids()
        result = [tenant for tenant in result if tenant["id"] in allowed]
    return jsonify(result), 200


@app.get("/tenants/<int:tenant_id>")
@require_auth
def get_tenant(tenant_id):
    tenant = store.find_tenant(tenant_id)
    if not tenant:
        return error("Tenant tidak ditemukan", 404)

    denied = deny_other_tenant(tenant_id)
    if denied:
        return denied
    return jsonify(tenant), 200


@app.post("/tenants")
@require_admin
def create_tenant():
    body, err = read_body()
    if err:
        return err

    problem = validate_tenant(body)
    if problem:
        return error(problem, 400)

    tenant = {
        "id": store.next_id(store.tenants),
        "name": body["name"],
        "phone": body["phone"],
        "id_number": body["id_number"],
        "room_id": None,  # diisi saat check-in
        "check_in_date": body.get("check_in_date"),
        "status": "active",
    }
    store.tenants.append(tenant)
    return jsonify(tenant), 201


@app.put("/tenants/<int:tenant_id>")
@require_admin
def update_tenant(tenant_id):
    tenant = store.find_tenant(tenant_id)
    if not tenant:
        return error("Tenant tidak ditemukan", 404)

    body, err = read_body()
    if err:
        return err

    problem = validate_tenant(body, partial=True)
    if problem:
        return error(problem, 400)

    for key in ("name", "phone", "id_number", "check_in_date"):
        if key in body:
            tenant[key] = body[key]
    return jsonify(tenant), 200


@app.delete("/tenants/<int:tenant_id>")
@require_admin
def delete_tenant(tenant_id):
    tenant = store.find_tenant(tenant_id)
    if not tenant:
        return error("Tenant tidak ditemukan", 404)

    if tenant["status"] == "active" and tenant["room_id"] is not None:
        return error("Tenant masih aktif dan menempati kamar. Lakukan check-out dulu.", 409)

    store.tenants.remove(tenant)
    return jsonify({"message": "Tenant berhasil dihapus", "tenant": tenant}), 200


# ---------------------------------------------------------------------------
# CHECK-IN / CHECK-OUT (melibatkan Tenant + Room)
# ---------------------------------------------------------------------------

@app.post("/tenants/<int:tenant_id>/check-in")
@require_admin
def check_in(tenant_id):
    tenant = store.find_tenant(tenant_id)
    if not tenant:
        return error("Tenant tidak ditemukan", 404)
    if tenant["status"] == "checked_out":
        return error("Tenant sudah check-out. Buat tenant baru jika ingin menempati kamar.", 409)
    if tenant["room_id"] is not None:
        return error("Tenant sudah menempati kamar. Lakukan check-out dulu.", 409)

    body, err = read_body()
    if err:
        return err
    if "room_id" not in body or not isinstance(body["room_id"], int) or isinstance(body["room_id"], bool):
        return error("room_id wajib berupa angka", 400)

    room = store.find_room(body["room_id"])
    if not room:
        return error("Room tidak ditemukan", 404)
    if room["status"] != "available":
        return error(f"Kamar tidak tersedia (status: {room['status']})", 409)

    # Ubah dua entitas sekaligus: Tenant dan Room.
    tenant["room_id"] = room["id"]
    tenant["check_in_date"] = body.get("check_in_date") or today()
    tenant["status"] = "active"
    room["status"] = "occupied"

    return jsonify({
        "message": "Check-in berhasil",
        "tenant": tenant,
        "room": room,
    }), 200


@app.post("/tenants/<int:tenant_id>/check-out")
@require_admin
def check_out(tenant_id):
    tenant = store.find_tenant(tenant_id)
    if not tenant:
        return error("Tenant tidak ditemukan", 404)
    if tenant["status"] != "active" or tenant["room_id"] is None:
        return error("Tenant tidak sedang menempati kamar", 409)

    room = store.find_room(tenant["room_id"])
    if room:
        room["status"] = "available"  # kamar dikembalikan

    # room_id tetap disimpan sebagai riwayat tempat tinggal.
    tenant["status"] = "checked_out"

    return jsonify({
        "message": "Check-out berhasil",
        "tenant": tenant,
        "room": room,
    }), 200


# ---------------------------------------------------------------------------
# CRUD PAYMENT (melibatkan Payment + Tenant + Room)
# ---------------------------------------------------------------------------

@app.get("/payments")
@require_auth
def get_payments():
    result = store.payments

    # Filter opsional: ?period=2026-11&tenant_id=1
    period, period_err = period_arg()
    if period_err:
        return period_err

    tenant_id = None
    tenant_arg = request.args.get("tenant_id")
    if tenant_arg is not None:
        try:
            tenant_id = int(tenant_arg)
        except (TypeError, ValueError):
            return error("tenant_id harus berupa integer", 400)

    if is_tenant():
        own_tenant_id = current_user().get("tenant_id")
        if tenant_id is not None and tenant_id != own_tenant_id:
            return error("Akses ditolak. Data ini bukan milik Anda.", 403)
        result = [p for p in result if p["tenant_id"] == own_tenant_id]

    if period is not None:
        result = [p for p in result if p["period"] == period]
    if tenant_id is not None:
        result = [p for p in result if p["tenant_id"] == tenant_id]

    return jsonify(result), 200


@app.get("/payments/<int:payment_id>")
@require_auth
def get_payment(payment_id):
    payment = store.find_payment(payment_id)
    if not payment:
        return error("Payment tidak ditemukan", 404)

    denied = deny_other_tenant(payment["tenant_id"])
    if denied:
        return denied
    return jsonify(payment), 200


@app.post("/payments")
@require_admin
def create_payment():
    body, err = read_body()
    if err:
        return err

    problem = validate_payment(body)
    if problem:
        return error(problem, 400)

    tenant = store.find_tenant(body["tenant_id"])
    if not tenant:
        return error("Tenant tidak ditemukan", 404)
    if tenant["status"] != "active":
        return error("Hanya penghuni aktif yang dapat dicatat pembayarannya", 400)
    if tenant["room_id"] is None:
        return error("Penghuni belum check-in ke kamar mana pun", 400)

    room = store.find_room(tenant["room_id"])
    if not room:
        return error("Kamar yang ditempati tidak ditemukan", 404)

    # Satu penghuni hanya boleh memiliki satu tagihan per periode.
    duplicate = any(
        p["tenant_id"] == tenant["id"] and p["period"] == body["period"]
        for p in store.payments
    )
    if duplicate:
        return error("Pembayaran untuk tenant dan period ini sudah ada", 409)

    status = body.get("status", "pending")
    payment = {
        "id": store.next_id(store.payments),
        "tenant_id": tenant["id"],
        "room_id": room["id"],              # diambil otomatis dari tenant
        "period": body["period"],
        "amount": body.get("amount", room["price"]),  # default = harga kamar
        "paid_date": body.get("paid_date") or (today() if status == "paid" else None),
        "status": status,
    }
    store.payments.append(payment)
    return jsonify(payment), 201


@app.put("/payments/<int:payment_id>")
@require_admin
def update_payment(payment_id):
    payment = store.find_payment(payment_id)
    if not payment:
        return error("Payment tidak ditemukan", 404)

    body, err = read_body()
    if err:
        return err

    problem = validate_payment(body, partial=True)
    if problem:
        return error(problem, 400)

    # Ubah period tidak boleh membuat duplikat tenant + period.
    if "period" in body:
        duplicate = any(
            p["id"] != payment["id"]
            and p["tenant_id"] == payment["tenant_id"]
            and p["period"] == body["period"]
            for p in store.payments
        )
        if duplicate:
            return error("Pembayaran untuk tenant dan period ini sudah ada", 409)

    # tenant_id dan room_id tidak diubah agar relasi tetap konsisten.
    for key in ("period", "amount", "status", "paid_date"):
        if key in body:
            payment[key] = body[key]
    if payment["status"] == "paid" and not payment["paid_date"]:
        payment["paid_date"] = today()

    return jsonify(payment), 200


@app.delete("/payments/<int:payment_id>")
@require_admin
def delete_payment(payment_id):
    payment = store.find_payment(payment_id)
    if not payment:
        return error("Payment tidak ditemukan", 404)

    store.payments.remove(payment)
    return jsonify({"message": "Payment berhasil dihapus", "payment": payment}), 200


# ---------------------------------------------------------------------------
# KONFIRMASI PEMBAYARAN OLEH PENGHUNI
# ---------------------------------------------------------------------------

@app.post("/payments/<int:payment_id>/confirm")
@require_tenant
def confirm_payment(payment_id):
    """Penghuni mengonfirmasi tagihannya sendiri menjadi lunas."""
    payment = store.find_payment(payment_id)
    if not payment:
        return error("Payment tidak ditemukan", 404)

    denied = deny_other_tenant(payment["tenant_id"])
    if denied:
        return denied

    if payment["status"] == "paid":
        return error("Pembayaran ini sudah dikonfirmasi.", 409)

    payment["status"] = "paid"
    if not payment.get("paid_date"):
        payment["paid_date"] = today()

    return jsonify({
        "message": "Pembayaran berhasil dikonfirmasi",
        "payment": payment,
    }), 200


# ---------------------------------------------------------------------------
# LAPORAN: TUNGGAKAN & PENDAPATAN
# ---------------------------------------------------------------------------

@app.get("/reports/overdue")
@require_admin
def report_overdue():
    """Penghuni aktif yang belum membayar lunas pada periode tertentu."""
    period, period_err = period_arg(current_period())
    if period_err:
        return period_err

    # Kumpulkan tenant yang sudah punya pembayaran paid di periode ini.
    paid_tenants = {
        p["tenant_id"]
        for p in store.payments
        if p["period"] == period and p["status"] == "paid"
    }

    result = []
    for tenant in store.tenants:
        if tenant["status"] != "active" or tenant["room_id"] is None:
            continue
        if tenant["id"] in paid_tenants:
            continue

        room = store.find_room(tenant["room_id"])
        result.append({
            "tenant_id": tenant["id"],
            "name": tenant["name"],
            "room_id": tenant["room_id"],
            "room_number": room["room_number"] if room else None,
            "period": period,
            "amount": room["price"] if room else 0,
            "status": "overdue",
        })

    return jsonify({
        "period": period,
        "count": len(result),
        "data": result,
    }), 200


@app.get("/reports/income")
@require_admin
def report_income():
    """Rekap total pembayaran berstatus paid per periode dan per kamar."""
    period, period_err = period_arg(current_period())
    if period_err:
        return period_err

    paid = [
        p for p in store.payments
        if p["period"] == period and p["status"] == "paid"
    ]

    by_room = {}
    for payment in paid:
        room = store.find_room(payment["room_id"])
        number = room["room_number"] if room else f"room-{payment['room_id']}"
        entry = by_room.setdefault(number, {"room_number": number, "count": 0, "total": 0})
        entry["count"] += 1
        entry["total"] += payment["amount"]

    return jsonify({
        "period": period,
        "count": len(paid),
        "total": sum(p["amount"] for p in paid),
        "by_room": list(by_room.values()),
    }), 200


# ---------------------------------------------------------------------------
# JALANKAN APLIKASI
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    # host 0.0.0.0 agar bisa diakses dari luar; PORT diisi platform deployment.
    app.run(host="0.0.0.0", port=server_port(), debug=False)
