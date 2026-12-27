# 口袋打印

非官方讯飞 XFPT01A 客户端。使用 Native Shell、TypeScript、`nsh-ui`、Lucide 图标和 `nsh-bluetooth`。应用不使用系统打印队列。照片和文字在本机处理，不上传，也不保存打印历史。

## 使用

1. 打开打印机，断开其他打印客户端。点“搜索打印机”，在系统提示时授权。应用查找 `XFPT01` 和 `XFPT01A`，单台自动选中，多台时按标识后六位选择。点“连接打印机”。Windows 和 Linux 直接使用系统蓝牙，不需要请求移动平台权限。
2. 选择文字或照片。文字支持三档字号和自动换行。照片支持灰度网点、黑白阈值。预览显示实际发送的点阵，尺寸估计包含底部留白。打印宽度 384 点，内容高度最多 1600 点。
3. 设置打印份数（1 至 5 份）和每份底部留白（5、10、15 或 20 mm）。连接后每 10 秒查询固件、电量原始读数、纸张和纸仓盖。读数未经校准，不作为百分比。
4. 点打印按钮。每份开始前重新检查纸张和纸仓盖，收到设备完成通知才发下一份。中断可能已出纸，不要直接重试。请先检查纸张和蓝牙连接。

协议依据：[xfpt01-rs 的实机记录](https://github.com/lib-x/xfpt01-rs/blob/v0.1.0/PROTOCOL.md)。NSH 客户端在 `src/protocol.ts` 处理回复，`src/raster.ts` 生成点阵。MCP 独立使用 Rust 库。

## 开发与打包

使用 NSH 0.11.1 和稳定版 Rust，保留 `nsh.lock`。`nsh-ui` 0.2.0 锁定到 GitHub 提交。首次构建需要联网下载工具链和编译原生模块。无需 npm。先在应用目录执行：

```sh
nsh check
nsh build
nsh test
nsh run
```

| 目标 | 宿主与依赖 | 本地打包 |
| --- | --- | --- |
| Windows x64 | Windows，Visual Studio C++ 工具及 Windows SDK | `nsh package --target windows --out out` |
| Linux x64 | Ubuntu 24.04，GTK 4、WebKitGTK 6、GStreamer、D-Bus，运行时启用 BlueZ | `nsh package --target linux --out out` |
| macOS Apple Silicon | macOS，Xcode Command Line Tools，允许蓝牙访问 | `nsh package --target macos --sign - --out out` |
| Android arm64 | JDK 21、SDK、NDK，`rustup target add aarch64-linux-android` | `nsh package --target android --abi arm64-v8a --out out` |

打包不使用 `--run`，无需连接蓝牙打印机、安卓设备或模拟器。纯无头测试没有系统字体画布，需要用原生宿主验证文字和照片的实际显示。`DESIGN.md` 记录布局和交互约定。

## 独立发布

推送 `v0.1.0` 形式的标签会触发 `.github/workflows/release.yml`。四个平台独立打包，`fail-fast: false` 保留其他任务。各自先上传 Actions artifact，再向同一标签的 GitHub Release 上传唯一文件名。首个成功平台创建 Release。某个任务失败仍会显示红色，已成功的平台不会撤回。发布需要仓库允许 Actions 写入 contents。

补发时在 Actions 的 Build and release 选择 Run workflow，输入已存在的标签和目标平台。只替换该平台的同名附件。代码修复请发新标签。macOS 为临时签名，未经公证。Android 采用调试签名，跨构建的签名可能不同，不能保证覆盖安装。不要把签名密钥提交到仓库。

## 可选桌面 MCP

在仓库根目录执行 `cargo build --release --locked --manifest-path mcp/Cargo.toml`。桌面 MCP 客户端可配置：

```json
{
  "mcpServers": {
    "xfpt01": {
      "command": "/absolute/path/to/xfpt01app/mcp/target/release/xfpt01-mcp",
      "args": []
    }
  }
}
```

Windows 使用实际的 `.exe` 路径。服务仅使用标准输入输出，不监听网络端口。默认只有 `printer_status`，每次连接第一台匹配的打印机，查询后断开。使用前请先断开应用。将 `args` 改为 `["--allow-print"]` 后才提供 `print_bitmap`，建议在 MCP 客户端设置为每次确认。参数 `data` 是 Base64 编码的原始黑白点阵，不是图片文件或蓝牙指令。每行 48 字节，高位在左，黑点为 1，最多 1600 行。服务自动加 80 行留白。MCP 不包含在四个平台的应用包内。
