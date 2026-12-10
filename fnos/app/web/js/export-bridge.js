/* OneFrame · 移动端保存桥接
 *
 * 问题：上游导出用 <a href="blob:..." download> 触发下载，飞牛 App 的 WebView
 * 不支持 blob 下载，用户只看到「下载失败」。
 *
 * 做法：拦截带 download 属性的 blob 锚点点击 —— 桌面端照旧走浏览器下载，
 * 移动端/WebView 改为把图片 POST 到服务端落盘，再弹出大图让用户长按保存，
 * 并给出「用系统浏览器打开」与「复制直链」两个兜底（Web Share 可用时优先分享）。
 *
 * 之所以要先接管 URL.createObjectURL：上游点完 a.click() 立刻 revoke，不缓存就取不到 blob。
 */
(function () {
  'use strict';

  var blobMap = Object.create(null);   // blobURL -> Blob
  var overlay = null;

  /* ---------------- 保留 blob 引用 ---------------- */
  function patchURL() {
    var origCreate = URL.createObjectURL;
    var origRevoke = URL.revokeObjectURL;
    if (origCreate.__ofPatched) return;

    URL.createObjectURL = function (obj) {
      var url = origCreate.call(URL, obj);
      try { if (obj instanceof Blob) blobMap[url] = obj; } catch (e) {}
      return url;
    };
    URL.revokeObjectURL = function (url) {
      // 故意不立刻释放：导出后我们还要读这个 blob。
      // 数量有限（用户手动导出才会产生），页面刷新即回收。
      try { setTimeout(function () { delete blobMap[url]; origRevoke.call(URL, url); }, 120000); } catch (e) {}
    };
    URL.createObjectURL.__ofPatched = true;
  }

  /* ---------------- 环境判断 ---------------- */
  /* 只有"明确是桌面浏览器"才走原生下载；
   * 其余一律接管 —— 飞牛 App 的 WebView UA 不一定带 Android/iPhone 标记，
   * 用白名单判断比黑名单安全得多。 */
  function looksLikeDesktop() {
    var ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|Windows Phone/i.test(ua)) return false;
    if (/wv\)|; wv|\(WebView\)/i.test(ua)) return false;      // 内嵌 WebView 标记
    var desk = /Windows NT|Macintosh|X11|CrOS/i.test(ua);
    if (!desk) return false;
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return false;  // 触屏设备
    } catch (e) {}
    return true;
  }

  function inHost() {
    try { return window.self !== window.top; } catch (e) { return true; }
  }

  /* ---------------- 弹层 ---------------- */
  var CSS = [
    '.ofsave-mask{position:fixed;inset:0;background:rgba(10,12,18,.9);z-index:2147483002;',
    'display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;',
    'font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}',
    '.ofsave-img{max-width:100%;max-height:62vh;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.5);',
    'background:#fff;object-fit:contain}',
    '.ofsave-tip{color:#fff;margin:14px 0 4px;font-size:14px;text-align:center;font-weight:600}',
    '.ofsave-sub{color:rgba(255,255,255,.62);font-size:12.5px;text-align:center;margin-bottom:16px;padding:0 8px}',
    '.ofsave-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;width:100%;max-width:420px}',
    '.ofsave-btn{flex:1 1 auto;min-width:104px;padding:12px 16px;border-radius:10px;border:1px solid rgba(255,255,255,.28);',
    'background:rgba(255,255,255,.12);color:#fff;font-size:14px;cursor:pointer;text-align:center}',
    '.ofsave-btn:active{background:rgba(255,255,255,.24)}',
    '.ofsave-btn.pri{background:#2b62f5;border-color:#2b62f5}',
    '.ofsave-path{color:rgba(255,255,255,.72);font-size:11.5px;text-align:center;margin:6px 0 12px;',
    'padding:6px 10px;background:rgba(255,255,255,.08);border-radius:7px;max-width:92vw;',
    'word-break:break-all;line-height:1.5}',
    '.ofsave-x{position:absolute;top:calc(12px + env(safe-area-inset-top));right:14px;width:36px;height:36px;',
    'border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:17px;cursor:pointer}',
  ].join('');

  function ensureCss() {
    if (document.getElementById('ofsave-style')) return;
    var st = document.createElement('style');
    st.id = 'ofsave-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function closeOverlay() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function showOverlay(blob, filename, remoteUrl, info) {
    ensureCss();
    closeOverlay();

    var url = URL.createObjectURL(blob);
    overlay = document.createElement('div');
    overlay.className = 'ofsave-mask';

    var img = new Image();
    img.className = 'ofsave-img';
    img.src = url;
    img.alt = filename;

    var tip = document.createElement('div');
    tip.className = 'ofsave-tip';
    tip.textContent = '导出完成';

    var sub = document.createElement('div');
    sub.className = 'ofsave-sub';
    sub.textContent = '长按上方图片 → 保存到相册 / 存储';

    var row = document.createElement('div');
    row.className = 'ofsave-row';

    function btn(label, cls, fn) {
      var b = document.createElement('button');
      b.className = 'ofsave-btn' + (cls ? ' ' + cls : '');
      b.textContent = label;
      b.addEventListener('click', fn);
      row.appendChild(b);
      return b;
    }

    // 系统分享（iOS/Android 多数 WebView 支持，可直接存相册）
    if (navigator.canShare && navigator.canShare({ files: [new File([blob], filename, { type: blob.type || 'image/jpeg' })] })) {
      btn('分享 / 保存', 'pri', function () {
        navigator.share({
          files: [new File([blob], filename, { type: blob.type || 'image/jpeg' })],
          title: filename,
        }).catch(function () {});
      });
    }

    // 已在服务端落盘：给出路径 + 打开文件管理（飞牛 SDK）
    if (remoteUrl && info && info.path) {
      var pathBar = document.createElement('div');
      pathBar.className = 'ofsave-path';
      pathBar.textContent = '已存到 NAS：' + (info.displayPath || info.path);
      overlay.appendChild(pathBar);

      btn('打开文件管理', '', function () {
        try {
          if (window.__ofSdk && window.__ofSdk.openFileManager) {
            window.__ofSdk.openFileManager(info.dir || info.path).catch(function () {});
            return;
          }
        } catch (e) {}
        // 没有 SDK：退回浏览器直链
        var abs = new URL(remoteUrl, location.origin).href;
        var w = window.open(abs, '_blank');
        if (!w) location.href = abs;
      });
    }

    // 用系统浏览器打开（那里能正常下载）
    if (remoteUrl) {
      btn('浏览器打开', '', function () {
        var abs = new URL(remoteUrl, location.origin).href;
        try {
          if (window.parent !== window && window.parent.__ofOpenURL) { window.parent.__ofOpenURL(abs); return; }
        } catch (e) {}
        var w = window.open(abs, '_blank');
        if (!w) location.href = abs;
      });
      btn('复制链接', '', function () {
        var abs = new URL(remoteUrl, location.origin).href;
        var done = function () { sub.textContent = '链接已复制，可粘到浏览器下载'; };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(abs).then(done).catch(done);
        } else {
          var t = document.createElement('textarea');
          t.value = abs; document.body.appendChild(t); t.select();
          try { document.execCommand('copy'); } catch (e) {}
          document.body.removeChild(t); done();
        }
      });
    }

    btn('关闭', '', closeOverlay);

    var x = document.createElement('button');
    x.className = 'ofsave-x';
    x.textContent = '✕';
    x.addEventListener('click', closeOverlay);

    overlay.appendChild(x);
    overlay.appendChild(img);
    overlay.appendChild(tip);
    overlay.appendChild(sub);
    overlay.appendChild(row);
    document.body.appendChild(overlay);
  }

  function toast(msg) {
    ensureCss();
    var t = document.createElement('div');
    t.style.cssText = 'position:fixed;left:50%;bottom:34px;transform:translateX(-50%);' +
      'background:rgba(20,23,31,.94);color:#fff;padding:10px 16px;border-radius:9px;font-size:13px;' +
      'z-index:2147483003;max-width:86vw;text-align:center';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2600);
  }

  /* ---------------- 核心拦截 ---------------- */
  function handleBlobDownload(blob, filename) {
    if (navigator.canShare) {
      var f;
      try { f = new File([blob], filename, { type: blob.type || 'image/jpeg' }); } catch (e) { f = null; }
      if (f && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: filename }).catch(function () {
          uploadAndShow(blob, filename);
        });
        return;
      }
    }
    uploadAndShow(blob, filename);
  }

  function uploadAndShow(blob, filename) {
    toast('正在保存…');
    fetch('/api/export?name=' + encodeURIComponent(filename), {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) showOverlay(blob, filename, d.url, d);
      else showOverlay(blob, filename, null, null);
    }).catch(function () {
      showOverlay(blob, filename, null, null);
    });
  }

  function patchAnchor() {
    if (HTMLAnchorElement.prototype.click.__ofPatched) return;
    var origClick = HTMLAnchorElement.prototype.click;
    var replaced = function () {
      try {
        var href = this.getAttribute('href') || '';
        var dl = this.getAttribute('download');
        var blob = blobMap[href];
        if (dl && blob && !looksLikeDesktop()) {
          handleBlobDownload(blob, dl);
          return;   // 不触发原生下载
        }
      } catch (e) {}
      return origClick.apply(this, arguments);
    };
    replaced.__ofPatched = true;
    HTMLAnchorElement.prototype.click = replaced;
  }

  /* ---------------- 启动 ---------------- */
  patchURL();
  patchAnchor();
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    patchURL();
    patchAnchor();
    if (tries > 40) clearInterval(iv);
  }, 200);

  // 暴露给别处复用 / 排查用
  window.__ofShowSave = showOverlay;
  window.__OF_BUILD = '1.9.0';
})();
