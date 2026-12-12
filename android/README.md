# 迹理 · Android 壳（手工构建，不用 Gradle）

这是把网页应用装进 APK 的最小壳：**一个 WebView + 一个自建 https 源**。

## 为什么不用 Gradle

Gradle + AGP + Maven 依赖要 1 GB 以上，而这里只需要「加载网页 + 调用系统接口」。
手工管线（`aapt2 → javac → d8 → zipalign → apksigner`）只依赖 `build-tools` 与 `platform/android.jar`，
构建脚本可以提交进仓库，任何人拉下来都能复现。

代价：**没有第三方库**。ML Kit 那种 AAR 依赖需要 Gradle 或手工解包，等要做 OCR 时再决定。

## 前置

| 项 | 要求 |
|---|---|
| JDK | **17**（PATH 上的 JDK 8 会直接报 `UnsupportedClassVersionError`） |
| Android SDK | `build-tools;34.0.0` 与 `platforms;android-34` |
| 环境变量 | `JAVA_HOME` 指向 JDK 17；`ANDROID_SDK_ROOT` 默认 `D:\android-sdk` |

本机安装记录（已验证可构建）：

```powershell
# 1) JDK 17
curl.exe -L -o jdk17.zip "https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jdk/hotspot/normal/eclipse?project=jdk"
# 2) 命令行工具（要 146MB；新版 sdkmanager 需要 Java 17）
curl.exe -L -o cmdline-tools.zip "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
# 3) SDK 组件
$env:JAVA_HOME="D:\android-sdk\jdk17"
"y`ny`ny`n" | D:\android-sdk\cmdline-tools\latest\bin\sdkmanager.bat --sdk_root=D:\android-sdk `
  "platform-tools" "platforms;android-34" "build-tools;34.0.0"
```

## 构建

```powershell
$env:JAVA_HOME="D:\android-sdk\jdk17"
$env:ANDROID_SDK_ROOT="D:\android-sdk"
node android/build.mjs
```

产物：`android/build/jiili-<版本>.apk`，同时生成 `android/build/apk-report.json`（含 SHA-256）。

## 产物核对

每次构建会把版本、大小、SHA-256 写进 `android/apk-latest.json`（随仓库提交），
安装前可以核对：

```powershell
Get-FileHash .\jiili-2026.12.12-2.apk -Algorithm SHA256
# 应等于 apk-latest.json 里的 sha256
```

## ML Kit OCR（手工解包 AAR）

没有 Gradle，所以要自己解 AAR：

```powershell
node android/fetch-mlkit.mjs "D:\android-sdk\mlkit\deps"
```

它会递归解析 POM、下载传递依赖（约 32 MB），把每个 AAR 拆成：
- `jars/` → `classes.jar`（d8 会合并进 dex）
- `jni/` → `.so`（APK 里放到 `lib/<abi>/`）
- `assets/` → ML Kit 模型（APK 里放到 `assets/`）

然后构建时自动带上（`build.mjs` 检测到 `MLKIT_DEPS` 就用）：

```powershell
$env:MLKIT_DEPS="D:\android-sdk\mlkit\deps"
node android/build.mjs
```

### 手工管线要特别注意的两件事

1. **AAR 的 manifest 不会自动合并**：ML Kit 需要 `MlKitInitProvider` 才能初始化，
   所以 `AndroidManifest.xml` 里手动声明了它（authorities 用固定包名）。
2. **依赖版本要去重**：不同库会声明同一 artifact 的不同版本，全塞给 d8 会报
   "Type ... is defined multiple times"；`android/dedup-deps.mjs` 只保留最高版本。

## 自检（没有真机时能做的最强验证）

```powershell
node android/verify.mjs
```

它静态验证 15 项，核心是**网页模块的 import 图**：从 `index.html` 出发逐层解析
`from "./xxx.js"`，确认每个目标都在 APK 里——少一个文件，装上去就是白屏。

当前结果（`v2026.12.12-3`，47.77 MB）：

```
✔ 包名 / launcher activity / minSdk 24 / targetSdk 34
✔ 媒体读取权限已声明
✔ ML Kit 初始化 provider（authorities = com.jiili.app.mlkitinitprovider）
✔ 网页模块全部在包内（31 个模块）
✔ PDF 解析器在包内
✔ 原生库路径规范（4 个 .so，含 arm64-v8a）
✔ ML Kit 模型在包内（25 个文件）
✔ 签名有效（v2 + v3）
```

**这证明的是"包内自洽"，不等于"真机能跑"。** 运行时行为（权限弹窗、MediaStore 返回、OCR 初始化）必须真机验证。

## 安装（自测）

APK 用的是**调试签名**，不是发布签名——Android 需要允许「安装未知来源应用」。

1. 把 `android/build/jiili-*.apk` 传到手机（微信文件传输助手 / 数据线 / adb）
2. 手机上点开，允许浏览器或文件管理器「安装未知应用」
3. 打开「迹理」

## 设计要点

### 为什么不用 `file://` 加载页面

Chrome 会以 CORS 为由**拒绝执行 `file://` 下的 ES 模块**，而迹理的页面全是原生 ES Module。
所以壳里用 `https://appassets.local/` 这个假域名，由 `shouldInterceptRequest` 从 assets 读文件返回，
等价于官方 `WebViewAssetLoader`，但不引入任何依赖。

### 为什么自己写 zip

`aapt2` 在 Windows 上用 `-A` 加资源时会把条目名写成 `assets\www\index.html`（反斜杠），
而 Android 的 AssetManager 只认 `/`——装上去所有页面都会 404。
`android/zip.mjs` 用一个最小 zip 写入器重新打包，强制正斜杠，并且**输出可复现**（固定时间戳）。

## 原生能力（JS ↔ Java 桥）

| JS 侧 | Java 方法 | 作用 |
|---|---|---|
| `scanDevice()` | `scanMedia()` | 扫 MediaStore，返回文件名/路径/大小/时间/类型（最多 5000 个） |
| `pickTree()` | `pickTree()` + `listTree(uri)` | 系统目录授权（SAF），递归列出目录（最多 8 层） |
| `lazyBlob(uri)` | `readBase64(uri, max)` | 真要抽正文时才读字节（上限 8MB），避免一次性全读 |
| — | `hasPermission()` / `requestPermission()` | 运行时权限（Android 13+ 用 READ_MEDIA_*，更低版本用 READ_EXTERNAL_STORAGE） |

**只读**：桥没有任何写入、删除、上传接口。

## 当前状态

| 能力 | 状态 |
|---|---|
| 加载完整网页应用（检索/分级/报告/PDF 解析） | ✅ 已打进 APK（49 个条目，资源路径已规范化） |
| 选择文件（WebView file chooser 钩子） | ✅ 已接（`onShowFileChooser` + 多选） |
| **扫描手机全盘（MediaStore）** | ✅ 已实现（待真机验证） |
| **系统目录授权（SAF）** | ✅ 已实现（待真机验证） |
| **ML Kit OCR（照片里的证件/银行卡）** | ✅ 已接入（bundled 模型，47.8 MB 包内含全部模型）；待真机验证 |

**注意**：以上原生能力**只在真机上才有效**。`node tests/ui.native.test.js` 用假桥验证了网页侧逻辑，
但桥的 Java 实现只有装到手机上才算真正跑过。
