#!/usr/bin/env python3
"""OneFrame fnOS 内置服务器。

职责：
1. 静态文件（含字体 CORS、SPA 回落）
2. NAS 选图接口：列出已授权目录里的图片、出图、生成缩略图

授权目录由前端通过 fnOS 开放 API（pickUserFile）选择，系统会自动把该目录的
ACL 授予应用用户；本进程只负责在"已记录 + 白名单根路径"内读写。
"""
import io
import json
import os
import posixpath
import re
import sys
import threading
import time
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(BASE, "web")
SDK_DIR = os.path.join(BASE, "sdk")
PORT = int(os.environ.get("ONEFRAME_PORT", "17310"))
ADDR = os.environ.get("ONEFRAME_ADDR", "0.0.0.0")

# 运行数据目录：优先 fnOS 的 TRIM_PKGVAR
VAR = os.environ.get("TRIM_PKGVAR") or os.path.join(BASE, "..", "var")
VAR = os.path.abspath(VAR)
STATE_FILE = os.path.join(VAR, "nas-folders.json")
THUMB_DIR = os.path.join(VAR, "thumbs")
# 导出落盘目录：优先用 fnOS 共享目录（用户能在「文件管理」里看到），
# 共享目录不可用时回落到应用私有数据目录。
EXPORT_CONF = os.path.join(VAR, "export-dir.txt")
EXPORT_SRC = os.path.join(VAR, "export-dir.source")
DEFAULT_EXPORT_CANDIDATES = (
    "/vol1/1000/ssd0/OneFrame导出",
    "/var/apps/oneframe/shares/exports",
)


def _read_export_conf():
    try:
        with open(EXPORT_CONF, encoding="utf-8") as f:
            return (f.read() or "").strip()
    except OSError:
        return ""


def _read_export_source():
    try:
        with open(EXPORT_SRC, encoding="utf-8") as f:
            return (f.read() or "").strip() or "auto"
    except OSError:
        return "auto"


def _write_export_source(src):
    try:
        with open(EXPORT_SRC, "w", encoding="utf-8") as f:
            f.write(src or "")
    except OSError:
        pass


def _write_export_conf(path):
    try:
        os.makedirs(os.path.dirname(EXPORT_CONF), exist_ok=True)
        with open(EXPORT_CONF, "w", encoding="utf-8") as f:
            f.write(path or "")
        return True
    except OSError:
        return False


def export_display(path):
    """把 /volN/<uid>/<share>/rest 映射成用户在文件管理里看到的路径。"""
    if not path:
        return ""
    parts = path.split("/")
    if len(parts) >= 4 and parts[1].startswith("vol") and parts[2].isdigit():
        share = parts[3]
        rest = "/".join(parts[4:]).strip("/")
        return "文件管理 → " + share + (("/" + rest) if rest else "")
    return path


def _resolve_export_dir():
    """优先级：环境变量 → 用户自选（export-dir.txt）→ 默认共享目录 → 应用私有目录。"""
    for cand in (os.environ.get("ONEFRAME_EXPORT_DIR") or "",
                 _read_export_conf()) + DEFAULT_EXPORT_CANDIDATES + (os.path.join(VAR, "exports"),):
        if not cand:
            continue
        try:
            os.makedirs(cand, exist_ok=True)
            if os.access(cand, os.W_OK):
                return cand
        except OSError:
            continue
    return os.path.join(VAR, "exports")


EXPORT_DIR = _resolve_export_dir()
EXPORT_MAX = 40 * 1024 * 1024  # 40MB

ALLOWED_ROOTS = tuple(
    p for p in (os.environ.get("ONEFRAME_ROOTS") or "/vol1:/vol2:/vol3:/vol4").split(":")
    if p
)
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".avif"}
FONT_EXT = (".ttf", ".woff", ".woff2", ".otf", ".eot")
ASSET_EXT = (".css", ".js")

_lock = threading.Lock()


# ---------------------------------------------------------------- 授权目录状态

def load_folders():
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, list):
            return [d for d in data if isinstance(d, str)]
    except Exception:
        pass
    return []


def save_folders(folders):
    os.makedirs(VAR, exist_ok=True)
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(folders, f, ensure_ascii=False)
    os.replace(tmp, STATE_FILE)


def _under_roots(path):
    real = os.path.realpath(path)
    for root in ALLOWED_ROOTS:
        r = os.path.realpath(root)
        if real == r or real.startswith(r + os.sep):
            return real
    return None


def _under_authorized(path, folders):
    real = _under_roots(path)
    if not real:
        return None
    for d in folders:
        dr = os.path.realpath(d)
        if real == dr or real.startswith(dr + os.sep):
            return real
    return None


def _human_size(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return ("%.1f %s" % (n, unit)) if unit != "B" else ("%d B" % n)
        n /= 1024.0
    return "%d B" % n


# ---------------------------------------------------------------- 缩略图

def _thumb_path(src, width):
    st = os.stat(src)
    key = "%s|%d|%d|%d" % (src, width, int(st.st_mtime), st.st_size)
    import hashlib
    return os.path.join(THUMB_DIR, hashlib.sha1(key.encode("utf-8")).hexdigest() + ".jpg")


def make_thumb(src, width=480):
    """生成并缓存缩略图；PIL 不可用时返回 None（调用方回落到原图）。"""
    try:
        from PIL import Image, ImageOps
    except Exception:
        return None
    os.makedirs(THUMB_DIR, exist_ok=True)
    dst = _thumb_path(src, width)
    if os.path.isfile(dst) and os.path.getsize(dst) > 0:
        return dst
    with _lock:
        if os.path.isfile(dst) and os.path.getsize(dst) > 0:
            return dst
        try:
            with Image.open(src) as im:
                im = ImageOps.exif_transpose(im)
                if im.mode not in ("RGB", "L"):
                    im = im.convert("RGB")
                im.thumbnail((width, width * 4), Image.LANCZOS)
                tmp = dst + ".%d.tmp" % os.getpid()
                im.save(tmp, "JPEG", quality=82, optimize=True)
                os.replace(tmp, dst)
            return dst
        except Exception as e:
            sys.stderr.write("thumb failed %s: %s\n" % (src, e))
            return None


# ---------------------------------------------------------------- HTTP

class Handler(SimpleHTTPRequestHandler):
    server_version = "OneFrame"
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    # -- 工具 --

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_file(self, path, ctype=None, cache="private, max-age=300", extra=None):
        try:
            size = os.path.getsize(path)
        except OSError:
            self._json({"ok": False, "error": "not found"}, 404)
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", cache)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(256 * 1024)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _q(self, name, default=None):
        q = urllib.parse.urlparse(self.path).query
        vals = urllib.parse.parse_qs(q, keep_blank_values=True)
        return (vals.get(name) or [default])[0]

    # -- 路由 --

    def do_GET(self):
        p = urllib.parse.urlparse(self.path).path
        if p == "/api/nas/folders":
            return self._json({"ok": True, "folders": load_folders(),
                               "roots": list(ALLOWED_ROOTS)})
        if p == "/api/nas/list":
            return self.api_list()
        if p == "/api/nas/file":
            return self.api_file()
        if p == "/api/nas/thumb":
            return self.api_thumb()
        if p == "/api/exportdir":
            return self.api_exportdir_get()
        if p.startswith("/api/export/"):
            return self.api_export_get(p[len("/api/export/"):])
        return super().do_GET()

    def do_POST(self):
        p = urllib.parse.urlparse(self.path).path
        if p == "/api/nas/folders":
            return self.api_add_folder()
        if p == "/api/export":
            return self.api_export_post()
        if p == "/api/exportdir":
            return self.api_exportdir_set()
        self._json({"ok": False, "error": "unknown endpoint"}, 404)

    def do_DELETE(self):
        p = urllib.parse.urlparse(self.path).path
        if p == "/api/nas/folders":
            return self.api_del_folder()
        if p == "/api/exportdir":
            return self.api_exportdir_reset()
        self._json({"ok": False, "error": "unknown endpoint"}, 404)

    def _body_json(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > 65536:
                return {}
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def api_add_folder(self):
        data = self._body_json()
        path = (data.get("path") or "").strip()
        if not path:
            return self._json({"ok": False, "error": "缺少 path"}, 400)
        real = _under_roots(path)
        if not real or not os.path.isdir(real):
            return self._json({"ok": False, "error": "目录不可访问（未授权或不存在）"}, 403)
        folders = load_folders()
        if real not in folders:
            folders.append(real)
            save_folders(folders)
        return self._json({"ok": True, "folders": folders})

    def api_del_folder(self):
        data = self._body_json()
        path = (data.get("path") or "").strip()
        folders = [d for d in load_folders() if os.path.realpath(d) != os.path.realpath(path)]
        save_folders(folders)
        return self._json({"ok": True, "folders": folders})

    def api_list(self):
        path = self._q("path") or ""
        if not path and load_folders():
            path = load_folders()[0]
        if not path:
            return self._json({"ok": True, "path": "", "folders": [],
                               "entries": [], "needAuthorize": True})
        real = _under_authorized(path, load_folders())
        if not real:
            return self._json({"ok": False, "error": "该路径未授权"}, 403)
        if not os.path.isdir(real):
            return self._json({"ok": False, "error": "不是目录"}, 400)

        dirs, files = [], []
        try:
            with os.scandir(real) as it:
                for e in it:
                    if e.name.startswith("."):
                        continue
                    try:
                        if e.is_dir(follow_symlinks=False):
                            dirs.append({"name": e.name, "path": os.path.join(real, e.name), "type": "dir"})
                        elif e.is_file(follow_symlinks=False):
                            ext = os.path.splitext(e.name)[1].lower()
                            if ext in IMAGE_EXT:
                                st = e.stat()
                                files.append({
                                    "name": e.name,
                                    "path": os.path.join(real, e.name),
                                    "type": "image",
                                    "size": st.st_size,
                                    "sizeText": _human_size(st.st_size),
                                    "mtime": int(st.st_mtime),
                                })
                    except OSError:
                        continue
        except PermissionError:
            return self._json({"ok": False, "error": "没有权限读取该目录"}, 403)

        dirs.sort(key=lambda x: x["name"].lower())
        files.sort(key=lambda x: x["mtime"], reverse=True)
        total_files = len(files)
        try:
            offset = max(0, int(self._q("offset") or 0))
            limit = int(self._q("limit") or 0)
        except ValueError:
            offset, limit = 0, 0
        if limit > 0:
            files = files[offset:offset + limit]
        parent = os.path.dirname(real)
        parent_ok = bool(_under_authorized(parent, load_folders())) if parent != real else False
        return self._json({
            "ok": True,
            "path": real,
            "parent": parent if parent_ok else "",
            "directories": dirs,
            "entries": files,
            "total": total_files,
            "offset": offset,
            "hasMore": bool(limit > 0 and offset + len(files) < total_files),
            "folders": load_folders(),
        })

    def api_file(self):
        path = self._q("path") or ""
        real = _under_authorized(path, load_folders())
        if not real or not os.path.isfile(real):
            return self._json({"ok": False, "error": "文件不可访问"}, 403)
        ext = os.path.splitext(real)[1].lower()
        ctype = {
            ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
            ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp",
            ".tif": "image/tiff", ".tiff": "image/tiff", ".avif": "image/avif",
            ".heic": "image/heic", ".heif": "image/heif",
        }.get(ext, "application/octet-stream")
        return self._send_file(real, ctype, cache="private, max-age=60")

    # ---------------- 导出落盘（移动端 WebView 无法下载 blob） ----------------

    def api_export_post(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n <= 0:
            return self._json({"ok": False, "error": "空内容"}, 400)
        if n > EXPORT_MAX:
            return self._json({"ok": False, "error": "图片过大"}, 413)

        name = (self._q("name") or "oneframe.jpg").strip()
        name = os.path.basename(name.replace("\\", "/")) or "oneframe.jpg"
        ext = os.path.splitext(name)[1].lower()
        if ext not in (".jpg", ".jpeg", ".png", ".webp"):
            ext = ".jpg"

        body = b""
        while len(body) < n:
            chunk = self.rfile.read(min(1024 * 1024, n - len(body)))
            if not chunk:
                break
            body += chunk
        if not body:
            return self._json({"ok": False, "error": "读取失败"}, 400)

        import hashlib
        digest = hashlib.sha1(body).hexdigest()[:16]
        os.makedirs(EXPORT_DIR, exist_ok=True)
        fn = digest + ext
        path = os.path.join(EXPORT_DIR, fn)
        if not os.path.isfile(path):
            tmp = path + ".tmp"
            with open(tmp, "wb") as f:
                f.write(body)
            try:
                os.chmod(tmp, 0o664)   # 组 Users 可读，用户在文件管理里能取
            except OSError:
                pass
            os.replace(tmp, path)
        # 顺手清理 3 天前的旧导图
        try:
            cutoff = time.time() - 3 * 86400
            for f in os.listdir(EXPORT_DIR):
                fp = os.path.join(EXPORT_DIR, f)
                if os.path.isfile(fp) and os.path.getmtime(fp) < cutoff:
                    os.remove(fp)
        except OSError:
            pass
        return self._json({"ok": True, "url": "/api/export/" + fn,
                           "name": name, "size": len(body),
                           "path": path, "dir": EXPORT_DIR,
                           "displayPath": self._pretty_export_path(fn),
                           "shared": ("/vol1/1000/ssd0" in EXPORT_DIR) or ("/var/apps/oneframe/shares/" in EXPORT_DIR)})

    def _pretty_export_path(self, fn):
        base = export_display(EXPORT_DIR)
        return (base + "/" + fn) if base else (EXPORT_DIR + "/" + fn)

    def api_exportdir_get(self):
        return self._json({"ok": True, "dir": EXPORT_DIR,
                           "displayPath": export_display(EXPORT_DIR),
                           "source": _read_export_source() if _read_export_conf() else "default",
                           "writable": os.access(EXPORT_DIR, os.W_OK)})

    def api_exportdir_set(self):
        global EXPORT_DIR
        body = self._body_json()
        if not body:
            return self._json({"ok": False, "error": "参数读取失败"}, 400)
        path = (body.get("path") or "").strip().rstrip("/")
        if not path:
            return self._json({"ok": False, "error": "缺少 path"}, 400)
        if not any(path == r or path.startswith(r + "/") for r in ALLOWED_ROOTS):
            return self._json({"ok": False, "error": "目录不在允许的存储空间内"}, 400)
        if not os.path.isdir(path):
            return self._json({"ok": False, "error": "目录不存在"}, 400)
        # 实际写一张探测文件，确认应用有写权限
        probe = os.path.join(path, ".oneframe-write-test")
        try:
            with open(probe, "wb") as f:
                f.write(b"ok")
            os.remove(probe)
        except OSError as e:
            return self._json({"ok": False,
                               "error": "这个目录没有写权限（%s）。请在飞牛的选择框里重新选中它，"
                                        "让它对本应用授权，或换一个目录。" % (e.strerror or e)}, 403)
        if not _write_export_conf(path):
            return self._json({"ok": False, "error": "配置保存失败"}, 500)
        _write_export_source("user")
        EXPORT_DIR = path
        return self._json({"ok": True, "dir": EXPORT_DIR,
                           "displayPath": export_display(EXPORT_DIR),
                           "source": "user", "writable": True})

    def api_exportdir_reset(self):
        global EXPORT_DIR
        _write_export_conf("")
        _write_export_source("")
        EXPORT_DIR = _resolve_export_dir()
        return self._json({"ok": True, "dir": EXPORT_DIR,
                           "displayPath": export_display(EXPORT_DIR),
                           "source": "default", "writable": os.access(EXPORT_DIR, os.W_OK)})

    def api_export_get(self, fn):
        fn = os.path.basename(fn)
        if not fn or fn.startswith("."):
            return self._json({"ok": False, "error": "not found"}, 404)
        path = os.path.join(EXPORT_DIR, fn)
        if not os.path.isfile(path):
            return self._json({"ok": False, "error": "已过期或不存在"}, 404)
        ext = os.path.splitext(fn)[1].lower()
        ctype = {".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                 ".png": "image/png", ".webp": "image/webp"}.get(ext, "application/octet-stream")
        # inline：让 WebView 直接显示，用户可长按保存
        return self._send_file(path, ctype, cache="private, max-age=600",
                               extra={"Content-Disposition": "inline"})

    def api_thumb(self):
        path = self._q("path") or ""
        try:
            w = max(96, min(1600, int(self._q("w") or 480)))
        except ValueError:
            w = 480
        real = _under_authorized(path, load_folders())
        if not real or not os.path.isfile(real):
            return self._json({"ok": False, "error": "文件不可访问"}, 403)
        t = make_thumb(real, w)
        if t and os.path.isfile(t):
            return self._send_file(t, "image/jpeg",
                                   cache="private, max-age=86400, immutable")
        # 没有 PIL 或解码失败：直接回原图，前端仍能显示
        return self.api_file()

    # -- 静态资源 --

    def end_headers(self):
        path = self.path.split("?", 1)[0].lower()
        if path.endswith(FONT_EXT):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        elif path.startswith(("/js/nas-picker", "/js/font-warmup", "/js/export-bridge", "/sdk/")):
            # 自有扩展脚本必须即时生效，不能吃浏览器缓存
            self.send_header("Cache-Control", "no-cache, must-revalidate")
        elif path.endswith((".html", ".htm")) or path in ("/", ""):
            # 页面必须即时生效：手机 WebView 会长期缓存 HTML，导致新脚本加载不到
            self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
            self.send_header("Pragma", "no-cache")
        elif path.endswith(ASSET_EXT):
            self.send_header("Cache-Control", "public, max-age=3600")
        super().end_headers()

    def translate_path(self, path):
        clean = urllib.parse.urlparse(path).path
        if clean.startswith("/sdk/"):
            rel = os.path.normpath(clean[len("/sdk/"):]).lstrip("/")
            return os.path.join(SDK_DIR, rel)
        return super().translate_path(path)

    def send_head(self):
        path = urllib.parse.urlparse(self.path).path
        fs_path = self.translate_path(path)
        if os.path.isdir(fs_path) or not os.path.exists(fs_path):
            if posixpath.splitext(path)[1]:
                return super().send_head()
            index = os.path.join(ROOT, "index.html")
            if os.path.isfile(index):
                self.path = "/index.html"
        return super().send_head()

    def log_message(self, fmt, *args):
        if str(args[1] if len(args) > 1 else "").startswith(("4", "5")):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main():
    if not os.path.isdir(ROOT):
        sys.stderr.write("web root missing: %s\n" % ROOT)
        return 1
    os.makedirs(VAR, exist_ok=True)
    httpd = ThreadingHTTPServer((ADDR, PORT), Handler)
    sys.stderr.write("OneFrame listening on %s:%s (root=%s var=%s)\n" % (ADDR, PORT, ROOT, VAR))
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
