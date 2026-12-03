# Praxis 2.0.2

Windows 安装程序会更新指向本次安装路径的任务栏固定项、开始菜单和桌面快捷方式，并刷新当前用户的 Praxis 通知区域图标。Android 使用相同版本号和递增的 versionCode 11。

| 平台 | 字节数 | SHA-256 |
|---|---:|---|
| [Windows](https://todo.frostraven05.com/releases/2.0.2/Praxis-2.0.2-windows-x64-setup.exe) | 39,787,766 | `368e5d48cbc255329c299198c0e66316f432f846d4f2accf936d47d927430534` |
| [Android](https://todo.frostraven05.com/releases/2.0.2/Praxis-2.0.2-android.apk) | 46,357,043 | `08caee0f91081a0ae39ab81d91a7e05da1cc0ca982ae7de1a22a45201f55c6aa` |

实机从 2.0.1 原位升级后，任务栏和开始菜单快捷方式均指向已安装的白乌鸦 ICO，通知区域记录与内置图像逐字节一致。本机 Explorer 在当前会话中继续显示旧凤凰，重新加载 Explorer 后，原位固定的按钮显示白乌鸦。安装程序保留用户固定状态，Explorer 的重启由用户决定。

| 升级前 | 升级并重新加载 Explorer 后 |
|---|---|
| ![旧任务栏图标](evidence/installers-2.0.2/taskbar-before.png) | ![新任务栏图标](evidence/installers-2.0.2/taskbar-after.png) |

类型检查和 395 项 TypeScript 测试通过。Android 已验证包名、版本号及升级签名。

公网版本接口返回 2.0.2。两个安装包完整下载后的 SHA-256 均与上表一致。
