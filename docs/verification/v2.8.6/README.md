# 海豹办公 2.8.6 验收记录

## 已发布版本

2026 年 12 月 21 日发布，标签 v2.8.6 对应 178c74b。桌面构建使用 8802a74，后续提交调整移动端按钮位置和安卓资源校验。移动构建号为 20806。

- 编辑器与移动端类型检查通过，护眼相关 4 个测试文件共 81 项通过。浏览器分别按桌面和手机宽度检查文字、表格、演示、PDF，开关可恢复原色，打印模式不应用滤镜。颜色采样见 [护眼模式](护眼模式.json)。
- [Windows](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50770622408)、[Linux](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50770622404) 和 [macOS](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50770622528) 完成构建。Ubuntu 验证覆盖 22.04 和 24.04。两种架构的 DMG 使用临时签名，未做 Apple 公证。
- Android Studio Java 工程生成 APK，核对证书、版本和编辑器资源。旧安卓云打包源码展开为 69,356,838 字节，超过 60,000,000 字节限制，未生成该历史工程的源码归档。
- 鸿蒙使用本机原生工程和正式签名材料构建。资源检查见 [HAP 资源](harmony-resources.json)，该检查不负责签名。另用签名工具分别验签 HAP 和 App Pack 并核对 Profile，见 [签名结果](harmony-signatures.json)。Release Profile 需通过 AppGallery 渠道安装。未进行手机真机安装验收。
- [后台](backend-update.json) 六端稳定更新为非强制更新。验证 2.8.5 有更新和 2.8.6 无更新，逐包匿名下载完整内容并核对 SHA-256。官网测试 21 项通过，[六个下载入口](website-downloads.json) 均为自有服务器地址，状态码和长度正确。官网发布记录为 20261221135751-b69e6bd9，保留上一版供回退。
- [双仓库发行页](repositories.json) 各含六个安装包和校验清单。MSIX 及 App Pack 仅作商店交付，未提交商店。Web 包独立部署，见[本机](web-local.json)及[线上](web-public.json)验收记录。

## 标签之后的兼容性回归

以下变更在 main 上，未写入已发布的 v2.8.6 安装包。运行 `npm run test:main -- main/office`，55 个文件共 610 项通过。

- 空矩形占位符不会单独触发母版图形告警。另测有颜色、真实装饰图形和混合母版，仍保留丢失警告。
- 测试段落默认字号、加粗、斜体、颜色及字符覆盖。用两页十个文本框的样本验证文字回读。
- 标题和正文缺少位置时，按页面实际引用的版式索引及母版类型取值。外部模板样本原先两框纵坐标均为 60，修正后分别为 21.63、126。保存再打开保持位置，空页码占位区不额外生成数字。
- 用本机技能创建兼容副本，在隔离配置的 Windows 2.8.6 中打开并核对[实际显示](兼容副本.png)。这是测试样本。未验证任意外部文件可无损往返。
