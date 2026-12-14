// GET /api/week?start=YYYY-MM-DD   获取某周（周一开始）所有人的空闲时段
// PUT /api/week                    覆盖某人某周的空闲时段
//     body: { user, start, slots: [{ date, start, end }] }   时间单位：分钟（0–1440）
import {
  json, HttpError, parseMonday, weekDates, cleanName, mergeRanges, weekPayload,
  NAME_MAX, MAX_BODY, MAX_SLOTS_PER_WEEK,
} from '../../lib/shared.js';

export async function onRequestGet({ request, env }) {
  const monday = parseMonday(new URL(request.url).searchParams.get('start') || '');
  return json(await weekPayload(env.DB, monday));
}

export async function onRequestPut({ request, env }) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BODY) throw new HttpError(413, '请求体过大');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, '请求体过大');

  let body;
  try { body = JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'JSON 格式错误'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, '参数错误');

  const name = cleanName(body.user);
  if (!name) throw new HttpError(400, `名字需为 1-${NAME_MAX} 个字符`);
  const monday = parseMonday(body.start);
  const dates = weekDates(monday);

  const raw = body.slots ?? [];
  if (!Array.isArray(raw) || raw.length > MAX_SLOTS_PER_WEEK) throw new HttpError(400, '时段数据格式错误');

  const perDay = Object.fromEntries(dates.map(d => [d, []]));
  for (const s of raw) {
    if (!s || typeof s !== 'object') throw new HttpError(400, '时段数据格式错误');
    const { date, start, end } = s;
    if (!(date in perDay)) throw new HttpError(400, `日期 ${date} 不在本周内`);
    if (!Number.isInteger(start) || !Number.isInteger(end)) throw new HttpError(400, '时间必须为整数分钟');
    if (!(start >= 0 && start < end && end <= 1440)) throw new HttpError(400, `时间范围无效: ${date} ${start}-${end}`);
    perDay[date].push([start, end]);
  }

  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const insert = db.prepare('INSERT INTO slots (user, date, start_min, end_min) VALUES (?1, ?2, ?3, ?4)');
  const stmts = [
    db.prepare('DELETE FROM slots WHERE user = ?1 AND date BETWEEN ?2 AND ?3').bind(name, dates[0], dates[6]),
  ];
  for (const d of dates) {
    for (const [s, e] of mergeRanges(perDay[d])) stmts.push(insert.bind(name, d, s, e));
  }
  stmts.push(
    db.prepare(
      `INSERT INTO users (name, created, updated) VALUES (?1, ?2, ?2)
       ON CONFLICT(name) DO UPDATE SET updated = excluded.updated`
    ).bind(name, now)
  );

  await db.batch(stmts);   // D1 的 batch 在一个事务中执行，要么全部成功要么全部回滚
  return json(await weekPayload(db, monday));
}
