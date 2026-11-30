# Praxis 1.0.6 安装包发布

日期：2026-11-30。客户端源码提交为 `968db62`，包含桌面和 Android 手动同步刷新、紫色主题与图标、头像调整、Windows 更新预下载及 Android 应用内下载校验和安装入口。登录过期时明确提示重新登录，保留本机内容。

| 平台 | 文件 | 字节 | SHA-256 |
| --- | --- | --- | --- |
| Windows x64 | `Praxis-1.0.6-windows-x64-setup.exe` | 172,565,039 | `4e94f4b435a2220cc3f4fc0aa1ab9e7542a7d5bc1fd64adbd966c2cfda8eb8b1` |
| Android | `Praxis-1.0.6-android.apk` | 179,676,386 | `ec5cf99389f5f9656cceb6bff11d0f7c1be52141723ca10a82f13f3cde8b2d78` |

Android 包名保持 `com.praxis.mobile`，`versionCode=7`、`versionName=1.0.6`，非调试构建，最低 Android 7.0。APK 签名验证通过，与已发布版本证书一致：`d3cbcc6d98364ff17ed206963afcd3374ca0031f752dc8d85494d665a42f85f7`。既有证书为 Android Debug 证书；本次继续保留该签名以支持覆盖升级。Windows 保留 `com.praxis.desktop` 和 NSIS 原位升级流程，尚未进行发布者代码签名。

## 验证范围

- 类型检查、395 项 TypeScript 测试和 194 项 Rust 测试通过。
- 桌面、手机的手动同步刷新浏览器场景通过，使用隔离原生桥接测试替身。
- Windows 最终发行程序的隔离副本启动、访客任务写入、手动同步、进程重启后保留任务以及明暗模式紫色主题通过。仅改变副本内嵌应用标识以隔离数据，未覆盖用户的安装或数据库。
- Android APK 的签名、版本、ABI、ZIP 完整性通过，72 个包内前端文件与当前源码重新构建结果逐字节一致。APK 未包含私钥或数据库；本轮未进行 Android 实机覆盖安装验收。
- 线上发布前 API 健康、数据库完整性为 `ok`；线上版本为 1.0.5。本次仅更新版本清单与安装包，复用现有 API 镜像。

## 下载与证据

- [Windows x64 安装包](https://todo.frostraven05.com/releases/1.0.6/Praxis-1.0.6-windows-x64-setup.exe)
- [Android APK](https://todo.frostraven05.com/releases/1.0.6/Praxis-1.0.6-android.apk)

服务器发布前备份配置与 SQLite，上传和发布目录执行完整 SHA-256 校验。公网验收检查版本接口、安装包响应长度、下载文件名、前 64 KiB 与本地一致性，以及管理后台的桌面和手机布局；完整文件哈希由服务器落盘校验确认。

已发布并于香港时间 2026-11-30 23:01 完成公网验收，版本接口返回 `1.0.6`，浏览器错误为零。API 容器健康，发布前后所有数据表计数一致，数据库完整性为 `ok`；既有账号 1、会话 4、同步实体 434、同步变更 137。API 镜像、Compose、Nginx 配置保持一致，旧版 1.0.5 安装包仍可下载。发布前备份为 `/opt/praxis/backups/before-installers-20261130T150014Z`。

发布结果见[部署证据](evidence/installers-1.0.6/deployment.json)、[公网验收](evidence/installers-1.0.6/publication.json)、[本地包验证](evidence/installers-1.0.6/verification.json)、[Windows 发行程序验收](evidence/installers-1.0.6/windows/verification.json)和[手动同步场景](evidence/installers-1.0.6/manual-sync/ui-results.json)。
