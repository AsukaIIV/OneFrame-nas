/* OneFrame fnOS · 导出保存位置设置
 * 独立注入脚本，不改上游源码。
 * 作用：让用户自己选一个「文件管理」里可见的文件夹存导出图。
 */
import { TrimApp } from '/sdk/index.js';

const API = '/api/exportdir';
let sdk = null;
let panel = null;
let state = { dir: '', displayPath: '', source: 'default', writable: false };

function inHost() {
  return !!(window.TrimApp || window.trimApp || window.__TRIM_HOST__ || navigator.userAgent.indexOf('trimApp') >= 0);
}

async function getSdk() {
  if (sdk) return sdk;
  if (window.__ofSdk) { sdk = window.__ofSdk; return sdk; }
  try { sdk = new TrimApp(); } catch (e) { sdk = null; }
  return sdk;
}

async function fetchState() {
  try {
    const r = await fetch(API, { cache: 'no-store' });
    const j = await r.json();
    if (j && j.ok) state = j;
  } catch (e) { /* 忽略 */ }
  return state;
}

function css() {
  if (document.getElementById('ofes-css')) return;
  const s = document.createElement('style');
  s.id = 'ofes-css';
  s.textContent = `
  #ofes-btn{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:2147482000;
    width:44px;height:44px;border-radius:50%;border:1px solid rgba(0,0,0,.08);cursor:pointer;
    background:#fff;color:#333;box-shadow:0 4px 16px rgba(0,0,0,.14);font-size:18px;line-height:1;
    display:flex;align-items:center;justify-content:center;padding:0}
  #ofes-btn:hover{background:#f6f7f9}
  #ofes-mask{position:fixed;inset:0;z-index:2147482001;background:rgba(15,17,21,.42);
    display:flex;align-items:center;justify-content:center;padding:16px}
  #ofes-box{background:#fff;border-radius:14px;max-width:440px;width:100%;padding:20px 20px 16px;
    box-shadow:0 18px 50px rgba(0,0,0,.28);font-size:14px;color:#22252b}
  #ofes-box h3{margin:0 0 4px;font-size:16px}
  #ofes-sub{color:#8b919c;font-size:12px;margin-bottom:14px}
  .ofes-path{background:#f5f6f8;border-radius:9px;padding:10px 12px;font-size:12.5px;
    word-break:break-all;line-height:1.5;color:#33373d}
  .ofes-tag{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:11px;
    background:#eef1f5;color:#6b7280;vertical-align:middle}
  .ofes-tag.user{background:#e8f3ec;color:#227a45}
  .ofes-tag.bad{background:#fdecec;color:#b3261e}
  .ofes-tip{margin:12px 0 2px;font-size:12px;color:#8b919c;line-height:1.6}
  .ofes-row{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}
  .ofes-row button{flex:1 1 120px;min-height:40px;border-radius:9px;border:1px solid #e3e6eb;
    background:#fff;font-size:14px;cursor:pointer;color:#22252b;padding:0 12px}
  .ofes-row button.primary{background:#22252b;border-color:#22252b;color:#fff}
  .ofes-row button:disabled{opacity:.55;cursor:default}
  @media (max-width:520px){
    #ofes-btn{right:12px;bottom:calc(12px + env(safe-area-inset-bottom));width:42px;height:42px}
    #ofes-box{border-radius:12px;padding:18px 16px 14px}
  }`;
  document.head.appendChild(s);
}

function render() {
  if (!panel) return;
  const warn = panel.querySelector('#ofes-warn');
  if (warn) warn.style.display = (state.source === 'user') ? 'none' : 'block';
  const tagMap = { user: '你选的', auto: '自动选的', default: '默认' };
  const tagText = tagMap[state.source] || '默认';
  const tagCls = state.source === 'user' ? 'user' : '';
  const bad = state.writable === false ? '<span class="ofes-tag bad">不可写</span>' : '';
  panel.querySelector('.ofes-path').innerHTML =
    (state.displayPath || state.dir || '未设置') +
    '<span class="ofes-tag ' + tagCls + '">' + tagText + '</span>' + bad +
    '<div style="margin-top:6px;color:#9aa0aa;font-size:11.5px">' + (state.dir || '') + '</div>';
}

async function pickFolder(btn) {
  btn.disabled = true;
  try {
    const s = await getSdk();
    if (!s || !s.pickUserFile) {
      alert('需要在飞牛桌面 / App 里打开本应用才能选择 NAS 目录。');
      return;
    }
    const resp = await s.pickUserFile({ directory: true });
    const paths = (resp && resp.data) || [];
    if (!resp || resp.code !== 0 || !paths.length) {
      if (resp && resp.code !== 0) alert('没有选中目录：' + (resp.msg || ('code ' + resp.code)));
      return;
    }
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: paths[0] })
    });
    const j = await r.json();
    if (!j.ok) { alert(j.error || '保存失败'); return; }
    state = j;
    render();
  } catch (e) {
    alert('选择目录失败：' + (e.message || e));
  } finally {
    btn.disabled = false;
  }
}

async function resetFolder(btn) {
  btn.disabled = true;
  try {
    const r = await fetch(API, { method: 'DELETE' });
    const j = await r.json();
    if (j && j.ok) { state = j; render(); }
  } finally { btn.disabled = false; }
}

async function openPanel() {
  css();
  await fetchState();
  const mask = document.createElement('div');
  mask.id = 'ofes-mask';
  mask.innerHTML = `
    <div id="ofes-box">
      <h3>导出图片保存位置</h3>
      <div id="ofes-sub">导出的图会存到这个文件夹，在飞牛「文件管理」里直接能看到</div>
      <div id="ofes-warn" style="display:none;background:#fff7e6;border:1px solid #ffe0a3;color:#8a5a00;
        border-radius:9px;padding:9px 11px;font-size:12.5px;margin-bottom:12px;line-height:1.55">
        还没指定保存位置。不选的话，导出的图会存到应用私有目录，<b>文件管理里看不到</b>。</div>
      <div class="ofes-path"></div>
      <div class="ofes-tip">选一个共享文件夹（例如 hdd0、ssd0）。第一次选目录时飞牛会弹框让你授权，授权后本应用才有写权限。</div>
      <div class="ofes-row">
        <button class="primary" data-act="pick">选择文件夹</button>
        <button data-act="reset">恢复默认</button>
        <button data-act="close">关闭</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  panel = mask;
  render();
  mask.addEventListener('click', (e) => {
    if (e.target === mask) { close(); return; }
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === 'pick') return pickFolder(e.target);
    if (act === 'reset') return resetFolder(e.target);
    if (act === 'close') return close();
  });
}

function close() {
  if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
  panel = null;
}

function mount() {
  css();
  if (document.getElementById('ofes-btn')) return;
  const b = document.createElement('button');
  b.id = 'ofes-btn';
  b.type = 'button';
  b.title = '导出设置';
  b.setAttribute('aria-label', '导出设置');
  b.textContent = '⚙';
  b.addEventListener('click', openPanel);
  document.body.appendChild(b);
  window.__OF_EXPORT_SETTINGS = true;
}

async function firstRunHint() {
  if (!inHost()) return;                 // 普通浏览器里没有选目录能力，不打扰
  const st = await fetchState();
  if (st && st.source === 'user') return;
  let seen = '';
  try { seen = localStorage.getItem('ofes-hinted') || ''; } catch (e) {}
  if (seen) return;
  try { localStorage.setItem('ofes-hinted', '1'); } catch (e) {}
  openPanel();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { mount(); setTimeout(firstRunHint, 1200); });
} else {
  mount(); setTimeout(firstRunHint, 1200);
}
