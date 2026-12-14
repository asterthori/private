'use strict';

/* =========================================================
 * 共同时间规划 —— 前端逻辑
 * ========================================================= */
const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const PALETTE = ['#4F7CFF', '#FF7A59', '#1FAE78', '#9B6BFF', '#F5A623', '#FF5C8A',
                 '#14B8C4', '#6C7BEA', '#E8613F', '#58B35B', '#C76BD6', '#3E9BE0'];
const HOUR_PX = 44;        // 总览中每小时的像素高度
const SLIDER_STEP = 15;    // 滑块步长（分钟）
const MIN_COMMON = 30;     // 共同空闲最短展示时长（分钟）
const POLL_MS = 15000;     // 总览自动刷新间隔

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------------- 工具函数 ---------------- */
const pad = n => String(n).padStart(2, '0');
const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const md = s => { const d = parseDate(s); return `${d.getMonth() + 1}月${d.getDate()}日`; };
const m2t = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const durText = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}小时${r}分` : `${h}小时`) : `${r}分钟`; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const sliderPos = p => `calc(${p * 100}% + ${10 - 20 * p}px)`; // 与滑块拇指中心对齐

/** 解析手动输入的时间：9 / 930 / 0930 / 9:30 / 9：30 / 21.00 / 24:00 */
function parseTime(s) {
  s = String(s).trim().replace(/[：.．。]/g, ':');
  let r, h, m;
  if ((r = s.match(/^(\d{1,2})(?::(\d{1,2}))?$/))) { h = +r[1]; m = r[2] !== undefined ? +r[2] : 0; }
  else if ((r = s.match(/^(\d{1,2})(\d{2})$/))) { h = +r[1]; m = +r[2]; }
  else return null;
  if (h > 24 || m > 59 || (h === 24 && m > 0)) return null;
  return h * 60 + m;
}

function mergeRanges(list) {
  const arr = list.map(r => ({ start: r.start, end: r.end })).sort((a, b) => a.start - b.start);
  const out = [];
  for (const r of arr) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push(r);
  }
  return out;
}

/* ---------------- 状态 ---------------- */
const state = {
  weekStart: mondayOf(new Date()),
  data: null,                 // { start, users, slots }
  user: localStorage.getItem('ct_user') || '',
  code: localStorage.getItem('ct_code') || '',
  view: 'overview',
  excluded: new Set(),
  draft: null,                // { 'YYYY-MM-DD': [{start, end}] }
  dirty: false,
};
const weekDates = () => Array.from({ length: 7 }, (_, i) => fmtDate(addDays(state.weekStart, i)));

function userColor(name) {
  const users = state.data ? state.data.users : [];
  let i = users.indexOf(name);
  if (i < 0) { i = 0; for (const c of name) i = (i * 31 + c.charCodeAt(0)) >>> 0; }
  return PALETTE[i % PALETTE.length];
}

/* ---------------- 网络 ---------------- */
let codePromise = null;
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'X-Access-Code': encodeURIComponent(state.code) },
  });
  if (res.status === 401) {
    if (!codePromise) codePromise = askCode().finally(() => { codePromise = null; });
    await codePromise;
    return api(path, opts);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `请求失败（${res.status}）`);
  return json;
}

function askCode() {
  return new Promise(resolve => {
    const modal = $('#codeModal'), input = $('#codeInput'), form = $('#codeForm');
    $('#codeHint').textContent = state.code ? '口令不正确，请重新输入。' : '该页面已设置访问口令，请向创建者索取。';
    $('#codeHint').style.color = state.code ? 'var(--red)' : '';
    input.value = '';
    modal.classList.add('show');
    setTimeout(() => input.focus(), 60);
    form.onsubmit = e => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      state.code = v;
      localStorage.setItem('ct_code', v);
      modal.classList.remove('show');
      form.onsubmit = null;
      resolve();
    };
  });
}

let loadSeq = 0;
async function loadWeek() {
  const seq = ++loadSeq;
  try {
    const data = await api(`/api/week?start=${fmtDate(state.weekStart)}`);
    if (seq !== loadSeq || data.start !== fmtDate(state.weekStart)) return;
    state.data = data;
    renderUser();
    if (state.view === 'overview') renderOverview();
    else if (!state.dirty) { buildDraft(); renderSettings(); }
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ---------------- 提示 ---------------- */
let toastTimer;
function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------------- 顶栏 & 周标签 ---------------- */
function renderUser() {
  const box = $('#userbox');
  if (state.user) {
    box.innerHTML = `
      <span class="avatar" style="background:${userColor(state.user)}">${esc([...state.user][0].toUpperCase())}</span>
      <span class="user-name" title="${esc(state.user)}">${esc(state.user)}</span>
      <button class="ghost-btn sm" id="switchUser">切换</button>`;
  } else {
    box.innerHTML = `<button class="ghost-btn sm" id="switchUser">👤 输入名字</button>`;
  }
  $('#switchUser').onclick = switchUser;
}

function renderWeekLabel() {
  const s = state.weekStart, e = addDays(s, 6);
  const sameYear = s.getFullYear() === e.getFullYear();
  $('#weekLabel').textContent =
    `${s.getFullYear()}年${s.getMonth() + 1}月${s.getDate()}日 – ${sameYear ? '' : e.getFullYear() + '年'}${e.getMonth() + 1}月${e.getDate()}日`;
  const diff = Math.round((s - mondayOf(new Date())) / (7 * 864e5));
  $('#weekTag').textContent = { 0: '本周', 1: '下周', '-1': '上周' }[diff] ?? (diff > 0 ? `${diff} 周后` : `${-diff} 周前`);
}

/* =========================================================
 * 总览
 * ========================================================= */
/** 把一天内若干人的时段切分成「谁有空」不变的小段 */
function segmentsFor(slots) {
  const pts = [...new Set(slots.flatMap(s => [s.start, s.end]))].sort((a, b) => a - b);
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const who = [...new Set(slots.filter(s => s.start <= a && s.end >= b).map(s => s.user))];
    if (!who.length) continue;
    const last = segs[segs.length - 1];
    if (last && last.end === a && last.who.join('\n') === who.join('\n')) last.end = b;
    else segs.push({ start: a, end: b, who });
  }
  return segs;
}

function renderOverview() {
  const d = state.data;
  if (!d) return;
  const dates = weekDates();
  const today = fmtDate(new Date());

  // 参与者：本周有填写的人
  const byUser = new Map();
  for (const s of d.slots) {
    if (!byUser.has(s.user)) byUser.set(s.user, []);
    byUser.get(s.user).push(s);
  }
  const participants = d.users.filter(u => byUser.has(u));
  const included = participants.filter(u => !state.excluded.has(u));

  /* --- 参与者 chips --- */
  const pBox = $('#participants');
  if (!participants.length) {
    pBox.innerHTML = `<div class="empty-hint">本周还没有人填写。<br>点击上方 <b>「✏️ 我的空闲时间」</b> 成为第一个吧！</div>`;
  } else {
    pBox.innerHTML = participants.map(u => {
      const total = byUser.get(u).reduce((a, s) => a + s.end - s.start, 0);
      const cls = ['chip', state.excluded.has(u) ? 'off' : '', u === state.user ? 'me' : ''].join(' ');
      return `<button class="${cls}" data-user="${esc(u)}" title="点击${state.excluded.has(u) ? '加入' : '排除'}">
        <span class="dot" style="background:${userColor(u)}"></span>
        <span class="nm">${esc(u)}${u === state.user ? '（我）' : ''}</span>
        <span class="sub">${+(total / 60).toFixed(1)}h</span></button>`;
    }).join('');
    $$('.chip', pBox).forEach(b => b.onclick = () => {
      const u = b.dataset.user;
      state.excluded.has(u) ? state.excluded.delete(u) : state.excluded.add(u);
      renderOverview();
    });
  }

  /* --- 计算每天的分段 --- */
  const daySegs = dates.map(ds => segmentsFor(d.slots.filter(s => s.date === ds && included.includes(s.user))));
  const n = included.length;

  /* --- 共同空闲列表 --- */
  const cBox = $('#commonList');
  if (n < 2) {
    cBox.innerHTML = `<div class="empty-hint">${participants.length < 2
      ? '至少需要 <b>2 位</b>成员填写本周空闲时间后，才能计算共同空闲时间。'
      : '请至少选择 <b>2 位</b>参与者。'}</div>`;
  } else {
    const rows = [];
    dates.forEach((ds, i) => {
      const full = daySegs[i].filter(s => s.who.length === n && s.end - s.start >= MIN_COMMON);
      if (full.length) rows.push(`<div class="common-day">
        <div class="cd-name">${DAY_NAMES[i]}<small>${md(ds)}</small></div>
        <div class="chips">${full.map(s => `<span class="c-chip">${m2t(s.start)} – ${m2t(s.end)} <small>${durText(s.end - s.start)}</small></span>`).join('')}</div>
      </div>`);
    });
    if (rows.length) {
      cBox.innerHTML = `<div class="muted small" style="margin:-6px 0 4px">以下时段 <b style="color:var(--green)">${n} 人全部有空</b>：</div>` + rows.join('');
    } else {
      // 退而求其次：人数最多的时段
      const best = daySegs.flatMap((segs, i) => segs.map(s => ({ ...s, i })))
        .filter(s => s.who.length >= 2 && s.end - s.start >= MIN_COMMON)
        .sort((a, b) => b.who.length - a.who.length || (b.end - b.start) - (a.end - a.start))
        .slice(0, 6)
        .sort((a, b) => a.i - b.i || a.start - b.start);
      cBox.innerHTML = `<div class="empty-hint">😕 本周暂无 ${n} 人全部有空的时段。</div>` + (best.length
        ? `<div class="muted small" style="margin:4px 0 8px">人数最多的共同时段：</div><div class="chips">${best.map(s =>
          `<span class="c-chip partial" title="${esc(s.who.join('、'))}">${DAY_NAMES[s.i]} ${m2t(s.start)}–${m2t(s.end)} <small>${s.who.length}/${n} 人</small></span>`).join('')}</div>`
        : '');
    }
  }

  /* --- 周网格 --- */
  let minH = 8, maxH = 22;
  for (const s of d.slots) { minH = Math.min(minH, Math.floor(s.start / 60)); maxH = Math.max(maxH, Math.ceil(s.end / 60)); }
  const H = (maxH - minH) * HOUR_PX;
  const y = m => (m - minH * 60) / 60 * HOUR_PX;

  let html = '<div class="g-head"></div>';
  dates.forEach((ds, i) => {
    const cls = ['g-head', ds === today ? 'today' : '', i >= 5 ? 'weekend' : ''].join(' ');
    html += `<div class="${cls}"><div class="dn">${DAY_NAMES[i]}</div><div class="dd">${parseDate(ds).getMonth() + 1}/${parseDate(ds).getDate()}</div></div>`;
  });
  html += `<div class="g-axis" style="height:${H}px">`;
  for (let h = minH; h <= maxH; h++) html += `<span style="top:${(h - minH) * HOUR_PX}px">${pad(h)}:00</span>`;
  html += '</div>';

  const lane = n ? 100 / n : 100;
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  dates.forEach((ds, i) => {
    const cls = ['g-col', ds === today ? 'today' : '', i >= 5 ? 'weekend' : ''].join(' ');
    html += `<div class="${cls}" data-i="${i}" style="height:${H}px;--hour:${HOUR_PX}px">`;
    included.forEach((u, k) => {
      const c = userColor(u);
      for (const s of byUser.get(u).filter(s => s.date === ds)) {
        const h = y(s.end) - y(s.start);
        html += `<div class="blk" style="top:${y(s.start)}px;height:${h - 1}px;left:calc(${k * lane}% + 2px);width:calc(${lane}% - 4px);background:${hexA(c, .15)};border-color:${c}">
          <span class="bn">${esc(u)}</span>${h >= 34 ? `<span class="bt">${m2t(s.start)}–${m2t(s.end)}</span>` : ''}</div>`;
      }
    });
    if (n >= 2) {
      for (const s of daySegs[i].filter(s => s.who.length === n)) {
        const h = y(s.end) - y(s.start);
        html += `<div class="band" style="top:${y(s.start)}px;height:${h}px">${h >= 18 ? `<span>全员 ${durText(s.end - s.start)}</span>` : ''}</div>`;
      }
    }
    if (ds === today && nowMin >= minH * 60 && nowMin <= maxH * 60) html += `<div class="now-line" style="top:${y(nowMin)}px"></div>`;
    html += '</div>';
  });
  const grid = $('#grid');
  grid.innerHTML = html;
  grid.classList.toggle('narrow', n >= 3);

  /* --- 悬停查看谁有空 --- */
  const tip = $('#tooltip');
  $$('.g-col', grid).forEach(col => {
    const i = +col.dataset.i, ds = dates[i];
    let line;
    const move = e => {
      const r = col.getBoundingClientRect();
      const py = Math.max(0, Math.min(H, e.clientY - r.top));
      const minute = Math.min(1440, Math.round((minH * 60 + py / HOUR_PX * 60) / 5) * 5);
      if (!line) { line = document.createElement('div'); line.className = 'hover-line'; col.appendChild(line); }
      line.style.top = `${py}px`;
      const free = included.filter(u => byUser.get(u).some(s => s.date === ds && s.start <= minute && s.end > minute));
      const busy = included.filter(u => !free.includes(u));
      tip.innerHTML = `<div class="tt-time">${DAY_NAMES[i]} ${m2t(minute)}</div>` +
        (free.length ? free.map(u => `<div class="tt-row"><span class="dot" style="background:${userColor(u)}"></span>${esc(u)}</div>`).join('')
                     : '<div class="muted">没有人有空</div>') +
        (n ? `<div class="tt-busy">有空 ${free.length}/${n}${busy.length ? ` · 没空：${busy.map(esc).join('、')}` : ''}</div>` : '');
      tip.classList.add('show');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let tx = e.clientX + 16, ty = e.clientY + 14;
      if (tx + tw > innerWidth - 8) tx = e.clientX - tw - 16;
      if (ty + th > innerHeight - 8) ty = e.clientY - th - 14;
      tip.style.left = `${tx}px`; tip.style.top = `${ty}px`;
    };
    col.addEventListener('mousemove', move);
    col.addEventListener('click', move);
    col.addEventListener('mouseleave', () => { tip.classList.remove('show'); if (line) { line.remove(); line = null; } });
  });
}

/* =========================================================
 * 设置
 * ========================================================= */
function buildDraft() {
  state.draft = {};
  for (const ds of weekDates()) state.draft[ds] = [];
  if (!state.data) return;
  for (const s of state.data.slots) {
    if (s.user === state.user && state.draft[s.date]) state.draft[s.date].push({ start: s.start, end: s.end });
  }
  for (const ds in state.draft) state.draft[ds].sort((a, b) => a.start - b.start);
}

function setDirty(v) {
  state.dirty = v;
  $('#savebar').classList.toggle('dirty', v);
  $('#saveStatus').textContent = v ? '有未保存的更改' : '所有更改已保存';
  $('#saveBtn').disabled = !v;
  $('#revertBtn').disabled = !v;
}

function renderSettings() {
  if (!state.draft) buildDraft();
  $('#hello').innerHTML = `你好，<span style="color:${userColor(state.user)}">${esc(state.user)}</span>！设置你本周的空闲时间吧 ✨`;
  const wrap = $('#days');
  wrap.innerHTML = '';
  weekDates().forEach((ds, i) => wrap.appendChild(dayCard(ds, i)));
  setDirty(state.dirty);
}

function dayCard(ds, i) {
  const card = document.createElement('div');
  card.className = ['day-card', ds === fmtDate(new Date()) ? 'today' : '', i >= 5 ? 'weekend' : ''].join(' ');
  card.dataset.date = ds;
  card.innerHTML = `
    <div class="day-head">
      <div class="day-title">
        <span class="dn">${DAY_NAMES[i]}</span><span class="dd">${md(ds)}</span><span class="day-total"></span>
      </div>
      <details class="menu">
        <summary title="更多操作">⋯</summary>
        <div class="menu-list">
          <button data-act="copy-next">复制到下一天</button>
          <button data-act="copy-work">复制到所有工作日</button>
          <button data-act="copy-all">复制到整周</button>
          <button data-act="clear" class="danger">清空这天</button>
        </div>
      </details>
    </div>
    <div class="overlap-warn hidden">⚠️ 时段有重叠，保存时会自动合并</div>
    <div class="ranges"></div>
    <div class="day-foot">
      <button class="btn-add" data-act="add">＋ 添加时段</button>
      <div class="presets">
        <button data-preset="480-720" title="08:00–12:00">上午</button>
        <button data-preset="780-1080" title="13:00–18:00">下午</button>
        <button data-preset="1080-1380" title="18:00–23:00">晚上</button>
        <button data-preset="0-1440" title="00:00–24:00">全天</button>
      </div>
    </div>`;

  card.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !card.contains(b)) return;
    const list = state.draft[ds];
    const act = b.dataset.act;
    if (b.dataset.preset) {
      const [s, en] = b.dataset.preset.split('-').map(Number);
      state.draft[ds] = mergeRanges([...list, { start: s, end: en }]);
    } else if (act === 'add') {
      const lastEnd = list.length ? Math.max(...list.map(r => r.end)) : null;
      let s = lastEnd === null ? 9 * 60 : Math.min(lastEnd + 60, 1440 - 60);
      list.push({ start: s, end: Math.min(s + 120, 1440) });
    } else if (act === 'del') {
      list.splice(+b.dataset.idx, 1);
    } else if (act && act.startsWith('copy') || act === 'clear') {
      $('details', card).open = false;
      const dates = weekDates();
      let targets = [];
      if (act === 'copy-next') targets = i < 6 ? [dates[i + 1]] : [];
      if (act === 'copy-work') targets = dates.slice(0, 5).filter(x => x !== ds);
      if (act === 'copy-all') targets = dates.filter(x => x !== ds);
      if (act === 'clear') state.draft[ds] = [];
      for (const t of targets) state.draft[t] = list.map(r => ({ ...r }));
      if (targets.length) {
        targets.forEach(t => refreshCard(t));
        toast(`已复制到 ${targets.length} 天`, 'ok');
      } else if (act === 'copy-next') { toast('周日已是本周最后一天', ''); return; }
    } else return;
    refreshCard(ds);
    setDirty(true);
  });
  renderRanges(card);
  return card;
}

function refreshCard(ds) {
  const card = $(`.day-card[data-date="${ds}"]`);
  if (card) renderRanges(card);
}

function renderRanges(card) {
  const ds = card.dataset.date, list = state.draft[ds], box = $('.ranges', card);
  box.innerHTML = list.length ? '' : '<div class="empty-day">这天暂未设置空闲时间，点击下方按钮添加 👇</div>';
  list.forEach((r, idx) => box.appendChild(rangeRow(card, r, idx)));
  updateDayTotal(card);
}

function updateDayTotal(card) {
  const list = state.draft[card.dataset.date];
  const merged = mergeRanges(list);
  const total = merged.reduce((a, r) => a + r.end - r.start, 0);
  const raw = list.reduce((a, r) => a + r.end - r.start, 0);
  $('.day-total', card).textContent = total ? `共 ${durText(total)}` : '';
  $('.overlap-warn', card).classList.toggle('hidden', raw === total);
}

function rangeRow(card, r, idx) {
  const row = document.createElement('div');
  row.className = 'range-row';
  row.innerHTML = `
    <div class="dual">
      <div class="track"></div><div class="fill"></div>
      <input type="range" class="lo" min="0" max="1440" step="${SLIDER_STEP}" aria-label="开始时间">
      <input type="range" class="hi" min="0" max="1440" step="${SLIDER_STEP}" aria-label="结束时间">
    </div>
    <div class="ticks">${[0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => `<span style="left:${sliderPos(h / 24)}">${h}</span>`).join('')}</div>
    <div class="range-inputs">
      <input class="tin lo-t" maxlength="5" inputmode="decimal" aria-label="开始时间" title="开始时间，可直接输入">
      <span class="sep">至</span>
      <input class="tin hi-t" maxlength="5" inputmode="decimal" aria-label="结束时间" title="结束时间，可直接输入">
      <span class="dur"></span>
      <button class="del" data-act="del" data-idx="${idx}" title="删除这个时段">✕</button>
    </div>`;

  const lo = $('.lo', row), hi = $('.hi', row), loT = $('.lo-t', row), hiT = $('.hi-t', row);
  const fill = $('.fill', row), dur = $('.dur', row);

  const paint = (skipText) => {
    lo.value = r.start; hi.value = r.end;
    if (skipText !== 'lo') { loT.value = m2t(r.start); loT.classList.remove('err'); }
    if (skipText !== 'hi') { hiT.value = m2t(r.end); hiT.classList.remove('err'); }
    const p1 = r.start / 1440, p2 = r.end / 1440;
    fill.style.left = sliderPos(p1);
    fill.style.width = `calc(${(p2 - p1) * 100}% - ${20 * (p2 - p1)}px)`;
    dur.textContent = durText(r.end - r.start);
    lo.style.zIndex = r.start > 1440 - 180 ? 3 : 2;  // 两个拇指靠近右端时保证起点可拖
  };
  const changed = () => { setDirty(true); updateDayTotal(card); };

  lo.addEventListener('input', () => { r.start = Math.max(0, Math.min(+lo.value, r.end - SLIDER_STEP)); paint(); changed(); });
  hi.addEventListener('input', () => { r.end = Math.min(1440, Math.max(+hi.value, r.start + SLIDER_STEP)); paint(); changed(); });

  const commit = (which) => {
    const inp = which === 'lo' ? loT : hiT;
    const v = parseTime(inp.value);
    if (v === null) { inp.classList.add('err'); toast('时间格式不正确，例如 9:30、1930 或 21:00', 'error'); return; }
    if (which === 'lo') {
      if (v >= 1440) { inp.classList.add('err'); toast('开始时间需早于 24:00', 'error'); return; }
      if (v >= r.end) r.end = Math.min(1440, v + (r.end - r.start)); // 自动顺延结束时间
      r.start = v;
    } else {
      if (v <= 0) { inp.classList.add('err'); toast('结束时间需晚于 00:00', 'error'); return; }
      if (v <= r.start) r.start = Math.max(0, v - (r.end - r.start)); // 自动提前开始时间
      r.end = v;
    }
    paint(); changed();
  };
  for (const [inp, which] of [[loT, 'lo'], [hiT, 'hi']]) {
    inp.addEventListener('change', () => commit(which));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') inp.blur();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {   // 方向键微调 ±15 分钟
        e.preventDefault();
        const cur = parseTime(inp.value) ?? (which === 'lo' ? r.start : r.end);
        const step = e.key === 'ArrowUp' ? SLIDER_STEP : -SLIDER_STEP;
        inp.value = m2t(Math.max(0, Math.min(1440, cur + step)));
        commit(which);
      }
    });
    inp.addEventListener('focus', () => inp.select());
  }
  paint();
  return row;
}

async function saveDraft() {
  const slots = [];
  for (const [date, list] of Object.entries(state.draft)) {
    for (const r of mergeRanges(list)) slots.push({ date, start: r.start, end: r.end });
  }
  const btn = $('#saveBtn');
  btn.disabled = true; btn.textContent = '保存中…';
  try {
    const data = await api('/api/week', {
      method: 'PUT',
      body: JSON.stringify({ user: state.user, start: fmtDate(state.weekStart), slots }),
    });
    state.data = data;
    setDirty(false);
    buildDraft();
    renderSettings();
    renderUser();
    toast('已保存 ✓ 其他人刷新后即可看到', 'ok');
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
  } finally {
    btn.textContent = '保存';
  }
}

async function copyLastWeek() {
  try {
    const prev = addDays(state.weekStart, -7);
    const d = await api(`/api/week?start=${fmtDate(prev)}`);
    const mine = d.slots.filter(s => s.user === state.user);
    if (!mine.length) return toast('上周没有你的空闲时间记录', 'error');
    const hasAny = Object.values(state.draft).some(l => l.length);
    if (hasAny && !confirm('将用上周的安排覆盖本周当前的设置，确定吗？')) return;
    for (const ds of weekDates()) state.draft[ds] = [];
    for (const s of mine) {
      const t = fmtDate(addDays(parseDate(s.date), 7));
      if (state.draft[t]) state.draft[t].push({ start: s.start, end: s.end });
    }
    renderSettings();
    setDirty(true);
    toast('已复制上周安排，记得点击保存', 'ok');
  } catch (e) { toast(e.message, 'error'); }
}

/* =========================================================
 * 名字 / 视图 / 周切换
 * ========================================================= */
async function askName(cancelable = true) {
  $('#tooltip').classList.remove('show');
  let users = state.data ? state.data.users : [];
  try { users = (await api('/api/users')).users; } catch { /* 忽略 */ }
  return new Promise(resolve => {
    const modal = $('#nameModal'), input = $('#nameInput'), hint = $('#nameHint');
    input.value = state.user;
    const updateHint = () => {
      const v = input.value.replace(/\s+/g, ' ').trim();
      hint.className = 'name-hint';
      hint.textContent = v && users.includes(v) ? `欢迎回来，${v}！将继续编辑你之前的空闲时间。` : (v ? '新成员，欢迎加入 🎉' : '');
    };
    $('#existWrap').classList.toggle('hidden', !users.length);
    $('#existUsers').innerHTML = users.map(u =>
      `<button type="button" class="chip" data-u="${esc(u)}"><span class="dot" style="background:${userColor(u)}"></span>${esc(u)}</button>`).join('');
    $$('#existUsers .chip').forEach(b => b.onclick = () => { input.value = b.dataset.u; updateHint(); input.focus(); });
    input.oninput = updateHint;
    updateHint();
    $('#nameCancel').classList.toggle('hidden', !cancelable);
    modal.classList.add('show');
    setTimeout(() => input.focus(), 60);

    const close = ok => { modal.classList.remove('show'); $('#nameForm').onsubmit = null; resolve(ok); };
    $('#nameCancel').onclick = () => close(false);
    $('#nameForm').onsubmit = e => {
      e.preventDefault();
      const v = input.value.replace(/\s+/g, ' ').trim();
      if (!v || v.length > 20) { hint.className = 'name-hint err'; hint.textContent = '请输入 1–20 个字符的名字'; return; }
      state.user = v;
      localStorage.setItem('ct_user', v);
      renderUser();
      close(true);
    };
  });
}

async function switchUser() {
  if (state.dirty && !confirm('有未保存的更改，切换后将丢失，确定吗？')) return;
  const ok = await askName(true);
  if (!ok) return;
  setDirty(false);
  if (state.view === 'settings') { buildDraft(); renderSettings(); }
  else renderOverview();
}

async function setView(v) {
  if (v === state.view) return;
  if (v === 'settings') {
    // 进入设置前必须先输入名字（每次进入都确认一次身份，避免多人共用设备时填错人）
    const ok = await askName(true);
    if (!ok) return;
  }
  if (state.view === 'settings' && state.dirty && !confirm('有未保存的更改，确定离开吗？')) return;
  state.view = v;
  setDirty(false);
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
  $('#overview').classList.toggle('hidden', v !== 'overview');
  $('#settings').classList.toggle('hidden', v !== 'settings');
  $('#tooltip').classList.remove('show');
  if (v === 'settings') { buildDraft(); renderSettings(); } else renderOverview();
  loadWeek();
}

function changeWeek(delta) {
  if (state.dirty && !confirm('有未保存的更改，切换周后将丢失，确定吗？')) return;
  state.weekStart = delta === 0 ? mondayOf(new Date()) : addDays(state.weekStart, delta * 7);
  setDirty(false);
  state.data = null;
  renderWeekLabel();
  if (state.view === 'settings') { buildDraft(); renderSettings(); }
  loadWeek();
}

/* ---------------- 初始化 ---------------- */
function init() {
  $$('.tab').forEach(t => t.onclick = () => setView(t.dataset.view));
  $('#prevWeek').onclick = () => changeWeek(-1);
  $('#nextWeek').onclick = () => changeWeek(1);
  $('#thisWeek').onclick = () => changeWeek(0);
  $('#saveBtn').onclick = saveDraft;
  $('#revertBtn').onclick = () => { buildDraft(); setDirty(false); renderSettings(); toast('已撤销未保存的更改'); };
  $('#copyLastWeek').onclick = copyLastWeek;
  $('#clearWeek').onclick = () => {
    if (!confirm('清空本周所有时段？（点击保存后生效）')) return;
    for (const ds of weekDates()) state.draft[ds] = [];
    renderSettings(); setDirty(true);
  };
  document.addEventListener('click', e => {   // 点击其它地方关闭“更多”菜单
    $$('details.menu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
  });
  window.addEventListener('beforeunload', e => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.view === 'overview') loadWeek(); });
  setInterval(() => { if (state.view === 'overview' && !document.hidden) loadWeek(); }, POLL_MS);

  renderUser();
  renderWeekLabel();
  loadWeek();
}
init();
