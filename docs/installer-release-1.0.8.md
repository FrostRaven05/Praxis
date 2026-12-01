# Praxis 1.0.8

2026-12-02（香港时间）发布。源码提交为 `0e46a7d`。

桌面托盘、应用和安装向导使用白凤凰图标。番茄钟保留 12 类离线环境音，每类一条。后端已更新同步标签合并和 AI 请求处理。

| 安装包 | 字节数 | SHA-256 |
|---|---:|---|
| [Windows](https://todo.frostraven05.com/releases/1.0.8/Praxis-1.0.8-windows-x64-setup.exe) | 39,855,643 | `a6c25fd7e9b9b27d577d963578931538ee73b4ad0941aa3201ef9c9969c5b98b` |
| [Android](https://todo.frostraven05.com/releases/1.0.8/Praxis-1.0.8-android.apk) | 46,412,587 | `1b13b730c7b5bb985f650133360100166eacbc60cc443a79ee88f64ce495bb07` |

Android 版本号为 9，使用与 1.0.7 相同的签名证书。已校验 APK 中的前端文件和音轨，未做 Android 真机升级试验。Windows 使用独立应用数据目录验证了从 1.0.7 升级后的任务、备注和重启读取。

类型检查、396 项 TypeScript 测试和 196 项 Rust 测试通过。ECS 使用数据库副本预检候选镜像，切换后数据库完整性检查通过，表记录数与部署前一致。
