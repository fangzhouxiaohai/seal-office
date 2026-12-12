# 仓库打包命名规则

- 按用户最新要求，今后的发行包文件名统一使用英文 `seal-office` 前缀。版本号使用当前项目版本，不因命名变更修改版本、应用 ID 或签名。
- 统一命名模板见 `build/artifact-names.json`：Windows NSIS 为 `seal-office-setup-${version}.exe`，Windows 便携包为 `seal-office-${version}-portable.exe`，Ubuntu DEB 为 `seal-office-${version}-amd64.deb`，Web 为 `seal-office-${version}-web.zip`，Android APK 为 `seal-office-${version}-android.apk`，HarmonyOS HAP 为 `seal-office-${version}-harmony.hap`。
- 从本轮后续打包起，Windows 只生成 NSIS 安装程序与微软商店 MSIX，不再生成或上传便携版；便携包命名模板仅供历史归档识别。
- Android / HarmonyOS 云服务返回的原文件名不由本仓库控制；下载后校验并以以上英文名归档，不修改包内应用身份、签名或内容。不把云打包源码快照称为已生成的 APK / HAP。新版安卓正式安装包只由仓库根目录 `android-studio/` 的 Java 工程本机打包；原 HBuilderX 安卓工程仅保留作历史源码，不用于新版 APK 构建。
- Android 云打包源码 ZIP 和解压后的文件总大小均不得超过 60,000,000 字节。分别构建、检查、冻结 Android / HarmonyOS 源码后使用 `mobile/scripts/archive-source.mjs` 归档，拒绝混用平台资源；源码 ZIP 使用 `seal-office-${version}-android-cloud-source.zip` / `seal-office-${version}-harmony-cloud-source.zip`。
- 本机移动工作源码位于 `mobile/`，安卓 Java 工程按用户最新要求保留在仓库根目录 `android-studio/`，旧 HBuilderX 工程保留在 `android-mobile/`，鸿蒙源码位于 `harmony-mobile/`。各工程只保留一个明确入口，不再新建重复源码目录。旧云打包源码 ZIP 仍放在当前版本 `release/v<版本>/mobile-web/`，其解压项目本身须与 ZIP 一致；Java 工程不属于该 ZIP。构建缓存不得混进交付源码，历史报告和远端历史发行保留。
- 工作过程中生成的临时脚本、测试目录、源码暂存、解包副本和编译缓存，应在完成核验及正式归档后及时删除。只保留正式交付物、必要验收记录和用户原始文件；临时目录不得留作额外打包入口，不删除应用数据、签名凭据或用户未授权清理的文件。助手悬浮球在 Android / HarmonyOS 与桌面均使用海豹办公 Logo，移动端不能回退到通用星光图标。
- 自 2.3.0 起，HarmonyOS 每次同时交付已签名 App Pack（`seal-office-${version}-harmony.app`，AppGallery 上架）和已签名 HAP（`seal-office-${version}-harmony.hap`，用于直接安装），由 `npm --prefix mobile run pack:harmony` 本机打包并用 DevEco Studio 的 hap-sign-tool 分别验签；只有 Release Profile 时须注明 HAP 只能经 AppGallery（含测试渠道）安装，直接 hdc 安装需含设备 UDID 的调试 Profile。
- HarmonyOS 已签名 App Pack 使用 `seal-office-${version}-harmony.app`，仅用于 AppGallery 上架，是商店容器而非终端用户可安装包，**不上传到仓库发行页**，也不对外分发；仓库发行附件只需可安装的 `seal-office-${version}-harmony.hap`。外层 App Pack 签名与内层 HAP 签名分别验证，不能把未独立签名的内层 HAP 当作可安装发行包发布。
- 程序界面、`productName`、Windows 内部主程序、安装目录与桌面快捷方式继续使用中文名“海豹办公”；Linux 原有 `sealoffice` 启动命令与应用身份保持不变。英文发行文件名不扩散到界面显示名。
- 微软商店 MSIX 清单中的 `Package/Properties/DisplayName` 和 `Application/VisualElements/DisplayName` 必须使用已保留的商店名 `seal-office`，商店身份及签名不变。
- 历史报告、归档和旧版本验收脚本保留原记录；新增发行使用新规则，不回写历史文件名或历史校验值。

# 本机正式签名材料

- 海豹办公正式签名目录固定为 `D:/seal-office-signing/`。Windows 新会话先查这里。安卓使用其 `android/` 内的原发布密钥库，沿用已验收的证书和别名。
- 鸿蒙使用 `harmony/seal-office-release-20261023.cer`、`harmony/seal-office-release-20261023Release.p7b`、`harmony/seal-office-release.p12`，私钥别名为 `sealoffice-release`。材料缺失时停止签包并说明缺什么。禁止使用 `harmony/legacy/` 或 `.upgrade-private/harmony-signing/` 根目录的旧主体证书与 Profile。两个主体可有相同包名和公钥，本地验签通过仍须核对提取出的 Profile。
- `pack:harmony` 将 App Pack 和 HAP 的验签提取结果逐字节比较当前发布 Profile。其他机器可用 `SEAL_SIGNING_ROOT` 指定同一套签名材料的目录。使用命令行备用打包时也要做相同比较。
- AppGallery 提交专用文件使用 `release/v<版本>/appgallery/app-harmony-release-signed.app` 的构建输出名称。英文版本名仅作内部归档。商店包、密钥库、签名材料和密码均不提交 Git，也不上传仓库发行页。

# 发行渠道清单

- 管理后台版本更新、官网下载入口、GitHub 与 GitCode 发行页，三类渠道只发布以下 6 个端：
  1. Windows 安装版（NSIS 安装程序，`seal-office-setup-${version}.exe`）
  2. Ubuntu（DEB，`seal-office-${version}-amd64.deb`）
  3. macOS Apple 芯片（`seal-office-${version}-macos-arm64.dmg`）
  4. macOS Intel 芯片（`seal-office-${version}-macos-intel.dmg`）
  5. Android（APK，`seal-office-${version}-android.apk`）
  6. HarmonyOS（已签名 HAP，`seal-office-${version}-harmony.hap`）
- 微软商店 MSIX 是商店专用发布包：每次发版仍须构建、验收并交付商店上传，但不上管理后台版本更新、不上官网下载入口、不上仓库发行页。
- HarmonyOS App Pack 是 AppGallery 上架容器：仍须构建、签名、验签并交付上架，但不上管理后台版本更新、不上官网下载入口、不上仓库发行页；上述渠道只放独立签名的 HAP。
- Web 构建包只用于部署网页版，不进入管理后台版本更新、官网下载入口和仓库发行页。
- macOS 通用 DMG 不再作为独立发布平台；官网和仓库发行页分别提供 arm64 与 intel 两个 DMG，客户端自动更新按芯片查询对应平台（2.8.2 实现）。
- 发布清单收窄不等于减少构建产物。每次发版仍生成 Windows NSIS、MSIX、DEB、macOS arm64/intel DMG、Android APK、HarmonyOS HAP 与 App Pack、Web 构建包；发布时只从构建产物中取上述 6 个。
- 历史发行记录、历史附件和历史验收报告保留，不回写；新版本从本清单执行。

# Git 分支规则

- 本仓库永久只使用 `main` 主分支。任何开发、提交、合并、打标签和推送都必须在本地 `main` 上完成，禁止创建或切换到其他开发分支，禁止向非 `main` 分支推送。
- 默认拉取来源为 GitHub 的 `main`。开始工作先执行 `git fetch github main`，再按需执行 `git fetch origin main` 和 `git fetch gitcode main` 核对双仓库；将本地 `main` 快进或在 `main` 上合并到最新状态，不通过创建分支绕行。
- 两个用户管理的仓库固定为 GitHub 和 GitCode，目标分支始终是各自的 `main`。完成本地提交后同步执行 `git push github main` 与 `git push gitcode main`，需要兼容旧远端别名时才推送 `origin`，并确保它仍指向 GitHub 的 `main`。
- 整理仓库时核对两个远端的所有分支和提交 ID。确认其他远端分支的提交已经包含在 `main` 后，按已核验的提交 ID 使用显式租约删除 GitCode 和 GitHub 上不再使用的分支；发现新增提交先抓取并在 `main` 上合并。推送后重新列出两个远端分支，确认仅保留 `main`，并核实默认分支为 `main`。

# 打包目录与视频更新规则

- 官网的客户端安装包下载入口固定使用自有服务器 `https://seal.xingmasoft.com/api/v1/release-assets/` 的已上架附件地址。每次 macOS 发版必须同时提供当前版本的 Apple 芯片和 Intel 两个独立 DMG 下载入口，文件名分别为 `seal-office-${version}-macos-arm64.dmg` 和 `seal-office-${version}-macos-intel.dmg`。两份包均须验收并同步上传两个仓库发行页。客户端后台更新按芯片查询对应架构的 DMG，不再依赖通用 DMG。

- `release/` 顶层只保留 `promo/` 和当前 `package.json` 版本对应的 `v<版本>/` 一个版本目录。每次打包前执行 `npm run release:prepare`，清理本机旧版本产物目录；远端历史发行和仓库历史验收报告保留。
- EXE 安装包、MSIX、DEB、Web ZIP、移动云打包源码 ZIP 与校验文件放在 `release/v<版本>/`；安卓 Java 工程位于仓库根目录 `android-studio/`，工作源码及旧安卓、鸿蒙源码分别位于 `mobile/`、`android-mobile/` 与 `harmony-mobile/`。不得把安装包或额外平台目录放在 `release/` 顶层。发行包统一英文 `seal-office` 前缀。
- 介绍视频仅在用户明确要求制作视频时生成。常规程序更新、打包和发版不再强制制作或重制视频；没有明确指令时不生成、不上传、不为缺少视频阻塞发布，也不因此推迟交付。
- 收到明确制作指令时，交付横版 PC 1920×1080 与竖版 Android 1080×1920 各一条，存入 `release/promo/`，文件名包含当前版本；清理旧视频及过期音轨、字幕、封面和录制中间件，不继续交付旧功能画面。
- 按需制作的视频展示当前版本实际界面与已验证功能；配音、字幕和功能文案同步更新，记录素材来源、构建版本与 SHA-256。用手机尺寸录制 Android 布局；模拟原生宿主或浏览器素材须如实标注，不声称已完成 APK 真机验收。完整解码、画幅、音轨、字幕、时长和代表性画面检查通过后才交付。
- 按需制作的视频必须展示具体操作用法与执行结果，配鼠标点击圆环、逐字输入和当前目标区域的紫色光晕轮廓，不能用静态截图轮播替代操作录像。音频沿用 2026-10-23 试听确认的 `zh-CN-XiaoxiaoNeural`、语速 `+5%`、音调 `+4Hz`（原样音 `D:/yewu/女声配音试听.mp3`），不得自行回退到其他音色；用真实编辑器与隔离演示资料录制，标注层不拦截输入，不伪造功能结果。
- 可重复流程见 `docs/打包规范.md`。制作入口为 `npm run promo:build`，读取当前版本和最新分镜，禁止复用旧版本宣传脚本中的固定版本配置；未收到明确制作指令时不执行。
