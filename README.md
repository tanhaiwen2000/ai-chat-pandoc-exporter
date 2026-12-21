# AI Chat Pandoc Exporter (Edge MV3 + Rust + Pandoc)

零常驻内存，调用本机 Pandoc 将 **Gemini / ChatGPT / DeepSeek** 对话高还原导出为：
- **Word (`.docx`)**：原生可编辑 OMML 数学公式，内置**现代网格表**与**学术三线表**两套模板，自动处理表格内公式与竖线转义。
- **Markdown (`.md`)**：保留原始 LaTeX 公式源码与 GFM 表格。
- **矢量 PDF**：借用 Edge 原生矢量打印引擎，零额外体积与内存开销。

## 快速上手（4 步）

1. **云端自动编译**：将本项目推送到 GitHub 后，进入仓库的 **Actions** 页面，等待约 1 分钟构建完成，在 Artifacts 中下载：
   - `edge-extension.zip`（Edge 浏览器插件）
   - `windows-native-host.zip`（Windows 零常驻桥接引擎 + 过滤器 + 安装脚本）
2. **加载 Edge 插件**：
   - 解压 `edge-extension.zip`。
   - Edge 打开 `edge://extensions/`，开启左下角**开发人员模式**，点击**加载解压缩的扩展**选中解压后的文件夹。
   - 复制该扩展卡片下的 **ID**（32 位小写字母）。
3. **运行一次安装脚本**：
   - 将 `windows-native-host.zip` 解压到一个固定目录（例如 `D:\Tools\ai-pandoc-host\`，后续请勿移动）。
   - 双击运行 **`install.bat`**（自动绕过 PowerShell 执行策略限制），按提示粘贴上一步的插件 ID 回车即可。
   - 脚本会自动检测本机 Pandoc，生成 `reference-grid.docx` 和 `reference-threeline.docx` 两套 Word 样式模板，并完成 Edge 原生消息通道注册。
4. **开始导出**：
   - 刷新 Gemini / ChatGPT / DeepSeek 页面，点击右下角悬浮条即可导出。
   - 导出的 Word 文件默认保存在系统的 `下载` 文件夹中。
   - 如需自定义页边距、字体、字号或页眉页脚，直接用 Word 打开安装目录下的 `reference-grid.docx` 或 `reference-threeline.docx` 修改保存即可永久生效。
