-- Chạy file SQL này 1 lần trong Supabase -> SQL Editor -> New Query -> Run

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  company_name TEXT NOT NULL DEFAULT 'Xưởng in 3D FPOLY',
  announcement TEXT NOT NULL DEFAULT 'Chào mừng! Vui lòng nhập đúng Họ tên, Lớp, MSSV và dán Link Google Drive chứa file in 3D của bạn.',
  default_materials TEXT NOT NULL DEFAULT 'PLA,PETG,ABS,Resin,TPU',
  bank_code TEXT NOT NULL DEFAULT '',
  bank_account_no TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT '',
  price_per_gram NUMERIC NOT NULL DEFAULT 1500,
  price_per_hour NUMERIC NOT NULL DEFAULT 10000,
  base_fee NUMERIC NOT NULL DEFAULT 0,
  commission_rate NUMERIC NOT NULL DEFAULT 30,
  webhook_secret TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS print_classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS print_orders (
  id TEXT PRIMARY KEY,
  student_name TEXT NOT NULL,
  student_id TEXT NOT NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  class_id TEXT NOT NULL,
  class_name TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT 'File in 3D',
  drive_link TEXT NOT NULL,
  material TEXT NOT NULL DEFAULT 'PLA',
  color TEXT DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  customer_note TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  is_printed BOOLEAN NOT NULL DEFAULT FALSE,
  is_paid BOOLEAN NOT NULL DEFAULT FALSE,
  payment_method TEXT NOT NULL DEFAULT '',
  weight_grams NUMERIC NULL,
  print_hours NUMERIC NULL,
  quote_price NUMERIC NULL,
  quote_note TEXT DEFAULT '',
  error_reason TEXT DEFAULT '',
  resubmit_count INTEGER NOT NULL DEFAULT 0,
  quoted_by TEXT DEFAULT '',
  printed_by TEXT DEFAULT '',
  assigned_to_id TEXT DEFAULT '',
  assigned_to_name TEXT DEFAULT '',
  commission_paid BOOLEAN NOT NULL DEFAULT FALSE,
  commission_paid_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  printed_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS managers (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'manager',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  bank_code TEXT NOT NULL DEFAULT '',
  bank_account_no TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT '',
  commission_rate NUMERIC NULL,
  created_at TEXT NOT NULL,
  created_by TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS invites (
  token TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'manager',
  created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  used_by TEXT DEFAULT '',
  used_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  manager_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workshop_expenses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  amount NUMERIC NOT NULL DEFAULT 0,
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

-- Bổ sung cột nếu bảng đã tồn tại từ bản trước
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS bank_code TEXT NOT NULL DEFAULT '';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS bank_account_no TEXT NOT NULL DEFAULT '';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS bank_account_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS price_per_gram NUMERIC NOT NULL DEFAULT 1500;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS price_per_hour NUMERIC NOT NULL DEFAULT 10000;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS base_fee NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS commission_rate NUMERIC NOT NULL DEFAULT 30;
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS webhook_secret TEXT NOT NULL DEFAULT '';

ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS customer_email TEXT NOT NULL DEFAULT '';
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS is_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT '';
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS weight_grams NUMERIC NULL;
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS print_hours NUMERIC NULL;
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS error_reason TEXT DEFAULT '';
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS resubmit_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS assigned_to_id TEXT DEFAULT '';
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS assigned_to_name TEXT DEFAULT '';
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS commission_paid BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.print_orders ADD COLUMN IF NOT EXISTS commission_paid_at TEXT DEFAULT '';

ALTER TABLE public.managers ADD COLUMN IF NOT EXISTS bank_code TEXT NOT NULL DEFAULT '';
ALTER TABLE public.managers ADD COLUMN IF NOT EXISTS bank_account_no TEXT NOT NULL DEFAULT '';
ALTER TABLE public.managers ADD COLUMN IF NOT EXISTS bank_account_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.managers ADD COLUMN IF NOT EXISTS commission_rate NUMERIC NULL;

-- Dữ liệu mặc định ban đầu
INSERT INTO app_settings (id, company_name, announcement, default_materials)
VALUES (
  1,
  'Xưởng in 3D FPOLY',
  'Chào mừng! Nhập Họ tên, Lớp, MSSV và gửi Link Google Drive (nhớ bật quyền "Bất kỳ ai có đường liên kết đều có thể xem").',
  'PLA,PETG,ABS,Resin,TPU'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO print_classes (id, name, description, created_at)
VALUES
  ('CLS-DEFAULT1', 'K18-CNTT', 'Lớp Công nghệ thông tin K18', '2026-01-01T00:00:00'),
  ('CLS-DEFAULT2', 'K18-CoKhi', 'Lớp Cơ khí chế tạo K18', '2026-01-01T00:00:00')
ON CONFLICT (id) DO NOTHING;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER TABLE public.app_settings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_classes DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.print_orders DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.managers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.workshop_expenses DISABLE ROW LEVEL SECURITY;
