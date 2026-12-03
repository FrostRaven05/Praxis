# Praxis 2.0.1

2026-12-04（香港时间），发布源码为 `356c699`。桌面端和移动端更新了界面、任务规划和应用内更新的下载进度显示。

| 平台 | 字节数 | SHA-256 |
|---|---:|---|
| [Windows](https://todo.frostraven05.com/releases/2.0.1/Praxis-2.0.1-windows-x64-setup.exe) | 39,797,776 | `de6cc32a8eaee39d4b91ad5ab96b0204d07a84db1f2d7a1dba04a590c7b804ac` |
| [Android](https://todo.frostraven05.com/releases/2.0.1/Praxis-2.0.1-android.apk) | 46,357,047 | `b848f80ccc60ca05e408d78022f8bba9a8e7c0ce5ef70eee0b6fec703df5abe3` |

Windows 使用隔离标识验证了从 1.0.8 升级后保留任务和备注，以及重启后的数据读取。Android 使用原应用标识、签名证书和递增的 versionCode 10，已校验 APK 中全部 27 个前端文件。Android 真机升级尚未验证。

类型检查和 395 项 TypeScript 测试通过。Rust 的旧 habits 测试目标仍引用本版已移除的接口，无法编译；其余目标的 188 项测试通过。

公网更新接口已返回 2.0.1。Windows 和 Android 安装包完整回下载后的 SHA-256 与上表一致。后端健康检查、数据库完整性检查均通过，部署前后各表记录数一致。
