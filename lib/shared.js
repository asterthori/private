// 共同时间规划 —— Cloudflare Pages Functions 公共逻辑
// 数据存储：Cloudflare D1（绑定变量名 DB）

export const NAME_MAX = 20;
export const MAX_BODY = 256 * 1024;
export const MAX_SLOTS_PER_WEEK = 7 * 24;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/* ---------------- 数据表（首次请求时自动创建） ---------------- */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     name    TEXT PRIMARY KEY,
     created INTEGER NOT NULL,
     updated INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS slots (
     id        INTEGER PRIMARY KEY AUTOINCREMENT,
     user      TEXT    NOT NULL,
     date      TEXT    NOT NULL,
     start_min INTEGER NOT NULL,
     end_min   INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_slots_date ON slots(date)`,
  `CREATE INDEX IF NOT EXISTS idx_slots_user_date ON slots(user, date)`,
];

let schemaReady = false;
export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map(sql => db.prepare(sql)));
  schemaReady = true;
}

/* ---------------- 校验工具 ---------------- */
export function parseMonday(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new HttpError(400, '日期格式应为 YYYY-MM-DD');
  }
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new HttpError(400, '日期无效');
  }
  if (dt.getUTCDay() !== 1) throw new HttpError(400, '周起始日期必须是星期一');
  return dt;
}

export function weekDates(monday) {
  return Array.from({ length: 7 }, (_, i) =>
    new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10));
}

export function cleanName(name) {
  if (typeof name !== 'string') return null;
  name = name.replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < 1 || len > NAME_MAX) return null;
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

export function mergeRanges(ranges) {
  const arr = ranges.map(r => [r[0], r[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [];
  for (const [s, e] of arr) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** 常量时间比较，避免口令被逐位猜测 */
export function safeEqual(a, b) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  const n = Math.max(ea.length, eb.length);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < n; i++) diff |= (ea[i] | 0) ^ (eb[i] | 0);
  return diff === 0;
}

/* ---------------- 查询 ---------------- */
export async function weekPayload(db, monday) {
  const dates = weekDates(monday);
  const [users, slots] = await db.batch([
    db.prepare('SELECT name FROM users ORDER BY created, rowid'),
    db.prepare(
      `SELECT user, date, start_min AS "start", end_min AS "end"
         FROM slots
        WHERE date BETWEEN ?1 AND ?2
        ORDER BY date, start_min, user`
    ).bind(dates[0], dates[6]),
  ]);
  return {
    start: dates[0],
    users: users.results.map(r => r.name),
    slots: slots.results,
  };
}
