# Praxis 1.0.7 安装包发布

日期：2026-11-30。客户端源码提交为 `ab6606f6b41c36d153dc63334c483c021213f415`。

本轮优化桌面首次工作空间读取，减少同步快照和实体别名处理中的重复 SQL 查询；每日视图与项目导航共享工作空间数据。任务列表读取包含备注。同步冲突详情改用模态弹窗，支持 Escape 关闭和焦点返回，重复日安排错误使用中文提示，冲突详情读取失败后自动重试。

| 平台 | 文件 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| Windows x64 | `Praxis-1.0.7-windows-x64-setup.exe` | 172,575,064 | `e45f87f7b1d7809176a4976046c851fad640c1b13f75f7ca89430f2f4af4dbff` |
| Android | `Praxis-1.0.7-android.apk` | 179,676,902 | `2a17d38ea3a47b39264f8678a96af3b5c577c573a0d0c5fed2a7e79d0817f15f` |

Android 保持包名 `com.praxis.mobile`，版本号为 `1.0.7`，`versionCode=8`，非调试构建，最低 Android 7.0。签名验证通过，与既有版本的证书一致：`d3cbcc6d98364ff17ed206963afcd3374ca0031f752dc8d85494d665a42f85f7`。继续使用既有 Android Debug 签名以保持覆盖升级兼容；Windows 继续使用原 NSIS 升级流程，尚未进行发布者代码签名。

## 验证

- 类型检查、395 项 TypeScript 测试和 194 项 Rust 测试通过。
- 桌面与手机手动同步刷新场景通过。桌面场景验证首次只读取一次工作空间、不读取回收站，并验证冲突弹窗、中文错误、Escape 关闭及焦点返回。
- 操作反馈浏览器场景 9 项通过，覆盖瞬时失败恢复、持续失败保留任务和写入响应丢失后的同操作重放。
- Windows 最终发行程序副本从 1.0.6 的隔离数据库升级，保留测试任务和备注；1.0.7 创建任务、手动同步、进程重启及明暗模式主题通过。仅改变副本内嵌应用标识以隔离数据，未覆盖用户安装或数据库。
- Android APK 的版本、签名、ABI、ZIP 完整性通过。72 个包内前端文件与本轮前端构建逐字节一致，未包含私钥或数据库。本轮未进行 Android 实机覆盖安装验收。
- 597 个构建输入摘要从测试到打包后保持一致。首次开发浏览器启动等待超时，随后同一断言重跑通过；Windows 发行程序启动和升级验收均通过。

## 部署和下载

本次发布更新安装包和版本清单，使用现有 API 镜像。发布前备份配置与 SQLite；上传文件和最终发布目录执行完整 SHA-256 校验。公网验收检查版本接口、下载文件长度及名称、前 64 KiB 与本地一致性，以及管理后台桌面和手机布局。

已于香港时间 2026-11-30 23:56 完成发布和公网验收。版本接口返回 `1.0.7`，API 容器健康，浏览器错误为零。发布前后所有数据表计数一致，数据库完整性为 `ok`；既有账号 1、会话 4、同步实体 434、同步变更 137。API 镜像、Compose 与 Nginx 配置保持一致，旧版 1.0.6 安装包仍可下载。发布前备份为 `/opt/praxis/backups/before-installers-20261130T155611Z`。

- [Windows x64 安装包](https://todo.frostraven05.com/releases/1.0.7/Praxis-1.0.7-windows-x64-setup.exe)
- [Android APK](https://todo.frostraven05.com/releases/1.0.7/Praxis-1.0.7-android.apk)

详见[包与测试清单](evidence/installers-1.0.7/verification.json)、[Windows 升级验收](evidence/installers-1.0.7/windows/verification.json)、[手动同步场景](evidence/installers-1.0.7/manual-sync/ui-results.json)、[操作反馈场景](evidence/installers-1.0.7/feedback/ui-results.json)、[服务器部署](evidence/installers-1.0.7/deployment.json)和[公网验收](evidence/installers-1.0.7/publication.json)。
