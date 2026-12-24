# mvp_chat · 企业 AI 空间工作台

纯 Flutter Windows 桌面应用（独立客户端仓库）。定位：**B 端轻办公**。

设计规范见仓库根目录 `.stitch/DESIGN.md`。

## 界面

- **左栏**：知识库
- **中栏**：Markdown 文档工作区（阅读 / 书写）
- **右栏**：工作助理时间线

## 运行（日常迭代）

```powershell
cd mvp_chat
flutter pub get
flutter run -d windows
```

窗口保持开着。改 Dart 后在该会话按 `r` 热重载（失败再 `R`）。不要为看界面反复冷启动，也不要默认跑 `flutter test` / `flutter analyze`。

仅在需要独立 exe 时：

```powershell
flutter build windows --debug
.\build\windows\x64\runner\Debug\mvp_chat.exe
```

## Native Agent Runtime

设置中配置：

- `agent_runtime.dll` 路径
- Base URL / API Key / Model

开发默认 DLL：`D:\code\native-agent-runtime\build\tdd\src\Release\agent_runtime.dll`。  
也可通过 `NAR_API_KEY`、`NAR_BASE_URL`、`NAR_MODEL`、`NAR_LIBRARY_PATH` 注入。

发起 Agent 任务前须配置工程目录。
