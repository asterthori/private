// GET /api/config —— 告诉前端是否需要访问口令（实际响应由 _middleware.js 返回）
import { json } from '../../lib/shared.js';

export function onRequestGet({ env }) {
  return json({ needCode: Boolean(String(env.ACCESS_CODE || '').trim()) });
}
