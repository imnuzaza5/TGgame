# TopGame.shop — เว็บเติมเกม (Flask + SQLite)

ระบบเติมเกมแบบรับโอน-แจ้งโอน พร้อมหน้าแอดมินจัดการ
สร้างด้วย Python + Flask + SQLite + HTML/CSS/JavaScript

---

## โครงสร้างไฟล์

```
topgame/
├── app.py                  # Flask app + API endpoints
├── init_db.py              # สคริปต์สร้างฐานข้อมูล + seed data
├── requirements.txt        # Python packages
├── README.md
├── instance/
│   └── topgame.db          # SQLite database (สร้างอัตโนมัติ)
├── uploads/                # ไฟล์ที่ลูกค้า/แอดมินอัปโหลด
│   ├── games/              # รูปปกเกม
│   └── slips/              # สลิปการโอน
├── templates/
│   ├── shop.html           # หน้าลูกค้า
│   └── admin.html          # หน้าแอดมิน
└── static/
    ├── css/
    │   ├── common.css      # ตัวแปรและ base styles
    │   ├── shop.css
    │   └── admin.css
    └── js/
        ├── shop.js         # logic หน้าลูกค้า
        └── admin.js        # logic หน้าแอดมิน
```

---

## วิธีติดตั้งและรัน

### 1. ต้องมี Python 3.9+

```bash
python --version
```

### 2. สร้าง virtual environment (แนะนำ)

```bash
python -m venv venv

# macOS / Linux
source venv/bin/activate

# Windows
venv\Scripts\activate
```

### 3. ติดตั้ง dependencies

```bash
pip install -r requirements.txt
```

### 4. สร้างฐานข้อมูล (ทำครั้งแรกครั้งเดียว)

```bash
python init_db.py
```

จะสร้างไฟล์ `instance/topgame.db` พร้อมข้อมูลตัวอย่าง 4 เกม + 11 แพ็คเกจ
และ admin user สำหรับ login:
- **username:** `admin`
- **password:** `admin123`

### 5. รันเซิร์ฟเวอร์

```bash
python app.py
```

เปิดเบราว์เซอร์:
- **หน้าลูกค้า:** http://localhost:5000
- **หน้าแอดมิน:** http://localhost:5000/admin

---

## API Endpoints

### Public (ไม่ต้อง login)
| Method | Path | คำอธิบาย |
|---|---|---|
| GET  | `/api/games` | รายการเกมทั้งหมด |
| GET  | `/api/packages?game_id=X` | แพ็คเกจของเกม |
| GET  | `/api/settings` | ข้อมูลร้าน + บัญชี |
| POST | `/api/orders` | สร้างออเดอร์ใหม่ |
| GET  | `/api/orders/<id>` | ดูออเดอร์ |
| POST | `/api/orders/<id>/slip` | อัปโหลดสลิป (multipart) |
| POST | `/api/login` | login admin |

### Admin only
| Method | Path | คำอธิบาย |
|---|---|---|
| GET    | `/api/orders` | ออเดอร์ทั้งหมด |
| PATCH  | `/api/orders/<id>/status` | เปลี่ยนสถานะ |
| POST   | `/api/games` | เพิ่มเกม |
| PUT    | `/api/games/<id>` | แก้ไข |
| DELETE | `/api/games/<id>` | ลบ |
| POST   | `/api/games/<id>/image` | อัปโหลดรูปปก |
| POST   | `/api/packages` | เพิ่ม |
| PUT    | `/api/packages/<id>` | แก้ไข |
| DELETE | `/api/packages/<id>` | ลบ |
| PUT    | `/api/settings` | บันทึกการตั้งค่า |
| GET    | `/api/stats` | สถิติ dashboard |

---

## โครงสร้างฐานข้อมูล

```sql
users         (id, username, password_hash, created_at)
games         (id, name, description, fields, image_path, color, sort_order)
packages      (id, game_id → games, name, price, cost, note, sort_order)
orders        (id TEXT, game_id, package_id, customer_data, contact, amount,
               status, slip_path, admin_note, created_at, submitted_at, paid_at)
settings      (key TEXT PRIMARY KEY, value TEXT)
```

ดูสคีมาเต็มได้ใน `init_db.py`

---

## ฟีเจอร์ที่มี

✅ หน้าลูกค้า: เลือกเกม → เลือกแพ็คเกจ → กรอกข้อมูล → โอนเงิน → อัปโหลดสลิป
✅ หน้าแอดมิน: login + dashboard + ออเดอร์ + จัดการเกม + จัดการแพ็คเกจ + ตั้งค่า
✅ อัปโหลดรูปปกเกมจากเครื่อง (เก็บใน `uploads/games/`)
✅ อัปโหลดสลิปจากลูกค้า (เก็บใน `uploads/slips/`)
✅ ดูสลิปแบบ lightbox + อนุมัติ/ยกเลิกออเดอร์
✅ Session-based auth พร้อม password hashing (Werkzeug)
✅ SQLite พร้อม foreign keys, indexes, ON DELETE CASCADE

---

## สิ่งที่ต้องเพิ่มก่อน deploy จริง

⚠️ **เปลี่ยน SECRET_KEY** ตั้ง env variable `SECRET_KEY` แทน auto-gen
⚠️ **เปลี่ยนรหัสผ่าน admin** หลัง init_db.py ครั้งแรก
⚠️ **เพิ่ม HTTPS** ต้องใช้ reverse proxy (nginx/caddy) หน้า Flask
⚠️ **เปลี่ยน WSGI server** ใช้ gunicorn/uwsgi แทน Flask dev server
⚠️ **เชื่อม SlipOK API** เพื่อตรวจสลิปอัตโนมัติ (ตอนนี้แอดมินกดอนุมัติเอง)
⚠️ **ใช้ PostgreSQL** ถ้ามี traffic เยอะ SQLite จะ lock เวลาเขียนพร้อมกัน
⚠️ **ทำ backup** ฐานข้อมูล + โฟลเดอร์ `uploads/` เป็นประจำ

---

## ตัวอย่าง deploy ด้วย gunicorn

```bash
pip install gunicorn
gunicorn -w 4 -b 0.0.0.0:8000 app:app
```

แล้วใช้ nginx ทำ reverse proxy + serve `/uploads/` และ `/static/` ตรงๆ ไม่ผ่าน Flask

---

## License

MIT — ใช้ได้อิสระ
