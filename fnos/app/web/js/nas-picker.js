/* OneFrame · 飞牛相册选图（v2）
 *
 * 接入方式：拦截 HTMLInputElement#click，把应用原生的文件选择换成自己的面板；
 * 选好后构造 File 塞回同一个 input 并派发 change，复用应用原有读图管线。
 *
 * 面板结构：左侧已授权目录 → 中间面包屑 + 工具栏 → 图片网格/列表。
 */
import { TrimApp } from '/sdk/index.js';

const API = {
  folders: '/api/nas/folders',
  list: '/api/nas/list',
  file: '/api/nas/file',
  thumb: '/api/nas/thumb',
};
const PAGE = 120;

let sdk = null, sdkReady = false;
let pendingInput = null;
let origClick = null;
let nsOpen = false;

const S = {
  roots: [],          // 已授权目录
  cwd: '',            // 当前目录
  parent: '',
  dirs: [],
  entries: [],
  total: 0,
  hasMore: false,
  view: 'grid',       // grid | list
  sort: 'time-desc',
  query: '',
  busy: false,
};

/* ---------------------------------------------------------------- 小工具 */

const h = (tag, props, ...kids) => {
  const n = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined) n.setAttribute(k, v);
    }
  }
  for (const k of kids.flat()) {
    if (k === null || k === undefined || k === false) continue;
    n.appendChild(typeof k === 'string' ? document.createTextNode(k) : k);
  }
  return n;
};

const fmtSize = (n) => {
  if (!n && n !== 0) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(1)) + ' ' + u[i];
};

const fmtDate = (ts) => {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const baseName = (p) => p.replace(/\/+$/, '').split('/').pop() || p;

const apiGet = (u) => fetch(u, { credentials: 'same-origin' }).then((r) => r.json());
const apiSend = (u, method, body) => fetch(u, {
  method,
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify(body || {}),
}).then((r) => r.json());

/* ---------------------------------------------------------------- SDK */

async function initSdk() {
  try { sdk = new TrimApp(); sdkReady = true; } catch (e) { sdk = null; sdkReady = false; }
  // 导出弹层需要复用同一个 TrimApp 实例（openFileManager 等）
  window.__ofSdk = sdk;
  return sdk;
}

function inHost() {
  try { if (window.self !== window.top) return true; } catch (e) { return true; }
  try { return !!(sdk && sdk.isStandaloneWeb === false); } catch (e) { return false; }
}

/* ---------------------------------------------------------------- 样式 */

const CSS = `
.ofnas-mask{position:fixed;inset:0;background:rgba(10,12,18,.66);backdrop-filter:blur(4px);
  z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px}
.ofnas-win{background:#fff;color:#1b1d23;border-radius:16px;box-shadow:0 28px 80px rgba(0,0,0,.34);
  width:min(1180px,100%);height:min(88vh,900px);display:flex;flex-direction:column;overflow:hidden;
  font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
.ofnas-hd{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid #eaecef;flex:none}
.ofnas-hd .t{font-size:15px;font-weight:600;flex:1}
.ofnas-hd .cnt{font-size:12px;color:#8a90a0;margin-right:4px}
.ofnas-x{border:0;background:#f3f4f7;width:30px;height:30px;border-radius:8px;cursor:pointer;color:#5d6474;font-size:15px}
.ofnas-x:hover{background:#e8eaf0}
.ofnas-main{flex:1;display:flex;min-height:0}
.ofnas-side{width:216px;flex:none;border-right:1px solid #eef0f3;background:#fbfcfd;display:flex;flex-direction:column}
.ofnas-side .sh{padding:12px 14px 6px;font-size:11px;letter-spacing:.06em;color:#9aa0ae;text-transform:uppercase}
.ofnas-roots{flex:1;overflow:auto;padding:0 8px 8px}
.ofnas-root{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;cursor:pointer;color:#3b4150}
.ofnas-root:hover{background:#eef2fb}
.ofnas-root.on{background:#e6eeff;color:#1f4fd8;font-weight:600}
.ofnas-root .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.ofnas-root .del{opacity:0;border:0;background:transparent;color:#98a0b0;cursor:pointer;font-size:13px;padding:0 2px}
.ofnas-root:hover .del{opacity:1}
.ofnas-add{margin:8px;padding:9px;border:1px dashed #c9d0de;border-radius:10px;background:#fff;
  color:#4a5468;cursor:pointer;font-size:13px;text-align:center}
.ofnas-add:hover{border-color:#2b62f5;color:#2b62f5;background:#f7f9ff}
.ofnas-right{flex:1;display:flex;flex-direction:column;min-width:0}
.ofnas-bar{display:flex;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid #eef0f3;flex:none}
.ofnas-icobtn{border:1px solid #dfe3ea;background:#fff;width:30px;height:30px;border-radius:8px;cursor:pointer;
  color:#4c5464;display:inline-flex;align-items:center;justify-content:center;font-size:14px}
.ofnas-icobtn:hover:not(:disabled){background:#f4f6fa}
.ofnas-icobtn:disabled{opacity:.4;cursor:default}
.ofnas-crumbs{flex:1;display:flex;align-items:center;gap:2px;overflow:hidden;font-size:13px;color:#5b6272}
.ofnas-crumbs .seg{padding:4px 7px;border-radius:6px;cursor:pointer;white-space:nowrap}
.ofnas-crumbs .seg:hover{background:#eef2fb;color:#1f4fd8}
.ofnas-crumbs .sep{color:#c3c8d3}
.ofnas-search{width:170px;height:30px;border:1px solid #dfe3ea;border-radius:8px;padding:0 10px;
  font-size:13px;outline:none;background:#fff}
.ofnas-search:focus{border-color:#2b62f5;box-shadow:0 0 0 3px rgba(43,98,245,.12)}
.ofnas-sel{height:30px;border:1px solid #dfe3ea;border-radius:8px;padding:0 6px;font-size:13px;background:#fff;color:#4c5464;outline:none}
.ofnas-body{flex:1;overflow:auto;padding:14px 16px 24px;background:#fafbfc}
.ofnas-sec{font-size:12px;color:#98a0ae;margin:2px 0 8px}
.ofnas-folders{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
.ofnas-folder{display:inline-flex;align-items:center;gap:7px;max-width:230px;padding:8px 12px;background:#fff;
  border:1px solid #e6e9ef;border-radius:10px;cursor:pointer;font-size:13px;color:#3b4150}
.ofnas-folder:hover{border-color:#2b62f5;background:#f8faff;color:#1f4fd8}
.ofnas-folder .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofnas-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.ofnas-card{background:#fff;border:1px solid #e8ebf0;border-radius:11px;overflow:hidden;cursor:pointer;
  transition:transform .12s,border-color .12s,box-shadow .12s;display:flex;flex-direction:column;position:relative}
.ofnas-card:hover{border-color:#2b62f5;transform:translateY(-1px);box-shadow:0 6px 18px rgba(43,98,245,.16)}
.ofnas-card .ph{width:100%;aspect-ratio:1/1;background:#eef1f6;display:block;object-fit:cover}
.ofnas-card .meta{padding:7px 9px 9px}
.ofnas-card .n{font-size:12px;color:#3b4150;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofnas-card .s{font-size:11px;color:#9aa0ae;margin-top:2px}
.ofnas-card .badge{position:absolute;top:7px;right:7px;background:rgba(15,18,26,.72);color:#fff;
  font-size:10px;padding:2px 6px;border-radius:5px}
.ofnas-list{display:flex;flex-direction:column;border:1px solid #e8ebf0;border-radius:11px;overflow:hidden;background:#fff}
.ofnas-row{display:flex;align-items:center;gap:12px;padding:9px 12px;cursor:pointer;border-bottom:1px solid #f2f4f7}
.ofnas-row:last-child{border-bottom:0}
.ofnas-row:hover{background:#f6f9ff}
.ofnas-row .thumb{width:44px;height:44px;border-radius:7px;object-fit:cover;background:#eef1f6;flex:none}
.ofnas-row .ico{width:44px;height:44px;border-radius:7px;background:#eef2fb;display:flex;align-items:center;
  justify-content:center;font-size:18px;flex:none}
.ofnas-row .info{flex:1;min-width:0}
.ofnas-row .n{font-size:13px;color:#2c313c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofnas-row .s{font-size:11px;color:#9aa0ae;margin-top:1px}
.ofnas-empty{padding:48px 16px;text-align:center;color:#8d94a4;line-height:2}
.ofnas-empty b{color:#2b303b}
.ofnas-more{margin:16px auto 0;display:block;padding:9px 20px;border:1px solid #dfe3ea;background:#fff;
  border-radius:9px;cursor:pointer;color:#4c5464;font-size:13px}
.ofnas-more:hover{background:#f4f6fa}
.ofnas-ft{display:flex;align-items:center;gap:10px;padding:12px 18px;border-top:1px solid #eaecef;flex:none;background:#fff}
.ofnas-ft .st{flex:1;font-size:12px;color:#8d94a4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ofnas-btn{border:1px solid #d9dce3;background:#fff;border-radius:9px;padding:8px 15px;cursor:pointer;font-size:13px;color:#333944}
.ofnas-btn:hover{background:#f5f6f9}
.ofnas-btn.pri{background:#2b62f5;border-color:#2b62f5;color:#fff}
.ofnas-btn.pri:hover{background:#1f53dd}
.ofnas-btn:disabled{opacity:.5;cursor:default}
.ofnas-busy{position:absolute;inset:0;background:rgba(255,255,255,.62);display:flex;align-items:center;
  justify-content:center;font-size:13px;color:#5b6272;border-radius:11px}
.ofnas-loading{padding:36px;text-align:center;color:#98a0ae;font-size:13px}
.ofnas-menu{display:none}
.ofnas-drawer-mask{display:none}

/* ---------------- 移动端 ---------------- */
@media (max-width: 820px), (pointer: coarse) and (max-width: 1024px) {
  .ofnas-mask{padding:0;align-items:stretch}
  .ofnas-win{width:100%;height:100%;height:100dvh;border-radius:0;max-height:none}
  .ofnas-hd{padding:12px 14px;position:sticky;top:0;background:#fff;z-index:6}
  .ofnas-menu{display:inline-flex;align-items:center;justify-content:center;border:0;background:#f3f4f7;
    width:34px;height:34px;border-radius:9px;font-size:16px;color:#4c5464;cursor:pointer;flex:none}
  .ofnas-main{position:relative;flex-direction:column}
  .ofnas-side{position:absolute;top:0;bottom:0;left:0;width:80%;max-width:320px;z-index:8;
    transform:translateX(-102%);transition:transform .22s ease;box-shadow:8px 0 28px rgba(0,0,0,.16);height:100%}
  .ofnas-side.open{transform:none}
  .ofnas-drawer-mask{position:fixed;inset:0;background:rgba(10,12,18,.36);z-index:7;display:none}
  .ofnas-drawer-mask.open{display:block}
  .ofnas-bar{flex-wrap:wrap;gap:6px;padding:8px 12px}
  .ofnas-crumbs{order:3;width:100%;flex:1 0 100%;font-size:12.5px;overflow-x:auto;white-space:nowrap;
    -webkit-overflow-scrolling:touch;padding:2px 0}
  .ofnas-search{order:4;flex:1 0 auto;width:auto;min-width:120px;height:34px;font-size:15px}
  .ofnas-sel{order:5;height:34px;font-size:13px}
  .ofnas-icobtn{width:34px;height:34px;font-size:15px}
  .ofnas-body{padding:10px 12px 92px}
  .ofnas-drop{padding:12px;gap:10px;margin-bottom:12px}
  .ofnas-drop .ico{width:34px;height:34px;font-size:16px;border-radius:9px}
  .ofnas-drop .t1{font-size:13px}
  .ofnas-drop .t2{font-size:11.5px;line-height:1.4}
  .ofnas-grid{grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px}
  .ofnas-card .meta{padding:5px 6px 7px}
  .ofnas-card .n{font-size:11px}
  .ofnas-card .s{font-size:10px}
  .ofnas-folders{gap:6px}
  .ofnas-folder{max-width:100%;padding:9px 12px;font-size:13px}
  .ofnas-row{padding:8px 10px;gap:10px}
  .ofnas-row .thumb,.ofnas-row .ico{width:38px;height:38px}
  .ofnas-ft{padding:10px 12px;gap:8px;position:sticky;bottom:0;background:#fff;z-index:6;
    padding-bottom:calc(10px + env(safe-area-inset-bottom))}
  .ofnas-ft .st{display:none}
  .ofnas-btn{flex:1;padding:11px 14px;font-size:14px;text-align:center}
  .ofnas-empty{padding:36px 12px;font-size:13px}
}
@media (max-width: 420px) {
  .ofnas-grid{grid-template-columns:repeat(3,1fr)}
  .ofnas-card .s{display:none}
}
.ofnas-drop{border:1.5px dashed #c9d3e6;border-radius:12px;background:#fff;padding:16px;margin-bottom:16px;
  display:flex;align-items:center;gap:14px;cursor:pointer;transition:border-color .15s,background .15s}
.ofnas-drop:hover{border-color:#2b62f5;background:#f8faff}
.ofnas-drop.hot{border-color:#2b62f5;background:#eef4ff;box-shadow:0 0 0 4px rgba(43,98,245,.12)}
.ofnas-drop .ico{width:42px;height:42px;border-radius:11px;background:#eef2fb;display:flex;align-items:center;
  justify-content:center;font-size:19px;flex:none}
.ofnas-drop.hot .ico{background:#dbe6ff}
.ofnas-drop .txt{flex:1;min-width:0}
.ofnas-drop .t1{font-size:13.5px;color:#2f3644;font-weight:600}
.ofnas-drop .t2{font-size:12px;color:#98a0ae;margin-top:2px}
`;

function injectCss() {
  if (document.getElementById('ofnas-style')) return;
  const st = document.createElement('style');
  st.id = 'ofnas-style';
  st.textContent = CSS;
  document.head.appendChild(st);
}

/* ---------------------------------------------------------------- 面板 */

function closeModal() {
  const m = document.getElementById('ofnas-mask');
  if (m) m.remove();
  nsOpen = false;
  S.query = '';
}

function openChooser(input) {
  injectCss();
  pendingInput = input;
  nsOpen = true;

  const win = h('div', { class: 'ofnas-win' });

  // 抽屉遮罩（移动端）
  const drawerMask = h('div', { class: 'ofnas-drawer-mask' });

  // 头部
  const cnt = h('span', { class: 'cnt' });
  const menuBtn = h('button', { class: 'ofnas-menu', title: '目录' }, '☰');
  const hd = h('div', { class: 'ofnas-hd' },
    menuBtn,
    h('span', { class: 't', text: '选择照片' }),
    cnt,
    h('button', { class: 'ofnas-x', title: '关闭 (Esc)', onclick: closeModal }, '✕'),
  );
  win.appendChild(hd);

  // 主体
  const rootsBox = h('div', { class: 'ofnas-roots' });
  const addBtn = h('button', { class: 'ofnas-add', onclick: authorizeFolder }, '＋ 授权 NAS 目录');
  const side = h('div', { class: 'ofnas-side' },
    h('div', { class: 'sh', text: '已授权目录' }),
    rootsBox,
    addBtn,
  );

  const backBtn = h('button', { class: 'ofnas-icobtn', title: '上一级', text: '↑' });
  const homeBtn = h('button', { class: 'ofnas-icobtn', title: '回到授权目录根', text: '⌂' });
  const crumbs = h('div', { class: 'ofnas-crumbs' });
  const search = h('input', {
    class: 'ofnas-search', placeholder: '搜索当前目录…', type: 'search',
    oninput: (e) => { S.query = e.target.value.trim().toLowerCase(); paint(); },
  });
  const sortSel = h('select', {
    class: 'ofnas-sel', title: '排序',
    onchange: (e) => { S.sort = e.target.value; paint(); },
  }, ...[
    ['time-desc', '最新优先'], ['time-asc', '最旧优先'],
    ['name-asc', '名称 A→Z'], ['name-desc', '名称 Z→A'],
    ['size-desc', '文件大到小'], ['size-asc', '文件小到大'],
  ].map(([v, t]) => h('option', { value: v }, t)));
  const viewBtn = h('button', { class: 'ofnas-icobtn', title: '切换视图' }, '▦');

  const bar = h('div', { class: 'ofnas-bar' }, backBtn, homeBtn, crumbs, search, sortSel, viewBtn);
  const body = h('div', { class: 'ofnas-body' });
  const right = h('div', { class: 'ofnas-right' }, bar, body);
  const main = h('div', { class: 'ofnas-main' }, side, right);
  win.appendChild(drawerMask);
  win.appendChild(main);

  const closeDrawer = () => { side.classList.remove('open'); drawerMask.classList.remove('open'); };
  const openDrawer = () => { side.classList.add('open'); drawerMask.classList.add('open'); };
  menuBtn.addEventListener('click', () => {
    side.classList.contains('open') ? closeDrawer() : openDrawer();
  });
  drawerMask.addEventListener('click', closeDrawer);
  side.addEventListener('click', (e) => {
    const t = e.target;
    if (t && (t.closest('.ofnas-root') || t.closest('.ofnas-add'))) setTimeout(closeDrawer, 60);
  });

  // 底部
  const st = h('span', { class: 'st' });
  const btnLocal = h('button', { class: 'ofnas-btn', onclick: () => {
    closeModal();
    if (input) { input.dataset.ofnasBypass = '1'; origClick.call(input); }
  } }, '从本机选择');
  const btnClose = h('button', { class: 'ofnas-btn pri', onclick: closeModal }, '取消');
  win.appendChild(h('div', { class: 'ofnas-ft' }, st, btnLocal, btnClose));

  const mask = h('div', { class: 'ofnas-mask', id: 'ofnas-mask' }, win);
  mask.addEventListener('click', (e) => { if (e.target === mask) closeModal(); });
  mask.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeModal(); }
  });
  document.body.appendChild(mask);

  S.view = localStorage.getItem('ofnas.view') || 'grid';
  S.sort = localStorage.getItem('ofnas.sort') || 'time-desc';
  sortSel.value = S.sort;
  viewBtn.textContent = S.view === 'grid' ? '▤' : '▦';

  // 视图按钮语义：点一下切换
  viewBtn.onclick = () => {
    S.view = S.view === 'grid' ? 'list' : 'grid';
    localStorage.setItem('ofnas.view', S.view);
    viewBtn.textContent = S.view === 'grid' ? '▤' : '▦';
    paint();
  };

  const ctx = { cnt, rootsBox, crumbs, backBtn, body, st, cwdLabel: null };
  window.__ofnasCtx = ctx;
  // 必须等目录列表回来再决定打开哪个目录，否则 S.roots 还是空的
  paintRoots(ctx).then(() => loadSource(ctx));
}

/* ---------------------------------------------------------------- 数据 */

async function paintRoots(ctx) {
  ctx.rootsBox.innerHTML = '';
  const r = await apiGet(API.folders);
  S.roots = (r && r.folders) || [];
  if (!S.roots.length) {
    ctx.rootsBox.appendChild(h('div', { class: 'ofnas-loading', text: '还没有授权目录' }));
    return;
  }
  for (const f of S.roots) {
    const on = S.cwd === f || (S.cwd && S.cwd.startsWith(f + '/'));
    const row = h('div', { class: 'ofnas-root' + (on ? ' on' : '') },
      h('span', { text: '📁' }),
      h('span', { class: 'nm', text: baseName(f), title: f }),
      h('button', {
        class: 'del', title: '移除授权', onclick: async (e) => {
          e.stopPropagation();
          await apiSend(API.folders, 'DELETE', { path: f });
          if (S.cwd === f) { S.cwd = ''; }
          await paintRoots(ctx);
          await loadSource(ctx);
        },
      }, '✕'),
    );
    row.addEventListener('click', () => { S.cwd = f; paintRoots(ctx); loadDir(ctx, f); });
    ctx.rootsBox.appendChild(row);
  }
}

async function loadSource(ctx) {
  if (S.cwd) return loadDir(ctx, S.cwd);
  if (!S.roots.length) {
    if (!inHost()) paintStandalone(ctx); else paintEmpty(ctx);
    return;
  }
  return loadDir(ctx, S.roots[0]);
}

function paintStandalone(ctx) {
  ctx.body.innerHTML = '';
  ctx.crumbs.innerHTML = '';
  ctx.backBtn.disabled = true;
  ctx.st.textContent = '';
  ctx.cnt.textContent = '';
  ctx.body.appendChild(h('div', { class: 'ofnas-empty', html:
    '当前是<b>独立浏览器</b>打开，暂没有已授权的 NAS 目录。<br>' +
    '要授权目录请从飞牛<b>桌面图标</b>进入本应用；现在也可以点下面的「从本机选择」。' }));
}

function paintEmpty(ctx) {
  ctx.body.innerHTML = '';
  ctx.crumbs.innerHTML = '';
  ctx.backBtn.disabled = true;
  ctx.st.textContent = '';
  ctx.cnt.textContent = '';
  ctx.body.appendChild(h('div', { class: 'ofnas-empty', html:
    '还没有授权任何 NAS 目录。<br>点左侧<b>「＋ 授权 NAS 目录」</b>，在飞牛弹框里选一个相册文件夹。' }));
}

async function go(path) {
  const ctx = window.__ofnasCtx;
  if (!path || !ctx) return;
  S.cwd = path;
  paintRoots(ctx);
  await loadDir(ctx, path);
}

async function loadDir(ctx, path) {
  S.busy = true;
  ctx.body.innerHTML = '';
  ctx.body.appendChild(h('div', { class: 'ofnas-loading', text: '正在读取…' }));
  let d;
  try {
    d = await apiGet(API.list + '?limit=' + PAGE + '&path=' + encodeURIComponent(path));
  } catch (e) {
    ctx.body.innerHTML = '';
    ctx.body.appendChild(h('div', { class: 'ofnas-empty', text: '读取失败：' + e.message }));
    S.busy = false;
    return;
  }
  if (!d || !d.ok) {
    ctx.body.innerHTML = '';
    ctx.body.appendChild(h('div', { class: 'ofnas-empty', text: (d && d.error) || '无法读取该目录' }));
    S.busy = false;
    return;
  }
  S.cwd = d.path;
  S.parent = d.parent || '';
  S.dirs = d.directories || [];
  S.entries = d.entries || [];
  S.total = d.total || S.entries.length;
  S.hasMore = !!d.hasMore;
  S.query = '';
  const si = ctx.body.parentElement.querySelector('.ofnas-search');
  if (si) si.value = '';
  S.busy = false;
  paintCrumbs(ctx);
  paint();
}

function paintCrumbs(ctx) {
  ctx.crumbs.innerHTML = '';
  ctx.backBtn.disabled = !S.parent;
  ctx.backBtn.onclick = () => { if (S.parent) go(S.parent); };
  var hb = document.querySelector('#ofnas-mask .ofnas-bar .ofnas-icobtn:nth-child(2)');
  if (hb) {
    var rootDir = S.roots.find((r) => S.cwd === r || S.cwd.startsWith(r + '/')) || S.roots[0];
    hb.disabled = !rootDir || rootDir === S.cwd;
    hb.onclick = () => { if (rootDir && rootDir !== S.cwd) go(rootDir); };
  }

  const root = S.roots.find((r) => S.cwd === r || S.cwd.startsWith(r + '/')) || '';
  const rest = root ? S.cwd.slice(root.length).replace(/^\//, '') : S.cwd;
  const segs = rest ? rest.split('/') : [];

  const mk = (label, target, isLast) => {
    const s = h('span', { class: 'seg', text: label });
    if (!isLast) s.addEventListener('click', () => go(target));
    else s.style.cursor = 'default';
    return s;
  };

  ctx.crumbs.appendChild(mk('🏠 ' + (root ? baseName(root) : '根'), root || S.cwd, segs.length === 0));
  let acc = root;
  segs.forEach((seg, i) => {
    acc += '/' + seg;
    ctx.crumbs.appendChild(h('span', { class: 'sep', text: '/' }));
    ctx.crumbs.appendChild(mk(seg, acc, i === segs.length - 1));
  });
}

function sorted(list) {
  const arr = list.slice();
  const cmp = {
    'time-desc': (a, b) => (b.mtime || 0) - (a.mtime || 0),
    'time-asc': (a, b) => (a.mtime || 0) - (b.mtime || 0),
    'name-asc': (a, b) => a.name.localeCompare(b.name, 'zh'),
    'name-desc': (a, b) => b.name.localeCompare(a.name, 'zh'),
    'size-desc': (a, b) => (b.size || 0) - (a.size || 0),
    'size-asc': (a, b) => (a.size || 0) - (b.size || 0),
  }[S.sort] || ((a, b) => 0);
  return arr.sort(cmp);
}

function buildDropzone() {
  const box = h('div', { class: 'ofnas-drop', title: '拖入照片，或点击选择本机文件' },
    h('div', { class: 'ico', text: '⬆' }),
    h('div', { class: 'txt' },
      h('div', { class: 't1', text: '把照片拖到这里上传' }),
      h('div', { class: 't2', text: '也可以点击这里从本机选择，支持 JPG / PNG / WebP / TIFF' })));

  const accept = (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|tif?f|bmp|heic|heif|avif)$/i.test(file.name)) {
      alert('请选择图片文件');
      return;
    }
    deliverFile(file);
  };

  box.addEventListener('click', () => {
    const input = pendingInput;
    if (!input) return;
    closeModal();
    input.dataset.ofnasBypass = '1';
    origClick.call(input);
  });

  ['dragenter', 'dragover'].forEach((ev) => box.addEventListener(ev, (e) => {
    e.preventDefault();
    e.stopPropagation();
    box.classList.add('hot');
  }));
  ['dragleave', 'dragend'].forEach((ev) => box.addEventListener(ev, (e) => {
    e.preventDefault();
    box.classList.remove('hot');
  }));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    box.classList.remove('hot');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    accept(f);
  });
  return box;
}

function paint() {
  const ctx = window.__ofnasCtx;
  if (!ctx) return;
  const body = ctx.body;
  body.innerHTML = '';
  body.appendChild(buildDropzone());

  const q = S.query;
  const dirs = q ? S.dirs.filter((d) => d.name.toLowerCase().includes(q)) : S.dirs;
  const imgs = sorted(q ? S.entries.filter((e) => e.name.toLowerCase().includes(q)) : S.entries);

  // 文件夹区
  if (dirs.length) {
    body.appendChild(h('div', { class: 'ofnas-sec', text: '文件夹 · ' + dirs.length }));
    const wrap = h('div', { class: 'ofnas-folders' });
    for (const d of dirs) {
      const f = h('div', { class: 'ofnas-folder', title: d.name },
        h('span', { text: '📁' }),
        h('span', { class: 'nm', text: d.name }));
      f.addEventListener('click', () => go(d.path));
      wrap.appendChild(f);
    }
    body.appendChild(wrap);
  }

  // 图片区
  const shown = q ? imgs.length : S.entries.length;
  body.appendChild(h('div', { class: 'ofnas-sec',
    text: '图片 · ' + (q ? imgs.length + ' / ' + S.total : S.total) }));

  if (!imgs.length) {
    body.appendChild(h('div', { class: 'ofnas-empty',
      text: q ? '没有匹配「' + S.query + '」的图片' : '这个目录里没有图片' }));
  } else if (S.view === 'grid') {
    const g = h('div', { class: 'ofnas-grid' });
    for (const f of imgs) g.appendChild(gridCard(f));
    body.appendChild(g);
  } else {
    const l = h('div', { class: 'ofnas-list' });
    for (const f of imgs) l.appendChild(listRow(f));
    body.appendChild(l);
  }

  if (S.hasMore && !q) {
    const more = h('button', { class: 'ofnas-more', text: '加载更多（还有 ' + (S.total - S.entries.length) + ' 张）' });
    more.addEventListener('click', loadMore);
    body.appendChild(more);
  }

  // 状态栏
  ctx.st.textContent = S.cwd;
  ctx.cnt.textContent = S.total ? S.total + ' 张' : '';
}

function gridCard(f) {
  const img = h('img', { class: 'ph', loading: 'lazy', alt: f.name });
  img.src = API.thumb + '?w=420&path=' + encodeURIComponent(f.path);
  const card = h('div', { class: 'ofnas-card' },
    img,
    h('div', { class: 'meta' },
      h('div', { class: 'n', text: f.name, title: f.name }),
      h('div', { class: 's', text: fmtSize(f.size) })),
  );
  card.addEventListener('click', () => pickFile(f, card));
  return card;
}

function listRow(f) {
  const thumb = h('img', { class: 'thumb', loading: 'lazy', alt: f.name });
  thumb.src = API.thumb + '?w=120&path=' + encodeURIComponent(f.path);
  const row = h('div', { class: 'ofnas-row' },
    thumb,
    h('div', { class: 'info' },
      h('div', { class: 'n', text: f.name, title: f.name }),
      h('div', { class: 's', text: fmtSize(f.size) + (f.mtime ? ' · ' + fmtDate(f.mtime) : '') })));
  row.addEventListener('click', () => pickFile(f, row));
  return row;
}

async function loadMore() {
  const ctx = window.__ofnasCtx;
  if (!ctx || S.busy) return;
  S.busy = true;
  try {
    const d = await apiGet(API.list + '?limit=' + PAGE + '&offset=' + S.entries.length +
      '&path=' + encodeURIComponent(S.cwd));
    if (d && d.ok && d.entries) {
      S.entries = S.entries.concat(d.entries);
      S.hasMore = !!d.hasMore;
    } else {
      S.hasMore = false;
    }
  } catch (e) {
    S.hasMore = false;
  }
  S.busy = false;
  paint();
}

function deliverFile(file) {
  const input = pendingInput;
  closeModal();
  if (!input) return;
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function pickFile(f, node) {
  if (node) {
    const busy = h('div', { class: 'ofnas-busy', text: '读取中…' });
    node.style.position = 'relative';
    node.appendChild(busy);
  }
  try {
    const r = await fetch(API.file + '?path=' + encodeURIComponent(f.path), { credentials: 'same-origin' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    deliverFile(new File([blob], f.name, { type: blob.type || 'image/jpeg' }));
  } catch (e) {
    alert('读取失败：' + (e.message || e));
  }
}

/* ---------------------------------------------------------------- 授权 */

async function authorizeFolder() {
  const ctx = window.__ofnasCtx;
  if (!ctx) return;
  if (!inHost() || !sdk) {
    alert('需要在飞牛桌面里打开本应用才能授权 NAS 目录。');
    return;
  }
  try {
    const resp = await sdk.pickUserFile({ directory: true });
    const paths = (resp && resp.data) || [];
    if (resp && resp.code === 0 && paths.length) {
      await apiSend(API.folders, 'POST', { path: paths[0] });
      await paintRoots(ctx);
      await loadDir(ctx, paths[0]);
    } else if (resp && resp.code !== 0) {
      alert('授权未完成：' + (resp.msg || ('code ' + resp.code)));
    }
  } catch (e) {
    alert('打开选择框失败：' + (e.message || e));
  }
}

/* ---------------------------------------------------------------- 拦截 */

function installHook() {
  if (origClick) return;
  origClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this && this.type === 'file' && !this.dataset.ofnasBypass && !nsOpen) {
      if (sdkReady) { openChooser(this); return; }
      initSdk().then(() => openChooser(this));
      return;
    }
    if (this && this.dataset.ofnasBypass) delete this.dataset.ofnasBypass;
    return origClick.apply(this, arguments);
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nsOpen) closeModal();
  });
}

/* 全局 ctx：供 go/paint/loadMore 等复用 */
window.__ofnasCtx = null;

(async function () {
  await initSdk();
  const start = () => installHook();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

