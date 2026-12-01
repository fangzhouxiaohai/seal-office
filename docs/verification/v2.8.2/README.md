# 海豹办公 2.8.2 打包与发布验收

本记录覆盖 2.8.2 各端成品构建、静态与成品验收、后端部署、后台发布、官网下载与仓库发行结果。数值来自本机命令输出、后台接口与已归档报告。

## 一、构建环境

| 项 | 值 |
| --- | --- |
| 操作系统 | Windows 11（10.0.22631） |
| Node.js | 24.21.0 |
| Java | 17.0.20.1（`JAVA_HOME=E:\Applications\UserPrograms\Java17`） |
| Android SDK | `E:\Applications\Android\Sdk`，build-tools 36.0.0 |
| HBuilderX | 5.34（`D:\HBuilderX`） |
| DevEco Studio | `E:\DevEco Studio`（hap-sign-tool、hvigor） |
| 签名材料 | `D:\seal-office-signing`（安卓密钥库）、`.upgrade-private/harmony-signing`（鸿蒙 p12 与 Profile） |
| macOS 构建 | GitHub Actions `macos-15` 与 `macos-15-intel`，运行 46514913205 |

版本号统一为 2.8.2，移动构建号 20802；桌面中文显示名“海豹办公”、安卓包名 `com.sealoffice.mobile` 与证书指纹 `53b13e1c76a826eb15879061e8840d9bc051156ff9ed33530339f444cd3997ad` 均未改变。

## 二、成品清单

| 平台 | 文件 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| Windows 安装程序 | `seal-office-setup-2.8.2.exe` | 572,286,557 | `a8dc9d6c8c55fea80644fc1baf6dd079c06561fe9e6ee030b08d0b7b6f5e5cca` |
| 微软商店 MSIX（不上发行渠道） | `seal-office-2.8.2-microsoft-store-x64.msix` | 806,455,540 | `c1d9a318042b1b2c0caf9f8b3b9835ab411eefd0f9ce3e4f0df2659bf769ed08` |
| Ubuntu DEB | `seal-office-2.8.2-amd64.deb` | 154,864,744 | `7cecf7c32fe2feb4501bb09ab27d09c93b0602190829fb981a85418a8b8434d6` |
| macOS Apple 芯片 | `seal-office-2.8.2-macos-arm64.dmg` | 231,643,739 | `70bde0ea562bd3097de1eddcec24e080ccb562c39b56d3554078933d408e2eb4` |
| macOS Intel 芯片 | `seal-office-2.8.2-macos-intel.dmg` | 238,243,524 | `7d315766301357355af13fa5fbfbd0c1024075b2e44d8cad3daa9f5621531f89` |
| Android APK | `seal-office-2.8.2-android.apk` | 56,477,913 | `8be3908fcc0b320e1af0e029ae71087991b41a22736bfc71d7e0328920b92b77` |
| HarmonyOS HAP | `seal-office-2.8.2-harmony.hap` | 74,922,291 | `90880db9ec7246f50e5ae939186c62a92c5d9ea6b64b7835569cb714d33519b8` |
| HarmonyOS App Pack（仅上架） | `seal-office-2.8.2-harmony.app` | 45,242,553 | `0fed1a5c7788849786610c5bfe90f85ad0f2631a3b3fad24a9532772c0864581` |
| Web 静态包（仅部署网页版） | `seal-office-2.8.2-web.zip` | 35,181,037 | `a13d4cc400ef83d62d5feb8659c07eba01a7a114c30bba0ea613bad7c715688e` |

`release/v2.8.2/SHA256SUMS.txt` 只收录六个发行渠道包；MSIX、App Pack 与 Web 包记入 `artifacts.json`，不进后台、官网与发行页。Windows 与 Linux 两包由同一次构建产出，`app.asar` 分别为 `149f4be7ff5ce03dd0db2804b92db22c746789e51756d85729ed1c894902da50` 与 `91d992595da6e6ad7318d5dfa6055e0361cfc23ad825a259eee4145f04923db3`。

## 三、测试与成品校验

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 通过 |
| 渲染层回归 | `npx vitest run` | 350 个文件、3,211 项通过、2 项跳过；首轮 1 项失败为云空间英文映射未同步（见下） |
| 界面语言审计 | `npx vitest run src/i18n/interfaceLanguage.test.tsx` | 修正映射后 22 项全部通过 |
| 主进程回归 | `npx vitest run --config vitest.main.config.js` | 135 个文件、1,331 项通过 |
| 打包脚本测试 | `npm run test:packaging` | 50 项与 11 项全部通过 |
| 桌面成品静态校验 | `node scripts/verify-desktop-artifacts.cjs` | Windows 与 Linux 各核对 623 个完整性文件，均与最终工作区构建一致 |
| MSIX 校验 | `python scripts/verify-msix-package.py ... --version 2.8.2.0` | 通过：身份 `45C56666.seal-office`、版本 2.8.2.0、x64，两处显示名 `seal-office` |
| DEB 校验 | `python scripts/verify-deb-artifact.py` | 通过：ar 结构、控制信息、转换依赖、ELF 与 `app.asar` 一致 |
| HAP 校验 | `node scripts/hap-check.mjs` | 通过：身份、2.8.2/20802、ZIP CRC、内置编辑器与字库资源一致 |
| 鸿蒙双签名 | hap-sign-tool `verify-app` | App Pack 与 HAP 分别验签通过 |
| Windows 成品运行验收 | `scripts/verify-windows-release.ps1` | `first` 21 项、`repeat` 11 项、`confirm` 32 项全部通过 |
| 后端测试 | `mvn test`（seal-server） | 179 项通过 |
| 官网测试 | `node --test website/tests/*.test.mjs` | 21 项通过 |

运行验收前补齐了本机缺失的 `.upgrade-private/format-samples/verify.doc`（用成品自带运行时转出的真实 MS Word 97 二进制样例），并清除了会话内的 `ELECTRON_RUN_AS_NODE=1`：该变量会让 Electron 以 Node 模式启动，成品看似闪退，与本包无关。

## 四、本轮源码修复

- `main/update/updater.js` 的更新平台判定接受 `arch`，darwin 按 arm64/x64 返回 `macos-arm64` 与 `macos-intel`；主进程与渲染层测试改为按芯片覆盖两条链路。
- 英文界面残留的中文“旧内容”改为 `previous content`，并同步云空间配额与清空停用说明的英文映射。
- 服务端 `ReleaseService` 的更新平台加入两个芯片平台，`UpdatesController` 对旧 `macos` 查询返回 410 与中文引导；`/v1/nodes/{id}/versions` 固定返回空列表，历史版本行与对象仍按只保留当前内容的策略清理。
- 后端 4 个仍断言“历史版本列表可查”的测试改为断言接口返回空、存储层只留当前版本，`mvn test` 179 项通过。

## 五、后端部署与后台发布

- `node scripts/deploy-backend.cjs` 部署完成，发布标识 `20261201074208-d82852`，jar 摘要 `7f94375104f2ab0842ed7319a8b71db9e010bc54dc026155541ddd2e9a0be135`，服务 active、本机与公网接口 200。
- `python scripts/publish-backend-update.py --previous 2.8.1` 发布六个平台，逐平台完成：上传字段校验、匿名公开下载全字节 SHA-256 复核、2.8.1 查询返回 `hasUpdate: true` 且版本为 2.8.2、2.8.2 查询返回 `hasUpdate: false`。

| 平台 | 附件地址 |
| --- | --- |
| windows | `https://seal.xingmasoft.com/api/v1/release-assets/d88321bc-daae-43a7-a7d4-bed987bd49b8/seal-office-setup-2.8.2.exe` |
| linux | `https://seal.xingmasoft.com/api/v1/release-assets/3c2a0ab9-4208-4bfd-ba8f-e9b42dca85dd/seal-office-2.8.2-amd64.deb` |
| macos-arm64 | `https://seal.xingmasoft.com/api/v1/release-assets/ae30bc2f-e694-452a-ba56-df8282268b93/seal-office-2.8.2-macos-arm64.dmg` |
| macos-intel | `https://seal.xingmasoft.com/api/v1/release-assets/782adfbe-863c-4320-b34d-ff3efe5f5849/seal-office-2.8.2-macos-intel.dmg` |
| android | `https://seal.xingmasoft.com/api/v1/release-assets/6be2ed5d-01b6-4132-8984-ecea65e80825/seal-office-2.8.2-android.apk` |
| harmony | `https://seal.xingmasoft.com/api/v1/release-assets/cd726b3c-3a0d-4958-9fab-2dd4b5b49770/seal-office-2.8.2-harmony.hap` |

后台管理员口令与 `.upgrade-private/admin-access.json` 旧值不一致（数据库有一条 2026-11-26 21:20 的改密覆盖记录），本轮按用户提供的当前口令恢复登录并更新本机凭据文件。

## 六、官网下载区

- `website/index.html` 首屏改为“最新版 v2.8.2”，Windows、macOS 两种芯片、Linux、安卓、鸿蒙六个入口全部切换到 2.8.2 自有服务器附件地址。
- `node scripts/update-website.cjs` 发布标识 `20261201075026-ebac0cd4`，原官网 `20261128171455-382d9cf8`。
- 线上验收：首页 200 且显示 v2.8.2；六个入口 HEAD 200，Content-Length 与本地一致、ETag 等于本地 SHA-256；`/admin/`、`/office/`、`/share/`、`/api/v1/capabilities` 均 200。明细见 `website-downloads.json`。

## 七、仓库发行页

- 标签 `v2.8.2` 已推送到 GitHub 与 GitCode（提交 `6345a13`）。
- `python scripts/publish-current-release.py` 将六个发行包与 `SHA256SUMS.txt` 发布为两个仓库的最新发行版，各 7 个附件；MSIX、App Pack 与 Web 包不入发行页。
- GitHub：<https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.8.2>
- GitCode：<https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.8.2>

## 八、限制与未完成项

- 服务端 `versions`、`team_versions` 表与历史版本下载/删除接口仍在，本轮完成“客户端入口移除、当前内容落库与迁移、列表接口固定返回空”，表结构收尾属后续阶段。
- macOS 安装包由 GitHub Actions 隔离构建产出并采用临时签名，未做 Apple 开发者签名与公证，首次打开可能需要在“系统设置 → 隐私与安全性”中允许。
- Android 与 HarmonyOS 未在真机安装；HarmonyOS Release Profile 只能经 AppGallery（含测试渠道）安装，HAP 直接 `hdc` 安装需要含设备 UDID 的调试 Profile。App Pack 尚未上传 AppGallery。
- 在线网页版 `/office/` 未重新部署，Web 包已作为成品归档；本机缺少 `scripts/deploy-web.py` 所需的 `web-deployment` 凭据目录。
- 渲染层首轮全量回归出现的 1 项失败为云空间英文映射未同步，已修复并单文件复跑通过；未再整轮重跑（单轮约 2 小时）。
