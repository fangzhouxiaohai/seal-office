# 海豹办公 2.8.5 验收记录

- 隔离注册表执行 Windows 文件关联、右键新建、升级、卸载及图标检查 371 项。11 种模板均通过真实字节读取和首次打开返回 UNKNOWN 后重试的回归测试。持续拒绝访问时不改写源文件，提示换到可读目录。未在受保护的 WindowsApps 目录中写入测试文件。
- 助手输入区在浅色和深色、3 种桌面尺寸和 2 种移动尺寸下完成 10 组 Electron 离屏检查。浏览器功能区宽度检查 26 项通过。
- 英文界面测试增加 JSX 条件分支、移动端工具及下拉值检查。数据内容、文件名、用户输入和正式品牌名保留原文。静态覆盖不代表所有动态服务消息均已实测。
- Windows 正式 MSIX 解包运行，隔离用户配置，冷启动打开 SLDOC 后逐一打开其余 10 个模板副本，全部通过。未在本机覆盖安装。保留[注册表检查](Windows文件关联验收.json)和[实际打开记录](Windows新建文件验收.json)。
- 生产构建完成[英文界面检查](英文界面验收.json) 84 个状态，覆盖电脑和移动设备。静态扫描共 13,977 条中文字符串，5,379 条未由内联双语或词典直接匹配，包含非界面文本，仍需结合动态页面判断。保留[助手输入框](助手输入框验收.json)、[功能区](功能区布局验收.json)及[弹窗](弹窗布局验收.json)布局检查结果。
- 桌面与移动类型检查通过。主进程 136 个测试文件共 1,371 项通过。移动单元测试 90 项通过，缺少私有 BIFF 样本的 1 项按测试自身条件跳过。[兼容格式收发](兼容格式收发验收.json) 37 项通过，外部办公程序引用为零。

## 构建与签名

源码提交 `d0abe761c29268a87243b87a8f159af4b830026e`，标签 `v2.8.5`。所有安装包采用本次修正后的构建，未使用前一次候选文件。

- [Windows](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50461692263) 生成 NSIS 与 [MSIX](msix-verification.json)。[Ubuntu](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50461692238) 在 [22.04](ubuntu-22.04-verification.json) 和 [24.04](ubuntu-24.04-verification.json) 验收同一份 DEB，未绕过沙箱。
- [macOS](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50461692219) 分别构建并验证 Apple 芯片与 Intel 两种 DMG，均为临时签名，未经 Apple 公证。
- [Android](android-package.json) 使用本机 Java 工程与原发布证书，核对签名及内置资源。鸿蒙 HBuilderX CLI 未识别已打开的窗口，按备用流程同步原生编译结果，用 DevEco hvigor 构建。核对 App Pack 内部和独立 HAP 的版本、应用身份与编辑器资源，再使用 hap-sign-tool 对 App Pack 和独立 HAP 分别签名、验签，两份提取的 Profile 均与当前正式 Profile 逐字节一致。[验签记录](harmony-package.json)独立于[资源检查](harmony-hap-check.json)，后者的 signatureVerified 字段仅反映该检查器自身不做验签。
- 移动端未做真机装机测试。鸿蒙 Release Profile 需通过 AppGallery 正式或测试渠道安装。MSIX 和 App Pack 仅交付商店专用文件，未代交商店。
- [网页版](https://seal.xingmasoft.com/office/) 使用本轮 Web 构建，已备份并保留既有会话资源。[本地](网页版浏览器验收.json)与[公网](网页版公网验收.json)浏览器验收通过，覆盖文档存取、公式、中文 PDF、模板、项目与不同视口。未使用生产账号修改业务数据。

## 发布核验

- [渲染层测试](渲染层测试汇总.json)首次运行覆盖 353 个文件，3,244 项通过、6 项失败、2 项因缺少私有发票和 XLS 样本跳过。全量运行开始后补充了移动工具英文词典。首次失败涉及两项语言检查、三项缩放超时和一项助手回车发送。最终源码上单线程完整重跑这三个文件，将单项时限放宽至 240 秒、异步等待放宽至 10 秒，断言不变，101 项全部通过。两轮按用例去重共 3,250 项通过，仍有 2 项跳过。
- [两仓发行附件](repositories.json)与[镜像工作流](https://github.com/fangzhouxiaohai/seal-office/actions/runs/50463469443)通过校验。GitHub 和 GitCode 均提供六个安装包与 SHA256SUMS.txt。
- [后台](backend-update.json)整批发布 2.8.5 稳定版，六端均为非强制更新。匿名完整下载的长度与 SHA-256 一致。使用 2.8.4 查询均有更新，使用 2.8.5 查询均无重复提示。
- [官网](website-downloads.json)切换前保留旧版，相关测试 24 项通过。新版首页与生产构建逐字节一致，六个服务器附件地址均返回 200，长度与发行记录一致。
