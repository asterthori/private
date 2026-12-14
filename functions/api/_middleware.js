// 作用于 /api/* 的中间件：访问口令校验、D1 检查、自动建表、统一错误处理
import { json, HttpError, ensureSchema, safeEqual } from '../../lib/shared.js';

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const code = String(env.ACCESS_CODE || '').trim();
  try {
    if (url.pathname === '/api/config') return json({ needCode: Boolean(code) });

    if (!env.DB) {
      return json({ error: '服务器未绑定 D1 数据库（绑定变量名必须是 DB），请按部署说明配置后重新部署' }, 500);
    }

    if (code) {
      let given = '';
      try { given = decodeURIComponent(request.headers.get('X-Access-Code') || ''); } catch { /* 忽略 */ }
      if (!safeEqual(given, code)) return json({ error: '需要正确的访问口令' }, 401);
    }

    await ensureSchema(env.DB);
    return await next();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    return json({ error: '服务器错误: ' + (e && e.message ? e.message : e) }, 500);
  }
}
