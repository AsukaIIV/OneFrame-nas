# OneFrame NAS Edition 🎨

> ## 📦 本仓库新增：fnOS 原生应用包
>
> 这是 [IceyVanci/OneFrame-nas](https://github.com/IceyVanci/OneFrame-nas) 的 fork，在原项目之上新增了**飞牛 fnOS 原生应用**封装（`.fpk`），可直接装进飞牛 NAS，不再需要 Docker。
>
> **打包 / 维护：[AsukaIIV](https://github.com/AsukaIIV)** · 上游作者：IceyVanci · 许可：MIT
>
> ### 安装
>
> ```bash
> # 下载 Releases 里的 oneframe-<version>-x86.fpk，然后（端口用向导参数传）：
> printf 'wizard_port=17310\n' > env.txt
> sudo /usr/trim/bin/appcenter-cli install-fpk oneframe-<version>-x86.fpk -e env.txt
> sudo /usr/trim/bin/appcenter-cli start oneframe
> ```
>
> 也可以在飞牛「应用中心 → 手动安装」里直接选 fpk，向导里填端口。
>
> 装好后飞牛桌面会出现 **OneFrame** 图标，点开即用（复用 NAS 登录态）。**第一次打开请点右下角 ⚙ 选一个导出目录**，否则导出的图会落在应用私有目录、文件管理里看不到。
>
> 完整安装 / 升级 / 端口 / 导出目录说明见下方 **安装（飞牛 fnOS 原生应用）** 章节。
>
> ### 相对上游的增补
>
> | 能力 | 说明 |
> |---|---|
> | NAS 相册选图 | 选图时弹出面板，可从飞牛相册挑图；走飞牛开放 API 授权，目录 ACL 自动授予 |
> | 拖拽上传区 | 面板顶部可直接拖入照片，也可点选本机文件 |
> | 目录浏览器 | 面包屑、上级/首页、搜索、6 种排序、网格与列表双视图、分页 |
> | 字体预热 | 修复 Canvas `fillText` 不触发 webfont 加载导致导出字体错误 |
> | opentype 修正 | 上游向 opentype.js 传 `.woff2`（不被支持），这里改写为 `.ttf` |
>
> 以上均为**独立脚本注入**，未修改上游任何源码。打包工程与构建脚本见 [`fnos/`](fnos/)，本地一键构建：
>
> ```bash
> cd fnos && chmod +x build.sh && ./build.sh
> ```
>
> 详细说明（依赖、升级注意、已知限制）见 [fnos/README.md](fnos/README.md)。

---

一款简洁优雅的图片边框添加工具，为您的照片自动添加精美的底部边框，并智能显示相机 EXIF 信息。

本项目基于原始项目 [OneFrame](https://github.com/IceyVanci/OneFrame) 开发，现已作为**正式开发版本**持续演进：采用纯前端 Web 应用形态（零构建），可通过 Docker 容器化部署在 NAS 上，也支持 Cloudflare Pages 等静态托管，局域网内设备可通过浏览器访问。

![Version](https://img.shields.io/badge/version-1.2.6--nas-blue.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Docker](https://img.shields.io/badge/Docker-nginx:alpine-2496ED.svg)

---

## ✨ 功能特性

### 📷 智能 EXIF 读取
- 自动识别相机厂商并显示对应 Logo
- 提取并展示拍摄参数（光圈、快门、ISO、焦距）
- 自动读取拍摄时间和设备型号

### 🎨 边框样式
支持 20 种边框样式：

<details>
<summary>展开查看 Type A–T 样式清单</summary>

- **Type A**：白色下边框 - 可调节边框高度（5%-30%），完整编辑面板
- **Type B**：黑色下边框 - 正方形画布，图片居左，右侧显示参数和 Logo
- **Type C**：横向布局 - Logo 在左侧，参数在右侧，纵向图片自动缩放字体
- **Type D**：横向布局 - Logo 居中，左侧时间+机型，右侧参数+署名
- **Type E**：3:2 纵向 - 顶部 1:1 正方形图片，底部白色区域显示参数，支持拖动裁剪
- **Type F**：画中画 - 上方白色留白 + 中部照片展示区 + 底部文字信息区，字号动态缩放
- **Type G**：画中画 - 白色背景 + 居中 Logo + 日期|参数|机型 + 署名，支持纵向图片自适应
- **Type H**：全画幅叠加 - 照片 100% 填满画布，Logo 和文字叠加在照片底部，支持文字颜色选择
- **Type I**：极简叠加 - 照片 100% 填满画布，Logo 顶部居中，底部仅署名（默认 "OneFrame"），纵向图片字号增大 50%
- **Type J**：署名+三栏参数 - 照片 100% 填满画布，署名+参数行三栏布局（左机型/中参数/右时间），机型含厂商名
- **Type K**：左下角 Logo + 双行文字 - Logo 底部左下角，右侧署名+日期 / 机型+参数，字重区分
- **Type L**：高斯模糊背景 - 照片高斯模糊外框 + 清晰照片居中 + 白色文字
- **Type M**：模糊边框+顶部Logo - 四边模糊背景各5%，清晰照片居中90%，底部署名+参数行
- **Type N**：上下对称边框 - 顶部Logo居中+中部照片+底部参数+署名，混合字重（标签Medium/数值Normal）
- **Type O**：胶片参数+机身大字+底部水印 - 胶片品牌/型号下拉+手输，厂商+机型手动输入，黑色署名水印，纵向白边更窄
- **Type P**：参数布局 - 机型 Semibold + 品牌 Logo + 参数胶囊（快门/ISO/焦距/光圈），照片按原图比例完整显示无裁切
- **Type Q**：简洁布局 - 四边 2.5% 边框自动取图片主色，署名 "Foto by" 叠照片内右下角，署名颜色黑/白/主色可选
- **Type R**：胶片边缘打印 - Pentax 645N 风格黑色胶片底 + 画面窗口 + 右侧竖排橙色参数打印，画布锁定 645 单帧比例
- **Type S**：留白排版 - 白色画布 + 居中正方形照片（82%）+ 左上两行文字 + 右侧竖排日期与倒三角标记 + 右下参数，比例 1:1 / 1:1.35
- **Type T**：满幅无边框 - 照片铺满整张画布 + 左上两行文字 + 右侧竖排日期与倒三角标记 + 右下参数，文字带淡阴影，比例 1:1 / 1:1.35

</details>

### 📝 边框信息编辑
- Logo 显示开关
- 拍摄参数显示开关
- 拍摄时间显示开关
- 支持自定义署名
- 边框颜色和高度自定义
- 文字颜色选择（Type H/I/J）

### 🔒 EXIF 保留
- 导出时自动保留原图 EXIF 信息
- 支持 JPG 高质量输出

### 📁 广泛的相机支持
支持以下相机厂商的 Logo 和信息识别：
Apple、Canon、DJI、Fujifilm、Google、GoPro、Hasselblad、Leica、Lumix、Nikon、Nokia、Olympus、Oneplus、Pentax、Ricoh、Sigma、Sony、Vivo、Xiaomi 等

---

## 🛠 技术架构

| 模块 | 原始方案 | NAS 方案 | 说明 |
|------|----------|----------|------|
| **运行环境** | Electron 28.0 | Nginx + Docker | 纯前端 Web 应用 |
| **前端** | 原生 HTML/CSS/JS | 原生 HTML/CSS/JS | 零构建方案，无需 Node.js |
| **图片预览** | CSS 渲染 | CSS 渲染 | 实时预览边框效果 |
| **EXIF 读取** | exifreader | exifreader | 本地加载，无需 CDN |
| **EXIF 写入** | piexifjs | piexifjs | 保留原图 EXIF 数据 |
| **字体渲染** | opentype.js | opentype.js | 精确字体渲染 |
| **部署** | electron-builder | Docker Compose | 一行命令部署 |
| **文件选择** | Electron 对话框 | `<input type="file">` | 浏览器原生 File API |
| **文件保存** | Electron 对话框 | `<a download>` | 浏览器原生下载 |

### 移植关键改动

1. **移除 Electron 依赖**：删除 `window.electronAPI` 分支，统一使用浏览器原生 API
2. **本地化 CDN 资源**：Font Awesome 和 opentype.js 从 CDN 下载到本地 `assets/` 目录
3. **修复样式类名管理**：统一所有预览模块的 `updateFrameWrapper()` 和 `reset()` 类名清理逻辑
4. **修复 EXIF 时间解析**：匹配已格式化的日期格式
5. **Docker 镜像优化**：排除 exifreader 源码等不必要的文件

---

## 🚀 安装（飞牛 fnOS 原生应用）

> 这是本仓库的主推安装方式：把 OneFrame 作为**飞牛 fnOS 原生应用**装进 NAS，不依赖 Docker，桌面双击即用，照片全程留在本机。

### 环境要求

- 飞牛 fnOS **1.2.1200 及以上**（安装向导里的端口变量需要此版本）
- **x86_64** 机型（当前只出 x86 包）
- 安装包从 [Releases](https://github.com/AsukaIIV/OneFrame-nas/releases) 下载：`oneframe-<version>-x86.fpk`

### 方式一：应用中心手动安装

1. 在 Releases 页面下载最新的 `oneframe-<version>-x86.fpk`
2. 打开飞牛桌面 → **应用中心** → **手动安装**，选择该 `.fpk`
3. 向导里填写**服务端口**（默认 `17310`，被占用就换一个）
4. 安装完成后桌面出现 **OneFrame** 图标，点开即用

### 方式二：命令行安装

```bash
# 向导参数用环境变量文件传（wizard_port 就是安装向导里的「服务端口」）
printf 'wizard_port=17310\n' > env.txt

sudo /usr/trim/bin/appcenter-cli install-fpk oneframe-1.10.0-x86.fpk -e env.txt
sudo /usr/trim/bin/appcenter-cli start oneframe
```

> ⚠️ `install-fpk` **不支持覆盖升级**：同一个 `appname` 已安装时只会回「已安装」，即使先 `stop` 也一样。

### 升级到新版本

```bash
sudo /usr/trim/bin/appcenter-cli stop oneframe
sudo /usr/trim/bin/appcenter-cli uninstall oneframe
sudo /usr/trim/bin/appcenter-cli install-fpk oneframe-<new-version>-x86.fpk -e env.txt
```

本应用没有服务端状态，卸载重装不会丢配置；但**导出目录的「用户自选」设置需要重新选一次**。

### 装完第一件事：指定导出位置

应用右下角有 **⚙ 导出设置**：

- **选择文件夹** —— 弹出飞牛原生目录选择框，选一个 `文件管理` 里能看到的共享文件夹（如 `hdd0`、`ssd0`）；选完飞牛会给本应用写权限，之后导出的图片就存在那里
- 面板里会显示真实路径（`文件管理 → hdd0/xxx`）、来源和是否可写
- **恢复默认** 一键回到默认目录
- 如果一直不选，导出会落到应用私有目录，**文件管理里看不到**——第一次进应用会自动弹面板提醒

### 端口

- 安装向导里填，默认 `17310`
- 装好后可在 **应用中心 → OneFrame → 设置** 里修改，应用会用新端口重启
- 桌面入口端口跟着向导值走，不用手改 `app/ui/config`

### 卸载

应用中心点卸载即可。共享目录 `oneframe` 里的内容与导出目录里的图片不会被删除。

### 已知限制

- 安装包**未签名**（`fnpack build --nosign`），可自行安装，但提交不了飞牛官方应用商店
- 只提供 **x86** 包，ARM 机型装不了
- 应用生命周期脚本以应用用户身份运行（非 root），因此不能自动修改系统目录权限——导出目录的权限靠飞牛在用户选目录时授权

### 打包（自己构建 .fpk）

```bash
cd fnos && chmod +x build.sh && ./build.sh
```

依赖、构建细节与踩坑记录见 [fnos/README.md](fnos/README.md)。

---

### 附：上游的其它部署方式（非 fnOS）

以下为上游项目原有的部署方式，仍可用，适合没有飞牛 NAS 的场景。

#### Cloudflare Pages（免费静态托管）

1. Fork 本仓库到你的 GitHub 账号
2. 登录 [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
3. 选择 Fork 的仓库，配置构建设置：
   - **Build command**：留空
   - **Build output directory**：`src/renderer`
4. 点击 **Save and Deploy**
5. 部署完成后会分配 `*.pages.dev` 域名，可在 **Custom domains** 中修改子域名或绑定自定义域名

#### Docker Compose

```bash
git clone https://github.com/IceyVanci/OneFrame-nas.git
cd OneFrame-nas
docker compose up --build -d
```

#### 预编译镜像（无需构建）

从 [上游 Releases](https://github.com/IceyVanci/OneFrame-nas/releases) 下载镜像文件：

> 注意：Releases 中的 tar 为各版本发布时的构建产物，**可能落后于仓库最新代码**。

```bash
docker load -i oneframe-web-v1.2.6-nas.tar
docker run -d -p 8888:80 --name oneframe-web --restart unless-stopped oneframe-nas-oneframe:latest
```

访问 `http://<NAS的IP地址>:8888`。

```bash
docker compose ps          # 容器状态
docker compose logs -f     # 日志
docker compose down        # 停止
docker compose up --build -d   # 重新构建并启动
```

---

## 📖 使用说明

### 1. 选择边框样式
打开浏览器访问应用后，点击首页的样式卡片。
所有 20 种样式（Type A-T）同时显示在首页图片墙中

### 2. 选择图片
选择样式后，系统会弹出文件选择器，选择要处理的图片。

### 3. 调整设置
在右侧编辑面板中，您可以：
- 调整边框颜色和高度
- 选择是否显示相机 Logo
- 编辑或自动填充拍摄参数
- 添加自定义署名
- 设置拍摄时间
- 选择文字颜色（Type H）

### 4. 导出图片
点击"保存"或"导出"按钮，图片将自动下载到本地。

---

## ⚙️ 配置说明

### 端口配置

**fnOS 原生应用**：端口在安装向导里填（默认 `17310`），装好后可在「应用中心 → OneFrame → 设置」里修改，桌面入口端口会跟着走。

**Docker / 上游方式**：默认 `8888`，改 `docker-compose.yml`：

```yaml
ports:
  - "8888:80"  # 修改左侧数字即可
```

### 边框高度
边框高度默认设置为图片短边的 12%，可在 5%-30% 范围内调整。

### Logo 智能适配
- 浅色边框背景：使用原始 Logo
- 深色边框背景：深色 Logo 自动转换为白色

### 支持的 EXIF 字段
- Make: 相机厂商
- Model: 相机型号
- DateTimeOriginal: 拍摄时间
- FNumber: 光圈值
- ExposureTime: 快门速度
- ISOSpeedRatings: ISO 感光度
- FocalLength/FocalLengthIn35mmFilm: 焦距

---

## 🔧 开发指南

### 本地开发测试
无需 Node.js 或构建工具，直接使用 HTTP 服务器：

```bash
# 使用 npx serve（需要 Node.js）
npx serve src/renderer

# 或使用 Python
python -m http.server 3000 -d src/renderer

# 或使用 Docker
docker compose up --build
```

### 添加新的相机厂商 Logo

1. 准备 Logo 文件（SVG 格式）
2. 将文件放入 `src/renderer/logos/` 目录
3. 文件命名规范：`{厂商名}.svg`（如 `Sony.svg`）
4. 在 `src/renderer/js/logo-utils.js` 的 `logoList` 数组中添加厂商名称

### 添加新的边框样式

1. 在 `src/renderer/index.html` 中添加新的样式卡片
2. 在 `src/renderer/css/` 中添加对应的 CSS 样式文件
3. 在 `src/renderer/js/styles/` 中添加预览和导出模块
4. 在 `src/renderer/js/styles/index.js` 中注册新样式

---

## 📄 许可证

本项目基于 MIT 许可证开源。

---

## 📚 相关文档

- [docs/README.md](./docs/README.md) - **项目完整说明**（架构 / 20 样式 / 统一预览缩放机制 / 开发指南）
- [CHANGELOG.md](./CHANGELOG.md) - 全版本更新日志
- [docs/changelogs/](./docs/changelogs/) - 历史版本记录（v1.00–v1.21：Release 说明 + 详细变更）
- [docs/archive/](./docs/archive/) - 更早归档（迁移指南与历史报告等）
- [docs/release-v1.21-nas.md](./docs/changelogs/release-v1.21-nas.md) - v1.21 Release 说明（预览画布缩放统一）
- [docs/V1.21-NAS_CHANGES.md](./docs/changelogs/V1.21-NAS_CHANGES.md) - v1.21 详细变更（P1–P4 分阶段明细与验证数据）
- [docs/archive/migration-guide.md](./docs/archive/migration-guide.md) - Electron → Docker 移植指南
- [docs/AI_PROJECT_GUIDE.md](./docs/AI_PROJECT_GUIDE.md) - AI 项目认知指南（v1.21 现状）
- [docs/function_analysis.md](./docs/function_analysis.md) - 函数分析文档（v1.21 重构版）

---

## 🙏 致谢

- [OneFrame](https://github.com/IceyVanci/OneFrame) - 原始 Electron 桌面应用
- [exifreader](https://github.com/mattiasw/ExifReader) - EXIF 信息读取
- [piexifjs](https://github.com/hMatoba/piexifjs) - EXIF 信息写入
- [opentype.js](https://github.com/opentypejs/opentype.js) - 字体渲染
- [Copicseal](https://github.com/copicseal) - 可图匠，部分代码逻辑来自 Copicseal
- [Font Awesome](https://fontawesome.com/) - 图标库
- [MiSans](https://hyperos.mi.com/font) - 小米 MiSans 字体
- [Xiaomi MiMo](https://mimo.xiaomi.com/) - Xiaomi MiMo Orbit-百万亿 Token 创造者激励计划