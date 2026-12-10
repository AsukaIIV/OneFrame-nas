#!/bin/sh
# 从上游源码组装 fnOS 应用载荷并打出 .fpk
#
# 用法：
#   ./build.sh            # 输出 .build/oneframe.fpk
#   FN_SDK_TGZ=/path.tgz ./build.sh   # 离线：指定 @trimjs/web-app 压缩包
#
# 依赖：python3、curl、tar、fnpack（https://developer.fnnas.com/docs/cli/fnpack/）
set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$HERE/.." && pwd)
WORK="$HERE/.build"
APP="$WORK/app"
SDK_VER="${FN_SDK_VERSION:-0.7.0}"

command -v fnpack >/dev/null 2>&1 || { echo "缺少 fnpack，请先安装" >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "缺少 python3" >&2; exit 1; }

rm -rf "$WORK"
mkdir -p "$APP/web" "$APP/sdk" "$WORK/cache"

echo "[1/6] 复制静态站点（排除 Sample_backup 冗余目录）"
if command -v rsync >/dev/null 2>&1; then
  rsync -a --exclude 'Sample_backup' "$ROOT/src/renderer/" "$APP/web/"
else
  cp -R "$ROOT/src/renderer/." "$APP/web/"
  rm -rf "$APP/web/Sample_backup"
fi

echo "[2/6] 生成 sample-manifest.json"
python3 - "$APP/web" <<'PY'
import json, os, re, sys
web = sys.argv[1]
d = os.path.join(web, 'Sample')
types, samples = [], {}
if os.path.isdir(d):
    for f in sorted(os.listdir(d)):
        m = re.match(r'^\d+-(Type[A-Z])-sample_compressed', f)
        if m and m.group(1) not in types:
            types.append(m.group(1))
    for t in types:
        ids = []
        for f in sorted(os.listdir(d)):
            m = re.match(r'^(\d+)-' + t + r'-sample_compressed', f)
            if m:
                ids.append(m.group(1))
        samples[t] = ids
json.dump({"version": 1, "samples": samples},
          open(os.path.join(web, 'sample-manifest.json'), 'w'), ensure_ascii=False)
print('   ', len(samples), '种样式 /', sum(len(v) for v in samples.values()), '张样图')
PY

echo "[3/6] 复制 fnOS 扩展脚本"
cp "$HERE/app/web/js/nas-picker.js" "$APP/web/js/"
cp "$HERE/app/web/js/font-warmup.js" "$APP/web/js/"

echo "[4/6] 准备飞牛 JS SDK"
if [ -n "${FN_SDK_TGZ:-}" ] && [ -f "$FN_SDK_TGZ" ]; then
  tar xzf "$FN_SDK_TGZ" -C "$WORK/cache"
else
  curl -sSL -m 120 -o "$WORK/cache/sdk.tgz" \
    "https://registry.npmjs.org/@trimjs/web-app/-/web-app-${SDK_VER}.tgz"
  tar xzf "$WORK/cache/sdk.tgz" -C "$WORK/cache"
fi
cp "$WORK/cache/package/dist/index.js" "$APP/sdk/index.js"

echo "[5/6] 给 index.html 打补丁"
python3 - "$APP/web/index.html" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()

# 1. favicon 声明
if 'rel="icon"' not in s:
    s = s.replace('</title>', '</title>\n  <link rel="icon" href="/favicon.ico">', 1)

# 2. 原版本号改成 fnOS 版
s = s.replace('<strong>OneFrame</strong> v1.2.6', '<strong>OneFrame</strong> fnOS')

# 3. 关于页的开发者信息
anchor = '<p><strong>EXIF：</strong>exifreader + piexifjs</p>'
block = '''<hr>
<p><strong>fnOS 版</strong> · 由 <strong>AsukaIIV</strong> 打包与维护</p>
<p style="font-size:12.5px;color:#8b929f;line-height:1.7">
  fnOS 原生应用封装：内置 Python 静态服务、桌面入口、NAS 相册选图（飞牛开放 API 授权）。<br>
  业务逻辑与界面全部来自上游项目，未做改动；仅新增 fnOS 运行层。
</p>
<p><strong>上游作者：</strong>IceyVanci · 许可：MIT</p>'''
if 'fnOS 版</strong>' not in s and anchor in s:
    s = s.replace(anchor, anchor + '\n        ' + block, 1)

# 4. 两个扩展脚本：font-warmup 必须在 app.js 之前
if 'font-warmup.js' not in s:
    s = s.replace('<script type="module" src="js/app.js"',
                  '  <script src="/js/font-warmup.js"></script>\n<script type="module" src="js/app.js"', 1)
if 'nas-picker.js' not in s:
    s = s.replace('</body>', '<script type="module" src="/js/nas-picker.js"></script>\n</body>', 1)

open(p, 'w', encoding='utf-8').write(s)
print('    index.html 已打补丁')
PY

echo "[6/6] 组装包目录并打包"
cp "$HERE/manifest" "$HERE/OneFrame.sc" "$WORK/"
cp -R "$HERE/cmd" "$HERE/config" "$WORK/"
cp "$HERE/app/server.py" "$APP/"
cp -R "$HERE/app/ui" "$APP/"

cd "$WORK"
fnpack build --nosign
echo
echo "完成：$WORK/oneframe.fpk"
echo "安装：sudo /usr/trim/bin/appcenter-cli install-fpk \"$WORK/oneframe.fpk\""
