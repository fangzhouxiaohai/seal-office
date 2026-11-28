# 海豹办公 2.8.1 打包与发布验收

本记录覆盖 2.8.1 各端成品构建、静态与成品验收、后台发布、官网下载与仓库发行结果。数值均来自本机命令输出、后台接口与已归档报告，未做估算。

## 一、构建环境

| 项 | 值 |
| --- | --- |
| 操作系统 | Windows 11（10.0.22631） |
| Node.js | 24.21.0 |
| Java | 17.0.20.1（`JAVA_HOME=E:\Applications\UserPrograms\Java17`） |
| Android SDK | `E:\Applications\Android\Sdk`，build-tools 36.0.0 |
| HBuilderX | 5.34（`D:\HBuilderX`） |
| DevEco Studio | `E:\DevEco Studio`（hap-sign-tool、hvigor 6.26.8） |
| 签名材料 | `D:\seal-office-signing`（安卓密钥库、鸿蒙 p12 与 Profile，不入库） |
| macOS 构建 | GitHub Actions `macos-15` 与 `macos-15-intel`，运行 [46164730783](https://github.com/fangzhouxiaohai/seal-office/actions/runs/46164730783) |

版本号统一为 2.8.1，移动构建号 20801；应用身份、桌面中文显示名“海豹办公”、安卓包名 `com.sealoffice.mobile` 与既有证书指纹 `53b13e1c76a826eb15879061e8840d9bc051156ff9ed33530339f444cd3997ad` 均未改变。

## 二、成品清单

| 平台 | 文件 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| Windows 安装程序 | `seal-office-setup-2.8.1.exe` | 572,284,287 | `cc8bbb984b351b1815266783979a04955b35ed24cebdec048bc33a3439913473` |
| 微软商店 MSIX | `seal-office-2.8.1-microsoft-store-x64.msix` | 806,458,834 | `a5911868f30b912684c535627239da0b13f862c4571f0bb82c8435e7bebfd700` |
| Ubuntu DEB | `seal-office-2.8.1-amd64.deb` | 154,901,464 | `ce5f75c7d16f258fa937a604bb210230dfee164b8da054d50d14aae1936ffda6` |
| macOS 通用更新包 | `seal-office-2.8.1-macos.dmg` | 453,382,632 | `5feeff7bfbb3259ef6f40818038c5dc34f35a5cd80a691d4b08df1bb3688f0f2` |
| macOS Apple 芯片 | `seal-office-2.8.1-macos-arm64.dmg` | 231,644,046 | `7149f137950788e6b10a8af4b138102b3145f397f97899235dd56aff84c563ca` |
| macOS Intel 芯片 | `seal-office-2.8.1-macos-intel.dmg` | 238,245,355 | `be8e8ca62f36079aaf4faf80399bfacad72c21d08253edf346c7985fad0b6d25` |
| Web 静态包 | `seal-office-2.8.1-web.zip` | 52,450,850 | `3eebeccd1c60f205aaeac0b24473ffdd09241c9b526983dcced4cca39c1946e7` |
| Android APK | `seal-office-2.8.1-android.apk` | 56,478,693 | `9d31e5bd74495700f559f912f5b293e00f8b1a9a41e805b80ce752b9b2dfe045` |
| HarmonyOS HAP | `seal-office-2.8.1-harmony.hap` | 74,922,275 | `71e1be9d6a54afb8e77b87a577dbca436107a74c0912ce295b587f27521c59bf` |
| HarmonyOS App Pack（上架专用，不对外分发） | `seal-office-2.8.1-harmony.app` | 45,243,204 | `4f57edb6e6bd5fdacb4f7d54dc1cda2c8e7b2d100ea13d0a6f84a02f931296a4` |

`release/v2.8.1/SHA256SUMS.txt` 收录九个对外发行文件；App Pack 按规范只留在本机与验收记录，不上传仓库发行页。

## 三、测试与静态校验

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 通过 |
| 渲染层回归 | `npm run test:run` 第一部分 | 350 个文件、3,212 项通过、2 项跳过 |
| 主进程回归 | 同上第二部分 | 135 个文件、1,327 项通过 |
| 打包脚本测试 | 同上第三部分 | 11 项通过 |
| 桌面成品静态校验 | `node scripts/verify-desktop-artifacts.cjs` | Windows 与 Linux 两包各核对 623 个完整性文件，均与最终工作区构建一致；Windows `app.asar` `9fc312e7…`，Linux `c983e598…` |
| MSIX 校验 | `python scripts/verify-msix-package.py ... --version 2.8.1.0` | 通过：身份 `45C56666.seal-office`、发布者 `CN=F6431C2A-EA55-468A-89D8-890511FCADF7`、版本 2.8.1.0、x64，两处显示名 `seal-office`，可执行文件 `海豹办公.exe`，块映射与 265 个外部资源一致 |
| DEB 校验 | `python scripts/verify-deb-artifact.py` | 通过：ar 结构、控制信息、转换依赖、SUID 沙箱回退、ELF 与 `app.asar` 一致 |
| HAP 校验 | `npm --prefix mobile run check:hap -- <HAP> --source mobile` | 通过：身份 `com.sealoffice.mobile`、2.8.1/20801、ZIP CRC、内置编辑器 `f9732781…`、完整字库与模板资源一致 |
| 鸿蒙双签名 | DevEco `hap-sign-tool verify-app` | App Pack 与 HAP 分别验签通过；App Pack 内 HAP 名为 `entry-default.hap` 且未签名，符合应用市场分发流程 |
| Windows 成品运行验收 | `scripts/verify-windows-release.ps1` | `first` 阶段 21 项、`repeat` 阶段 11 项、`confirm` 阶段 32 项全部通过（含真实 DOC 读取、写出与重开，CSV UTF-16 往返，完整性 623 项）。`confirm` 单独执行以避开默认程序弹窗的多阶段共享状态 |

明细归档：`desktop-artifacts.json`、`msix-package.json`、`linux-deb.json`、`harmony-package.json`、`windows-runtime-first.json`、`windows-runtime-repeat.json`、`windows-runtime-confirm.json`。

## 四、后台版本发布

- 标准平台命令：`python scripts/publish-backend-update.py --previous 2.8.0 --platform windows --platform windows-store --platform linux --platform android --platform harmony --platform web`，先 `--check` 预检通过。
- 上传并发布六个平台：windows、windows-store、linux、android、harmony、web；macOS 三份附件随后上架，登记 `macos`、`macos-arm64`、`macos-intel` 三条记录。
- 每个平台均完成：上传后字段校验、匿名公开下载全字节 SHA-256 复核、2.8.0 查询返回 `hasUpdate: true` 且版本为 2.8.1、2.8.1 查询返回 `hasUpdate: false`。
- 公开下载地址（附件 ID 由后台生成）：

| 平台 | 附件地址 |
| --- | --- |
| windows | `https://seal.xingmasoft.com/api/v1/release-assets/8fc8aa34-4d28-41c8-ae12-b09fde10456f/seal-office-setup-2.8.1.exe` |
| windows-store | `ms-windows-store://pdp/?productid=9NGPL705R5Z3` |
| linux | `https://seal.xingmasoft.com/api/v1/release-assets/d7e98495-dd3a-4813-8d0c-c8f9f4a84cb4/seal-office-2.8.1-amd64.deb` |
| macos | `https://seal.xingmasoft.com/api/v1/release-assets/4b3afbf8-b503-4145-8e62-abd784e123f3/seal-office-2.8.1-macos.dmg` |
| macos-arm64 | `https://seal.xingmasoft.com/api/v1/release-assets/adc260ae-7431-4813-b479-0fe6ab0eb28d/seal-office-2.8.1-macos-arm64.dmg` |
| macos-intel | `https://seal.xingmasoft.com/api/v1/release-assets/b0d0444a-3cf2-4c40-acd5-fac87cc703f5/seal-office-2.8.1-macos-intel.dmg` |
| android | `https://seal.xingmasoft.com/api/v1/release-assets/cbd9d047-2b6a-4b6e-85a0-3bc6b7ef807f/seal-office-2.8.1-android.apk` |
| harmony | `https://seal.xingmasoft.com/api/v1/release-assets/7b26eb67-a253-4881-b5fa-4a7cf29c85a9/seal-office-2.8.1-harmony.hap` |
| web | `https://seal.xingmasoft.com/api/v1/release-assets/337c10ea-e472-4d85-952f-68f3cd1a156f/seal-office-2.8.1-web.zip` |

明细见 `backend-update.json` 与 `macos-backend.json`。

## 五、官网下载区

- `website/index.html` 首屏改为“最新版 v2.8.1”，Windows、macOS 两种芯片、Linux、安卓、鸿蒙六个入口全部切换到 2.8.1 自有服务器附件地址。
- 官网测试 21 项通过；`npx vite build` 产出 `website-dist/`。
- `node scripts/update-website.cjs` 发布标识 `20261128171455-382d9cf8`，上一版 `20261126163936-86dbec4f`。
- 线上验收：首页 200 且显示 v2.8.1；六个下载入口 HEAD 200，Content-Length 与本地一致，ETag 等于本地 SHA-256；`/admin/`、`/office/`、`/share/`、`/api/v1/capabilities` 均 200。明细见 `website-downloads.json`。

## 六、仓库发布页

- 标签 `v2.8.1` 已推送到 GitHub 与 GitCode（提交 `2bade40`）。
- `python scripts/publish-current-release.py` 将九个安装包/成品与 `SHA256SUMS.txt` 发布为两个仓库的最新发行版，各 10 个附件；GitHub 登记摘要与公开下载 HEAD、GitCode 公开下载全字节 SHA-256 均复核通过。
- GitHub：<https://github.com/fangzhouxiaohai/seal-office/releases/tag/v2.8.1>
- GitCode：<https://gitcode.com/gcw_pGfMiWVg/seal-office/releases/v2.8.1>
- App Pack 不入发行页；明细见 `repository-releases.json`。

## 七、限制与未完成项

- 《2.8.1 升级计划》的全界面中英文切换、外部办公程序依赖移除两项发行阻断项尚未全部完成：界面语言扫描门槛仍为 5,652 条候选，`scripts/check-office-runtime-free.cjs` 仍报 34 个文件、84 处引用。本轮按用户指令先发布已完成的第一轮改造，已知限制见 `docs/release-notes/v2.8.1.md`。
- macOS 安装包由 GitHub Actions 的隔离构建流程产出，工作流把这批产物标记为隔离测试包；本轮按用户指令将其重命名后作为 2.8.1 发行附件。三份 DMG 采用 ad-hoc 临时签名，未经 Apple 开发者签名与公证，未在实体 Mac 上手工安装、Gatekeeper 首次打开和卸载验收。首次打开可能需要在“系统设置 → 隐私与安全性”中选择“仍要打开”。
- Android 与 HarmonyOS 未在真机安装；HarmonyOS Release Profile 只能经 AppGallery（含测试渠道）安装，HAP 直接 `hdc` 安装需要含设备 UDID 的调试 Profile。App Pack 尚未上传 AppGallery。
- Windows 成品运行验收三个阶段全部通过；`confirm` 阶段单独执行，因为同一数据目录连续启动时“将海豹办公设为默认程序”弹窗会再次出现，这是默认程序未真正设置的预期状态，不是成品缺陷。
- 管理后台仅上架 2.8.1 版本记录，未重新部署后端 jar；本轮后端只有版本号变化，无接口或数据结构变更。
- 在线网页版 `/office/` 未重新部署，Web ZIP 已作为发行成品归档；本机缺少 `scripts/deploy-web.py` 所需的 `web-deployment` 凭据目录。
