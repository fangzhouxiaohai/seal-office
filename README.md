<p align="center">
  <img src="mobile/web/public/icons/icon192.png" width="192" height="192" alt="海豹办公程序 Logo" />
</p>

# 海豹办公 Seal Office

海豹办公提供 Windows、macOS、Ubuntu、移动端及网页版，支持文字、表格、演示文稿编辑，以及 PDF 阅读和页面处理。**[直接使用网页版](https://seal.xingmasoft.com/office/)**。首页与打开的文件共用固定在窗口底部的多标签栏。界面采用海豹办公自己的布局与操作语言；Office 文件只支持部分格式和对象往返，基础功能范围见[功能范围与已知限制](docs/v1.6.3-WPS对标与已知限制.md)，新建弹窗、打印和模板内容见[1.8.1 升级说明](docs/v1.8.1-打印与模板升级.md)，DOCX 导入修复见[1.8.2 升级说明](docs/v1.8.2-DOCX导入修复.md)与[1.8.3 升级说明](docs/v1.8.3-DOCX导入修复.md)。

主进程按文件、Office、PDF、系统和模型服务拆分 IPC；渲染层统一通过 `renderer/src/ipc/bridge.ts` 类型安全调用。

当前桌面与移动客户端版本为 **2.8.7**，移动构建号为 **20807**。各端共用编辑器与服务。鸿蒙沿用 UTS 宿主，安卓使用 [Android Studio Java 原生宿主](android-studio/README.md)，原 HBuilderX 工程继续保留。历史移动成品保留在对应发行页，iOS 尚未生成 IPA。Windows 安装程序与商店包使用 `dist:windows:all`，Ubuntu 打包使用 `pack:ubuntu` 或 `dist:ubuntu`。2.8.5 安装包见 [GitHub 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.8.5) 与 [GitCode 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.8.5)，成品校验与限制见[2.8.5 打包与发布验收](docs/verification/v2.8.5/README.md)。参见[移动与网页版项目](mobile/README.md)与[打包规范](docs/打包规范.md)。

见 [2.8.7 更新说明](docs/release-notes/v2.8.7.md)。Windows 右键新建文件时，建议选择桌面或文档目录。系统应用目录可能限制文件读取。

[2.8.6 发布验收与后续兼容性回归](docs/verification/v2.8.6/README.md)记录了各端构建、更新检查和下载校验。主分支在发布后修复了部分 PPTX 母版占位符误报、标题正文重叠、默认文字格式丢失和保存后多出页码的问题。已发布的 2.8.6 安装包不含这些后续修复。

账号、云空间、PPT 市场与知识库的范围及验收门槛见[云端与知识库升级计划](docs/下一版云端与知识库升级计划.md)。

## 2.8.7 文档兼容与自动化

[新版特性](docs/release-notes/v2.8.7.md) · [升级计划](2.8.7升级计划.md)

修复 DOCX 图片缺少外框尺寸时丢失、XLSX 单锚点图片偏移丢失、PPTX 空段落解析错误和 PDF 新页方向不一致。桌面接口新增图片、图表、排版、分组汇总、幻灯片对象和 PDF 页面操作，共 115 项。技能在独立进程内调用编辑器并回读保存结果。文字和表格图表为图片，PPT 图表为原生对象。分组汇总输出静态工作表，尚不能刷新 Excel 原生透视缓存。

## 海豹办公本机技能

[seal-office-skill 开源项目](https://github.com/fangzhouxiaohai/seal-office-skill)提供独立的 Codex 技能和命令行。可以让助手根据资料生成 Word 周报、整理 Excel 预算表、制作 PPT、合并或重排 PDF，再调用海豹办公打开文件，检查实际显示效果。

在 Windows 上，技能可以按窗口和文档标签定位控件，读取状态、切换功能区、输入、点击、拖动和截图。重复任务可保存为 [JSON 文件批处理](https://github.com/fangzhouxiaohai/seal-office-skill/blob/main/examples/batch.json)或[界面操作流程](https://github.com/fangzhouxiaohai/seal-office-skill/blob/main/examples/view.json)。

按[安装说明](https://github.com/fangzhouxiaohai/seal-office-skill#快速开始)注册后，可以在新会话中试试下面这条指令。

> $seal-office 根据这份费用明细生成一张带合计公式的预算表和两页汇报，保留原件，用海豹办公打开并核对。

### Windows、macOS 与 Linux 本机编辑接口 v1

技能的 `native` 命令可直接调用海豹办公内置编辑器。Word 可排版和替换文字，表格可批量读写、计算和排序，演示可调整文本框、备注和切换效果，PDF 可合并、重排和添加文字。完整参数以 `native --list` 为准。[使用说明和示例](https://github.com/fangzhouxiaohai/seal-office-skill#直接调用内置编辑器)。

在本仓库安装依赖并运行 `npm run build` 后，在 PowerShell 里执行下列命令。请把第二行换成独立技能仓库的实际路径。已发布的旧安装包不会随主分支更新自动获得接口。

```powershell
$env:SEAL_OFFICE_SOURCE = (Get-Location).Path
Set-Location ..\seal-office-skill
.\seal.ps1 native --list
.\seal.ps1 native --spec examples/native-budget.json --output 预算.xlsx
.\seal.ps1 native --spec examples/native-inspect.json --source 预算.xlsx
```

每次任务使用独立的临时配置，Windows 使用随机命名管道，macOS 和 Linux 使用私有目录内的 Unix 域套接字。普通窗口不监听命令。任务只接收文件字节和白名单步骤，无权操作当前窗口、运行脚本或指定保存路径。技能负责在本机另存副本。输入合计与输出各限 8 MiB，最多 200 步。Office 导入或回读产生兼容性警告时停止写入，请保留原件并在桌面端核对。详见[协议和安全边界](main/automation/README.md)。

技能采用独立的 MIT 许可，海豹办公本体仍适用下方许可。

## 使用许可

- 个人和企业均可免费下载、安装并使用官方发布的海豹办公成品，包括企业日常办公。
- 源码仅供学习和研究。保留原有作者署名、版权和许可声明，引用代码时注明「海豹办公（Seal Office）」「饮风一笑」和源码来源。
- 二次开发、对外分发和销售须事先取得书面授权。商业授权请联系 [24519660@qq.com](mailto:24519660@qq.com)。

完整条款见 [海豹办公软件与源码使用许可](LICENSE)。

## 云端服务端

云端服务端已整体重构为 Spring Boot 3 + Vue3 + MySQL：`seal-server/`（Java 17，客户端接口与历史 Node 版一比一兼容）、`seal-admin-web/`（Element Plus 管理后台）。接口契约见[后端重构接口契约](docs/后端重构-接口契约.md)，迁移与切换流程见[后端重构迁移与切换方案](docs/后端重构-迁移与切换方案.md)及[升级计划](升级计划-服务器迁移与后端重构.md)。旧版 Node + PHP 服务端（`server/`）已彻底删除；文档转换网关独立为 `converter/`（与客户端共用的内置纯 JavaScript 转换引擎，经 8298 控制通道由 Java 后端调用）。后端与管理后台部署使用 `npm run deploy:server`（`scripts/deploy-backend.cjs`，重启宝塔 Java 项目托管的 `spring_seal-cloud` 单元，支持 `--check` 只读体检、`--dry-run` 预演、失败自动回滚），管理后台的数据概览图表与短信服务模块说明见[功能修改说明](功能修改说明-数据概览与短信模块.md)，版本管理下载次数说明见[功能修改说明](功能修改说明-版本管理下载次数.md)。线上旧 Node/PHP 服务、旧发布目录与旧后台构建已于 2026-11-25 停用并清理，验收见[旧后端下线验收](docs/verification/v2.7.10/legacy-retirement.json)。

后端部署已包含内置文档转换服务。执行 `npm run deploy:server:check` 核对运行引擎、版本及后台配置。部署、真实转换自检和回滚步骤见[后台文档转换部署与验收](docs/后台文档转换部署与验收.md)。

## 2.8.6 护眼模式

在文字、表格和演示的底部状态栏，或 PDF 阅读工具栏点击眼睛图标，将白色工作区调成浅绿色。再次点击还原。本机记住选择，文档原色、打印与导出保持不变。

## 2.8.5 云端文档转换队列

管理后台的文档转换页支持设置总容量、排队时限、智能调节阈值和取消任务。默认同时接收 20 个任务，最多运行 2 个，资源紧张时减少或暂缓启动。隔离压测使用 `npm run test:converter:stress`，结果见[转换队列上线验收](docs/verification/v2.8.5/转换队列上线.md)。

## 海豹办公官网

官网已部署在 [seal.xingmasoft.com](https://seal.xingmasoft.com/)，后台入口为 `/admin/`，在线办公入口仍为 `/office/`。官网源码位于 `website/`，采用独立构建；运行与发布验证见 [官网修改说明](功能修改说明-官网.md)。

官网提供 2.8.4 版 Windows、macOS 两种芯片、Linux、安卓、鸿蒙安装包，下载地址全部来自服务器后台发布附件，不再跳转 GitHub。首屏的光晕、网格和渐变动效可以暂停，并遵循系统的减少动态效果设置。参见[官网下载更新说明](功能修改说明-官网下载2.8.1.md)。

管理后台版本更新、官网下载入口和 GitHub/GitCode 发行页只发布 Windows 安装版、Ubuntu、macOS arm64、macOS Intel、Android、HarmonyOS 六个端。微软商店 MSIX 与 HarmonyOS App Pack 仍构建并交付对应商店，但不进入这三个渠道；Web 构建包只用于部署网页版。完整规则见 [AGENTS.md](AGENTS.md) 与[打包规范](docs/打包规范.md)。

官网已做整体视觉美化：首屏与页脚增加星空动效（闪烁星点与偶发流星，离开视口自动暂停），按钮统一为胶囊样式并带光泽动效，各区块滚动显现，卡片增加悬浮光晕。改动与验证见[官网星空美化说明](功能修改说明-官网星空美化.md)。

手机扫描、快速创建和办公工具的本轮更新列在 [2.7.8-2 升级计划](2.7.8-2升级计划.md)。批次沿用客户端版本 2.7.8，目前处于开发和测试阶段。

2.8.1 第一轮改造已完成并发布：云空间拖动、图标按钮、手机弹窗安全区、表格功能区单行与部分界面双语；全界面语言覆盖与外部办公程序依赖移除仍未完成，详见 [2.8.1 升级计划](2.8.1升级计划.md)与[功能修改说明](功能修改说明-v2.8.1.md)。

2.8.0 的原定目标与实施结果分别见 [2.8.0 升级计划](2.8.0升级计划.md) 和 [2.8.0 功能修改说明](功能修改说明-v2.8.0.md)。

云空间文件预览与版本下载的 500 故障已于 2026-11-25 完成纯后端热修复（MySQL 保留字 `blob` 未转义），客户端无需更新，详见[修复说明](功能修改说明-云空间预览与版本下载修复.md)与[验收记录](docs/verification/v2.7.10/preview-download-fix.json)。

云空间版本保留策略已于 2026-11-29 完成纯服务端调整：每个个人云文件和团队文件只保留当前版本，保存新版本时立即删除旧版本，客户端无需更新；存量旧版本已清理，详见[功能修改说明](功能修改说明-云空间只保留当前版本.md)。2.8.2 将彻底去掉云文件的“版本”功能和数据概念，删除版本表并改为节点当前内容，详见 [2.8.2 升级计划](2.8.2升级计划.md)。

## 2.8.4 助手底部对齐、浮窗展开与自主格式转换

- 智能助手输入框在任何窗口尺寸下始终停靠面板底部并保留底部间距，多行输入与产生消息后保持同一间距；移动端助手弹窗宽度保持稳定。
- 修复文字选区浮窗被压缩成单行并出现纵向滚动条的问题，常规窗口下完整展开全部分组与操作按钮，仅视口真实不足时内部滚动。
- 移除外部办公程序依赖与自动安装流程：删除外部运行时下载解包、系统包依赖与调用代码。文字、表格、演示兼容格式改由程序内置纯 JavaScript 转换引擎读写，转换服务与移动端共用同一实现。
- 文字文档导出 PDF 与打印预览统一走内置排版与打印通道，不再切换到外部转换引擎。
- 管理后台版本管理新增下载次数显示，按版本与通道汇总各平台安装包完整下载次数，桌面表格、移动卡片与平台详情同步展示。

见[2.8.4 升级计划](2.8.4升级计划.md)、[2.8.4 更新说明](docs/release-notes/v2.8.4.md)、[2.8.4 功能修改说明](功能修改说明-v2.8.4.md)、[版本管理下载次数说明](功能修改说明-版本管理下载次数.md)与[2.8.4 打包与发布验收](docs/verification/v2.8.4/README.md)。

## 2.8.3 编辑与打印升级

[2.8.3 新功能演示与验收](docs/verification/v2.8.3-tutorials/README.md)包含 PC 横版和 Android 竖版的操作说明。

文字工具栏修复字体回显，助手输入框调整间距。编辑器增加默认快捷键，表格新增日期、时间和序列填充。打印预览增加字号、深度和缩放。PDF 支持点击定位、框选视觉覆盖、取样与追加文档，覆盖不适用于安全脱敏。后台新增主题、菜单折叠和管理员资料管理，移除各页右上角统一刷新入口，管理员可自行修改密码。

见[升级计划](docs/2.8.3升级计划.md)、[功能修改说明](docs/release-notes/v2.8.3.md)及[编辑器交互验收](docs/verification/v2.8.3/编辑器交互验收.md)。

## 2.8.2 云文件只保留当前内容与 macOS 按芯片更新

- 云空间去掉“历史版本”：文件菜单入口、列表“版本”列、版本弹窗与按版本下载全部移除，每个云文件只保留当前内容。
- 服务端为个人与团队文件增加当前内容字段并迁移存量最新内容，历史版本列表接口固定返回空；旧版本行与对象继续按“只保留当前内容”策略清理。
- macOS 客户端按芯片查询更新：Apple 芯片查询 `macos-arm64`、Intel 查询 `macos-intel` 并分别下载对应 DMG；服务端对旧 `macos` 查询返回 410 与官网引导，后台、官网与发行页同步提供两个平台。
- 云空间配额、注销与清空停用说明改为“文件、旧内容、回收站和公开副本计入用量”，英文界面同步修正。
- 各端安装包见 [GitHub 2.8.2 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.8.2) 与 [GitCode 2.8.2 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.8.2)；macOS 为临时签名、未公证，首次打开可能需要在系统设置中允许。详见[2.8.2 打包与发布验收](docs/verification/v2.8.2/README.md)与[2.8.2 更新说明](docs/release-notes/v2.8.2.md)。

## 2.8.1 云空间拖动与手机弹窗安全区

- 云空间拖动卡片改用窗口级浮层，起拖不再撑出横向和纵向滚动条；长目录靠近文件区上下沿自动滚动并按最终位置投放，空文件夹可直接接收，多选整组一次提交，Esc、失焦与触摸中断均取消。
- 脑图、流程图项目卡与多维表格记录行、字段条、页脚改用图标按钮，补齐重命名、云端上传、恢复、永久删除矢量图标与读屏名称。
- 安卓宿主把状态栏、导航栏与软键盘区域让出 WebView，账号与云空间等弹窗统一按可用高度计算，安卓 15 边到边模式下标题、关闭与底部操作完整可见。
- 表格编辑器“开始”标签的字号与字体颜色改为单行，窗口变窄时由功能区横向滚动承载；脑图与流程图项目库、演讲者窗口和安卓故障页接入中英文。
- 各端安装包见 [GitHub 2.8.1 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.8.1) 与 [GitCode 2.8.1 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.8.1)；macOS 为临时签名、未公证，首次打开可能需要在系统设置中允许。详见[2.8.1 打包与发布验收](docs/verification/v2.8.1/README.md)与[2.8.1 功能特性介绍](docs/release-notes/v2.8.1-功能特性介绍.md)。

## 2.7.8 桌面更新修复

如果 2.7.7 点击“更新”弹出 `path is not defined`，或已装首发的 2.7.8 桌面包，请先保存文档、退出程序，从官网下载对应平台的 2.7.8 修订包并覆盖安装一次。Windows 选择普通安装版，Ubuntu 选择 DEB，macOS 按芯片选择 DMG。完成后，后续版本可继续在程序内更新。[官网下载](https://seal.xingmasoft.com/#downloads) · [2.7.8 更新说明](docs/release-notes/v2.7.8.md)

## 2.7.7 PDF 工作台与导入兼容

- PDF 工作台新增拖拽查看、编辑、只读可复制三种模式，切换保留页码、缩放和阅读位置；新增转换为 Word、Excel、文本和图片，支持全部页、当前页与指定页范围。
- 带图表的第三方 XLSX 不再整份打不开，图表未导入时保留表格数据、公式与列宽并给出警告；演示文稿支持基础形状导入，警告定位到页与对象。
- 打开失败弹窗显示文件名、格式、失败阶段和可读原因，并提供技术详情、复制详情与“打开所在文件夹”。
- 补齐 Access 数据库入口，可新建 ACCDB、打开现有 MDB/ACCDB，维护表结构与记录。
- 各端安装包已更新到 2.7.7：Windows 安装程序与微软商店 MSIX、Ubuntu DEB、Web ZIP、Android 正式签名 APK、HarmonyOS 已签名 HAP；macOS 已在此前发布。详见[2.7.7 更新说明](docs/release-notes/v2.7.7.md)与[发行验收](docs/verification/v2.7.7-release.md)。

## 2.7.6 超大扫描页 PDF 清晰度修复

- 2.7.5 解决了这类 PDF 打开空白，但把整页位图缩到最长边 8192 像素，只剩原分辨率五分之一，放大后文字无法辨认。
- 现在位图最长边上限提高到 30000（Safari 16000），该类文件只缩小 2 倍；示例文件由 3117×38572 变为 1558×19286。
- 超大页面的渲染画布上限由 1600 万像素提高到 3200 万（移动端 2400 万），175% 缩放时可按 1:1 渲染，不再被压缩后拉伸；优化结果按文件指纹缓存。
- 详见[2.7.6 功能修改说明](功能修改说明-v2.7.6.md)与[2.7.6 更新说明](docs/release-notes/v2.7.6.md)。

## 2.7.5 更新入口样式与更新检查修复

- 首页右下角的“更新”按钮收进底部状态栏内，按钮高度 22px、圆角胶囊形，与版本号并排，不再突出状态栏、盖住版本文字；移动端入口不变。
- 更新检查改用 Electron 的 `net.fetch`，沿用 Windows 系统代理与系统证书库，解决开启系统代理或企业根证书时“无法连接更新服务”的问题；首次失败后会重试一次。
- 安卓端不再显示浮动“更新”按钮：发现新版本先弹说明弹窗（稍后/更新），点更新后关闭并打开下载进度弹窗；下载完成由原生宿主直接拉起系统安装器，不再有应用内二次确认。
- 已经安装旧版且在线更新失败的电脑，需要手动安装本次安装包一次，之后可正常收到后续更新提示。详见[2.7.5 功能修改说明](功能修改说明-v2.7.5.md)与[2.7.5 更新说明](docs/release-notes/v2.7.5.md)。

## 2.7.4 超大扫描页 PDF 修复与云端状态徽标

- 修复把整页做成一张超高位图的 PDF 打开后空白的问题：这类文件的单页图片常达 3000×38000 像素，超过 Chromium 的位图单边上限，pdf.js 解码失败只剩白底。现在仅在页面超大时先把位图按整数因子等比缩小（最长边 8192）再写回 PDF，页面尺寸与内容位置不变；常规 PDF 不受影响，缺少压缩流接口时按原文件显示。
- 文字、表格、演示编辑器顶部不再有整行云同步提示，改为功能区标签行右侧的圆角长方形徽标，显示“云端已保存”“正在同步”“待同步”“同步失败”；开启云端保存后本来就是自动同步，因此去掉了“立即同步”按钮，失败时点击徽标重试。
- 打开 PDF 的界面保持原来的整行提示与“立即同步”按钮；移动端同样保留整行提示。
- 本次修复位于共享渲染层，桌面端、网页版与移动端一并更新。GitCode 2.7.4 发行页的 8 个附件已逐个匿名下载核对字节，报告见[GitCode 发行校验](docs/verification/v2.7.4/gitcode-release.json)。详见[2.7.4 功能修改说明](功能修改说明-v2.7.4.md)、[2.7.4 更新说明](docs/release-notes/v2.7.4.md)与[本版发行验收](docs/verification/v2.7.4-release.md)。

## 2.7.3 编辑区空间优化、简洁模式修正与 PDF 清晰度

- 简洁模式改为默认关闭；旧版本的显示记录在升级后一次性迁移为关闭，保留“默认放大至 150%”的原选择。设置中心与帮助手册说明同步更新。
- 简洁模式原先独占顶部一行的“返回首页 / 设置中心”导航行删除，两个按钮并入功能区标签行右侧，与“开始 / 插入 / 页面布局 / 引用 / 审阅 / 视图”同一行；打开 PDF 时无论是否简洁模式都不显示这些按钮。
- 功能区底部分组名称行在文字、表格、演示三端及桌面 / 移动端全部删除；桌面端编辑器品牌顶栏整行删除，五个操作图标迁入功能区标签行右侧，首页、设置中心与帮助手册顶栏不变。
- 云文档自动保存改为先生成文件字节并写回本机原文件，再加密上传云端；写回失败或文件已被其他程序修改时停止上传并显示中文原因，成功后更新文档指纹并清除未保存标记。云端文件已被删除时自动清除失效映射并按新文件重新上传，不再卡在“上传失败”。
- Word 转 PDF 补齐与编辑区一致的正文样式（字体、14px 字号、1.75 行距、段距、A4 版心与页边距），打印前等待字体与图片就绪，`scale` 固定为 1 并按 CSS 纸张排版；系统打印栅格化分辨率提升到 300 DPI。实测导出为矢量文字并内嵌字体，页面无整图。
- 新增 macOS arm64 DMG（`seal-office-2.7.3-macos.dmg`）：Windows 本机交叉构建，ad-hoc 临时签名、未公证，首次打开需在“系统设置 → 隐私与安全性”里选择“仍要打开”；未做真机 Gatekeeper 与安装验收，详见[本版发行验收记录](docs/verification/v2.7.3-release.md)。
- 各端安装包见 [GitHub 2.7.3 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.7.3) 与 [GitCode 2.7.3 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.7.3)，文件校验以 `release/v2.7.3/SHA256SUMS.txt` 为准；两个发行页的 8 个附件均已核对大小与 SHA-256：GitCode 逐个匿名下载比对字节，GitHub 以登记摘要与公开下载响应核对，报告见[GitCode 发行校验](docs/verification/v2.7.3/gitcode-release.json)与[GitHub 发行校验](docs/verification/v2.7.3/github-release.json)。
- 详见[2.7.3 功能修改说明](功能修改说明-v2.7.3.md)、[2.7.3 更新说明](docs/release-notes/v2.7.3.md)、[2.7.3 功能特性介绍](docs/release-notes/v2.7.3-功能特性介绍.md)与[本版发行验收记录](docs/verification/v2.7.3-release.md)。

## 2.7.2 简洁模式、默认缩放与后台分平台更新

- 文件工作区默认启用简洁模式，收起顶部标题和常驻同步提示、功能区按钮文字及分组名；保留图标、中文提示和全部操作，云保存继续运行，失败状态仍会提示。
- 新打开的文件默认 100% 查看；设置可开启“默认放大至 150%”。当前文件的手动缩放会保留，比例不改变正文、打印和导出尺寸。
- 后台版本管理默认显示发布列表，点击“发布版本”打开大弹窗填写说明、分别上传附件；管理后台已基于用户提供的 TLAdmin 项目重做，使用 Vue 3、TDesign、绿色主题、多标签及框架式仪表盘。
- 后台支持 Windows 安装版、商店版、Ubuntu、macOS、Android、HarmonyOS 和 Web 分别上传，同版本可只发布部分平台；上传计算 SHA-256，发布前校验平台及文件格式，未发布和已下架附件不可公开下载。macOS 使用 DMG，客户端按独立平台检查更新；没有真实包的平台不生成发布记录。
- 修复后台旧部署、部署清单遗漏及检查更新的错误提示；本版起，安装包验收后直接上传后台发布，并验证旧版检查更新和新版已最新状态。
- 安卓默认打包入口切换到 Java 工程，鸿蒙重打包同步原生版本。详见[2.7.2 功能修改说明](docs/release-notes/v2.7.2.md)与[本版发行验收记录](docs/verification/v2.7.2-release.md)。

后台通过独立 PHP 适配层保留现有云服务的认证和业务接口；该适配层复用所提供框架的路由、请求和响应组件，现有业务服务与业务数据保持原有来源。更新说明修复和新增下载流程的开发、验证及同版本限制见[更新说明修复记录](docs/verification/v2.7.2更新说明修复.md)；此前发行包不包含正在开发的下载流程。

同版本更新流程支持下载进度、后台下载和待安装恢复；本轮新安装包仍在最终验收中。已经安装 2.7.2 的旧客户端按版本号检查更新，不会自动发现同版本修复包；新包完成发布后需要手动重新安装。鸿蒙通过华为应用市场提供的更新界面处理商店更新。

更新交互的本轮源码调整、安卓系统后台限制、鸿蒙市场能力及当前验收状态见[更新交互调整记录](docs/verification/v2.7.2更新交互调整.md)；正式安装包以完成对应成品验证后的发行记录为准。

macOS 本机交叉打包与 iOS 云打包的调查、实际限制及测试状态见 [macOS 测试包说明](docs/macOS测试包说明.md)；当前尚无经过实机验收的 macOS 安装包或 iOS IPA。

本机已启用 Windows 开发者模式并验证符号链接。Apple Silicon 和 Intel 的本机交叉构建候选已分别通过云端 macOS 运行验收；双架构通用包的验证范围、进度与限制见 [macOS 2.7.2 构建与验收记录](docs/verification/macOS-2.7.2构建与验收.md)。安装包未经苹果公证，首次打开可能需要在系统设置中确认。

本机交叉构建的隔离测试入口、输入要求与校验边界见 [macOS 交叉构建工具说明](scripts/macos_cross_build.md)。该入口生成的是按架构区分的测试候选，尚不能直接用于自动更新发布。

新后台增加用户管理、管理员管理、角色管理和菜单管理，并适配浅色与暗色主题。新增管理员的权限由服务端逐请求校验，角色变更和停用会限制实际接口；菜单仅允许管理已注册的业务页面。原环境超管和既有业务数据继续保留。上述后台改动以实际部署与验收状态为准。

本版 Windows 解包成品运行 64 项、Android 原生宿主 9 项、Android / HarmonyOS / Web 各 45 项浏览器检查通过；Ubuntu 22.04 与 24.04 各 77 项实际安装运行检查通过，正式 DEB 取自该次验证产物。详细结果与环境边界见[本版验收](docs/verification/v2.7.2-release.md)和[Ubuntu 自动验收](docs/verification/v2.7.2/ubuntu-ci.md)。

安卓正式签名候选包已在隔离模拟器覆盖旧版，测试文档、深色设置及最近记录保留，文档可修改保存并在重启后重开。验证中发现旧有的最近文档大小显示为 0 B、按大小排序不准确，尚未修复；上述验证不代表真机和其他格式均已完成验收。

各端安装包见 [GitHub 2.7.2 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.7.2) 或 [GitCode 2.7.2 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.7.2)；文件校验以 `release/v2.7.2/SHA256SUMS.txt` 为准。微软商店 MSIX 用于商店上传；鸿蒙 HAP 使用 Release Profile，需经 AppGallery 正式或测试渠道安装，App Pack 不在仓库发行页分发。

## 2.7.1 文件兼容、Access 改造、版本更新与拍照扫描

- 表格补齐索引色、主题色明暗变体、透明色，以及多列、多值、自定义条件筛选；Excel 内部保留名不再误报“命名区域未导入”。普通黑色边框表格不再被锁成只读。桌面端保存 `.xlsx` 后从磁盘回读核对，发现差异会列出具体单元格。
- 带自动目录的 Word 文档可直接编辑并覆盖保存，目录、页码引用和跳转书签原样保留。导入警告分为“保真风险”（允许覆盖保存）与“内容风险”（阻止覆盖）；确有内容缺失时，打开前询问“仅查看”或“另存副本并编辑”。
- Access 修复新建后打不开的问题（连接串转义、默认保存路径、错误分类）；建表改为逐行选字段、选类型，提供模板、常用字段、常用查询和结构修改。
- 新增版本更新检查：设置页“关于与更新”提供自动检查开关与手动检查，服务端与管理后台新增版本发布。
- 新增拍照扫描与单据转表格：手机以拍照为主入口，电脑只做导入与截图粘贴，网页只做上传处理下载；识别前需授权确认，结果附异常清单供核对。
- 已知边界：用户原始样本未在本机验收；透视表、宏、外部连接、SmartArt 等仍不能完整读写，打开时会列出缺失项。详见[2.7.1 功能修改说明](docs/release-notes/v2.7.1.md)。

各端安装包见 [GitHub 2.7.1 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.7.1) 或 [GitCode 2.7.1 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.7.1)；文件哈希以 `release/v2.7.1/SHA256SUMS.txt` 为准。

## 2.7.0 文件兼容、分享管理与界面升级

- 网页型 `.xls` 报表按真实内容导入表格文本，传统二进制 `.xls` 继续走原有转换路径；有损导入可受保护查看，另存副本后编辑，来源文件不被直接覆盖。
- “我的云空间”新增“我的分享”记录页，可管理本人发起的分享链接和指定账号共享，分页筛选并批量取消、删除记录或清理已失效记录；修复新生成的分享链接显示为空的问题。
- PDF 单页画布失败可只重试该页；智能助手修复修改已应用却误报当前文件已关闭的问题，输出区与输入框更清晰地跟随皮肤色调，文字功能区图标和选中态也同步调整。
- 移动端返回键以底部主导航是否处于可视区为准：弹窗先关闭；能看见主导航时首次返回直接回系统桌面，包含“我的”等五个主页面以及仍显示主导航的编辑器；主导航隐藏时才逐级返回。原生层只接受本次按键对应的网页确认。
- 正式安卓版由仓库根目录 `android-studio/` 的 Java 工程本机打包，完整编辑器、功能依赖和字库随 APK 提供，不受 HBuilderX 云打包 60 MB 源码上限影响。原 HBuilderX 安卓工程只保留作旧路径追溯，不再用于当前正式安卓版的构建或发布。

同版修订补全了帮助、知识库、移动主界面和设置页等固定界面的英文文案，保留用户文档、文件名和历史助手内容的原文；模型设置按钮重新排版。分享下载页在访问码错误后保留输入框和焦点，可直接更正重试；新分享链接的入口版本参数和服务器禁止缓存设置用于避免旧后台页面缓存。旧浏览器若仍显示缓存页面，需要刷新或清除该站点缓存。详见[分享页修复说明](docs/release-notes/v2.7.0-分享链接缓存与访问码修复.md)。

Windows 用户反馈的语言切换闪退已在转储中定位到浏览器内核的无障碍超链接查询，但现有复现尚未覆盖该查询路径，仍不能确认彻底修复。详细变更见[界面与稳定性修订](docs/release-notes/v2.7.0-界面与稳定性修订.md)，排查过程与验证边界见[Windows 闪退排查记录](docs/verification/Windows语言切换闪退排查-20261106.md)。

各端最新补发成品见 [GitHub 2.7.0 补发发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.7.0-hotfix-20261106)或 [GitCode 2.7.0 补发发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.7.0-hotfix-20261106)；原 `v2.7.0` 标签保留历史首发记录。文件哈希以 `release/v2.7.0/SHA256SUMS.txt` 为准。实施范围、数据保护与未完成的真实文件验收见[2.7.0 功能修改说明](docs/release-notes/v2.7.0.md)、[发行验收记录](docs/verification/v2.7.0-release.md)及[文档格式支持](docs/文档格式支持.md)。

同版移动端补充修复把启动页统一为系统单页，使用留白圆形海豹标识与“海豹办公”名称，工作台绘制完成后直接进入，避免再显示网页启动标识。Zotero 百科“引用并提问”可进入提问区；各输入框聚焦改为皮肤色细边框，助手输入框聚焦与悬停一致。原始 2.7.0 安装包的返回行为与本段不同；补发成品及验收范围见[移动端返回键与启动页修订说明](docs/release-notes/v2.7.0-mobile-backfix.md)。

本机移动工作源码使用 [`mobile/`](mobile/)，安卓 Java 原生工程使用 [`android-studio/`](android-studio/)，旧安卓 HBuilderX 项目与鸿蒙项目分别保留在 `android-mobile/` 和 `harmony-mobile/`；不创建重复的源码入口。发行目录保存对应 ZIP 和安装包，不再把历史解包目录当作“最新源码”。

安卓本机原生方案已完成 Java 工程、完整资源打包与模拟器测试。独立测试包应用身份为 `com.sealoffice.mobile.nativeqa`，与旧版并存；五个底部主导航页单次返回系统桌面、原生握手、剪贴板、联网、文件导入字节核对及本地存储读写均已实测。已取得并核对旧版签名证书，本机可生成相同应用身份的正式签名包；工作台沿用旧版完整 `file:///android_asset/apps/__UNI__B52B65B/www/static/office/index.html` 路径，避免切换存储来源。在隔离克隆设备上用旧版签名包覆盖安装后，原有文档正文仍可打开、保存并在重启后重开。安卓启动改为系统启动画面一直保持到工作台就绪，移除原生容器的第二个标识画面。独立测试包不替代正式升级包。详见[安卓本机原生方案与验收](docs/release-notes/v2.7.0-AndroidStudio本机打包方案.md)。

## 2.5.0 分享链接、Zotero 百科与移动端修复

- **云空间分享链接**：新增独立于「文档共享」的免登录下载通道。有效期可选 1、3、7、30 天或永久，访问码 4 至 8 位可选。文件本身仍是本机加密后上传，因此链接把文件密钥、文件名与节点标识放在 URL 片段（浏览器不会把片段发给服务器），落地页用 WebCrypto 在本地解密；访问码只用于包裹文件密钥，服务端仅存校验摘要、无法还原明文。
- **Zotero 百科接入**：将 Zotero 中文社区的开源中文文档并入知识库作为第二个资料源，不新建模块。主进程代理只放行该站点的 `llms.txt` 与 Markdown 原文，目录、检索、阅读与引用提问复用知识库现有链路。
- **移动端「接口不存在」修复**：根因不在服务端缺接口。`@ohos.net.http` 与 `uni.request` 均无 PATCH 常量，请求被降级为 GET 后匹配不到路由。受影响的包括重命名、移动、标签改名、团队改名、成员改角色与设备改名。现改为 `POST` 加 `X-Seal-Method-Override: PATCH`，服务端只接受 PATCH 这一个覆盖值，并解除歧义后重测通过。
- **移动端图标与排版**：修正图标库中 89 个移动端图标把品牌色硬编码在描边上、放到实心主按钮上不可见的问题，统一改为 `currentColor`；发送按钮改为单路径实心图标，标题栏长文字按钮改为带可访问名称的纯图标按钮。

详情见[2.5.0 分享链接与 Zotero 百科](docs/v2.5.0-分享链接与Zotero百科.md)与[2.5.0 移动成品验收](docs/v2.5.0-移动成品验收.md)。

## 2.4.0 皮肤市场、云空间全格式预览与截图粘贴（历史记录）

云服务新增皮肤市场，内置 10 套皮肤（海豹紫、深海蓝、森林绿、樱花粉、琥珀橙、石墨灰、薄荷青、勃艮第红、星空靖、暖沙米），每套包含浅色与深色两组颜色并做过对比度校验；`.sealskin` 皮肤文件只包含颜色、圆角与可选背景图，不接受脚本、样式代码或外部链接，导入后仅在本机生效，登录后可上传申请公开。云空间文件菜单新增“预览”，图片、音视频、文本与代码、PDF、Word / Excel / PowerPoint、OFD、EPUB、压缩包与邮件等格式在本机解密后直接预览，不发送给第三方服务。文字、表格、演示中按 Ctrl+V 可直接插入系统与聊天工具截图。

详情见[2.4.0 发行说明](docs/release-notes/v2.4.0.md)；皮肤开发规则见[皮肤开发规范](docs/皮肤开发规范.md)。

## 2.3.0 界面焕新、打印修复与 Office 兼容

- **打印空白修复**：PDF 预览不再直接交给隐藏窗口里的内置查看器打印（Electron 只会打印外层空页面），改为用 pdf.js 逐页渲染成图片 HTML 后交给系统打印，纵横混排页保持原始纸张尺寸。
- **Office / WPS 兼容**：新建 DOCX 写入 Word 2013+ 兼容模式（compatibilityMode=15）与中文主题语言，Word 不再以“兼容模式”打开；PPTX、XLSX、DOCX 的文件属性不再出现 “PptxGenJS”“Un-named” 等占位值，PPTX 文本标记为简体中文。
- **Vivid 界面**：紫罗兰主色与渐变主按钮，侧栏、图标栏、应用中心按入口分色，卡片、Ribbon、弹窗和菜单统一圆润造型，深色模式同步更新。

详情与验收结果见[2.3.0 界面焕新与打印修复](docs/v2.3.0-界面焕新与打印修复.md)；Windows、Ubuntu、Android、HarmonyOS 安装包见 [GitHub](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.3.0) / [GitCode](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.3.0) 发行页。

## 2.2.2 表格兼容、性能与助手界面（历史记录）

本次针对标准工作簿直接打开和已有海豹表格的交互卡顿，处理整列默认格式被误作数据边界、全表遍历和合并区域逐格展开的问题，并还原来源 70% 缩放与缩小字体设置。数据范围与整列布局分开保存，保留真实远端内容；旧专属格式通过可见区域渲染改善交互，不靠裁剪数据缩小工作表。保存时只为实际单元格创建记录，旧版大范围模型的空白占位不再写成百万级空值。

真实浏览器验收中，本机只读来源可直接打开，编辑模型为 44 行、21 列，保留来源 70% 缩放；标准格式与海豹格式各连续保存重开 3 轮，范围不再增长，保存副本为 15,140 字节、622 个实际单元格。合成旧版 16384 列模型支持最远列导航，初始仅挂载 875 个单元格，只导出真实单元格时约 6 KB。智能助手对话面板同步整理为品牌标题栏、直接排版的正文和单一圆角输入卡片，助手操作按钮只保留图标并保留中文可访问名称；设置新增“自动确认修改”（默认开启）和“回车键发送消息”两个开关。1280 与 390 像素视口的主面板设计审计均为零违规，设置页仅剩 Ant Design 内部固定间距一项，浅色、深色、空状态和移动布局见[助手界面验收](docs/verification/v2.2.2/助手界面验收.md)。字体快捷键现在能打开真实的字体选择菜单，字体目录未加载或不可用时显示常用字体候选，不再出现空下拉。两份含目录、超链接和页码引用域的 DOCX 使用手册现在可直接打开，不再先弹转换确认；保存时的保真风险仍会提示，原文件不会被静默覆盖，见[DOCX 域代码直开验收](docs/verification/v2.2.2/DOCX域代码直开验收.md)。验收证据与各平台发行状态见[2.2.2 修复说明](docs/v2.2.2-表格兼容与性能修复.md)。用户原始业务文件不进入仓库、外部服务或宣传素材。

## 2.2.1 DOCX 与 WPS 版式兼容（历史记录）

平台导出的自评估报告 DOCX 带有固定的 6 列表格、竖排表头和多节页面设置。原解析器把 `w:line="185" w:lineRule="auto"` 写成 0.77 倍行距，又忽略 `tblGrid` 与 `textDirection`，导致正文重叠、列宽错乱；同时无效外部超链接使文件被判定为“需要转换后打开”。

本版按 WPS 12.1.0.26895 导出的参考 PDF 做版式对照，修复：

- 自动行距下限为 1 倍，避免中文表格正文重叠。
- 固定表格列宽、`colgroup`、`colspan/rowspan` 和 `vertical-rl` 竖排单元格。
- 忽略无效外部超链接；仅页边距有微小差异的多节文档不再被拦截，原 DOCX 可直接打开。
- 新增 DOCX 版式回归测试；完整说明见 [WPS 版式对照](docs/verification/v2.2.0/docx-wps-layout-compat.md)。
- 移动端全屏阅读改为双行顶部栏：第一行仅文件名，第二行图标工具；底部翻页工具同步改为图标，释放正文高度。
- Android SAF 保存的 Kotlin 编译错误改为 `ByteArray` 复制缓冲区，云打包通过。

2.2.1 的本机发行目录随新版归档清理，不再作为首页下载入口。历史成品请查阅 [GitHub 发行列表](https://github.com/fangzhouxiaohai/seal-office/releases)或 [GitCode 发行列表](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases)，以对应版本实际附件为准。

WPS 为闭源商业软件，本次没有复制其代码；上述是本样本所需的 DOCX 行为兼容。XLSX、PPTX、PDF 的完整 WPS 兼容仍需按失败样本逐项对照，不能宣称已经一比一复刻全部文件引擎。

## 2.2.0 字体适配与自定义字体（历史记录）

本版处理“系统已安装字体读不到、公文字体包装不进海豹办公、换设备字体丢失”的问题：

- **系统字体**：桌面主进程直接解析 Windows/macOS/Linux 字体目录中的 TTF、OTF、TTC，支持中文字体名、字重、斜体、中文/拉丁字形检测与 TTC 字面拆分；不再只显示固定的几种字体。
- **自定义字体**：设置中心新增“字体”区，可导入 TTF/OTF/TTC 公文字体包中的字体文件，只复制到海豹办公自己的字体目录，不安装、不修改系统字体。字体下拉框支持搜索、分组和真实字形预览。
- **专属格式嵌入**：保存 `.sldoc`、`.slxls`、`.slppt` 时，把文档实际使用的、授权允许嵌入的完整字体字节写入文档；换设备打开时先注册文档内字体再渲染。文件大小上限与字体授权限制会如实记录，不静默截断。
- **DOCX/WPS 兼容**：保留来源字体名，追加思源/系统通用字体回退链，覆盖仿宋_GB2312、楷体_GB2312、方正小标宋、华文中宋等常见公文字体；表格、演示同样使用回退链，普通文档不会因缺少通用字体反复中断打开。
- **移动端**：Android / HarmonyOS / Web 共用导入与字体嵌入通道；HarmonyOS 原生层读取系统字体名称，Android/Web 提供系统通用字体组和内置思源字体。HarmonyOS/Android 真机字体导入与渲染仍须单独验收。

协议与平台限制见[字体读取、自定义导入与专属格式嵌入](docs/字体与跨平台兼容.md)。第三方 Office 文件不携带字体字节，因此只能尽量兼容；专属格式在字体可读取且允许嵌入时才承担跨设备一致的保证。

| 2.2.0 桌面成品 | 文件 |
| --- | --- |
| Windows x64 安装版 | `seal-office-setup-2.2.0.exe` |
| Windows x64 便携版 | `seal-office-2.2.0-portable.exe` |
| Microsoft Store 上传包 | `seal-office-2.2.0-microsoft-store-x64.msix` |
| Ubuntu amd64 | `seal-office-2.2.0-amd64.deb` |
| Android 云打包源码 | `seal-office-2.2.0-android-cloud-source.zip` |
| HarmonyOS 云打包源码 | `seal-office-2.2.0-harmony-cloud-source.zip` |

2.2.0 当时的 HarmonyOS 签名成品与移动修复范围保留在历史验收记录中，不代表 2.2.2 的成品或设备验收状态。鸿蒙原生请求改走 `@ohos.net.http` 的说明见 [鸿蒙登录网络错误修复](docs/verification/v2.2.0/harmony-network-fix.md)；Android 保存改用系统 SAF、HarmonyOS 编辑区连续点击的 React #185 修复见 [移动端保存与渲染修复](docs/verification/v2.2.0/mobile-save-and-render-fixes.md)。

Android / HarmonyOS 历史云源码请从对应远端发行获取；本机交付只保留当前验收通过的版本。源码不是 APK/HAP，仍需 HBuilderX 使用原应用身份和签名提交云打包并单独验签、真机验收。HarmonyOS 新主体证书/Profile 的配置与核对见 [签名配置切换](docs/verification/v2.2.0/harmony-signing-config.md)。

### AppGallery 审核素材（2.2.0）

- 新介绍文字：[简体中文商店资料](build/store-assets/mobile-v2.2.0/listing-zh-CN.md)（含 17 字以内简介、完整描述、AI 标识与审核说明）。
- 新截图：[10 张 1080×1920 竖屏截图](build/store-assets/mobile-v2.2.0/)，无手机外框/状态栏，07 图带“AI 生成内容”标识。
- 修复记录：[视频故障、HTTP 状态 0 修复、截图与 AGC 操作清单](docs/verification/v2.2.0/appgallery-review-fix.md)。
- 随附 14 秒录屏是登录故障复现，不是介绍视频；修复后需重新录制真实操作视频，不能上传该文件。

## 2.1.2 移动端与网页版同步修复

历史云源码：[GitCode 移动/Web 发行](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.1.2-mobile-web) · [GitHub 移动/Web 发行](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.1.2-mobile-web)。该次历史修订版本为 **2.1.2 / 20102**。

Android、HarmonyOS 和 Web 已同步富文本、字体字符集、自定义页边距、自适应列宽及文字图片粘贴/拖入修复。旧 XLS 在有可用云空间或自建转换服务时，经确认使用完整转换引擎；取消/失败直接停止，无服务的离线兼容路径继续明确提示格式限制。移动悬浮助手、文件选择和对话/工作模式保留。

两份独立云源码和 Web ZIP 归档在 `release/v2.1.2/mobile-web/`，Android ZIP **38,531,176 字节**、解压总量 **59,799,985 字节**，均小于 60,000,000 字节。各平台分别构建、编译检查、生产交互验收、冻结并核对 ZIP 内全部文件。云源码不是 APK/HAP，用户可直接打开对应解包项目提交云打包。步骤见 [云打包说明](mobile/releases/2.1.2-mobile-web.md)，结果见 [同步验收记录](docs/verification/v2.1.2-mobile-web/README.md)。首次移动快照与下方桌面发行保留原校验值，原 `v2.1.2` 标签不移动。

## 2.1.2 桌面编辑与格式修复

下载：[GitHub 2.1.2](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.1.2) · [GitCode 2.1.2](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.1.2)。

| 桌面成品 | 文件 |
| --- | --- |
| Windows x64 安装版 | `seal-office-setup-2.1.2.exe` |
| Windows x64 便携版 | `seal-office-2.1.2-portable.exe` |
| Microsoft Store 上传包 | `seal-office-2.1.2-microsoft-store-x64.msix` |
| Ubuntu amd64 | `seal-office-2.1.2-amd64.deb` |

- 表格「开始 → 编辑」新增自适应列宽，按当前工作表内容与字体测量；支持撤销、重做，保存后保留。
- 文字正文支持直接粘贴、拖入多张本机图片，验证图片实际内容并限制尺寸；支持撤销、重做和专属格式保存重开。
- 桌面助手使用可拖动的圆形海豹悬浮球，记住位置并保持在窗口内，方向键也可调整。
- XLS/XLSX 保留富文本分段、字体字符集和自定义页边距，正确识别默认对齐属性。用户提供的 BIFF 报名表经过真实导入、编辑、XLS 保存及重开回归，不再产生原来的五条提示。未知、不支持的其他对象仍会如实提示。

本次发布桌面安装包；Android/Harmony 2.1.2 云打包源码的独立冻结记录保留在 [移动源码验收](docs/verification/v2.1.2/verification.json)，不把源码 ZIP 当作新的 APK/HAP。桌面测试、成品和视频范围见 [2.1.2 桌面验收](docs/verification/v2.1.2-desktop/README.md)。

## 2.1.1 修复版

下载：[GitHub 2.1.1](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.1.1) · [GitCode 2.1.1](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.1.1) · [在线使用](https://seal.xingmasoft.com/office/)。

| 平台 | 2.1.1 文件 |
| --- | --- |
| Windows x64 安装版 | `seal-office-setup-2.1.1.exe` |
| Windows x64 便携版 | `seal-office-2.1.1-portable.exe` |
| Microsoft Store 上传包 | `seal-office-2.1.1-microsoft-store-x64.msix`，商店身份不变、版本 `2.1.1.0` |
| Ubuntu amd64 | `seal-office-2.1.1-amd64.deb` |
| Web 静态包 | `seal-office-2.1.1-web.zip` |
| Android 发布 APK | [seal-office-2.1.1-android.apk](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.1/seal-office-2.1.1-android.apk) |
| Harmony 已签名 App Pack | [seal-office-2.1.1-harmony.app.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.1/seal-office-2.1.1-harmony.app.zip)，解压得到 `.app` 供 AppGallery 上架；内层 HAP 未独立签名 |
| Android 云打包源码 | `seal-office-2.1.1-android-cloud-source.zip`，尚不是 APK |
| Harmony 云打包源码 | `seal-office-2.1.1-harmony-cloud-source.zip`，尚不是签名 App/HAP |

- 四种短后缀 `.sldoc/.slxls/.slppt/.spdf` 统一用于 Windows、Linux、Web、Android 和 HarmonyOS，旧三种后缀继续兼容。原生文字、表格、演示直接保存当前编辑模型及资源，SPDF 包含完整 PDF 字节；见[格式说明](docs/SEAL_FORMAT.md)。
- 修复原生文字保存后仍显示未保存、实际图表 SVG 被富文本净化删除、表格空工作表导出丢失，以及合法打印方向 `default` 被误报不兼容。无法完整导入时，先选择转换副本或取消打开，原文件保持。
- 手机全屏阅读默认隐藏顶部和底部操作栏，双击页面唤出，三秒无操作后收起；原有翻页、双指缩放及键盘入口保留。
- 修复未失焦表格/PPT 草稿在云快照、备份、退出保存及导航时遗漏；保存期间继续输入会阻止直接退出。
- 修复 PDF 新增中文的字体子集漏画，实际光栅与完整字体对照；无法可靠绘制的新增文字明确拒绝，保留原字节，见[PDF 边界](docs/PDF文字兼容边界.md)。
- 修复 Harmony 普通 JSON 消息与 UTSJSONObject 不一致造成的公共桥接无响应，增加启动往返核验、失败反馈和 HTTP 超时。原生 SDK 契约及编译检查不代替真实设备和短信投递验收，见[鸿蒙修复说明](docs/HARMONY_BRIDGE_FIX_2.1.1.md)。
- 各端生成式 AI 功能要求先登录经过手机号验证的账号。界面与实际调用层都核验有效会话，不依赖本机缓存标记；已验证账号可用密码登录，无需为使用 AI 开通云空间，不向第三方模型传送手机号。依据与测试边界见[AI 身份核验说明](docs/AI身份核验.md)。

本版测试及成品范围见[2.1.1 验收记录](docs/verification/v2.1.1/README.md)。Windows 安装包未做发行证书签名，MSIX 用于 Partner Center 上传。移动成品的应用身份、版本、签名和编辑器资源已核验；Android 的 `build-info.json` 平台标签及时间来自鸿蒙快照，其余 27 个运行资源与 Android 快照完全一致，严格标签检查未报告为通过。移动新增附件使用 `seal-office-2.1.1-mobile-SHA256SUMS.txt`，原 17 个发行附件及校验文件保持原字节。系统选择器、保存后冷启动和短信真实送达仍需在目标设备复验后再提交商店。

## 2.1.0 历史升级

下载：[GitHub 2.1.0](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.1.0) · [GitCode 2.1.0](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.1.0) · [在线使用](https://seal.xingmasoft.com/office/)。

| 平台 | 2.1.0 文件 |
| --- | --- |
| Windows x64 安装版 | [seal-office-setup-2.1.0.exe](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-setup-2.1.0.exe) |
| Windows x64 便携版 | [seal-office-2.1.0-portable.exe](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-portable.exe) |
| Microsoft Store 上传包 | [seal-office-2.1.0-microsoft-store-x64.msix](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-microsoft-store-x64.msix)，商店身份不变、版本 2.1.0.0 |
| Ubuntu amd64 | [seal-office-2.1.0-amd64.deb](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-amd64.deb) |
| Web 静态包 | [seal-office-2.1.0-web.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-web.zip) |
| Android 发布 APK | [seal-office-2.1.0-android.apk](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-android.apk) |
| Harmony 已签名 App Pack | [seal-office-2.1.0-harmony.app.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-harmony.app.zip)，供 AppGallery 上架，内层 HAP 未独立签名 |
| Android 云打包源码 | [seal-office-2.1.0-android-cloud-source.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-android-cloud-source.zip) |
| Harmony 云打包源码 | [seal-office-2.1.0-harmony-cloud-source.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.1.0/seal-office-2.1.0-harmony-cloud-source.zip) |

- 新增海豹专属文字 `.sealdoc`、表格 `.sealsheet` 和演示 `.sealshow`，保存完整的当前编辑模型、资源和导入警告；使用版本化清单与内容校验。仍可导出常用 Office 格式，复杂来源内容的既有保真限制不隐瞒，见[格式说明](docs/SEAL_FORMAT.md)。
- 支持设置、修改登录密码与密码登录，短信登录保留；登录密码与云空间恢复密钥独立，改密撤销其他会话。新增永久注销，专用验证码与明确确认后删除账号及对应活动云数据，备份清理成功后才报告完成；本机文件保留。
- 移动底部改为首页、云盘、服务、模板、我的五个完整页面；导入是页面内动作，服务页可搜索工具并导出海豹格式。原阅读翻页、双指缩放、图形多项目及协作能力保留。
- Word 常驻的“查看修订历史”按钮已移除，历史入口保留在审阅功能区。
- 本机 `release/` 只保留 `promo/` 和当前版本目录，英文安装包集中放入版本目录；介绍视频仅在用户明确要求制作时重制，常规发版不生成。

WPS Android 参考分析使用用户提供的 26.10.0 APK，包含实际安装界面、JADX 类与方法，以及 ARM64 文件识别库分析；未复制专有代码或素材，也不宣称拥有 WPS 全量排版引擎。证据范围见[Android 参考分析](docs/WPS_ANDROID_REFERENCE_2.1.0.md)。本版验收见[2.1.0 记录](docs/verification/v2.1.0/README.md)。Windows 安装包未做发行证书签名，MSIX 用于 Partner Center 上传；Linux GUI、Android/Harmony 新原生包和商店审核另行验收。

## 2.0.0 历史升级

正式下载：[GitHub 2.0.0](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.0.0) · [GitCode 2.0.0](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.0.0) · [在线使用](https://seal.xingmasoft.com/office/)。发行文件统一英文命名，界面名称仍为“海豹办公”。

| 平台 | 2.0.0 下载与用途 |
| --- | --- |
| Windows x64 安装版 | [seal-office-setup-2.0.0.exe](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-setup-2.0.0.exe) |
| Windows x64 便携版 | [seal-office-2.0.0-portable.exe](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-portable.exe) |
| Microsoft Store x64 上传包 | [seal-office-2.0.0-microsoft-store-x64.msix](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-microsoft-store-x64.msix)，版本 `2.0.0.0` |
| Ubuntu amd64 | [seal-office-2.0.0-amd64.deb](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-amd64.deb) |
| Android 9+ ARM 32/64 位 | [seal-office-2.0.0-android.apk](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-android.apk) |
| HarmonyOS AppGallery 发行包 | [seal-office-2.0.0-harmony.app.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-harmony.app.zip)，解压为原始签名 APP；不是直接安装 HAP |
| Web 静态资源 | [seal-office-2.0.0-web.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-web.zip) |
| 完整源码与移动资源快照 | [seal-office-2.0.0-source.zip](https://github.com/fangzhouxiaohai/seal-office/releases/download/v2.0.0/seal-office-2.0.0-source.zip) |

各附件 SHA-256 见发行页的 `SHA256SUMS.txt`；完整回归与原生验包分别见下方第五轮记录及 [移动成品验包报告](docs/verification/v2.0.0-publication/native-packages.json)。MSIX 保留微软商店已注册身份和 `seal-office` 显示名，版本为 `2.0.0.0`，用于 Partner Center 上传；商店签名和审核另行完成。

- 脑图和流程图新增个人云同步与实时共同编辑，接入共享、团队空间与标签入口；支持加密离线恢复、角色实时提升/降权、撤销授权和手机双指缩放，原本机多项目列表保留。使用方法见 [脑图云协作](docs/脑图云协作.md)，最终验收见 [第五轮记录](docs/verification/v2.0.0-fifth-pass/README.md)。
- 公开 Web 入口部署在现有后台域名的 `/office/`，与原管理后台及 API 共存；本轮功能与完整回归见 [第三轮记录](docs/v2.0.0-三轮功能与回归.md)，此前生产资源与部署历史见 [二轮记录](docs/v2.0.0-二轮升级与Web发布.md)。
- 共享、我的设备、标签和团队空间接入真实加密云端协议，提供权限、期限、设备撤销、成员角色与版本冲突保护；文字、表格和演示加入加密实时共同编辑、断线队列及局部撤销。普通登录账号可在每次确认上传后使用隔离的旧格式转换和 Office 转 PDF 服务。
- 六套内置演示模板均补齐九页内容与原创配图，封面、预览和创建文稿保持一致，图表、流程和行动表格可编辑。
- 本地公式支持明确登记的标量及二维数组函数、1900/1904 日期系统、原始数字格式、行列结构调整、未来函数存储名和 XLDAPR 元数据。加入动态溢出、跨表 `A1#`、占用冲突保护与 WPS/Excel 兼容模式。函数与参数边界见 [公式支持说明](renderer/src/sheet/formulaSupport.md)。
- 表格导入保留公式原文和类型化来源缓存，补充绝对引用、混合引用、跨表引用、共享公式和 Strict OOXML 兼容；本地支持的公式重新计算，未支持的公式保留来源缓存并提示。真实本机 WPS 往返样本另外验证动态数组标记保留和范围扩张。
- 设置中心为当前已实现的文字、表格、演示通用命令，以及 PDF 工具和独立放映控制提供可搜索快捷键，支持录制、冲突检测、禁用和恢复默认；输入法、文本控件、弹窗及对象选择状态按上下文处理。
- 文字加入原生修订历史与审阅、作者时间、新输入修订和来源包保护；复杂分节、脚注和绘图对象保留来源结构，不能编辑的复杂块明确保护。复杂来源文档的 PDF 预览与导出共用当前模型的原生排版结果。
- 修复演示文本框仍在编辑时直接保存或另存为写出旧文字的问题；当前文字草稿、字符片段和文件保存基线保持一致。
- 移动端增加文字阅读模式：导入默认只读浏览，可调整阅读字号、查看目录和查找；阅读显示不写入正文格式，切回编辑后保持原文档内容。
- DOCX / PPTX 按标准命名空间识别不同 XML 前缀，兼容受覆盖的 Strict OOXML 部件。沿用原界面与文档安全保存流程。
- 本机 WPS 五个原生部件的 REA/Ghidra 只读分析、改动范围、测试与未覆盖事项见 [二轮升级记录](docs/v2.0.0-二轮升级与Web发布.md)，首轮历史记录见 [兼容增强与验证](docs/v2.0.0-兼容增强与验证.md)；移动云打包步骤见 [2.0.0 移动发行准备](mobile/releases/2.0.0.md)。本次未实现 WPS 全量功能或完全相同的文档排版引擎。

## 1.9.15 历史升级

- 2026-10-15 鸿蒙审核整改（源码与内置编辑器资源，需重新打包移动安装包）：返回手势按“弹窗 / 功能面板 → 当前模块内部层级 → 上一个页面 → 首页返回桌面”处理，返回桌面前确认工作区备份；本地工作台的子资源错误先探测页面存活，不再误替换整个页面。鸿蒙另存为使用系统文件位置选择器并在写入后确认，打印调起系统打印界面。修复 PDF 导入扩展名、PDF 导出后缀与字体嵌入异常导致的预览等待；修复触摸选区与复制粘贴位置，新增移动端可实际加载的开源黑体 / 宋体、中文编号样式往返、基础连续行号及真实 DOCX 脚注 / 尾注。表格可按两列数据插入图表图片并随 XLSX 保存，当前不是原生可编辑 Excel 图表。移动与网页端不再展示依赖 Windows 数据库引擎的 Access 入口。验证范围、17 项整改对照及真机复测步骤见[鸿蒙审核整改记录](docs/v1.9.15-鸿蒙审核整改.md)。
- 2026-10-15 20:36 单独更新 MSIX：本地 `release/v1.9.15-cloud-fix-20261015/SealOffice1.9.15.msix` 已替换为当时最新源码生成的 1.9.15.0 商店上传包，两个商店显示名仍为 `seal-office`；旧包已备份。此包早于上述后续鸿蒙整改，不混称为包含后续所有源码改动，也未自动上传商店或仓库。
- 2026-10-15 移动端追加修复（已重新打包）：修正演示服务参数位置，恢复模板预览、图片读取与编辑副本的实际资源通路；修正本地脚本二次合并后登录 Logo 的资源目录解析。Android 启动页改用三种密度的专用留白图，Logo 约 96dp，仍只显示一个标识。新增直接运行生产 IIFE / file:// 页面、真实 IPC 资源操作和模板点击流程的回归检查；本轮 APK 与 HarmonyOS App Pack 已核对内置编辑器和发布签名，APK 三种密度的原生启动图已进入最终包。
- 2026-10-15 修订：云空间改为网盘式文件浏览器，提供简洁工具栏、文件夹面包屑、网格 / 列表切换、排序、勾选批量操作和文件更多菜单，并适配手机宽度与中英文界面。历史版本、待同步副本、移动 / 重命名和回收站功能保留。
- Android 修复原生联网回调在后台线程调用 WebView 导致的闪退，统一在 UI 线程执行脚本与分享操作；网页子资源加载失败不再替换整个本地工作台。模板市场列表只构建封面，手机每页 8 套，内置模板入口不再主动请求在线市场。
- Android 启动时仅显示一次居中的海豹标识。系统返回键先关闭弹窗、全屏阅读或放映等当前层；底部五个主标签实际可见时，备份工作区并直接回到系统桌面；标签被遮挡或隐藏时，按当前界面的层级返回。

- 顶栏右上角新增全局中英文切换，支持“简体中文 / English”即时切换并在重启后保留；首页、新建弹窗、设置、编辑器菜单、公共提示和 Ant Design 组件随语言变化，文字文档的“开始、插入、页面布局、引用、审阅、视图”六个功能区也已完整覆盖。切换不会翻译用户文档正文、表格内容、幻灯片内容或自定义文件名。
- 首页“新建文档”弹窗新增“PDF”和“Access 数据库”；Access 默认新建 Access 2007 引入的 `.accdb` 文件，并在创建完成后直接进入数据库工作区。
- Windows 桌面版新增 Access 数据库工作区，范围为 Access 2003 MDB 与 Access 2007 至当前版本的 ACCDB；支持结构、表、字段、索引、关系和保存查询查看，表数据增删改查、SQL、CSV 导入导出及新建 ACCDB。修复 Access 工作脚本超过 Windows 命令行长度上限，以及标准 `Data Source` 连接键被错误序列化导致运行环境已安装仍无法创建或重开的问题。Access 专属窗体、报表、VBA、宏、ActiveX 和 OLE 不在当前范围内。
- 修复 F5 全屏放映启用画笔后其它工具无法点击的问题；单击形成的笔迹会规范为可保存笔画，不再触发“笔画点数须为 2 到 2000”。右上工具栏和右下放映按钮在 2 秒无操作后贴边隐藏，鼠标移到相应屏幕边缘、键盘聚焦或悬停时恢复显示。
- 智能助手移除顶部关闭按钮，在输入区左下角改为“收起智能助手”图标，行为仍是收起当前助手窗口。
- 扩充 DOCX、XLSX、PPTX 对 Unicode、XML 数字实体、特殊符号和安全超链接的读写处理；遇到确实无法可靠往返的对象仍提示保真风险，不覆盖来源文件。
- 桌面端与移动项目版本统一为 1.9.15；Windows 安装版、Windows 便携版和 Ubuntu DEB 使用中文名“海豹办公”，MSIX 仍保留商店名称 `seal-office`。

2026-10-15 修订的 Windows / Ubuntu / MSIX、Android APK 和 HarmonyOS 正式签名 App Pack 统一整理于 `release/v1.9.15-cloud-fix-20261015/`，两个仓库的 1.9.15 正式版附件同步更新。新 Android / HarmonyOS 包已核对版本、发布签名和包内编辑器与本次修复的一致性；此前下载的旧包需重新下载安装，目标设备真机验收仍需单独完成。鸿蒙发布签名配置只保存在本机，不提交私钥、密码或证书路径。

本轮模板与 Logo 追加修复后的移动成品另存于 `release/v1.9.15-mobile-fix-20261015/`，仓库正式版中的 Android APK、HarmonyOS ZIP 和校验文件随之更新；Windows、Ubuntu 与 MSIX 附件保持上一轮成品不变。APP 备案文档中的安装包摘要已同步，签名证书不变。

Access 的依赖、边界和移动平台上架资料见 [1.9.15 发布与移动平台上架说明](docs/v1.9.15-发布与移动平台上架说明.md)。

## 下载与平台交付

当前源码为 **2.7.6 / 20706**。本次各平台产物、签名及交互验收状态见[2.7.6 发行验收](docs/verification/v2.7.6-release.md)，功能与升级说明见[2.7.6 更新说明](docs/release-notes/v2.7.6.md)与[2.7.6 功能修改说明](功能修改说明-v2.7.6.md)。正式下载以 [GitHub 2.7.6 发行页](https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.7.6)和 [GitCode 2.7.6 发行页](https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.7.6)中的实际文件和校验清单为准。

新发行统一使用 `seal-office` 文件名前缀，正式文件集中放入 `release/v2.7.6/`，校验值见同目录 `SHA256SUMS.txt`。Windows 只交付 NSIS 安装程序和微软商店 MSIX，不再生成便携版；本轮另有 Ubuntu DEB、Web ZIP、Android 正式签名 APK、HarmonyOS 已签名 HAP 和 macOS arm64 DMG。Android 正式包由根目录 Java 工程本机构建并核对旧证书，鸿蒙由本机工具链打包验签；移动源码 ZIP 只是归档，不能当作安装包。鸿蒙 App Pack 仅保留本机供 AppGallery 使用。macOS DMG 由 Windows 本机交叉构建，只提供 Apple Silicon 架构，使用临时签名且未经苹果公证，首次打开需要在“系统设置 → 隐私与安全性”里允许运行；本轮未做实体 Mac 安装与更新验收，后台暂未登记 macOS 更新记录。安装运行、浏览器模拟和静态验包的范围分别记录在验收报告中。

GitCode 2.7.3 发行页的 8 个附件已逐个匿名下载核对字节，报告见[GitCode 发行校验](docs/verification/v2.7.3/gitcode-release.json)。同版本重装不会触发客户端自动更新，已安装旧版 2.7.3 的用户需要手动安装本次安装包；如需让客户端自动发现后续修复，请使用更高版本号发布。

历史下载与设备核验保留在对应发行及报告中：[1.9.15 发布说明](docs/v1.9.15-发布与移动平台上架说明.md)、[Android 备案包信息](docs/v1.9.15-APP备案包信息.md)、[Ubuntu 版说明](docs/Ubuntu版安装与发布.md)、[Packages 说明](docs/GitHub-Packages发布.md)。历史成品的签名和平台状态不代表当前版本。

### 最新版介绍视频

2.7.3 本轮未重制介绍视频，`release/promo/` 仍为上一版 2.7.2 素材：电脑横版 `seal-office-2.7.2-pc-intro-1080p.mp4` 为 1920×1080，安卓竖版 `seal-office-2.7.2-android-intro-1080p.mp4` 为 1080×1920。分镜见[当前版本分镜](docs/promo/current-storyboard.json)，来源、SHA-256 和完整验收见[本版视频记录](docs/verification/v2.7.2-tutorials/README.md)，制作入口为 `npm run promo:build`。两条均按最终 Web ZIP 和 APK 内资源重新录制，展示实际输入、编辑保存、简洁模式、默认缩放和更新检查；分别通过 20 项和 15 项功能断言，完整解码、字幕、音轨与代表画面检查通过。配音沿用晓晓、语速 +5%、音调 +4Hz。画面来自隔离浏览器宿主中的真实操作，未使用用户文档，不作为手机真机验收证明。

### 右键新建与默认程序

安装版在 Windows 资源管理器的“新建”菜单提供 DOC、DOCX、PPT、PPTX、PDF、XLS、XLSX 七种真实空白模板；升级保留原菜单备份，卸载恢复仍属于本软件的菜单，保留其他程序后来修改的设置。模板随安装包提供，普通安装及构建不依赖 Microsoft Office。

1.7.3 修复了与已有办公软件新建注册冲突时产生零字节 DOCX、零页 PPTX 或不同表格模板的问题，覆盖扩展名与子类型，并处理当前用户菜单覆盖机器安装配置的情况。普通空白表格视图不再误报导入风险；合法零页演示可以按零页打开、新增幻灯片和保存，不会自动填入默认内容。详细证据与范围见[1.7.3 修复说明](docs/v1.7.3-右键新建与空白文件修复.md)。

Windows 资源管理器可能缓存旧的新建方式；安装或升级后若仍生成旧式空文件，请先结束正在进行的文件操作，再重启资源管理器或注销 Windows。已经生成的零字节办公文件不含文档结构，需在菜单更新后重新新建；程序明确说明原因，不用空白正文掩盖损坏。

1.7.3 通过 1,577 项自动化测试、77 项原生注册检查，并对解包版、便携版和本机安装目录分别执行三次启动验收。七类文件均由资源管理器实际新建；DOCX、XLSX、PPTX 验证实际编辑、保存与重开，安装目录额外验证带文件冷启动及向已有窗口打开文件。详见[1.7.3 验收记录](docs/v1.7.3-验收记录.json)。

安装后第一次启动及设置中心启用的默认程序检查覆盖全部 50 种受支持格式（包含 CSV、DOC/XLS/PPT、模板和开放文档）。尚未全部关联时显示统一确认弹窗；确认进入海豹办公的系统默认程序页面，取消直接继续使用。两种选择之后均不再主动询问，升级不重复提示，卸载后重新安装可重新检查一次。

设置中心“组件管理”的按钮为“设为默认程序”，可随时自行设置。本版使用异步关联通知修复系统响应超时，并为默认应用页面提供备用入口。Windows 10／11 的默认关联由系统确认；Windows 11 支持海豹办公专属页面，Windows 10 的页面表现取决于系统版本。便携版不自动注册新建菜单或显示安装提醒，手动点击该按钮时注册可用的默认程序能力。

DOC、XLS、PPT 模板是真实旧式二进制格式，新版通过内置离线引擎导入和保存。海豹办公登记全部 50 种办公扩展名，保留来源保护及外部修改校验。具体格式与移动端差异见[文档格式支持](docs/文档格式支持.md)。

### 专属文件图标

关联海豹办公后，资源管理器按类别显示独立图标：文字蓝色、表格绿色、演示橙色、PDF 红色。图标采用折角白色纸张、彩色字母块及淡色内容纹理，PC 首页、最近文档及底部标签沿用同一套图形；移动端使用对应颜色的分层方块图标。每类包含 9 个尺寸，覆盖小图列表与高分辨率显示；同类旧式与现代格式共用图标。

![文字、表格、演示与 PDF 文件图标设计预览，包含浅深背景与常用尺寸](docs/screenshots/v1.9.10/file-type-icons.png)

上图是实际图标资源的设计预览。安装和升级会注册各类图标并通知系统刷新；便携版手动设置默认程序时先持久保存图标，退出后仍可读取。Windows 文件图标由实际默认应用决定，尚未关联的文件继续显示当前默认应用图标；已关联的旧版用户安装更新后即可使用，系统缓存刷新时间由资源管理器决定。详见[1.7.2 升级说明](docs/v1.7.2-专属文件类型图标.md)。

## 隐私

海豹办公的基础编辑在本机完成，无需云端账号。可选手机号登录、云空间、知识库和云文档自动保存由用户主动启用；云空间与自动保存默认关闭。程序内没有使用统计、遥测上报、崩溃转储上传、广告组件或自动更新检查。

- 常用文件在本机读写；Windows、手机与网页端的旧版文字、表格、演示和开放格式均由内置转换引擎完成，不安装或调用外部办公程序。浏览器无法读取内置字体生成 PDF 时，经用户确认可使用已配置的自建转换服务或云空间，上传前显示服务地址，转换后删除服务端临时文件。密钥、对话与记忆使用 Windows 系统数据保护能力加密保存在本机用户数据目录，未保存的工作区自动备份为明文 JSON。
- 只有你主动使用 AI 助手、翻译、语义校对、语音合成、演示生成等联网功能时，才会把完成该次请求所需的片段（含你附加的图片）发送到**你自己配置的服务地址**（仅允许 `https`，本机地址可用 `http`）；服务商侧如何留存与使用取决于你与其之间的条款。
- 演示文稿的“屏幕录制”可录制你选择的屏幕或窗口，麦克风需单独勾选，录制内容只有保存后才写入本机文件。
- 私有云文件、名称与索引在客户端加密后上传；服务器可获知手机号、密文大小、时间与对象数量，无法直接解密私有内容。主动公开的副本可被其他用户和管理员阅读。
- 云空间每账号实际配额 300 MB，每个个人云文件和团队文件只保留当前版本；自动保存须先开通云空间再手动开启。恢复密钥由用户保管，所有授权设备与密钥丢失后无法恢复。清空停用删除活动数据，备份最长保留 7 天，已下载的公开副本无法收回。
- 彻底清除本机数据：删除用户数据目录（默认 `%APPDATA%\seal-office`）或卸载；你自己保存的文档不受影响。应用内“帮助 → 隐私与数据在哪里”可直接查看要点。

完整说明见[隐私声明](docs/隐私声明.md)。

## 主要能力

- 品牌界面：关于窗口与首页共用蓝色海豹图标，左上角顶栏仅保留图标和当前页面名称；深浅色模式切换固定显示在所有页面的右上角。
- 文字编辑器：基础富文本格式、段落缩进与间距、行距、上标下标、软回车、正文内嵌图片、查找替换、标题导航、分页符、邮件合并和部分可往返的页面设置；图片支持八个尺寸手柄、旋转、精确宽高、正文移动、段落布局、预览、像素裁剪、翻转、删除和模型文字提取，本地操作可撤销重做并随 DOCX 保存重开；支持部分 DOCX 内容读写，以及 HTML、TXT、PDF 导出。
- 表格编辑器：多工作表、基础公式、排序、筛选、冻结、合并、基础格式、批注、数据验证和无密码工作表保护；支持 CSV/TSV 原格式导入与保存、PNG/JPEG 静态图片、XLSX 往返及 Windows 旧版/开放表格转换。
- 文件工作区：文字、表格、演示和 PDF 文件页移除全局左栏，通过底部固定标签切换文件和返回首页，正文使用完整工作区。
- 演示编辑器：幻灯片与文本框编辑、浏览排序、逐页备注，以及原生对象（图片、图形、矢量图标、艺术字、表格、柱状/折线/饼图、流程/层级/循环/脑图、公式、附件、音视频、笔迹）、主题与母版版式、页面尺寸与背景、页脚日期页码、切换与对象动画、批注与本机排版检查、繁简转换、文档定稿与文档比对、自定义放映与演讲者视图、窗口阅读视图、导出图片/PDF/讲义/图片型 PPT、截屏与录屏、图片转文字、翻译与语义校对、讲稿与讲解音频；放映铺满当前窗口所在屏幕，隐藏智能助手，退出恢复窗口及助手对话；支持部分 PPTX 内容读写。详细范围与限制见[演示文稿能力与兼容范围](#演示文稿能力与兼容范围)。
- PDF 工具：可从首页新建空白 PDF，支持居中预览、翻页、缩放，右侧折叠工具栏，以及页面提取、合并、删除和旋转。
- 智能助手：支持按文件隔离的加密持久记忆、自动模型摘要压缩、真实任务计划、原生工具循环与失败结果纠正，可先规划后执行。长回复按批刷新，大文件分页读取，大批修改分页审阅；取消、保存路径绑定和重开恢复贯穿整个任务。内置 DeepSeek、豆包、智谱和 Kimi 服务预设，支持自定义兼容接口；实时显示服务商返回的思考与正文，六档思考强度默认高，支持停止生成。通过对话生成文字改写、段落排版、单元格或演示文本修改；按当前文件的段落/对象标识及原文校验，预览确认后应用，可撤销并保存重开。
- 工具工作区：日历、脑图、流程图、常用目录浏览，以及 Windows Access 数据库工作区。脑图和流程图既可保存在本机，也可显式建立加密云项目并通过共享或团队共同编辑；其他本机工具保留原存储方式。
- 文件与设置：最近文档（支持拖入文件打开与批量移除记录）、关闭前同步备份与静默恢复、底部标签管理、主题切换、双击关闭标签、新文件提醒、七种右键新建菜单、默认程序全自动关联（设置中心可选择每次启动检查并自动设为默认）、手动设为默认程序及安装完整性检查；关闭时若有未保存文档，弹窗提供取消、保存后退出（先按原路径保存全部未保存文档，没有路径的先询问位置）与不保存退出三种选择。打开成功不提示，打开失败通过固定弹窗说明原因，退出未保存确认与联系客服使用统一的自定义弹窗。文件在应用外被修改或导入不完整时提示风险并保护来源文件。
- 选区浮窗与右键菜单：在文字里选中一段文字、表格里拖选多格、幻灯片里点选对象、PDF 阅读区选中文字后，编辑区上方自动浮出操作面板（复制、剪切、格式刷、字体与段落格式、突出显示、字体颜色、对齐、合并居中、求和、清除内容等），并附带 AI 快捷动作（润色、扩写、缩写、重写、语气调整、翻译、解释、总结、续写、问答）；面板不抢焦点、随滚动或 Esc 收起，AI 结果按“预览确认后写回”处理。四类文件的右键菜单同步补齐调色板、数据操作与 AI 分组。
- 视图缩放：文字、表格、演示与 PDF 阅读都支持按住 Ctrl（macOS 为 Command）滚动滚轮缩放页面内容，向上放大、向下缩小；也可用状态栏的减号、百分比与加号控制，点百分比回到百分之百。文字、表格、演示、PDF 与 OFD 新打开默认 100%，可在设置中开启“默认放大至 150%”；当前文件手动比例保持不变，共用 8.33%–6400% 的百分比档位（8.33、12.5、25、33、50、66、75、90、100、110、125、150、175、200、250、300、400、500、600、800、1000、1200、1600、2000、2400、3200、4000、4800、6400）；缩放只改变本机查看比例，不写入文档，也不影响打印与导出的页面尺寸。

## 下一阶段升级计划

2.7.7 升级计划聚焦第三方 XLSX/PPTX 导入健壮性、打开失败错误诊断与软著材料工具链，问题来源为 2026 年 11 月 17 日补正材料制作过程中的真实故障；详见 [2.7.7 升级计划](2.7.7升级计划.md)。版权平台校验网关 502 与提交接口 WAF 492 作为外部阻塞单独记录，不通过修改客户端绕过。

演示功能升级计划的六批任务已按批次实现并逐项验收，能力与限制见下面的[演示文稿能力与兼容范围](#演示文稿能力与兼容范围)；本批升级的变更说明见 [1.8.0 演示能力升级](docs/v1.8.0-演示能力升级.md)。

仍未交付的部分已如实登记：文档密码加密门槛未通过（本机无经验证的 ECMA-376 组件，且未安装 Microsoft PowerPoint 无法完成双向验证），批量工具箱中的统一主题与字体、资源提取与图片压缩、页面合并拆分的交互入口、讲义 PDF 的真实成图核验与真实双窗口验证仍在补齐。教学直播及账号云端服务按现阶段范围延期。

计划中的智能生成、美化、语义校对、翻译和讲稿均要求真实接入共用 AI 服务；图像识别、生成及语音能力单独核验，不用固定模板或模拟结果代替模型调用。

## 配置智能助手

| 服务商 | 初始模型与配置 |
| --- | --- |
| DeepSeek | `deepseek-flash`，默认高强度思考；填写 DeepSeek API 密钥即可保存使用。 |
| 豆包 | 火山方舟聊天补全接口；填写 API 密钥及账号已开通的模型 ID 或 `ep-` 推理接入点。 |
| 智谱 | `glm-5.3`；填写开放平台 API 密钥，账号需有模型访问权限。 |
| Kimi | `kimi-k3`；填写 Moonshot API 密钥，账号需有模型访问权限。 |
| 自定义 | 填写完整聊天补全接口、模型标识及所需密钥。本机接口可使用 HTTP；远程接口使用 HTTPS。 |

提供低、中、高、极高、最高、极致（`ultra`）六档选择。DeepSeek、当前智谱及 Kimi 预设按官方支持的低/高/最高三档适配：中、极高映射高，极致映射最高；界面显示实际采用的档位。豆包预设开启思考，强度由所选模型控制；高级设置可按模型文档选择参数模式。自定义支持模型默认、标准四档、扩展六档和令牌预算模式，参数不支持会明确报错。

程序不附带模型权重、密钥或调用额度。思考区仅展示服务商实际返回的推理内容；未返回时显示处理状态。正文流式显示自然语言，修改协议在后台校验，不直接出现在对话气泡中。密钥加密保存、不回显，切换服务商或接口地址不沿用旧密钥。预设与参数核对日期为 2026 年 10 月 4 日，模型名称可在高级设置调整。

### 对话、记忆与计划执行

助手使用兼容 OpenAI 的 Chat Completions 工具协议：制定计划、读取当前文件、生成并验证修改候选，将真实结果返回模型后继续执行。可勾选“仅生成计划”，审阅后点击“执行计划”。修改仍需手动确认，再使用编辑器保存。

每个文件与一般对话拥有独立会话，完整可见对话、思考、计划与候选加密保存到本机；保存新文件会绑定到实际路径，重开可以继续对话。高级设置可配置模型实际上下文窗口，接近预算时由当前模型分批生成摘要，保留最近目标、工具配对和未完成工作。摘要调用使用同一服务商，按其计费规则收费。点击“新对话”清除当前会话。

取消程序原有的回复总字节、助手回复字符、文件上下文与修改数量上限，不再因累计回复超过 1 MB 中止正常生成。模型本身的上下文窗口、输出令牌和网络资源仍按服务实际能力处理；明确的截断、鉴权、参数、连接或摘要错误会显示具体原因。协议和验收范围见[1.7.0 升级说明](docs/v1.7.0-智能助手完整任务链路.md)。

## 软件截图

本节的界面截图采集自 **2.5.0** 桌面版真实组件（隔离 Chromium 渲染，文档内容均为演示数据），涵盖首页、四类编辑器、云空间分享链接、知识库与 Zotero 百科、设置中心及深色主题。右键新建文件保存重开、智能助手流式修改、帮助手册与首次启动提示等截图属于对应版本的历史记录，保留下来只为说明操作过程，界面以当前安装版本为准。

### 2.5.0 分享链接与 Zotero 百科

分享链接与「文档共享」是两条独立通道：任何拿到链接的人都能在浏览器里直接下载，不需要注册或登录海豹办公。有效期可选 1、3、7、30 天或永久，访问码 4 至 8 位、可选。文件在上传前已于本机加密，服务端只保存密文。

![2.5.0 云空间文件操作菜单中的生成分享链接入口，与文档共享并列显示](docs/screenshots/v2.5.0/cloud-files-with-share-link.png)

![2.5.0 生成分享链接弹窗，选择有效期并决定是否启用访问码](docs/screenshots/v2.5.0/share-link-create.png)

![2.5.0 分享链接生成结果，显示有效期、访问码状态与复制入口](docs/screenshots/v2.5.0/share-link-result.png)

Zotero 百科并入知识库作为第二个资料源，复用同一条「阅读、引用、提问」链路，不额外新建模块。目录来自 Zotero 中文社区的开源文档，按标题或关键词检索后可直接阅读，也可以引用其中段落向助手提问。

![2.5.0 知识库与内置原创资料，右上角可切换资料源](docs/screenshots/v2.5.0/knowledge-library.png)

![2.5.0 Zotero 百科资料源，左侧目录与右侧正文，可引用并提问](docs/screenshots/v2.5.0/zotero-encyclopedia.png)

以下历史截图用于说明对应功能的操作过程，界面以当前安装版本为准。

### 右键新建文件与零页演示

下图中的文档由资源管理器实际右键新建，再在海豹办公中输入内容、保存并重开，标签显示真实文件名及已保存状态。

![实际右键新建的文字文件编辑保存后重开](docs/screenshots/v1.7.3/shell-new-docx.png)

![实际右键新建的表格文件编辑保存后重开](docs/screenshots/v1.7.3/shell-new-xlsx.png)

合法的零页演示按真实空列表打开，可以手动添加幻灯片；尚无幻灯片时放映会说明原因。

![合法零页演示的真实打开状态](docs/screenshots/v1.7.3/zero-slide-presentation.png)

### 模型预设、任务计划与流式修改

1.9.8 的助手回复按内容展示：代码使用对应语言的语法高亮，Markdown 显示标题、列表和表格，普通文本保留换行。内容面板底部可复制原文或代码正文；思考强度、上下文说明和仅规划选项归入模型设置。

![助手代码高亮、底部复制与扩展后的对话区](docs/screenshots/v1.9.8/assistant-code-light.png)

![助手 Markdown 标题、列表和表格排版](docs/screenshots/v1.9.8/assistant-markdown-light.png)

DeepSeek 初始配置已填写模型与接口，填写密钥即可使用；完整模型与参数在高级设置中调整。

![智能助手 DeepSeek 初始模型预设与高强度思考](docs/screenshots/v1.7.0/assistant-presets.png)

服务商返回的思考与正文分别动态显示；执行时可停止生成。

![智能助手思考与正文流式输出](docs/screenshots/v1.7.0/assistant-streaming.png)

助手按真实计划读取文件并调用修改工具，校验失败结果回传模型纠正；候选显示定位、原文与新内容，确认后才应用到当前文件。

![Word 改写及段落排版候选预览](docs/screenshots/v1.7.0/assistant-preview.png)

按文件恢复会话，接近模型窗口时自动生成摘要；计划与记忆可以折叠查看。

![任务计划与仅规划后执行](docs/screenshots/v1.7.0/assistant-plan.png)

![自动摘要压缩后的会话记忆](docs/screenshots/v1.7.0/assistant-memory.png)

### 首页与底部多标签

首页集中展示最近文档和常用入口，已打开的文件固定在底部标签栏，方便切换。除了点“打开”选择文件，也可以把文件从资源管理器直接拖进窗口打开（支持多选拖入，拖入过程中显示投放提示）；最近列表提供“批量管理”，可全选或逐条勾选后一次性移除记录，移除只影响最近列表，不删除磁盘文件。

![2.5.0 首页与底部多标签工作区，最近文档卡片使用专属文件图标](docs/screenshots/v2.5.0/home.png)

### 文字文档

文字编辑器提供功能区、页面视图、段落排版和简单表格编辑。

黑色标题和自定义颜色在保存、首页打开与最近列表重开后保留。

![2.5.0 文字文档工作区，功能区、页面视图与段落排版](docs/screenshots/v2.5.0/word-editor.png)

选中图片后，四角等比缩放，四边独立调整宽高，顶部手柄旋转；旁边的工具条提供布局、裁剪、预览、旋转、精确尺寸、文字提取和更多操作。移动端工具条置于屏幕下方。图片随正文排列，段落对齐会保留前后文字；外部文件的浮动环绕和非破坏性裁剪仍需检查导入警告。

![文字文档图片尺寸与位置工具](docs/screenshots/word-image-editing.png)

深浅色模式按钮固定在所有页面右上角，文档纸张和默认墨色独立于界面主题。

![2.5.0 深色主题下的首页，侧栏、卡片与主按钮同步切换](docs/screenshots/v2.5.0/home-dark.png)

### 电子表格

在多工作表中整理数据、查看公式，并设置单元格格式。

![2.5.0 电子表格工作区，功能区分组、公式编辑栏与多工作表标签](docs/screenshots/v2.5.0/sheet-editor.png)

### 演示文稿

通过左侧缩略图切换幻灯片，在画布中编辑文本和调整页面内容。

![2.5.0 演示文稿编辑，左侧缩略图与画布内文本框](docs/screenshots/v2.5.0/slide-editor.png)

按 F5 或点击功能区“从头开始”进入系统全屏，放映期间隐藏智能助手和编辑界面；按 Esc 退出恢复原窗口。

![铺满电脑屏幕的幻灯片放映](docs/screenshots/v1.6.9/slides-fullscreen.png)

### PDF 阅读与页面工具

PDF 正文居中显示，右侧工具栏默认收起为图标，支持展开页面处理工具。

![2.5.0 PDF 阅读与页面处理，右侧工具栏收起为图标](docs/screenshots/v2.5.0/pdf-tools.png)

### 设置与模型服务

设置中心可手动设为默认程序，并配置翻译服务和智能助手模型服务。安装后首次启动只询问一次。

![首次启动的默认程序确认弹窗](docs/screenshots/v1.7.1/first-launch-default-app.png)

![设置中心的设为默认程序按钮](docs/screenshots/v1.7.1/settings-default-app.png)

下图为未配置密钥的初始状态。

![2.5.0 设置中心，外观、界面语言、字体与工作环境分组](docs/screenshots/v2.5.0/settings.png)

### 帮助手册

帮助手册按任务分类，提供主题搜索、操作步骤和使用提醒。

![帮助手册的主题导航与操作说明](docs/screenshots/v1.6.7/07-help.png)

## 历史宣传视频制作

**1.9.8 历史版**的 3 分钟[横版宣传片](https://github.com/fangzhouxiaohai/seal-office/releases/download/v1.9.8/SealOffice1.9.8-PromoLandscape1080p.mp4)与[竖版宣传片](https://github.com/fangzhouxiaohai/seal-office/releases/download/v1.9.8/SealOffice1.9.8-PromoPortrait1080p.mp4)展示当时的操作画面、模板市场、助手、知识库与云空间入口。历史[分镜与制作说明](docs/promo/README.md)保留原记录；当前视频改用上方“最新版介绍视频”的入口和验收流程。

[![海豹办公 1.9.8 横版宣传片封面](docs/promo/assets/cover-landscape.jpg)](https://github.com/fangzhouxiaohai/seal-office/releases/download/v1.9.8/SealOffice1.9.8-PromoLandscape1080p.mp4)

## 演示文稿能力与兼容范围

下表只列**已验收**的能力及其真实边界。外部兼容性仅基于本机一款办公软件（12.0 / Build 12.1.0.26895）的打开与另存测试；**本机未安装 Microsoft PowerPoint，所有涉及 PowerPoint 的行为均未核验，本项目不作相关声明。**

| 能力 | 支持范围 | 明确限制 | 外部兼容性（本机测试） |
| --- | --- | --- | --- |
| 幻灯片与文本框 | 增删、复制、排序、隐藏页、逐页备注；多选、拖动、缩放、旋转、组合、图层、锁定、对齐分布、标尺与参考线 | 文本框与原生对象分开选中；组合不支持旋转；含锁定成员时须先解除组合再解锁 | 文本与图片位置尺寸可正常读写 |
| 图片 | 本机选择、粘贴、拖入，裁剪、旋转，按内容指纹去重复用资源 | 仅 PNG/JPEG；单张 ≤50 MB、≤30000×30000、解码后 ≤2500 万像素；翻转、图片特效与非矩形几何只告警不保真 | 经本机外部办公软件打开另存核验保留位置尺寸与裁剪 |
| 图形、图标、艺术字、表格、图表 | 基础图形、两种矢量图标、艺术字、原生表格（行列编辑与合并拆分）、柱状/折线/饼图（数据、系列、图例、数值格式） | 表格不支持旋转且边框固定；图标只有星形与爱心；艺术字无阴影；图表不支持旋转、数值格式 5 种、组合图与三维图不保真 | 原生形状、表格合并与图表工作簿可被本机外部办公软件读取与继续编辑 |
| 语义图、公式、附件、原生图示 | 流程/层级/循环/脑图节点与连线；公式写入原生数学部件；附件保存真实字节；原生 SmartArt 保留部件与几何 | 语义图在外部表现为图形与文本组合；公式为受限语法（积分、矩阵等明确拒绝）；附件不执行宏或脚本；SmartArt 无节点级编辑 | 公式、附件与图示部件经本机外部办公软件打开另存核验 |
| 主题、母版、页面尺寸 | 主题悬停预览与确认应用、显式颜色与黑色标题保留、配色方案、统一字体、单页或整篇背景（纯色/渐变/图片）、16:9/4:3/自定义尺寸与方向、本地模板与自定义主题导入导出 | 页脚与日期写为文本形状（页码为原生字段），外部软件不随其页眉页脚开关隐藏；母版与版式背景仅纯色；继承状态用本机标记记录；本机美化不含 AI 布局建议 | 主题配色、页面尺寸、多母版与版式经本机外部办公软件核验 |
| 切换与对象动画 | 15 种切换与出现/淡入/淡出/进入/退出/图表分步动画、持续时间与方向、效果选项、应用全部、单击与自动换片、循环 | 平滑只按对象匹配，组合成员不单独插值；本机高级切换为近似呈现；`p14:morph` 与图表构建清单不被外部软件保留 | **平滑与动态图表不能跨软件播放**；溶解、涟漪、新闻快报、轮辐、百叶窗、梳理的原生部件经本机外部办公软件另存保留 |
| 放映与演讲者视图 | 从头/从当前开始、整屏放映并隐藏助手、跳过隐藏页、按页面稳定标识的自定义放映、放映范围与循环、独立只读演讲者窗口（当前页/下一页/备注/计时/控制）、窗口阅读视图 | 单显示器打开演讲者窗口会影响本机观众画面；指针与媒体音量属本机偏好不写入文稿；演讲者窗口不是 PowerPoint 原生演示者视图 | 自定义放映与放映选择经本机外部办公软件读取并保留 |
| 音视频、动作与放映画笔 | 媒体插入前探测解码能力、封面、播放范围、音量、循环、进入页面自动播放、切换音效、打开网页/跳转页面/结束放映、画笔/橡皮/激光笔/黑屏/白屏 | 只支持界面列出的媒体容器，未验证容器在插入前拒绝；封面只支持 PNG/JPEG；动作只支持图片与媒体对象；媒体播放使用 data URL，单项 ≤50 MB | 媒体部件与关系经本机外部办公软件逐项核验；**计时与音量未在 PowerPoint 核验** |
| 批注、校对、定稿与比对 | 批注线程（作者、回复、解决、上一条/下一条、显示开关）、八类本机排版检查、词组级繁简转换、定稿只读与解除、两份文稿比对（页面增删移动与文本/对象/备注/批注/动画差异） | 批注的回复、解决状态与对象锚点只存于本机扩展部件；排版检查是规则检查而非语义校对；繁简转换覆盖 150 余个词组与 320 余个单字，未收录内容保持原样 | 批注正文、作者与时间可被本机外部办公软件读取；扩展信息在外部另存后丢失 |
| 导出 | 图片（PNG/JPEG，可选分辨率倍数）、PDF（按实际页尺寸、范围与隐藏页选项、讲义与备注输出）、扫描件 PDF、图片型 PPTX、HTML 预览 | 图片型 PPT 与扫描件 PDF 的文字不可编辑；讲义为固定网格排版；动画与临时笔迹不进入静态导出 | PDF 与图片型 PPT 经本机外部办公软件打开核验页数与尺寸 |
| 截屏、录屏与图片转文字 | 屏幕或窗口捕获、区域裁剪（数值输入）、WebM 录制（暂停/停止/预览/保存）、调用具备图像理解能力的模型识别文字 | 只交付 WebM，MP4 未提供；WebM 不含时长元数据；系统音频与麦克风混流未做外部播放验证；缺少可用视觉模型时给出真实原因，不以空结果代替识别 | 不涉及外部办公软件 |
| 智能服务 | 翻译（选区/当前页/全文、目标语言与术语表、差异预览、双语副本）、语义校对逐条确认、讲稿生成与讲解音频试听、文稿与封面/单页生成（先提纲后生成）、智能美化（AI 给出结构化布局建议后经布局引擎校验）、智能图形与思维导图（结构化节点→可编辑对象）、本地素材库（分类/检索/导入/预览/插入/删除） | 未使用真实服务密钥做端到端验收，真实效果需用户配置后自测；语音合成需单独配置；讲解音频尚未与放映串联；音频缓存只能整体清空；DOCX 导入只提取文字（图片与表格登记为「遗漏」）；素材库仅 PNG/JPEG 且单条 ≤50 MB，智能检索只重排现有素材；生成图形为本机固定网格 | 不涉及外部办公软件 |
| 讲义、备注母版与多窗口 | 讲义母版（每页 1/2/3/4/6/9 张、页眉页脚、日期与页码开关）、备注母版与备注排版（幻灯片加备注 / 仅备注）、讲义与备注 PDF 输出；文稿会话按版本串行提交、新窗口共享同一文稿、远端修改作为新基线载入并并入本地撤销栈、关闭最后视图才提示保存 | 讲义母版部件在外部软件另存后会丢失（本机保存重开可保留）；讲义与备注 PDF 只做本机成图与独立解析核验，未用外部办公软件打开 PDF；双屏/拔屏/分辨率变化为可注入回归覆盖（本机单显示器）；一次「新建幻灯片」会产生两次会话提交，接收窗口需两次撤销 | 讲义母版部件经本机外部办公软件打开核验存在，但**另存后不保留**，不得宣称跨软件保留 |
| 批量与便捷工具 | 逐文件批量的资源检查、PDF 导出、转图片 PPT、统一主题与字体；页面合并与拆分（编辑器内入口）；资源提取与图片压缩 | 每个文件独立结果，失败不撤销其他成功输出，支持取消（剩余项标记为已取消）；图片压缩在结果未变小时明确拒绝替换；资源提取不覆盖同名文件 | 不涉及外部办公软件 |
| 文档加密 | **本版本不提供** | 门槛未通过：没有经验证的 ECMA-376 打开密码组件，且本机未安装 Microsoft PowerPoint 无法完成计划要求的双向验证；文档定稿是可恢复的只读标记，**不是加密保护** | — |

界面尺寸方面，演示面板已在 480、768、1024、1280 像素宽度下做过静态样式审查与部分真实窗口验收；**尚未完成全部新面板在真实浏览器中的四断点视觉实测**，打包版本会统一复核。

## 文件格式支持

| 格式 | 当前可用范围 |
| --- | --- |
| DOCX | 正文、基础字符格式、常用段落排版、标题、列表、简单表格、PNG/JPEG/GIF/BMP 内嵌图片及部分页面设置可读写。图片内容、顺序、显示尺寸与说明保留；单张限 20 MB、文档图片累计限 100 MB。常见字符单位缩进、行单位段距和自动段距属性可保留。 |
| XLSX | 可读写受支持的工作表、基础格式、设置及 PNG/JPEG 静态图片；复杂对象仍会提示风险。 |
| PPTX | 可读写文本框、备注、图片（PNG/JPEG）、基础图形、矢量图标、艺术字、原生表格、柱状/折线/饼图与嵌入数据工作簿、语义图与连接线、主题与配色、多母版与版式、页面尺寸与背景、页脚日期页码、切换与对象动画、批注、公式、附件与原生图示部件。外部兼容与限制见[演示文稿能力与兼容范围](#演示文稿能力与兼容范围)；当前不提供文档密码加密。 |
| PDF | 可阅读和处理页面；文字文档可导出 PDF，不提供 PDF 正文编辑。 |
| DOC、XLS、PPT | 安装版提供真实空白文件的右键新建模板；当前软件不提供旧式编辑器，须用其他兼容程序打开。 |
| HTML、HTM、TXT、MD | 可打开文字内容；文字编辑器另提供 HTML、TXT 导出。 |
| CSV、JSON | CSV 可导入表格并另存为 XLSX；兼容旧版办公 JSON 数据及普通 JSON 文字。 |

旧式 DOC、XLS、PPT、部分办公套件专有格式、RTF 和 ODF 格式当前未接入。DOCX 已支持普通页眉页脚中的文字、表格和嵌入图片、VML 水平线、横向与纵向合并单元格，以及页码和总页数域（保存后仍是可以自动更新的域）；真正启用首页或奇偶页页眉页脚的文档、其他域代码与制表符、浮动或裁剪图片、组合图形、SVG/WebP 图片、脚注尾注、批注、修订、超链接目标、多分节与精确分页仍不能完整往返，读取时会报告实际损失风险。远程链接图片不自动下载。字符单位、行单位和自动段距的屏幕呈现不等同于专业文字处理软件的精确排版引擎。详细范围见[1.8.3 导入修复与边界](docs/v1.8.3-DOCX导入修复.md)。

## 环境与命令

需要 Node.js 18 及以上、npm 9 及以上、Windows x64 环境。

```powershell
npm ci
npm run typecheck
npm run test:run
npm run build
npm run pack:windows
npm run dist:windows
```

`typecheck` 检查类型；`test:run` 执行渲染层、主进程与打包清单测试；`build` 生成前端与安装完整性清单；`pack:windows` 生成可运行的解包目录；`dist:windows` 生成安装版，不再生成便携版。Windows 产物位于 `release/v<版本>/`，源码仓库不包含依赖和构建产物，EXE/MSIX 通过 GitHub Releases 提供。每次更新须同时推送源码和版本标签、上传对应新版安装包及 SHA-256 校验文件，并核验远端附件；仅推送代码不算完成交付。发布方法见[Windows 发布流程](docs/Windows发布流程.md)。

开发运行：

```powershell
npm start
```

## 目录结构

```text
main/
  main.js
  preload.js
  ipc/
    index.js
    fileChannel.js
    officeChannel.js
    pdfChannel.js
    systemChannel.js
  ai/
  office/
  pdf/
renderer/src/
  ipc/bridge.ts
  assistant/
  localTools/
  pdf/
  editor/
  sheet/
  ppt/
```

## 版本

当前源码版本：2.7.6，移动构建号 20706。升级内容见上方“2.7.6 超大扫描页 PDF 清晰度修复”，实测范围见[本版发行验收](docs/verification/v2.7.6-release.md)；以下为仓库保留的历史版本记录。

### v1.9.15（历史记录）

- 首页新建弹窗增加 PDF 与 Access，新建 Access 默认生成 `.accdb`。
- 新增 Windows Access 2003 MDB / Access 2007 至今 ACCDB 数据库工作区。
- 修复全屏放映画笔遮挡工具和单点笔迹保存失败，放映控制菜单改为 2 秒贴边隐藏。
- 智能助手关闭入口移到底部左下角并改为收起图标；补强 Office 文档符号、实体和超链接兼容处理。

详细范围见本 README 上方的“1.9.15 本次升级”和 [1.9.15 发布与移动平台上架说明](docs/v1.9.15-发布与移动平台上架说明.md)。

### v1.7.1

- 安装后自动注册七种右键新建模板，完整保留原菜单并在卸载时按实际归属恢复。
- 设置按钮改为“设为默认程序”，注册四种实际支持的文件关联并进入系统专属确认页面。
- 安装后仅首次启动检查默认程序；确认或取消后不再询问，升级保留记录，卸载重装重新检查一次。
- 统一自定义首次确认弹窗，执行时禁用重复操作，异常保留原因；更新帮助手册、截图与 Windows 安装版和便携版。
- 便携版手动关联指向下载的原始 EXE，退出后保留可用路径，避免注册到临时解包目录。

实际行为、系统版本与格式边界见[1.7.1 升级说明](docs/v1.7.1-Windows新建菜单与默认程序.md)。

本版通过类型检查、生产构建和 1551 项自动化测试；Windows 解包版与便携版各完成 34 项成品核验，安装、升级及卸载注册表链路完成 20 项隔离核验。测试范围与成品校验值见[1.7.1 验收记录](docs/v1.7.1-验收记录.json)。

### v1.7.0

- 修复 SSE 包装、心跳和有效文字累计超过 1 MB 时错误中断的问题，支持完整长思考、正文及工具参数分片。
- 实现兼容 OpenAI 的原生工具循环、计划、文件分页读取、候选校验和失败后纠正；支持仅规划再执行。
- 增加按文件隔离的加密会话、自动模型摘要、新对话、候选恢复与保存路径绑定。
- 修复会话并发竞争、绑定重试重复历史、同批工具结果保存延迟和中断工具配对；大批候选分页展示，长流合并刷新。
- 修复多轮工具和摘要请求的取消监听器累积，每次请求结束后释放与主任务的关联。
- 1529 项自动化测试通过；Windows 解包版与便携版各通过 39 项成品核验，覆盖长流、计划、纠错、记忆压缩、撤销重做和三类文件保存重开。成品验收使用本机模拟接口，未进行收费服务商账号实测；详见[验收记录](docs/v1.7.0-验收记录.json)。
- 更新帮助手册、软件截图及 Windows 安装版与便携版。详细范围见[1.7.0 升级说明](docs/v1.7.0-智能助手完整任务链路.md)。

### v1.6.10

- 内置四家服务商预设，DeepSeek 默认 `deepseek-flash`、高强度思考；增加六档选择及服务商参数适配。
- 接入流式思考和正文、执行指示器、停止生成、自动跟随输出以及系统减少动态效果设置。
- Word 改用带标识和格式的段落上下文，修复跨文字格式片段的原文失配，支持受限段落排版；演示文本也支持跨格式片段改写。
- 回复、思考和候选均归属发起请求的文件，保留预览确认、原文校验、内容冲突保护和撤销链路。
- 演示升级计划明确所有智能语义功能和翻译统一接入 AI；更新帮助与模型配置说明。
- 完整验证、成品验收及接口边界见[1.6.10 升级说明](docs/v1.6.10-智能助手流式与精准修改.md)。

### v1.6.9

- 文字、表格、演示和 PDF 文件页去掉全局左侧导航，底部固定首页标签承担返回入口。
- PPT 放映进入原生系统全屏，覆盖当前窗口所在的电脑屏幕，幻灯片按比例居中显示。
- 放映隐藏智能助手入口和已打开的对话面板，退出恢复面板与输入；编辑器快捷键在放映期间暂停。
- 完善 Esc、最后一页结束、系统退出、异步卸载与连续放映的窗口恢复流程。
- 修复只浏览或放映翻页也被标记未保存的问题，实际文稿内容修改继续提示保存。
- 更新帮助手册、真实软件截图与 Windows 下载版本。验证范围见[1.6.9 修复说明](docs/v1.6.9-文件工作区与全屏放映.md)。

本版通过类型检查、生产构建和 1381 项自动化测试；解包版与便携版分别完成 14 项真实工作区、系统全屏、助手恢复与正常退出核验。

### v1.6.8

- 修复黑色标题在 DOCX 保存重开后变蓝：识别命名颜色，并取消保存库给标题强加的默认蓝色；显式彩色标题继续保留。
- 深浅色模式切换按钮固定在所有页面右上角，首次进入设置或编辑器即可使用；文档使用独立的纸张和默认墨色。
- 文字图片增加选中框、四角等比缩放、精确宽高、纵横比锁定、正文拖动、目标点击移动和独立段落对齐；前后文字格式、媒体内容与显示尺寸随 DOCX 保存保留。
- 图片调整接入撤销重做、未保存标记、只读状态和标签切换；工具条不写入正文，统一尺寸弹窗与现有深浅主题保持一致。
- 更新帮助手册、软件截图和 Windows 安装版、便携版。

本版通过类型检查、生产构建及 1364 项自动化测试。根因、操作方式、成品核验与兼容边界见[1.6.8 修复说明](docs/v1.6.8-标题颜色与图片调整.md)。

### v1.6.7

- 首页、最近文档、文件关联、文字、表格与演示编辑器打开成功后不再弹出成功提示；CSV 导入成功也静默完成。
- 自动恢复工作区时不再显示恢复通知或固定弹窗，恢复内容与未保存标记继续保留。
- 退出时的未保存、备份失败和核验异常确认使用独立的自定义应用弹窗，默认取消，支持键盘操作和长原因滚动；连续关闭不重复弹窗。
- 打开失败继续使用固定错误弹窗显示实际原因；联系客服改为固定弹窗，联系信息可以选择和复制。
- 应用内弹窗和退出弹窗共享颜色、圆角、字体、间距和按钮区域样式，支持深浅主题，帮助手册同步更新。

本版通过类型检查和 1330 项自动化测试。Windows 解包版与便携版均完成静默打开、静默恢复、联系客服、打开失败原因与自定义退出确认的真实交互核验，成品 35 个文件的完整性校验全部匹配。安装版已生成，未执行安装向导。核验范围见[1.6.7 修复说明](docs/v1.6.7-打开恢复与统一弹窗.md)。

### v1.6.6

- 补齐文字文档图片插入、DOCX 保存和重开链路，支持 PNG、JPEG、GIF、BMP 内嵌图片。
- 图片按正文或当前栏宽等比缩小；保存保留原始图片字节、显示尺寸、说明及与文字混排的顺序，简单表格中的图片也可保存。
- 修复兼容分支重复导入图片，现代图片无法读取时可使用有效备用图片。
- 旧版仅记录自适应宽度的图片在保存前记录实际显示尺寸；较大图片的编码校验不再触发调用栈溢出。
- 真实不支持的图片属性、缺失媒体和损坏数据继续明确提示，帮助手册同步增加插图操作说明。

本版通过类型检查和 1320 项自动化测试。Windows 解包版与便携版均完成真实图片插入、保存、关闭标签、最近文件重开与正常退出核验，原始媒体字节及尺寸匹配。安装版已生成，未执行安装向导。成品与核验范围见[1.6.6 修复说明](docs/v1.6.6-文档图片保存修复.md)。

### v1.6.5

- 修复普通段落缩进、间距或行距被误列为“尚无法写入 DOCX”并导致保存失败的问题，补齐 HTML、文档模型与 DOCX 的读写链路。
- 支持首行、悬挂和左右缩进，段前段后距，以及倍数、固定和最小行距；标题、列表、空段落和简单表格内的多段排版一起保留。
- 常见字符单位缩进、行单位段距和自动段距开关按原生属性保留；用户修改对应 CSS 排版后，新设置覆盖旧来源属性。
- 上标、下标和段内软回车可保存；工具栏增加缩进产生的外层容器不会再误造空段。
- 未知或损坏的排版属性仍报告风险，非法保存参数明确失败。

本版通过类型检查和 1285 项自动化测试。Windows 便携版与解包版均完成带段落排版的 DOCX 修改、保存、关闭标签、重开与退出核验，以及 XLSX 保存重开核验。安装版已生成，未执行安装向导。构建产物位于 `release/v1.6.5/`，根因、交付校验值及实际兼容边界见[1.6.5 修复说明](docs/v1.6.5-段落排版保存修复.md)。

### v1.6.4

- 修复导入 DOCX 后保存成功，底部标签或关闭程序仍误报未保存的问题。页面设置按实际字段值比较，属性排列顺序不会产生修改标记；自定义纸张与边距的真实变化仍会被识别。
- 保存与另存为前同步编辑区实际正文，避免尚未触发输入事件的内容使保存状态失准；保存期间继续编辑的内容仍保留未保存提示。
- 修复本程序创建并保存的 XLSX 再打开时误报“表格内容可能未完整导入”。读取文件中的主题颜色方案，支持基础主题字体色与填充色，并保留自定义主题的实际 RGB 色值。
- 未知主题索引、透明颜色及带非零色调的主题色仍提示格式风险；没有隐藏未支持内容的导入警告。
- 补充保存后关闭整个程序的回归核验，并更新 Windows 构建、下载与校验说明。
- 程序内“关于我们”的开源链接同步到当前 GitHub 仓库。

根因、回归验证及交付记录见[1.6.4 保存状态与表格主题色修复](docs/v1.6.4-保存状态与表格主题色修复.md)。

本版通过类型检查和 1249 项自动化测试；Windows 便携版与解包版已启动核验，实际 DOCX 保存退出及 XLSX 保存重开通过。安装版已生成，未执行安装向导。本次构建产物位于 `release/v1.6.4/`，SHA-256 见修复说明与发布附件。

### v1.6.3

- 将首页与文字、表格、演示和 PDF 合并到固定底部标签；保存后同步实际文件名和未保存状态，并可恢复上次工作区。
- 修复文字基础格式读取问题，接通标题导航、分页符、邮件合并与部分 DOCX 页面设置往返。无法写回的对象在保存前提示，不静默改写来源文件。
- 表格基础格式、合并区域、行列尺寸、筛选、冻结、批注、数据验证、本机无密码保护及 PNG/JPEG 静态图片可随受支持的 XLSX 文件读写；补充 CSV 文本保真、页面预览和基础拼写检查。
- 演示文稿支持幻灯片浏览排序、逐页备注以及受支持的切换效果往返；对无法可靠写入的动画给出提示。
- 接通可配置模型服务的智能助手，候选修改必须经过预览和确认；增加本机日历、脑图、流程图及常用目录浏览。
- PDF 页面居中显示，提取、合并、删除与旋转工具收纳于右侧可折叠栏；处理结果另存为 PDF。
- 最近文件、模板、设置、文件关联、新文件提醒和帮助手册接通本机操作链路；错误、保真风险与危险操作使用明确的弹窗提示。
- Windows 构建目标包含 x64 便携版、安装版和解包目录；本轮交付状态以最终构建与启动核对为准。

功能边界与格式风险见[1.6.3 版功能范围与已知限制](docs/v1.6.3-WPS对标与已知限制.md)，界面令牌与修复记录见[界面设计令牌与自检](docs/v1.6.3-界面设计令牌与自检.md)。

以下旧版本记录保留当时的改动说明；当前可用范围以本节和对标限制文档为准。

### v1.6.2
- 右上角全局设置改为下拉菜单（设置 / 关于我们）；设置打开分组设置页（界面/工作环境/组件管理/消息提醒/翻译/其他，含外观深浅切换、文件格式关联、恢复默认等真实项与占位项）
- 右上角新增深浅模式一键切换（太阳/月亮图标，立即生效并持久化）
- 隐藏首页顶部自动恢复提示条（自动恢复仍在后台静默完成）
- 关于我们独立弹窗恢复使用
- 首页按海豹办公版式重构：最左图标栏（文档/日历/稻壳AI/应用/AIPPT/团队空间）、第二列（新建下拉/打开/最近/星标/共享/云盘/本地/工具/云空间卡）、中列（最近+刷新+类型筛选+云同步占位+空状态「从打开文件开始」）、右侧精选推荐面板（签到/最近使用/功能推荐，可关闭）
- 顶栏搜索框真实过滤最近列表；云盘/本地/日历/AI 等未实现功能保留界面占位并给出即将开放提示
- 修复右键菜单偏离鼠标位置的问题：菜单改为 portal + fixed 定位，左上角贴着光标出现，越出视口边缘自动翻转
- 表格支持鼠标左键拖选：按住左键划过即框选区域；右键落在选区外时先把选区移到该格
- 表格边框线：Ribbon 新增边框下拉（所有框线/外侧框线/上/下/左/右/无框线），选区逐格写入并即时渲染

### v1.6.1
- 修复 Word 保存后格式全丢的根因：保存链路存在一份绕过正规解析器的重复实现，样式（颜色/字号/字体/加粗/斜体/下划线/删除线）从未进入模型；已统一委托给完整解析器
- 修复偶发「文档格式转换失败」：rgb() 形式的颜色未规范化即传入 docx 库导致抛错
- 打开端补齐：字符底纹（w:shd）与列表类型（numbering.xml 判定 ul/ol）往返保留

### v1.6.0
- 文档基础格式往返：docx 保存后重新打开可保留颜色/字号/字体/加粗/斜体/下划线/删除线/对齐/标题/列表/表格（读取改为直接解析 OOXML）
- 演示文稿基础格式往返：保存携带文本框位置、字号、颜色、对齐、背景色与富文本片段，打开时还原
- 数据安全：编辑内容 1.5 秒自动备份，异常退出后启动自动恢复；有未关闭文档时拦截窗口直接关闭
- 最近文档真实持久化（userData/recent.json）：打开/保存自动记录、置顶保留、可移除、支持「打开所在文件夹」
- 登录与云文档保留界面入口；本地功能可免登录使用，在线功能尚未开放

### v1.5.1
- 保存类型与文档类型一致：文字存 docx、表格存 xlsx、演示存 pptx，保存对话框不再混杂 html/json 过滤器
- 表格保存改为真实 xlsx 二进制（支持多工作表与基础数值单元格），打开支持标准 xlsx 与旧版 json
- 打开/保存对话框按模块给出专属过滤器；未带扩展名时自动补齐所属类型
- 版本号经构建注入统一为单一来源

### v1.5.0
- 修复全部潜在类型错误，typecheck 归零
- 修正 PDF 工具实现状态相关测试断言，PDF 导出与页面工具现为已实现
- 补齐 Ribbon 缺失图标（open、save、save-as）
- PPT 读取路径测试对齐真实契约，并补齐返回演示文稿的 id/name 字段
- 修复主进程保存链路：二进制文件损坏（Uint8Array/base64 识别）、xlsx/pptx 模型契约不匹配导致空文件
- 修复表格粘贴（Ctrl+V 异步失效）、补全表格 .xlsx 导出链路
- 修复演示文稿重复命令覆盖整框样式、文本选择坐标换算错误
- IF 函数改为惰性求值；启用 PDF 合并入口；桥接兜底版本对齐 1.5.0

详细改动见 `docs/changelog-v1.5.0.md` 与 `docs/v1.5.0-功能链路修复.md`。

### v1.4.0
- 修复 PPT 文本框拖选文字时外壳被拖动的问题，采用 5px 阈值判断区分拖拽与文本选择
- 修复 PPT 字体颜色下拉框打开后选区丢失的问题，下拉框打开前保存选区快照供命令回退使用
- 修复 PPT 加粗、斜体、下划线命令在选区快照场景下无法应用格式的问题

详细改动见 `docs/v1.4.0-PPT文本选择与格式化修复.md`。

### v1.2.1
- 帮助手册界面重构为瀑布流文章布局，支持标题+正文+配图从上到下排列
- 移除 Tab 切换和折叠面板，改为连续滚动浏览
- 新增配色值拼写修复与深色模式优化
- 修复设置界面帮助手册残留问题，移除帮助与支持标签页
- 修复模板使用功能，模板内容正确加载到编辑器
- 修复文档打开问题，支持 docx/xlsx/pptx 文件通过 Office API 读取
- 修复右键菜单位置偏移问题，改用 absolute+transform 定位，菜单始终靠近光标
- 修复右键菜单无法通过点击空白处关闭的问题
- 修复保存 docx/xlsx/pptx 格式问题，支持将编辑内容转换为真实 Office 二进制文件
- 修复首页打开文件提示不支持格式，归一化扩展名比较

详细改动见 `docs/changelog-v1.2.1.md` 与 `功能修改说明.md`。

作者：饮风一笑
邮箱：24519660@qq.com

## 官网下载入口

官网下载区直接使用服务器后台发布附件地址：Windows、macOS、Linux、安卓、鸿蒙分别指向 `https://seal.xingmasoft.com/api/v1/release-assets/<附件ID>/<文件名>`，版本号与附件 ID 随每个版本同步更新；附件未上架或已下架时链接返回 404。macOS 分别提供 Apple 芯片与 Intel 两个独立 DMG，客户端自动更新按芯片查询对应架构。官网位于 `website/`，在该目录运行 `npx vite build` 构建到 `website-dist/`。
构建完成后在仓库根目录运行 `node scripts/update-website.cjs` 发布：脚本校验入口与资源、切换 `websitecurrent`，本机回环验收失败时自动回滚官网。

2.8.3 鸿蒙上架包已使用当前主体的发布 Profile 重新签名，见[错误码 993 排查与补包记录](docs/verification/v2.8.3/README.md#错误码-993-排查与补包)。本机签名目录及旧主体禁用规则见 [AGENTS.md](AGENTS.md#本机正式签名材料)。
