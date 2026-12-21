# 海豹办公本机任务 v1

Windows、macOS 和 Linux 桌面端新增单次文档处理入口。配套客户端和实例见 [seal-office-skill](https://github.com/fangzhouxiaohai/seal-office-skill)。普通启动不注册自动化通道。此入口不提供远程控制、窗口接管、任意菜单调用、脚本执行或磁盘文件路径参数。

## 调用过程

1. 技能创建独立临时用户目录，生成 32 字节随机值，以小写十六进制通过子进程环境变量 SEAL_AUTOMATION_NONCE 传递。使用 --seal-automation-v1 和 --user-data-dir 启动受信任的本地桌面程序。主进程立即删除对应环境变量。
2. macOS 和 Linux 使用私有临时目录下的 task.sock，目录须归当前用户所有且不向组或其他账户开放。Windows 主进程建立一个命名管道，名称为 seal- 加上述十六进制字符串的 SHA-256 小写摘要。技能在写入之前通过 GetNamedPipeServerProcessId 核实子进程 PID。每个管道只处理一个连接和一个请求。
3. 请求和响应各为一行 UTF-8 JSON，以 LF 结尾。请求包含 version（1）、nonce、format，以及编辑任务所需的 steps。format 为 capabilities 时只返回命令表。输入文件用 data 传递标准 Base64，合并 PDF 使用 append 传递第二份文件。禁止额外字段。响应校验 nonce 和 ok，错误见 error，成功时读取 catalog 或 summary、可选 warnings 与 data。只读任务不返回文件。
4. Word、表格与演示使用独立沙箱页面，只有取任务与提交结果两个 IPC 调用，校验来源窗口、主帧和本地页面。页面限制资源加载、权限、导航、弹窗和下载。PDF 直接调用主进程 PDF 工具。任务完成后进程退出，技能清理临时配置。
5. 主进程 45 秒超时，客户端 55 秒兜底。编辑后 Office 文件须通过内置读取器回读。客户端在输出目录内暂存并在 Windows 用不覆盖重命名、在 Unix 用独占硬链接提交结果。失败时保留原件。

## 限制与验证

输入合计和输出各 8 MiB，步骤最多 200 个。Office 压缩包按目录声明检查 4000 个条目和 64 MiB 展开量，拒绝已识别的宏、签名、ActiveX 和嵌入文件。表格沿用工作簿保护与验证检查。只接受限定的公式函数。当前接口不保证复杂排版、PDF 页外信息或数字签名无损保留，不能代替恶意文件检测。同一 Windows 账户下的其他进程及所选程序、技能源码均属于本机信任边界。

运行 npm run test:main -- main/automation、npm run typecheck 和 npm run build。在配套技能仓库设置 SEAL_OFFICE_SOURCE 后运行 python tests/native_e2e.py。测试创建临时文件并用独立读取器核对结果。
