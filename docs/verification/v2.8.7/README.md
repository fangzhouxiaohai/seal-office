# 海豹办公 2.8.7 验收记录

[升级计划](../../../2.8.7升级计划.md) · [新版特性](../../release-notes/v2.8.7.md) · [操作清单](automation.json)

## 编辑器和技能

桌面构建对应 `8fec5cc`，技能对应 [f6883de](https://github.com/fangzhouxiaohai/seal-office-skill/tree/f6883dee4809cde0592afa90d4a15ab06b27c2e2)。移动和 Web 构建采用 `b138d40`，其后的桌面修复涉及 XLSX 单锚点写出。主进程 661 项、渲染层 172 项及技能单元测试 7 项通过。

在技能仓库安装 requirements.txt 所列依赖，设置 SEAL_OFFICE_SOURCE 指向完成构建的本体，或设置 SEAL_AUTOMATION_EXE 指向受信任的可执行文件。运行以下命令，Linux 无桌面环境时分别在命令前加 `xvfb-run -a`。

```sh
python tests/operations.py
python tests/native_e2e.py
```

逐项测试先比较运行时目录与测试清单，再启用独立编辑器执行每项操作，用独立读取器检查输出与关键属性。DOCX 26 项、XLSX 40 项、PPTX 36 项、PDF 13 项。Windows 运行 MSIX 解包后的程序，Ubuntu 和两种架构的 macOS 由[技能工作流](https://github.com/fangzhouxiaohai/seal-office-skill/actions/runs/50967754036)运行源码构建。测试范围为本机编辑接口，未逐页做像素对照。桌面 GUI 控制仍限 Windows。

本机安装的技能还编辑了 python-docx、openpyxl、python-pptx 和 pypdf 生成的文件，回读检查图片和表格、公式、空行、旋转和裁剪框，核对原件哈希不变。

- 严格读取器原先可能丢失 XLSX 图片，已移除单单元格锚点的无效 editAs 属性。技能只为可核对图像字节、位置和尺寸的单图工作簿额外保留图片替代文本。
- 在 macOS 上复现过监听尚未就绪时连接被拒绝。现在只在发送前重试连接，并用延迟就绪场景回归。Windows 曾因临时输出目录不存在导致三项对齐测试失败，改用独立临时根目录重新全量运行。
- 文字和表格的图表是图片，透视汇总是独立结果表，不支持刷新 Excel 原生透视缓存。演示支持原生图表和表格。PDF 可视替换保留底层文本，不能用于脱敏。复杂第三方内容仍需核对，遇到无法保真的对象应保留原文件。

## 构建与发布范围

- [Windows](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50966079205) 的 [MSIX](msix-verification.json) 供商店提交，对外提供 NSIS。[Ubuntu 22.04](ubuntu-22.04-verification.json) 和 [24.04](ubuntu-24.04-verification.json) 分别验收 DEB。[两种架构的 DMG](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50966079241) 使用临时签名，未经 Apple 公证。
- [Android](android.json) 使用 Java 工程正式签名。历史 HBuilderX 源码快照为 69,361,232 字节，超出 60,000,000 字节限制，未归档为安卓云打包 ZIP。正式 APK 不依赖该快照。
- 鸿蒙核验[资源](harmony-resources.json)和[两份独立签名](harmony-signatures.json)，与正式 Profile 逐字节比对。App Pack 仅供 AppGallery 提交。Release Profile 的 HAP 需通过 AppGallery 渠道安装。移动端未进行实体设备验收。
- [Web 本地](web-local.json)及[公网](web-public.json)检查版本和资源。后台、官网及仓库只分发 Windows、Ubuntu、macOS 双架构、Android、HarmonyOS 六个客户端。仓库另附 SHA256SUMS.txt。

## 线上核验

2026 年 12 月 22 日，[六端更新查询](backend-update.json)确认 2.8.6 可以选择升级，2.8.7 不再提示更新。匿名下载全部六个文件，大小和 SHA-256 均与本地归档一致。[官网](website-downloads.json)通过 24 项自动测试，部署后逐项核对链接、HTTP 状态和大小。

[仓库核验](repositories.json)记录两个发行页的标签和七个附件。GitHub 比对服务端摘要，GitCode 逐个下载比对摘要。发行标签固定指向桌面构建提交，官网和报告随之后的主分支提交同步。[技能发行页](https://github.com/fangzhouxiaohai/seal-office-skill/releases/tag/v2.8.7)单独提供源码。
