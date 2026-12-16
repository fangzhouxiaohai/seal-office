# 海豹办公 2.8.4 验收记录

2026 年 12 月 16 日。依据[2.8.4 升级计划](../../../2.8.4升级计划.md)完成三项整改：智能助手输入框始终底部对齐、选区浮窗完整展开、移除外部办公程序依赖并改用内置格式转换。专项实测与能力边界见[整改专项验收](整改专项验收.md)，原始报告见同目录 JSON 文件。

## 测试汇总

- 桌面类型检查通过；移动端类型检查通过。
- 主进程测试 136 个文件、1,359 项通过；新增内置转换模块单元测试 24 项通过。
- 渲染层完整测试 352 个文件、3,248 项中 3,246 项通过、2 项按既定条件跳过、0 项失败；见[渲染层测试汇总](渲染层测试汇总.json)
- 移动端单元测试 91 项中 90 项通过，1 项私有样本用例按既定条件跳过；打包规则 51 项与跨平台校验 11 项通过。
- 转换服务测试 3 项通过，托管服务自检 4 项检查通过。
- 兼容格式收发回归 37 项通过；排版生成 PDF 4 组通过；外部办公程序零引用检查 0 个文件、0 处引用。
- 助手输入框底部对齐 10 组真实渲染通过；选区浮窗 48 组布局用例通过。
- 网页版生产构建本地浏览器验收 7 组 45 项通过，公网部署后 3 组 11 项通过。
- GitHub Actions 在提交 `95b905c` 通过 Windows 候选包、Ubuntu（DEB 构建与 22.04、24.04 安装验收）、macOS 双架构发行包及 Office 格式兼容工作流。

## 各端成品

发行渠道六个端文件与校验值位于 `release/v2.8.4/SHA256SUMS.txt`，其余交付件位于 `release/v2.8.4/SHA256SUMS-商店与网页版.txt`。

| 端 | 文件 | 字节 | SHA-256 | 验收 |
| --- | --- | --- | --- | --- |
| Windows | `seal-office-setup-2.8.4.exe` | 190,325,166 | `af033c8165f6f84ecc8c3a0021edc6f4d7ddfdedf42f2858dbba77cbfef8cdb2` | 远端 Windows 候选构建生成；本轮未执行本机交互安装 |
| 微软商店 | `seal-office-2.8.4-microsoft-store-x64.msix` | 266,313,185 | `b53de35378fc95e4d80d87fd569c79b04b4f070b13cf978e4151effb739f7f78` | 身份、内容、摘要与 ZIP CRC 通过，ASAR 与全新 Windows 构建一致，无外部办公程序资源；见[MSIX 验收](msix-verification.json) |
| Ubuntu | `seal-office-2.8.4-amd64.deb` | 172,365,296 | `d81ac95a7fab7e6ebc368e6be0120cb4b090ebc2188e364a0477b944ebc056c0` | 22.04.5 与 24.04.5 安装启动各 78 项通过，无外部办公程序依赖；见[22.04 报告](ubuntu-22.04-verification.json)、[24.04 报告](ubuntu-24.04-verification.json) |
| macOS Apple 芯片 | `seal-office-2.8.4-macos-arm64.dmg` | 234,163,318 | `5042a82de9c551533b9331ec7a9e8fa98ef9ea2257927758b48079685d65ffa9` | 磁盘映像、架构、临时签名、文件关联、内置字库与隔离副本验收通过 |
| macOS Intel 芯片 | `seal-office-2.8.4-macos-intel.dmg` | 240,741,001 | `66aa1d5558dec2927efa2fc14180af0a14e075c14e5fdedbaaa33a34b12338a0` | 磁盘映像、架构、临时签名、文件关联、内置字库与隔离副本验收通过 |
| 安卓 | `seal-office-2.8.4-android.apk` | 56,841,861 | `7d1bd7745114e09e76127bda659d64541c4610b6bbd3ad3bd565df7fa0bde291` | 本机 Gradle 构建与单元测试通过，构建号 20804，原证书签名、资源与字节校验通过；见[安卓记录](android-package.json) |
| 鸿蒙 | `seal-office-2.8.4-harmony.hap` | 75,913,509 | `0b226216c58a407a29d22ad7a1c6161de980cd340e6543401ebadc0eb651851f` | 正式证书与当前主体 Profile 签名并独立验签，Profile 与发布文件逐字节一致，内嵌编辑器与当前构建一致；见[鸿蒙记录](harmony-package.json)、[HAP 核对](harmony-hap-check.json) |
| 鸿蒙上架容器 | `seal-office-2.8.4-harmony.app` | 45,640,806 | `0e44fe4b914d1a8ccc950af9dc79e4fab7c9a2beb111f1013655ec80c237e04f` | 独立验签通过，内层 HAP 按上架流程保持未签名（2.8.4、20804）；AppGallery 上传候选位于 `release/v2.8.4/appgallery/app-harmony-release-signed.app` |
| 网页版 | `seal-office-2.8.4-web.zip` | 52,929,912 | `51434f6c769b665133832cfca515e5e68babd9a35a5474a5bc48c7db02477453` | 已部署至生产网页版 `2.8.4-web-20261216-182534`，本地浏览器与公网验收通过；见[浏览器验收](网页版浏览器验收.json)、[公网验收](网页版公网验收.json) |
| 文档转换包 | `SealOffice2.8.4-DocumentConverter.zip` | 11,720,679 | `d7c2bafea09af5725febbc29b0f8c651daa8968dbb70020ae3de40b4383935f8` | 内置转换引擎与字体资源归档，格式清单与源文件字节一致，托管服务自检通过 |

macOS 两个 DMG 仍为临时签名，未做开发者公证。鸿蒙 Release Profile 只能经 AppGallery（含测试渠道）安装，本轮未执行实体设备安装，应用市场实际解析结果待上传回读。安卓未执行全部真机覆盖安装。

## 发布与成品

- 管理后台已发布 2.8.4 稳定更新，六端安装包经匿名更新查询与公开下载全量字节校验通过；见[后台更新记录](backend-update.json)。
- 官网六端下载入口已切换至 2.8.4，公网首页与本地构建摘要一致，六个入口 HEAD 返回 200 且字节数一致；见[官网下载记录](website-downloads.json)。
- 两个仓库发行页的附件清单与校验值见[仓库附件记录](repositories.json)。按发行渠道规则，MSIX、鸿蒙 App Pack 与网页版不进入仓库发行页、管理后台版本更新和官网下载入口。
- 生产网页版已部署至 `https://seal.xingmasoft.com/office/`，本地浏览器 45 项与公网 11 项验收通过，主脚本摘要 `05025af5472ac85f5cf6a947de1f143315c1a68094c1744dc50fd5f570c8a502`。

## 未覆盖项

- 未执行实体打印机测试、全部兼容格式逐个无损往返测试、全部设备真机测试和 Windows 安装程序交互安装。
- 旧版二进制与开放文档格式的复杂母版、动画、嵌入对象、宏不执行或回写，复杂版式可能简化并在打开时提示；详见[整改专项验收](整改专项验收.md)。
