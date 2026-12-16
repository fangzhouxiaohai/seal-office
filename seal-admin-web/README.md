# 海豹办公云端管理（seal-admin-web）

海豹办公云端管理后台前端工程，基于 Vue 3 + Element Plus + ECharts + Vite + TypeScript，对接 Spring Boot 后端 `seal-server`。

## 技术栈

- Vue 3（组合式 API）+ TypeScript
- Element Plus + @element-plus/icons-vue
- Vite 5，构建产物输出 `dist/`
- Pinia 管理会话状态，Vue Router history 模式

## 目录约定

- 部署路径为站点 `/admin/`：`vite base` 与 `createWebHistory('/admin/')` 已固定，静态托管时需把 history 回退到 `/admin/index.html`。
- 所有接口经 `/api` 前缀访问后端 `/api/v1/admin/*`，开发环境由 vite 代理转发。

## 功能页面（12 个菜单键固定）

| 菜单键 | 页面 | 说明 |
| --- | --- | --- |
| overview | 数据概览 | 核心指标、用户与上传趋势折线/柱状图、内容与存储分布饼图、服务运行状态 |
| users | 用户管理 | 用户状态与实际空间占用 |
| template | 演示模板审核 | 公开内容审核（通过 / 拒绝 / 下架 / 下载原件） |
| knowledge | 知识内容审核 | 同上，按知识资料过滤 |
| skin | 皮肤审核 | 同上，按界面皮肤过滤 |
| audit | 操作记录 | 管理员与用户操作混排记录 |
| converter | 文档转换 | 转换配置、访问令牌、真实转换测试、近期任务 |
| sms | 短信服务 | 通道配置（签名、模板）、发送趋势与成功率、失败原因、防刷限制、发送记录、测试发送 |
| releases | 版本管理 | 多平台同版本发布、安装包上传、下载次数、上架下架、整版本删除 |
| admins | 管理员管理 | 管理员账号与角色分配 |
| roles | 角色管理 | 角色与 21 个权限点配置 |
| menus | 菜单管理 | 菜单名称、显示状态与顺序 |

## 权限模型

- 登录后调用 `GET /v1/admin/session` 获取 `user / roles / permissions / menus`。
- 侧边栏与路由按 `session.menus` 动态生成，无权限菜单不渲染、路由不注册。
- 按钮级控制按 `permissions` 判断，例如 `releases:write` 控制版本发布与删除，`template:review` 控制审核操作。
- 后端返回 401 时自动清理会话并跳转登录页；错误提示统一展示后端返回的 `error` 中文文案。

## 2.8.3 管理后台升级

- 概览页隐藏手动刷新，右上角切换深浅色。桌面侧栏可折叠，浏览器记住两项偏好。窄屏保留抽屉导航。
- 账号菜单的个人资料可编辑本人昵称、上传或移除头像。新增管理员和编辑其他受管账号也支持这两项。头像接受 5 兆以内的常用图片，浏览器居中裁剪成 192 像素见方的头像，转换为 JPEG 后提交。昵称上限为 32 个字符。
- 新增本人资料接口 `POST /v1/admin/profile`，仅接受 `nickname` 与 `avatar`。后台启动时自动创建 `admin_profiles` 表。已有内置账号登录凭据继续生效，禁止在线修改内置密码和角色。普通管理员仍能通过账号菜单修改本人密码。
- 在本目录执行 `npm run build` 后运行 `python profile_test.py`。测试依赖本机谷歌浏览器和 Python 的 Playwright 包，所有接口由测试拦截，不会连接线上后台。在服务端目录执行 `mvn package` 可运行完整接口回归和打包。

## 版本管理下载次数

- 服务端在 `releases` 表保存 `download_count`，启动时为存量库自动补充该列，历史值初始化为 0。
- 公开下载完整写出后累计一次；`HEAD`、分段请求、未发布与已下架附件不计数；替换附件后保留该发布记录的累计次数。
- 版本管理桌面表格、移动端记录卡与平台发布管理详情均显示下载次数，桌面列表按版本与通道汇总同组各平台次数。
- 在本目录执行 `npm run build` 后运行 `python releases_downloads_test.py` 进行浏览器验收；接口与迁移回归在 `seal-server` 执行 `mvn package`。

## 开发命令

```bash
npm install
npm run dev      # 开发服务器，/api 代理到 https://seal.xingmasoft.com
npm run build    # 构建到 dist/
npm run preview  # 本地预览构建产物
```
