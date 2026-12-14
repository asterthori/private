// 其余 /api/* 路径统一返回 404 JSON
import { json } from '../../lib/shared.js';

export function onRequest() {
  return json({ error: '接口不存在' }, 404);
}
