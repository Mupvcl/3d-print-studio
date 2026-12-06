const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function nowIso() {
  return new Date().toISOString().slice(0, 19);
}

function newId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(`print3d_salt_${password}`, 'utf8').digest('hex');
}

// =========================================================
// SUPABASE REST ADAPTER
// =========================================================
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || '';
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

async function sbFetch(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${endpoint}`;
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.hint)) || `Supabase error ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function defaultSettingsObj() {
  return {
    companyName: 'Xưởng in 3D FPOLY',
    announcement: 'Chào mừng! Nhập Họ tên, Lớp, MSSV và gửi Link Google Drive (nhớ bật quyền "Bất kỳ ai có đường liên kết đều có thể xem").',
    defaultMaterials: 'PLA,PETG,ABS,Resin,TPU',
    bankCode: '',
    bankAccountNo: '',
    bankAccountName: '',
    pricePerGram: 1500,
    pricePerHour: 10000,
    baseFee: 0,
    commissionRate: 30,
    openingBalance: 0,
    webhookSecret: ''
  };
}

function mapSettingsFromSql(r) {
  if (!r) return defaultSettingsObj();
  return {
    companyName: r.company_name || 'Xưởng in 3D FPOLY',
    announcement: r.announcement || '',
    defaultMaterials: r.default_materials || 'PLA,PETG,ABS,Resin,TPU',
    bankCode: r.bank_code || '',
    bankAccountNo: r.bank_account_no || '',
    bankAccountName: r.bank_account_name || '',
    pricePerGram: r.price_per_gram !== null && r.price_per_gram !== undefined ? Number(r.price_per_gram) : 1500,
    pricePerHour: r.price_per_hour !== null && r.price_per_hour !== undefined ? Number(r.price_per_hour) : 10000,
    baseFee: r.base_fee !== null && r.base_fee !== undefined ? Number(r.base_fee) : 0,
    commissionRate: r.commission_rate !== null && r.commission_rate !== undefined ? Number(r.commission_rate) : 30,
    openingBalance: r.opening_balance !== null && r.opening_balance !== undefined ? Number(r.opening_balance) : 0,
    webhookSecret: r.webhook_secret || ''
  };
}

function mapOrderFromSql(r) {
  return {
    id: r.id,
    studentName: r.student_name,
    studentId: r.student_id,
    customerEmail: r.customer_email || '',
    classId: r.class_id,
    className: r.class_name,
    fileName: r.file_name,
    driveLink: r.drive_link,
    material: r.material,
    color: r.color || '',
    quantity: Number(r.quantity || 1),
    customerNote: r.customer_note || '',
    status: r.status || 'pending',
    isPrinted: Boolean(r.is_printed),
    isPaid: Boolean(r.is_paid),
    paymentMethod: r.payment_method || '',
    weightGrams: r.weight_grams !== null && r.weight_grams !== undefined ? Number(r.weight_grams) : null,
    printHours: r.print_hours !== null && r.print_hours !== undefined ? Number(r.print_hours) : null,
    quotePrice: r.quote_price !== null && r.quote_price !== undefined ? Number(r.quote_price) : null,
    quoteNote: r.quote_note || '',
    errorReason: r.error_reason || '',
    resubmitCount: Number(r.resubmit_count || 0),
    quotedBy: r.quoted_by || '',
    printedBy: r.printed_by || '',
    assignedToId: r.assigned_to_id || '',
    assignedToName: r.assigned_to_name || '',
    commissionPaid: Boolean(r.commission_paid),
    commissionPaidAt: r.commission_paid_at || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    printedAt: r.printed_at || ''
  };
}

function mapManagerFromSql(r) {
  return {
    id: r.id,
    username: r.username,
    name: r.name,
    passwordHash: r.password_hash,
    role: r.role,
    active: Boolean(r.active),
    bankCode: r.bank_code || '',
    bankAccountNo: r.bank_account_no || '',
    bankAccountName: r.bank_account_name || '',
    commissionRate: r.commission_rate !== null && r.commission_rate !== undefined ? Number(r.commission_rate) : null,
    createdAt: r.created_at,
    createdBy: r.created_by || ''
  };
}

function mapInviteFromSql(r) {
  return {
    token: r.token,
    label: r.label || '',
    role: r.role,
    createdBy: r.created_by || '',
    createdAt: r.created_at,
    active: Boolean(r.active),
    usedBy: r.used_by || '',
    usedAt: r.used_at || ''
  };
}

function mapSessionFromSql(r) {
  return {
    token: r.token,
    managerId: r.manager_id,
    username: r.username,
    name: r.name,
    role: r.role,
    expiresAt: r.expires_at
  };
}

function mapExpenseFromSql(r) {
  return {
    id: r.id,
    title: r.title || '',
    amount: Number(r.amount || 0),
    note: r.note || '',
    createdBy: r.created_by || '',
    createdAt: r.created_at
  };
}

// =========================================================
// LOCAL JSON FALLBACK
// =========================================================
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

function loadLocalDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let db = null;
  if (fs.existsSync(DB_PATH)) {
    try { db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')); } catch { db = null; }
  }
  if (!db || typeof db !== 'object') db = {};
  db.settings = { ...defaultSettingsObj(), ...(db.settings || {}) };
  if (!Array.isArray(db.classes)) db.classes = [
    { id: 'CLS-DEFAULT1', name: 'K18-CNTT', description: 'Lớp Công nghệ thông tin K18', createdAt: nowIso() },
    { id: 'CLS-DEFAULT2', name: 'K18-CoKhi', description: 'Lớp Cơ khí chế tạo K18', createdAt: nowIso() }
  ];
  if (!Array.isArray(db.orders)) db.orders = [];
  if (!Array.isArray(db.managers) || db.managers.length === 0) {
    const defPass = process.env.ADMIN_PASSWORD || 'admin123';
    db.managers = [{
      id: newId('MGR'),
      username: 'admin',
      name: 'Chủ Xưởng In 3D',
      passwordHash: hashPassword(defPass),
      role: 'owner',
      active: true,
      createdAt: nowIso(),
      createdBy: 'system'
    }];
  }
  if (!Array.isArray(db.invites)) db.invites = [];
  if (!Array.isArray(db.sessions)) db.sessions = [];
  if (!Array.isArray(db.expenses)) db.expenses = [];
  return db;
}

function saveLocalDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
}

const CACHE_TTL_MS = 15000;
const warmCache = {
  settings: { value: null, expiresAt: 0 },
  classes: { value: null, expiresAt: 0 },
  managers: { value: null, expiresAt: 0 }
};

function getCached(key) {
  const entry = warmCache[key];
  if (entry && entry.value !== null && Date.now() < entry.expiresAt) {
    return entry.value;
  }
  return null;
}

function setCached(key, val) {
  warmCache[key] = { value: val, expiresAt: Date.now() + CACHE_TTL_MS };
  return val;
}

function invalidateCache(key) {
  if (key) warmCache[key] = { value: null, expiresAt: 0 };
}

let seededAdmin = false;
async function ensureSupabaseSeeded() {
  if (!USE_SUPABASE || seededAdmin) return;
  const [mgrs, sets] = await Promise.all([
    sbFetch('managers?select=id&limit=1'),
    sbFetch('app_settings?select=id&limit=1')
  ]);
  if (Array.isArray(mgrs) && mgrs.length === 0) {
    const defPass = process.env.ADMIN_PASSWORD || 'admin123';
    await sbFetch('managers', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: newId('MGR'),
        username: 'admin',
        name: 'Chủ Xưởng In 3D',
        password_hash: hashPassword(defPass),
        role: 'owner',
        active: true,
        created_at: nowIso(),
        created_by: 'system'
      })
    });
  }
  if (Array.isArray(sets) && sets.length === 0) {
    const def = defaultSettingsObj();
    await sbFetch('app_settings', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: 1,
        company_name: def.companyName,
        announcement: def.announcement,
        default_materials: def.defaultMaterials,
        bank_code: def.bankCode,
        bank_account_no: def.bankAccountNo,
        bank_account_name: def.bankAccountName,
        price_per_gram: def.pricePerGram,
        price_per_hour: def.pricePerHour,
        base_fee: def.baseFee
      })
    });
  }
  seededAdmin = true;
}

const dbApi = {
  isCloud() {
    return USE_SUPABASE;
  },

  async getSettings() {
    if (!USE_SUPABASE) return loadLocalDb().settings;
    const cached = getCached('settings');
    if (cached) return cached;

    let rows = await sbFetch('app_settings?id=eq.1');
    if (rows && rows.length > 0) {
      seededAdmin = true;
      return setCached('settings', mapSettingsFromSql(rows[0]));
    }
    await ensureSupabaseSeeded();
    rows = await sbFetch('app_settings?id=eq.1');
    return setCached('settings', mapSettingsFromSql(rows[0]));
  },

  async updateSettings(patch) {
    invalidateCache('settings');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      Object.assign(db.settings, patch);
      saveLocalDb(db);
      return db.settings;
    }
    const payload = {};
    if (patch.companyName !== undefined) payload.company_name = patch.companyName;
    if (patch.announcement !== undefined) payload.announcement = patch.announcement;
    if (patch.defaultMaterials !== undefined) payload.default_materials = patch.defaultMaterials;
    if (patch.bankCode !== undefined) payload.bank_code = patch.bankCode;
    if (patch.bankAccountNo !== undefined) payload.bank_account_no = patch.bankAccountNo;
    if (patch.bankAccountName !== undefined) payload.bank_account_name = patch.bankAccountName;
    if (patch.pricePerGram !== undefined) payload.price_per_gram = patch.pricePerGram;
    if (patch.pricePerHour !== undefined) payload.price_per_hour = patch.pricePerHour;
    if (patch.baseFee !== undefined) payload.base_fee = patch.baseFee;
    if (patch.commissionRate !== undefined) payload.commission_rate = patch.commissionRate;
    if (patch.openingBalance !== undefined) payload.opening_balance = patch.openingBalance;
    if (patch.webhookSecret !== undefined) payload.webhook_secret = patch.webhookSecret;
    const rows = await sbFetch('app_settings?id=eq.1', {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(payload)
    });
    return setCached('settings', mapSettingsFromSql(rows[0]));
  },

  async getClasses() {
    if (!USE_SUPABASE) {
      return [...loadLocalDb().classes].sort((a, b) => a.name.localeCompare(b.name));
    }
    const cached = getCached('classes');
    if (cached) return cached;
    const rows = await sbFetch('print_classes?select=id,name,description,created_at&order=name.asc');
    return setCached('classes', rows.map((r) => ({ id: r.id, name: r.name, description: r.description || '', createdAt: r.created_at })));
  },

  async createClass(cls) {
    invalidateCache('classes');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.classes.push(cls);
      saveLocalDb(db);
      return cls;
    }
    await sbFetch('print_classes', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ id: cls.id, name: cls.name, description: cls.description || '', created_at: cls.createdAt })
    });
    return cls;
  },

  async updateClass(id, patch) {
    invalidateCache('classes');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      const c = db.classes.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
      saveLocalDb(db);
      return c;
    }
    await sbFetch(`print_classes?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(patch)
    });
  },

  async deleteClass(id) {
    invalidateCache('classes');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.classes = db.classes.filter((x) => x.id !== id);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`print_classes?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getOrders(mode = 'all') {
    if (!USE_SUPABASE) {
      return [...loadLocalDb().orders].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    const cols = mode === 'public'
      ? 'id,student_name,student_id,customer_email,class_id,class_name,file_name,drive_link,material,color,quantity,customer_note,status,is_printed,is_paid,payment_method,weight_grams,print_hours,quote_price,quote_note,error_reason,resubmit_count,created_at,printed_at'
      : '*';
    const rows = await sbFetch(`print_orders?select=${cols}&order=created_at.desc`);
    return rows.map(mapOrderFromSql);
  },

  async getOrderById(id) {
    if (!USE_SUPABASE) {
      return loadLocalDb().orders.find((o) => o.id === id) || null;
    }
    const rows = await sbFetch(`print_orders?id=eq.${encodeURIComponent(id)}`);
    return rows[0] ? mapOrderFromSql(rows[0]) : null;
  },

  async getOrderPaymentStatus(id) {
    if (!USE_SUPABASE) {
      const o = loadLocalDb().orders.find((item) => item.id === id);
      return o ? { id: o.id, isPaid: !!o.isPaid, paymentMethod: o.paymentMethod || 'none' } : null;
    }
    const rows = await sbFetch(`print_orders?id=eq.${encodeURIComponent(id)}&select=id,is_paid,payment_method`);
    if (!rows[0]) return null;
    return {
      id: rows[0].id,
      isPaid: !!rows[0].is_paid,
      paymentMethod: rows[0].payment_method || 'none'
    };
  },

  async createOrder(o) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.orders.push(o);
      saveLocalDb(db);
      return o;
    }
    await sbFetch('print_orders', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: o.id,
        student_name: o.studentName,
        student_id: o.studentId,
        customer_email: o.customerEmail || '',
        class_id: o.classId,
        class_name: o.className,
        file_name: o.fileName,
        drive_link: o.driveLink,
        material: o.material,
        color: o.color || '',
        quantity: o.quantity,
        customer_note: o.customerNote || '',
        status: o.status,
        is_printed: Boolean(o.isPrinted),
        is_paid: Boolean(o.isPaid),
        payment_method: o.paymentMethod || '',
        weight_grams: o.weightGrams ?? null,
        print_hours: o.printHours ?? null,
        quote_price: o.quotePrice ?? null,
        quote_note: o.quoteNote || '',
        error_reason: o.errorReason || '',
        resubmit_count: Number(o.resubmitCount || 0),
        quoted_by: o.quotedBy || '',
        printed_by: o.printedBy || '',
        assigned_to_id: o.assignedToId || '',
        assigned_to_name: o.assignedToName || '',
        commission_paid: Boolean(o.commissionPaid),
        commission_paid_at: o.commissionPaidAt || '',
        created_at: o.createdAt,
        updated_at: o.updatedAt,
        printed_at: o.printedAt || ''
      })
    });
    return o;
  },

  async updateOrder(id, patch) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      const o = db.orders.find((x) => x.id === id);
      if (!o) return null;
      Object.assign(o, patch);
      saveLocalDb(db);
      return o;
    }
    const sqlPatch = {};
    if ('customerEmail' in patch) sqlPatch.customer_email = patch.customerEmail || '';
    if ('classId' in patch) sqlPatch.class_id = patch.classId;
    if ('className' in patch) sqlPatch.class_name = patch.className;
    if ('fileName' in patch) sqlPatch.file_name = patch.fileName;
    if ('driveLink' in patch) sqlPatch.drive_link = patch.driveLink;
    if ('customerNote' in patch) sqlPatch.customer_note = patch.customerNote;
    if ('status' in patch) sqlPatch.status = patch.status;
    if ('isPrinted' in patch) sqlPatch.is_printed = Boolean(patch.isPrinted);
    if ('isPaid' in patch) sqlPatch.is_paid = Boolean(patch.isPaid);
    if ('paymentMethod' in patch) sqlPatch.payment_method = patch.paymentMethod || '';
    if ('weightGrams' in patch) sqlPatch.weight_grams = patch.weightGrams;
    if ('printHours' in patch) sqlPatch.print_hours = patch.printHours;
    if ('quotePrice' in patch) sqlPatch.quote_price = patch.quotePrice;
    if ('quoteNote' in patch) sqlPatch.quote_note = patch.quoteNote;
    if ('errorReason' in patch) sqlPatch.error_reason = patch.errorReason;
    if ('resubmitCount' in patch) sqlPatch.resubmit_count = Number(patch.resubmitCount || 0);
    if ('quotedBy' in patch) sqlPatch.quoted_by = patch.quotedBy;
    if ('printedBy' in patch) sqlPatch.printed_by = patch.printedBy;
    if ('assignedToId' in patch) sqlPatch.assigned_to_id = patch.assignedToId;
    if ('assignedToName' in patch) sqlPatch.assigned_to_name = patch.assignedToName;
    if ('commissionPaid' in patch) sqlPatch.commission_paid = Boolean(patch.commissionPaid);
    if ('commissionPaidAt' in patch) sqlPatch.commission_paid_at = patch.commissionPaidAt;
    if ('printedAt' in patch) sqlPatch.printed_at = patch.printedAt;
    if ('createdAt' in patch) sqlPatch.created_at = patch.createdAt;
    if ('updatedAt' in patch) sqlPatch.updated_at = patch.updatedAt;
    const rows = await sbFetch(`print_orders?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(sqlPatch)
    });
    return rows[0] ? mapOrderFromSql(rows[0]) : null;
  },

  async updateOrdersByClass(oldClassId, newClassId, newClassName) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      for (const o of db.orders) {
        if (o.classId === oldClassId) {
          o.classId = newClassId;
          o.className = newClassName;
        }
      }
      saveLocalDb(db);
      return;
    }
    await sbFetch(`print_orders?class_id=eq.${encodeURIComponent(oldClassId)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ class_id: newClassId, class_name: newClassName })
    });
  },

  async deleteOrder(id) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.orders = db.orders.filter((x) => x.id !== id);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`print_orders?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getManagers() {
    if (!USE_SUPABASE) return loadLocalDb().managers;
    const cached = getCached('managers');
    if (cached) return cached;

    let rows = await sbFetch('managers?order=created_at.asc');
    if (rows && rows.length > 0) {
      return setCached('managers', rows.map(mapManagerFromSql));
    }
    await ensureSupabaseSeeded();
    rows = await sbFetch('managers?order=created_at.asc');
    return setCached('managers', rows.map(mapManagerFromSql));
  },

  async createManager(m) {
    invalidateCache('managers');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.managers.push(m);
      saveLocalDb(db);
      return m;
    }
    await sbFetch('managers', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: m.id,
        username: m.username,
        name: m.name,
        password_hash: m.passwordHash,
        role: m.role,
        active: Boolean(m.active),
        created_at: m.createdAt,
        created_by: m.createdBy || ''
      })
    });
    return m;
  },

  async updateManager(id, patch) {
    invalidateCache('managers');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      const m = db.managers.find((x) => x.id === id);
      if (m) Object.assign(m, patch);
      saveLocalDb(db);
      return;
    }
    const sqlPatch = {};
    if ('active' in patch) sqlPatch.active = Boolean(patch.active);
    if ('role' in patch) sqlPatch.role = patch.role;
    if ('passwordHash' in patch) sqlPatch.password_hash = patch.passwordHash;
    if ('bankCode' in patch) sqlPatch.bank_code = patch.bankCode;
    if ('bankAccountNo' in patch) sqlPatch.bank_account_no = patch.bankAccountNo;
    if ('bankAccountName' in patch) sqlPatch.bank_account_name = patch.bankAccountName;
    if ('commissionRate' in patch) sqlPatch.commission_rate = patch.commissionRate;
    await sbFetch(`managers?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(sqlPatch)
    });
  },

  async deleteManager(id) {
    invalidateCache('managers');
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.managers = db.managers.filter((x) => x.id !== id);
      db.sessions = db.sessions.filter((s) => s.managerId !== id);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`sessions?manager_id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    await sbFetch(`managers?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async getInvites() {
    if (!USE_SUPABASE) {
      return [...loadLocalDb().invites].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    const rows = await sbFetch('invites?order=created_at.desc');
    return rows.map(mapInviteFromSql);
  },

  async createInvite(inv) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.invites.push(inv);
      saveLocalDb(db);
      return inv;
    }
    await sbFetch('invites', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        token: inv.token,
        label: inv.label,
        role: inv.role,
        created_by: inv.createdBy,
        created_at: inv.createdAt,
        active: Boolean(inv.active),
        used_by: inv.usedBy || '',
        used_at: inv.usedAt || ''
      })
    });
    return inv;
  },

  async updateInvite(token, patch) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      const inv = db.invites.find((x) => x.token === token);
      if (inv) Object.assign(inv, patch);
      saveLocalDb(db);
      return;
    }
    const sqlPatch = {};
    if ('active' in patch) sqlPatch.active = Boolean(patch.active);
    if ('usedBy' in patch) sqlPatch.used_by = patch.usedBy;
    if ('usedAt' in patch) sqlPatch.used_at = patch.usedAt;
    await sbFetch(`invites?token=eq.${encodeURIComponent(token)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(sqlPatch)
    });
  },

  async deleteInvite(token) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.invites = db.invites.filter((x) => x.token !== token);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`invites?token=eq.${encodeURIComponent(token)}`, { method: 'DELETE' });
  },

  async getSession(token) {
    if (!USE_SUPABASE) {
      return loadLocalDb().sessions.find((s) => s.token === token) || null;
    }
    const rows = await sbFetch(`sessions?token=eq.${encodeURIComponent(token)}`);
    return rows[0] ? mapSessionFromSql(rows[0]) : null;
  },

  async createSession(sess) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.sessions.push(sess);
      saveLocalDb(db);
      return sess;
    }
    await sbFetch('sessions', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        token: sess.token,
        manager_id: sess.managerId,
        username: sess.username,
        name: sess.name,
        role: sess.role,
        expires_at: sess.expiresAt
      })
    });
    return sess;
  },

  async deleteSession(token) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.sessions = db.sessions.filter((s) => s.token !== token);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`sessions?token=eq.${encodeURIComponent(token)}`, { method: 'DELETE' });
  },

  async deleteSessionsByManager(managerId) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.sessions = db.sessions.filter((s) => s.managerId !== managerId);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`sessions?manager_id=eq.${encodeURIComponent(managerId)}`, { method: 'DELETE' });
  },

  async getBackupMeta() {
    const row = await this.getSession('__SYSTEM_BACKUP_META__');
    if (!row) return { lastBackupAt: '', targetEmail: '', summary: '' };
    return {
      lastBackupAt: row.expiresAt || '',
      targetEmail: row.username || '',
      summary: row.name || ''
    };
  },

  async saveBackupMeta({ lastBackupAt, targetEmail, summary }) {
    const metaSess = {
      token: '__SYSTEM_BACKUP_META__',
      managerId: 'SYSTEM',
      username: String(targetEmail || ''),
      name: String(summary || ''),
      role: 'backup_meta',
      expiresAt: String(lastBackupAt || nowIso())
    };
    await this.deleteSession('__SYSTEM_BACKUP_META__');
    await this.createSession(metaSess);
    return { lastBackupAt: metaSess.expiresAt, targetEmail: metaSess.username, summary: metaSess.name };
  },

  async getExpenses() {
    if (!USE_SUPABASE) {
      return [...loadLocalDb().expenses].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    const rows = await sbFetch('workshop_expenses?order=created_at.desc');
    return rows.map(mapExpenseFromSql);
  },

  async createExpense(exp) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.expenses.push(exp);
      saveLocalDb(db);
      return exp;
    }
    await sbFetch('workshop_expenses', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: exp.id,
        title: exp.title,
        amount: Number(exp.amount || 0),
        note: exp.note || '',
        created_by: exp.createdBy || '',
        created_at: exp.createdAt
      })
    });
    return exp;
  },

  async deleteExpense(id) {
    if (!USE_SUPABASE) {
      const db = loadLocalDb();
      db.expenses = db.expenses.filter((x) => x.id !== id);
      saveLocalDb(db);
      return;
    }
    await sbFetch(`workshop_expenses?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
};

module.exports = {
  dbApi,
  nowIso,
  newId,
  hashPassword
};
