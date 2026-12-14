// GET /api/users —— 全部成员名字（按首次加入顺序）
import { json } from '../../lib/shared.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare('SELECT name FROM users ORDER BY created, rowid').all();
  return json({ users: results.map(r => r.name) });
}
