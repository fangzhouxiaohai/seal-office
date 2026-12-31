# 海豹办公网页版（web-app）

独立的新建 Web 项目，按 `web-ui-redesign/` 设计稿实现网页版原型。**不改动旧 Electron 工程，也不复用 `mobile/` 的 uni-app x 移动 H5 构建。** 完整方案见 [重构计划.md](./重构计划.md)。

## 当前状态：M0 原型

已完成可运行的前端原型（演示数据、无后端）：

- **强制登录**：未登录只能访问 `/login`，访问任何其他路由（含深链接、刷新）都会跳转 `/login?returnTo=...`，登录后回到原目标页；退出登录立即清空会话并回到登录页。
- **首页工作台**：空间导航、搜索、类型筛选、星标切换、新建文档弹窗、导入模拟、移动端侧栏抽屉。
- **模板库 / 海豹 AI / 个人中心**：模板卡片与筛选；模拟 AI 对话与改写对比卡片；外观与界面等设置项（仅保存在当前页面状态）。
- **四类编辑器外壳**：文字（可编辑纸张 + 工具条 + 字数/保存状态/缩放）、表格（可编辑网格 + 公式栏联动 + 统计）、演示（缩略图 + 可编辑画布 + 全屏放映 Esc 退出）、PDF（工具侧栏 + 预览 + 转换设置模拟）。
- **响应式**：1440 / 1280 / 960 断点，已在 390×844 移动视口检查登录页与首页。

## 原型登录方式

登录页只做格式校验，**不会请求后端**：输入任意 **11 位手机号** 与 **4–6 位验证码**（或密码 Tab 下任意非空密码），勾选协议后即可登录。

- 演示会话标记保存在 `localStorage` 的 `seal-web-prototype-session` 键，**不是正式令牌方案**，正式实现必须改为后端会话凭证（见计划第 7.11、10 节）。
- 所有数据来自 `src/data/mock.ts`，刷新页面后编辑内容不保留；“已保存到云端”为界面状态模拟。

## 本地运行

需要 Node.js 20+（当前验证环境 Node 26 / npm 11）。

```bash
cd web-app
npm install
npm run dev        # 开发服务 http://localhost:5180，/api 代理到 http://localhost:3000（可用 VITE_DEV_API_TARGET 覆盖）
npm run typecheck  # TypeScript 类型检查
npm run build      # 类型检查 + 生产构建，产物在 dist/
npm run preview    # 本地预览 dist/
```

## 打包与部署

```bash
npm run package:web
```

会先构建再把 `dist/` 打成 `release/v<版本>/seal-office-<版本>-web.zip`（版本取自仓库根 `package.json`，同时生成 `.sha256`）。Web 构建包**只用于部署网页版**，不进入管理后台版本更新、官网下载入口和仓库发行页，也不涉及 `D:/seal-office-signing/` 签名材料。

生产构建使用 `base: '/'` 与 BrowserRouter History 路由，服务器需要将非静态资源路径回退到 `index.html`（Nginx：`try_files $uri $uri/ /index.html;`），否则在 `/doc/:id` 等深链接刷新会 404。若部署在子路径，需同步调整 `base` 与路由 `basename`。静态资源带内容哈希可长期缓存，`index.html` 不缓存。

## 目录结构

```
web-app/
├── index.html
├── vite.config.ts
├── public/logo.png
├── scripts/package-web.mjs      网页版构建归档脚本
├── 重构计划.md                   独立重构计划（16 节）
└── src/
    ├── main.tsx / App.tsx        入口与路由（全站 RequireAuth 守卫）
    ├── auth/AuthContext.tsx      原型登录态（localStorage 演示标记）
    ├── components/               顶栏、侧栏、AppShell、新建弹窗、RequireAuth、Icon、编辑器外壳
    ├── data/                     演示文档、模板与文档类型元数据
    ├── pages/                    登录、首页、模板库、AI、设置
    ├── pages/editors/            文字 / 表格 / 演示 / PDF 编辑器原型
    └── styles/                   tokens / base / layout / editor / pages
```

## 原型限制（后续阶段实现）

- 无后端：登录、文档读写、AI、PDF 转换、分享均为前端模拟；刷新后丢失编辑内容。
- 文字/表格/演示编辑器仅演示交互与视觉外壳，正式编辑内核按计划在 M0 ADR 选型后接入。
- 正式登录需接入后端会话、401 自动处理与协议/隐私政策正式链接；分享页 `/share/:token` 尚未实现路由（同样要求登录后访问）。
- 主题模式、主题色、字号等设置目前只切换当前界面，未做持久化与深色主题完整适配。
