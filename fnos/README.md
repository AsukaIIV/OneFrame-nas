# OneFrame · fnOS 原生应用包

把 [OneFrame](https://github.com/IceyVanci/OneFrame-nas)（图片边框添加工具）封装成飞牛 fnOS 的原生应用 `.fpk`。

**这不是上游官方发行版。** 业务逻辑与界面全部来自上游，本仓库只新增 fnOS 运行层。

- 打包 / 维护：[AsukaIIV](https://github.com/AsukaIIV)
- 上游作者：IceyVanci · 许可：MIT

## 做了什么

上游是**纯静态前端**（`src/renderer/`），官方用 `nginx:alpine` 容器跑。这里换成 fnOS 原生应用：

| 项 | 实现 |
|---|---|
| 静态服务 | 内置 60 行 Python 3 服务器（无第三方依赖） |
| 桌面入口 | fnOS 应用图标，`iframe` 型，端口 `17310`，复用 NAS 登录态 |
| 字体 CORS | 字体响应带 `Access-Control-Allow-Origin: *`（Canvas 跨域用字体必需） |
| SPA 回落 | 无扩展名路由回落 `index.html`；静态资源缺失仍走 404 |
| 生命周期 | `cmd/main` 实现 start / stop / status，带 PID 与端口就绪探测 |

### 相对上游的功能增补

1. **NAS 相册选图** — 点「选图」时弹出面板，可从本机上传 *或* 浏览 NAS 目录。走飞牛开放 API（`trim.file.userAccess`）授权，用户选中的目录由系统自动授予应用用户 ACL。
2. **拖拽上传区** — 面板顶部支持直接拖入照片。
3. **字体预热** — `ctx.fillText` 不会触发 webfont 加载，字体未就绪时导出会静默降级成后备字体。进页面主动预载全部字重，导出前再确认一次。
4. **opentype woff2 修正** — 上游用 `opentype.load()` 加载 `.woff2`，但 opentype.js 不支持该格式（`Unsupported OpenType signature wOF2`）。这里把请求改写成仓库自带的 `.ttf`。

以上 1/2/3/4 均以独立文件注入，**未修改上游任何源码**。

## 构建

```bash
# 依赖：python3 / curl / tar / rsync(可选) / fnpack
# fnpack: https://developer.fnnas.com/docs/cli/fnpack/
curl -sSL -o fnpack https://static2.fnnas.com/fnpack/fnpack-1.3.4-linux-amd64
chmod +x fnpack && sudo mv fnpack /usr/local/bin/

cd fnos
chmod +x build.sh && ./build.sh
# 产物：fnos/.build/oneframe.fpk
```

离线环境可自备 SDK 压缩包：

```bash
FN_SDK_TGZ=/path/to/web-app-0.7.0.tgz ./build.sh
```

构建脚本会：复制 `src/renderer/`（排除未被引用的 `Sample_backup`，省 44 MB）→ 生成 `sample-manifest.json` → 放入扩展脚本与 SDK → 给 `index.html` 打补丁 → `fnpack build --nosign`。

## 安装

```bash
sudo /usr/trim/bin/appcenter-cli install-fpk .build/oneframe.fpk
sudo /usr/trim/bin/appcenter-cli start oneframe
```

**升级注意**：`install-fpk` **不支持覆盖升级**，同 appname 会直接返回「已安装」。升级需先 `uninstall` 再 `install-fpk`（本应用无服务端状态，重装不丢数据）。

## 目录

```
fnos/
├── build.sh              # 组装载荷并打包
├── manifest              # 应用元数据（appname/version/service_port/…）
├── OneFrame.sc           # 端口声明
├── cmd/                  # 生命周期脚本（main + 安装/配置/升级/卸载回调）
├── config/
│   ├── privilege         # 运行用户与权限模型
│   └── resource          # 端口配置 + api-scope（NAS 选图所需）
└── app/
    ├── server.py         # 内置静态服务 + NAS 选图接口
    ├── ui/config         # 桌面入口定义
    └── web/js/
        ├── nas-picker.js # 选图面板（拦截文件选择）
        └── font-warmup.js# 字体预热 + opentype 修正
```

## 已知限制

- 包未签名（`fnpack build --nosign`），仅供本地/自建源分发，不能提交飞牛应用商店。
- NAS 选图依赖 `micro_app = true` 与飞牛桌面宿主环境；在独立浏览器打开时只能走本机上传。
- 应用无服务端持久化状态，选图授权记录存在 `@appdata/oneframe/nas-folders.json`。
