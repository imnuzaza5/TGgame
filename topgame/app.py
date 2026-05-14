"""
TopGame.shop — Flask backend
Single-file Flask app: API + serves HTML templates
Run:  python app.py
"""
import os
import sqlite3
import secrets
import csv
import io
from datetime import datetime
from functools import wraps
from pathlib import Path

from flask import (
    Flask, request, jsonify, session, send_from_directory,
    render_template, abort, g, Response
)
from flask_socketio import SocketIO, emit, join_room
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename

# ============================================================
#  CONFIG
# ============================================================
BASE_DIR = Path(__file__).parent
DB_PATH = BASE_DIR / "instance" / "topgame.db"
UPLOAD_DIR = BASE_DIR / "uploads"
GAMES_DIR = UPLOAD_DIR / "games"
SLIPS_DIR = UPLOAD_DIR / "slips"

ALLOWED_IMAGE_EXT = {"jpg", "jpeg", "png", "gif", "webp"}
MAX_UPLOAD_MB = 5

# create dirs
for d in [DB_PATH.parent, GAMES_DIR, SLIPS_DIR]:
    d.mkdir(parents=True, exist_ok=True)

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", secrets.token_hex(32))
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024

# SocketIO — real-time event broadcasting
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")


def broadcast(event, data=None):
    """Emit event to all connected clients (or to specific room)."""
    socketio.emit(event, data or {})


@socketio.on("connect")
def on_connect():
    # admin clients join 'admin' room (only if logged in as admin)
    if "user_id" in session:
        join_room("admin")
    emit("connected", {"ok": True})


# ============================================================
#  DATABASE
# ============================================================
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(str(DB_PATH))
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(error):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def query(sql, params=(), one=False):
    cur = get_db().execute(sql, params)
    rv = cur.fetchall()
    cur.close()
    return (rv[0] if rv else None) if one else rv


def execute(sql, params=()):
    db = get_db()
    cur = db.execute(sql, params)
    db.commit()
    last_id = cur.lastrowid
    cur.close()
    return last_id


def row_to_dict(row):
    return dict(row) if row else None


# ============================================================
#  AUTH
# ============================================================
def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return jsonify({"error": "unauthorized"}), 401
        return f(*args, **kwargs)
    return wrapper


@app.route("/api/login", methods=["POST"])
def api_login():
    data = request.get_json() or {}
    username = data.get("username", "").strip()
    password = data.get("password", "")

    user = query("SELECT * FROM users WHERE username = ?", (username,), one=True)
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "invalid_credentials"}), 401

    session["user_id"] = user["id"]
    session["username"] = user["username"]
    return jsonify({"ok": True, "username": user["username"]})


@app.route("/api/logout", methods=["POST"])
def api_logout():
    session.clear()
    return jsonify({"ok": True})


@app.route("/api/me")
def api_me():
    if "user_id" not in session:
        return jsonify({"logged_in": False})
    return jsonify({"logged_in": True, "username": session.get("username")})


# ============================================================
#  CUSTOMER AUTH (separate from admin)
# ============================================================
def customer_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if "customer_id" not in session:
            return jsonify({"error": "unauthorized"}), 401
        return f(*args, **kwargs)
    return wrapper


@app.route("/api/customer/register", methods=["POST"])
def api_customer_register():
    data = request.get_json() or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    email = (data.get("email") or "").strip()
    phone = (data.get("phone") or "").strip()

    if len(username) < 3:
        return jsonify({"error": "username_too_short", "message": "ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร"}), 400
    if len(password) < 6:
        return jsonify({"error": "password_too_short", "message": "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร"}), 400

    existing = query("SELECT id FROM customers WHERE username = ?", (username,), one=True)
    if existing:
        return jsonify({"error": "username_taken", "message": "ชื่อผู้ใช้นี้มีคนใช้แล้ว"}), 400

    new_id = execute(
        "INSERT INTO customers (username, email, phone, password_hash) VALUES (?, ?, ?, ?)",
        (username, email, phone, generate_password_hash(password)),
    )
    session["customer_id"] = new_id
    session["customer_username"] = username
    return jsonify({"ok": True, "username": username})


@app.route("/api/customer/login", methods=["POST"])
def api_customer_login():
    data = request.get_json() or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""

    customer = query("SELECT * FROM customers WHERE username = ?", (username,), one=True)
    if not customer or not check_password_hash(customer["password_hash"], password):
        return jsonify({"error": "invalid_credentials", "message": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"}), 401

    session["customer_id"] = customer["id"]
    session["customer_username"] = customer["username"]
    return jsonify({"ok": True, "username": customer["username"]})


@app.route("/api/customer/logout", methods=["POST"])
def api_customer_logout():
    session.pop("customer_id", None)
    session.pop("customer_username", None)
    return jsonify({"ok": True})


@app.route("/api/customer/me")
def api_customer_me():
    if "customer_id" not in session:
        return jsonify({"logged_in": False})
    customer = query(
        "SELECT id, username, email, phone FROM customers WHERE id = ?",
        (session["customer_id"],), one=True
    )
    if not customer:
        session.pop("customer_id", None)
        return jsonify({"logged_in": False})
    return jsonify({"logged_in": True, **dict(customer)})


@app.route("/api/customer/orders")
@customer_required
def api_customer_orders():
    rows = query("""
        SELECT o.*, g.name AS game_name, p.name AS package_name
        FROM orders o
        LEFT JOIN games g ON g.id = o.game_id
        LEFT JOIN packages p ON p.id = o.package_id
        WHERE o.customer_id = ?
        ORDER BY o.created_at DESC
    """, (session["customer_id"],))
    return jsonify([dict(r) for r in rows])


# ============================================================
#  GAMES
# ============================================================
@app.route("/api/games")
def api_games_list():
    rows = query("""
        SELECT g.*, COUNT(p.id) AS package_count, MIN(p.price) AS min_price
        FROM games g
        LEFT JOIN packages p ON p.game_id = g.id
        GROUP BY g.id
        ORDER BY g.sort_order, g.id
    """)
    return jsonify([dict(r) for r in rows])


@app.route("/api/games/<int:game_id>")
def api_game_get(game_id):
    g_row = query("SELECT * FROM games WHERE id = ?", (game_id,), one=True)
    if not g_row:
        return jsonify({"error": "not_found"}), 404
    return jsonify(dict(g_row))


@app.route("/api/games", methods=["POST"])
@login_required
def api_game_create():
    data = request.get_json() or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify({"error": "name_required"}), 400
    new_id = execute("""
        INSERT INTO games (name, description, fields, image_path, color)
        VALUES (?, ?, ?, ?, ?)
    """, (
        name,
        data.get("description", ""),
        data.get("fields", "Player ID"),
        data.get("image_path", ""),
        data.get("color", "#c6ff3d"),
    ))
    broadcast("games:changed", {"action": "create", "id": new_id})
    return jsonify({"id": new_id, "ok": True})


@app.route("/api/games/<int:game_id>", methods=["PUT"])
@login_required
def api_game_update(game_id):
    data = request.get_json() or {}
    execute("""
        UPDATE games SET name=?, description=?, fields=?, image_path=?, color=?
        WHERE id=?
    """, (
        data.get("name", ""),
        data.get("description", ""),
        data.get("fields", ""),
        data.get("image_path", ""),
        data.get("color", "#c6ff3d"),
        game_id,
    ))
    broadcast("games:changed", {"action": "update", "id": game_id})
    return jsonify({"ok": True})


@app.route("/api/games/<int:game_id>", methods=["DELETE"])
@login_required
def api_game_delete(game_id):
    # delete cover file if any
    g_row = query("SELECT image_path FROM games WHERE id = ?", (game_id,), one=True)
    if g_row and g_row["image_path"]:
        try:
            fp = BASE_DIR / g_row["image_path"].lstrip("/")
            if fp.exists() and "uploads/games" in str(fp):
                fp.unlink()
        except Exception:
            pass
    execute("DELETE FROM games WHERE id = ?", (game_id,))
    broadcast("games:changed", {"action": "delete", "id": game_id})
    broadcast("packages:changed", {"action": "cascade_delete"})
    return jsonify({"ok": True})


@app.route("/api/games/<int:game_id>/image", methods=["POST"])
@login_required
def api_game_upload_image(game_id):
    if "file" not in request.files:
        return jsonify({"error": "no_file"}), 400
    file = request.files["file"]
    if not file.filename:
        return jsonify({"error": "empty_filename"}), 400
    ext = file.filename.rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_IMAGE_EXT:
        return jsonify({"error": "invalid_format"}), 400

    fname = f"game_{game_id}_{secrets.token_hex(6)}.{ext}"
    fpath = GAMES_DIR / fname
    file.save(str(fpath))
    rel_path = f"/uploads/games/{fname}"

    # remove old image
    old = query("SELECT image_path FROM games WHERE id = ?", (game_id,), one=True)
    if old and old["image_path"]:
        try:
            old_fp = BASE_DIR / old["image_path"].lstrip("/")
            if old_fp.exists() and "uploads/games" in str(old_fp):
                old_fp.unlink()
        except Exception:
            pass

    execute("UPDATE games SET image_path = ? WHERE id = ?", (rel_path, game_id))
    broadcast("games:changed", {"action": "image", "id": game_id})
    return jsonify({"ok": True, "image_path": rel_path})


# ============================================================
#  PACKAGES
# ============================================================
@app.route("/api/packages")
def api_packages_list():
    game_id = request.args.get("game_id", type=int)
    if game_id:
        rows = query("""
            SELECT p.*, g.name AS game_name FROM packages p
            JOIN games g ON g.id = p.game_id
            WHERE p.game_id = ? ORDER BY p.sort_order, p.id
        """, (game_id,))
    else:
        rows = query("""
            SELECT p.*, g.name AS game_name FROM packages p
            JOIN games g ON g.id = p.game_id
            ORDER BY p.game_id, p.sort_order, p.id
        """)
    return jsonify([dict(r) for r in rows])


@app.route("/api/packages", methods=["POST"])
@login_required
def api_package_create():
    data = request.get_json() or {}
    if not data.get("name") or not data.get("game_id"):
        return jsonify({"error": "missing_fields"}), 400
    new_id = execute("""
        INSERT INTO packages (game_id, name, price, cost, note)
        VALUES (?, ?, ?, ?, ?)
    """, (
        data["game_id"],
        data["name"],
        float(data.get("price", 0)),
        float(data.get("cost", 0)),
        data.get("note", ""),
    ))
    broadcast("packages:changed", {"action": "create", "id": new_id})
    return jsonify({"id": new_id, "ok": True})


@app.route("/api/packages/<int:package_id>", methods=["PUT"])
@login_required
def api_package_update(package_id):
    data = request.get_json() or {}
    execute("""
        UPDATE packages SET game_id=?, name=?, price=?, cost=?, note=?
        WHERE id=?
    """, (
        data["game_id"],
        data["name"],
        float(data.get("price", 0)),
        float(data.get("cost", 0)),
        data.get("note", ""),
        package_id,
    ))
    broadcast("packages:changed", {"action": "update", "id": package_id})
    return jsonify({"ok": True})


@app.route("/api/packages/<int:package_id>", methods=["DELETE"])
@login_required
def api_package_delete(package_id):
    execute("DELETE FROM packages WHERE id = ?", (package_id,))
    broadcast("packages:changed", {"action": "delete", "id": package_id})
    return jsonify({"ok": True})


# ============================================================
#  ORDERS
# ============================================================
def generate_order_id():
    last = query("SELECT id FROM orders ORDER BY rowid DESC LIMIT 1", one=True)
    if last:
        try:
            n = int(last["id"].split("-")[1]) + 1
        except (ValueError, IndexError):
            n = 1000
    else:
        n = 200
    return f"TG-{n:04d}"


@app.route("/api/orders", methods=["GET"])
@login_required
def api_orders_list():
    rows = query("""
        SELECT o.*, g.name AS game_name, p.name AS package_name,
               c.username AS customer_username
        FROM orders o
        LEFT JOIN games g ON g.id = o.game_id
        LEFT JOIN packages p ON p.id = o.package_id
        LEFT JOIN customers c ON c.id = o.customer_id
        ORDER BY o.created_at DESC
    """)
    return jsonify([dict(r) for r in rows])


@app.route("/api/orders/<order_id>")
def api_order_get(order_id):
    row = query("""
        SELECT o.*, g.name AS game_name, p.name AS package_name,
               c.username AS customer_username
        FROM orders o
        LEFT JOIN games g ON g.id = o.game_id
        LEFT JOIN packages p ON p.id = o.package_id
        LEFT JOIN customers c ON c.id = o.customer_id
        WHERE o.id = ?
    """, (order_id,), one=True)
    if not row:
        return jsonify({"error": "not_found"}), 404
    return jsonify(dict(row))


@app.route("/api/orders", methods=["POST"])
def api_order_create():
    """Public — customer creates order. If logged in, attach customer_id."""
    data = request.get_json() or {}
    game_id = data.get("game_id")
    package_id = data.get("package_id")
    customer_data = (data.get("customer_data") or "").strip()
    contact = (data.get("contact") or "").strip()

    if not all([game_id, package_id, customer_data, contact]):
        return jsonify({"error": "missing_fields"}), 400

    pkg = query("SELECT * FROM packages WHERE id = ?", (package_id,), one=True)
    if not pkg or pkg["game_id"] != game_id:
        return jsonify({"error": "invalid_package"}), 400

    customer_id = session.get("customer_id")  # None if guest
    order_id = generate_order_id()
    execute("""
        INSERT INTO orders (id, customer_id, game_id, package_id, customer_data, contact, amount, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    """, (order_id, customer_id, game_id, package_id, customer_data, contact, pkg["price"]))

    broadcast("order:new", {
        "order_id": order_id,
        "amount": pkg["price"],
        "game_id": game_id,
    })
    return jsonify({"ok": True, "order_id": order_id, "amount": pkg["price"]})


@app.route("/api/orders/<order_id>/slip", methods=["POST"])
def api_order_upload_slip(order_id):
    """Public — customer uploads slip"""
    order = query("SELECT * FROM orders WHERE id = ?", (order_id,), one=True)
    if not order:
        return jsonify({"error": "order_not_found"}), 404
    if order["status"] not in ("pending", "review"):
        return jsonify({"error": "order_not_payable"}), 400

    if "file" not in request.files:
        return jsonify({"error": "no_file"}), 400
    file = request.files["file"]
    ext = file.filename.rsplit(".", 1)[-1].lower() if file.filename else ""
    if ext not in ALLOWED_IMAGE_EXT:
        return jsonify({"error": "invalid_format"}), 400

    fname = f"slip_{order_id}_{secrets.token_hex(4)}.{ext}"
    fpath = SLIPS_DIR / fname
    file.save(str(fpath))
    rel_path = f"/uploads/slips/{fname}"

    execute("""
        UPDATE orders SET slip_path = ?, status = 'review', submitted_at = ?
        WHERE id = ?
    """, (rel_path, datetime.utcnow().isoformat(), order_id))

    broadcast("order:updated", {
        "order_id": order_id,
        "action": "slip_uploaded",
        "status": "review",
    })
    return jsonify({"ok": True, "slip_path": rel_path})


@app.route("/api/orders/<order_id>/status", methods=["PATCH"])
@login_required
def api_order_update_status(order_id):
    data = request.get_json() or {}
    new_status = data.get("status")
    if new_status not in ("pending", "review", "paid", "cancelled"):
        return jsonify({"error": "invalid_status"}), 400

    paid_at = datetime.utcnow().isoformat() if new_status == "paid" else None
    execute("""
        UPDATE orders SET status = ?, paid_at = COALESCE(?, paid_at), admin_note = ?
        WHERE id = ?
    """, (new_status, paid_at, data.get("admin_note", ""), order_id))
    broadcast("order:updated", {
        "order_id": order_id,
        "action": "status_changed",
        "status": new_status,
    })
    return jsonify({"ok": True})


@app.route("/api/orders/export")
@login_required
def api_orders_export():
    """Export orders as CSV for tax filing (สรรพากร).
    Query params:
      - from: YYYY-MM-DD (start date, inclusive)
      - to:   YYYY-MM-DD (end date, inclusive)
      - status: paid|all (default: paid)
    """
    date_from = request.args.get("from", "").strip()
    date_to = request.args.get("to", "").strip()
    status = request.args.get("status", "paid").strip()

    sql = """
        SELECT o.id, o.created_at, o.paid_at, o.amount, o.status,
               o.customer_data, o.contact,
               g.name AS game_name, p.name AS package_name,
               c.username AS customer_username, c.email AS customer_email
        FROM orders o
        LEFT JOIN games g ON g.id = o.game_id
        LEFT JOIN packages p ON p.id = o.package_id
        LEFT JOIN customers c ON c.id = o.customer_id
        WHERE 1=1
    """
    params = []

    if status and status != "all":
        sql += " AND o.status = ?"
        params.append(status)

    # Date range applies to paid_at if available, otherwise created_at
    if date_from:
        sql += " AND DATE(COALESCE(o.paid_at, o.created_at)) >= ?"
        params.append(date_from)
    if date_to:
        sql += " AND DATE(COALESCE(o.paid_at, o.created_at)) <= ?"
        params.append(date_to)

    sql += " ORDER BY o.created_at ASC"
    rows = query(sql, params)

    # Build CSV
    output = io.StringIO()
    output.write("\ufeff")  # UTF-8 BOM so Excel reads Thai correctly
    writer = csv.writer(output)

    # Report header rows
    shop_name_row = query("SELECT value FROM settings WHERE key = 'shop_name'", one=True)
    shop_name = shop_name_row["value"] if shop_name_row else "TopGame.shop"

    writer.writerow([f"รายงานยอดขาย — {shop_name}"])
    writer.writerow([
        f"ช่วงวันที่: {date_from or 'ทั้งหมด'} ถึง {date_to or 'ทั้งหมด'}",
        f"สถานะ: {status}",
        f"จำนวน: {len(rows)} รายการ",
        f"ออกรายงานเมื่อ: {datetime.now().strftime('%d/%m/%Y %H:%M')}",
    ])
    writer.writerow([])  # blank line

    # Column headers
    writer.writerow([
        "ลำดับ",
        "เลขที่ออเดอร์",
        "วันที่สั่ง",
        "วันที่ชำระ",
        "เกม",
        "แพ็คเกจ",
        "ลูกค้า",
        "อีเมล",
        "Player ID",
        "เบอร์ติดต่อ",
        "ยอดรวม (บาท)",
        "ก่อน VAT (บาท)",
        "VAT 7% (บาท)",
        "สถานะ",
    ])

    total_amount = 0.0
    for i, r in enumerate(rows, start=1):
        amount = float(r["amount"] or 0)
        # VAT calculation (inclusive: total = net + 7% VAT)
        vat = round(amount * 7 / 107, 2)
        net = round(amount - vat, 2)
        total_amount += amount

        writer.writerow([
            i,
            r["id"],
            (r["created_at"] or "")[:10],
            (r["paid_at"] or "")[:10],
            r["game_name"] or "",
            r["package_name"] or "",
            r["customer_username"] or "(guest)",
            r["customer_email"] or "",
            r["customer_data"] or "",
            r["contact"] or "",
            f"{amount:.2f}",
            f"{net:.2f}",
            f"{vat:.2f}",
            r["status"],
        ])

    # Summary row
    total_vat = round(total_amount * 7 / 107, 2)
    total_net = round(total_amount - total_vat, 2)
    writer.writerow([])
    writer.writerow([
        "", "", "", "", "", "", "", "", "", "รวมทั้งหมด",
        f"{total_amount:.2f}",
        f"{total_net:.2f}",
        f"{total_vat:.2f}",
        f"{len(rows)} รายการ",
    ])

    csv_content = output.getvalue()
    output.close()

    # Build filename
    parts = ["orders"]
    if date_from:
        parts.append(date_from)
    if date_to and date_to != date_from:
        parts.append(date_to)
    parts.append(status)
    filename = "_".join(parts) + ".csv"

    return Response(
        csv_content.encode("utf-8"),
        mimetype="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        }
    )


# ============================================================
#  SETTINGS
# ============================================================
PUBLIC_KEYS = {"shop_name", "shop_tagline", "shop_logo", "bank_icon", "contact", "bank", "account_number", "account_name", "how_to_order"}
ALLOWED_IMAGE_KEYS = {"shop_logo", "bank_icon"}


@app.route("/api/settings")
def api_settings_get():
    rows = query("SELECT key, value FROM settings")
    all_settings = {r["key"]: r["value"] for r in rows}
    if "user_id" not in session:
        return jsonify({k: v for k, v in all_settings.items() if k in PUBLIC_KEYS})
    return jsonify(all_settings)


@app.route("/api/settings", methods=["PUT"])
@login_required
def api_settings_update():
    data = request.get_json() or {}
    db = get_db()
    for key, value in data.items():
        db.execute("""
            INSERT INTO settings (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """, (key, str(value)))
    db.commit()
    broadcast("settings:changed", {})
    return jsonify({"ok": True})


@app.route("/api/settings/image/<key>", methods=["POST"])
@login_required
def api_upload_setting_image(key):
    """Generic image upload for settings (shop_logo, bank_icon)."""
    if key not in ALLOWED_IMAGE_KEYS:
        return jsonify({"error": "invalid_key"}), 400
    if "file" not in request.files:
        return jsonify({"error": "no_file"}), 400
    file = request.files["file"]
    ext = file.filename.rsplit(".", 1)[-1].lower() if file.filename else ""
    if ext not in ALLOWED_IMAGE_EXT:
        return jsonify({"error": "invalid_format"}), 400

    fname = f"{key}_{secrets.token_hex(6)}.{ext}"
    fpath = UPLOAD_DIR / fname
    file.save(str(fpath))
    rel_path = f"/uploads/{fname}"

    # Delete old file
    old = query("SELECT value FROM settings WHERE key = ?", (key,), one=True)
    if old and old["value"]:
        try:
            old_fp = BASE_DIR / old["value"].lstrip("/")
            if old_fp.exists() and old_fp.parent == UPLOAD_DIR and key in old_fp.name:
                old_fp.unlink()
        except Exception:
            pass

    db = get_db()
    db.execute("""
        INSERT INTO settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    """, (key, rel_path))
    db.commit()

    broadcast("settings:changed", {})
    return jsonify({"ok": True, key: rel_path, "path": rel_path})


@app.route("/api/settings/image/<key>", methods=["DELETE"])
@login_required
def api_delete_setting_image(key):
    """Remove an image setting."""
    if key not in ALLOWED_IMAGE_KEYS:
        return jsonify({"error": "invalid_key"}), 400
    old = query("SELECT value FROM settings WHERE key = ?", (key,), one=True)
    if old and old["value"]:
        try:
            old_fp = BASE_DIR / old["value"].lstrip("/")
            if old_fp.exists() and old_fp.parent == UPLOAD_DIR and key in old_fp.name:
                old_fp.unlink()
        except Exception:
            pass
    db = get_db()
    db.execute("UPDATE settings SET value = '' WHERE key = ?", (key,))
    db.commit()
    broadcast("settings:changed", {})
    return jsonify({"ok": True})


# ============================================================
#  STATS (admin dashboard)
# ============================================================
@app.route("/api/stats")
@login_required
def api_stats():
    today_iso = datetime.utcnow().strftime("%Y-%m-%d")
    pending = query(
        "SELECT COUNT(*) AS c FROM orders WHERE status IN ('pending', 'review')",
        one=True
    )["c"]
    paid_today = query(
        "SELECT COUNT(*) AS c, COALESCE(SUM(amount), 0) AS s FROM orders "
        "WHERE status = 'paid' AND DATE(paid_at) = ?",
        (today_iso,), one=True
    )
    games_count = query("SELECT COUNT(*) AS c FROM games", one=True)["c"]
    pkg_count = query("SELECT COUNT(*) AS c FROM packages", one=True)["c"]

    return jsonify({
        "pending": pending,
        "paid_today_count": paid_today["c"],
        "revenue_today": paid_today["s"] or 0,
        "games_count": games_count,
        "packages_count": pkg_count,
    })


# ============================================================
#  STATIC / TEMPLATES / UPLOADS
# ============================================================
@app.route("/uploads/<path:filename>")
def serve_upload(filename):
    return send_from_directory(str(UPLOAD_DIR), filename)


@app.route("/")
def page_shop():
    return render_template("shop.html")


@app.route("/admin")
def page_admin():
    return render_template("admin.html")


# ============================================================
#  ERROR HANDLERS
# ============================================================
@app.errorhandler(413)
def too_large(e):
    return jsonify({"error": "file_too_large", "max_mb": MAX_UPLOAD_MB}), 413


@app.errorhandler(500)
def server_error(e):
    return jsonify({"error": "server_error", "detail": str(e)}), 500


# ============================================================
#  RUN
# ============================================================
if __name__ == "__main__":
    if not DB_PATH.exists():
        print("⚠️  Database not found. Initializing...")
        from init_db import init as init_database
        init_database()
        print("")
    socketio.run(app, debug=True, host="0.0.0.0", port=5000, allow_unsafe_werkzeug=True)
