/* OneFrame · 字体预热
 *
 * 问题：Canvas 的 fillText 不会触发 webfont 加载。导出时如果字体还没进内存，
 * 浏览器会静默用后备字体画，结果就是导出的图「字体不对/缺字/图标变成方框」。
 *
 * 做法：进页面就主动把应用会用到的字体全部 load 一遍；点导出前再确认一次。
 * 纯前置补丁，不改动上游任何渲染逻辑。
 */
(function () {
  'use strict';

  var SPECS = [
    "400 16px MiSans",
    "500 16px MiSans",
    "600 16px MiSans",
    "700 16px Doto",
    '900 16px "Font Awesome 6 Free"',
    '400 16px "Font Awesome 6 Free"',
    '400 16px "Font Awesome 6 Brands"',
    '900 16px "Font Awesome 5 Free"',
    '400 16px FontAwesome',
  ];

  // 常用中英文 + 数字标点，促使字体把这些字形都取下来
  var SAMPLE = 'OneFrame 0123456789 F1.8 1/125 ISO100 35mm 摄影 镜头 ' +
    '\uFF21\uFF22\uFF23\uFF24\uFF25\uFF26\uFF27\uFF28\uFF29\uFF2A';

  var warmed = false;
  var warming = null;

  function warmAll() {
    if (warmed) return Promise.resolve();
    if (warming) return warming;
    if (!document.fonts || !document.fonts.load) { warmed = true; return Promise.resolve(); }

    warming = Promise.all(SPECS.map(function (spec) {
      return document.fonts.load(spec, SAMPLE).catch(function () { return null; });
    })).then(function () {
      return document.fonts.ready.catch(function () {});
    }).then(function () {
      warmed = true;
      warming = null;
    }).catch(function () {
      warmed = true;
      warming = null;
    });
    return warming;
  }


  /* ---------------------------------------------------------------- 
   * opentype.js 兼容补丁
   *
   * 上游 font-loader.js 用 opentype.load() 加载 .woff2 取矢量轮廓，
   * 但 opentype.js 不支持 woff2（parse 会抛 "Unsupported OpenType
   * signature wOF2"），导致 Type B/E 等矢量文字样式在导出时静默降级
   * 成后备字体。仓库里同时提供了 .ttf，这里把 .woff2 请求改写成 .ttf。
   */
  function patchOpentype() {
    var ot = window.opentype;
    if (!ot || !ot.load || ot.__ofPatched) return false;
    var origLoad = ot.load;
    var origLoadSync = ot.loadSync;

    function rewrite(p) {
      if (typeof p !== 'string') return p;
      return /\.woff2($|\?)/i.test(p) ? p.replace(/\.woff2/i, '.ttf') : p;
    }

    ot.load = function (path) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = rewrite(path);
      return origLoad.apply(ot, args);
    };
    if (typeof origLoadSync === 'function') {
      ot.loadSync = function (path) {
        var args = Array.prototype.slice.call(arguments);
        args[0] = rewrite(path);
        return origLoadSync.apply(ot, args);
      };
    }
    ot.__ofPatched = true;
    return true;
  }

  // 1) 进页面就预热（不阻塞渲染）
  function boot() {
    var idle = window.requestIdleCallback || function (fn) { return setTimeout(fn, 800); };
    idle(function () { warmAll(); });
  }

  // 2) 导出前再确认一次：拦住点击，等字体齐了再放行
  function hookExport() {
    var btn = document.getElementById('btnExport');
    if (!btn || btn.dataset.ofFontGuard) return;
    btn.dataset.ofFontGuard = '1';

    btn.addEventListener('click', function (e) {
      if (warmed) return;                 // 已就绪，直接放行
      e.preventDefault();
      e.stopImmediatePropagation();
      var tip = showTip('正在加载字体…');
      warmAll().then(function () {
        hideTip(tip);
        // 重新触发一次（用原生 click，绕过本监听器）
        btn.click();
      });
    }, true);                             // 捕获阶段，抢在上游 handler 之前
  }

  var tipEl = null;
  function showTip(msg) {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.style.cssText = 'position:fixed;left:50%;bottom:36px;transform:translateX(-50%);' +
        'background:rgba(20,23,31,.92);color:#fff;padding:9px 16px;border-radius:9px;' +
        'z-index:2147483001;font:13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
      document.body.appendChild(tipEl);
    }
    tipEl.textContent = msg;
    tipEl.style.opacity = '1';
    return tipEl;
  }
  function hideTip(el) {
    if (el) el.style.opacity = '0';
  }

  function start() {
    if (!patchOpentype()) {
      var t = 0;
      var iv2 = setInterval(function () { t++; if (patchOpentype() || t > 40) clearInterval(iv2); }, 50);
    }
    boot();
    hookExport();
    // 面板可能是后渲染出来的，观察一段时间
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      hookExport();
      if (document.getElementById('btnExport') || tries > 40) clearInterval(iv);
    }, 300);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  // 暴露给排查用
  window.__ofWarmFonts = warmAll;
})();
