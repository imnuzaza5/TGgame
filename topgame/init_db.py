"""
Database initialization for TopGame.shop
Creates schema and seeds with sample data + default admin user.
Run:  python init_db.py
"""
import sqlite3
from pathlib import Path
from werkzeug.security import generate_password_hash

BASE_DIR = Path(__file__).parent
DB_PATH = BASE_DIR / "instance" / "topgame.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

SCHEMA = """
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS packages;
DROP TABLE IF EXISTS games;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS settings;

CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT,
    phone TEXT,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    fields TEXT DEFAULT 'Player ID',
    image_path TEXT DEFAULT '',
    color TEXT DEFAULT '#c6ff3d',
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE packages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    cost REAL DEFAULT 0,
    note TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
);

CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    customer_id INTEGER,
    game_id INTEGER NOT NULL,
    package_id INTEGER NOT NULL,
    customer_data TEXT NOT NULL,
    contact TEXT NOT NULL,
    amount REAL NOT NULL,
    status TEXT DEFAULT 'pending',
    slip_path TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    submitted_at TIMESTAMP,
    paid_at TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
    FOREIGN KEY (game_id) REFERENCES games(id),
    FOREIGN KEY (package_id) REFERENCES packages(id)
);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT
);

CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_created ON orders(created_at);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_packages_game ON packages(game_id);
"""

GAMES_SEED = [
    ("Free Fire", "เติมเพชร Garena ส่งไอเทมไว", "Player ID", "#ff5b6e"),
    ("Mobile Legends", "เติม Diamond ML ปลอดภัย 100%", "User ID, Zone ID", "#60a5fa"),
    ("Arena of Valor", "เติมบัตร RoV ราคาดี", "Player ID", "#ffb547"),
    ("PUBG Mobile", "เติม UC PUBG รวดเร็ว", "Player ID", "#c6ff3d"),
]

PACKAGES_SEED = [
    # game_id, name, price, cost, note
    (1, "100 เพชร", 25, 22, ""),
    (1, "310 เพชร", 79, 68, "แพ็คยอดนิยม"),
    (1, "520 เพชร", 129, 113, ""),
    (1, "1060 เพชร", 249, 225, ""),
    (2, "86 Diamond", 49, 42, ""),
    (2, "172 Diamond", 99, 85, ""),
    (2, "257 Diamond", 145, 125, ""),
    (3, "40 บัตร", 35, 30, ""),
    (3, "220 บัตร", 149, 130, ""),
    (4, "60 UC", 35, 30, ""),
    (4, "325 UC", 175, 152, ""),
]

SETTINGS_SEED = {
    "shop_name": "TopGame.shop",
    "shop_tagline": "เติมเกมราคาถูก ส่งไว 24 ชม.",
    "shop_logo": "",
    "bank_icon": "",
    "contact": "@topgame",
    "bank": "ไทยพาณิชย์ (SCB)",
    "account_number": "123-4-56789-0",
    "account_name": "นาย ตัวอย่าง ใจดี",
    "slipok_api_key": "",
    "slipok_branch_id": "",
    "how_to_order": (
        "1. เลือกเกมที่ต้องการเติมจากหน้าแรก\n"
        "เลือกจากรายการเกมที่เปิดให้บริการ\n"
        "\n"
        "2. เลือกแพ็คเกจและกรอกข้อมูลผู้เล่น\n"
        "ใส่ Player ID หรือ User ID ให้ถูกต้อง พร้อมเบอร์ติดต่อกลับ\n"
        "\n"
        "3. โอนเงินและอัปโหลดสลิป\n"
        "โอนตามจำนวนและบัญชีที่ระบบแสดง แล้วอัปโหลดสลิปการโอน\n"
        "\n"
        "4. รอรับไอเทมในเกม\n"
        "แอดมินจะตรวจสอบสลิปและส่งไอเทมภายใน 5-30 นาที"
    ),
}


def init():
    print(f"📁 Database path: {DB_PATH}")
    conn = sqlite3.connect(str(DB_PATH))
    conn.executescript(SCHEMA)
    conn.commit()
    print("✓ Schema created")

    # default admin user
    admin_pass = "admin123"
    conn.execute(
        "INSERT INTO users (username, password_hash) VALUES (?, ?)",
        ("admin", generate_password_hash(admin_pass)),
    )
    print(f"✓ Admin user created → username: admin / password: {admin_pass}")

    # demo customer
    demo_pass = "demo1234"
    conn.execute(
        "INSERT INTO customers (username, email, phone, password_hash) VALUES (?, ?, ?, ?)",
        ("demo", "demo@example.com", "0812345678", generate_password_hash(demo_pass)),
    )
    print(f"✓ Demo customer created → username: demo / password: {demo_pass}")

    # games
    for name, desc, fields, color in GAMES_SEED:
        conn.execute(
            "INSERT INTO games (name, description, fields, color) VALUES (?, ?, ?, ?)",
            (name, desc, fields, color),
        )
    print(f"✓ {len(GAMES_SEED)} games seeded")

    # packages
    for game_id, name, price, cost, note in PACKAGES_SEED:
        conn.execute(
            "INSERT INTO packages (game_id, name, price, cost, note) VALUES (?, ?, ?, ?, ?)",
            (game_id, name, price, cost, note),
        )
    print(f"✓ {len(PACKAGES_SEED)} packages seeded")

    # settings
    for key, value in SETTINGS_SEED.items():
        conn.execute("INSERT INTO settings (key, value) VALUES (?, ?)", (key, value))
    print(f"✓ {len(SETTINGS_SEED)} settings seeded")

    conn.commit()
    conn.close()
    print("\n✅ Database ready! Run:  python app.py")


if __name__ == "__main__":
    init()
