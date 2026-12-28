# 企业 AI 空间 · 客户端

Windows 桌面工作台，支持项目协作、AI 对话、会议纪要和文件交付。

[技术架构](./docs/技术架构.md) · [业务架构](./docs/业务架构.md) · [存储架构](./docs/存储架构.md)

## 工程结构

```text
mvp_chat/            Flutter 版 Windows 客户端
pc_client/src/       源码与内置资源
pc_client/tests/     自动化测试
pc_client/scripts/   测试与打包脚本
runtime/codex-home/  开发用引擎数据
packaging/windows/   安装包脚本与模板
docs/                设计文档
```

## 运行

Flutter 版在 `mvp_chat/` 执行 `flutter pub get` 和 `flutter run -d windows`，测试用 `flutter test`，构建用 `flutter build windows`。

以下命令用于 Electron 版。推荐 Node.js 24，从仓库根目录进入 `pc_client/` 执行。

```powershell
cd pc_client
npm ci
npm run dev
```

- **登录**依赖团队服务，默认地址 `http://127.0.0.1:3780`。本地联调可在同级仓库 `oh_server_ma/` 运行 `npm run dev:server`。
- **对话**需要同级仓库 `codex_harness` 自编译的 `codex.exe`、工作目录和已配置密钥的 Responses 服务。目前“保存此提供商”按钮未接通，需使用本机已有配置。
- **设置 → 工作目录**可修改个人默认工作目录，也可选定项目，打开「项目工作空间」。历史对话沿用原工作目录。
- **设置 → 账号与团队**显示当前账号、所属团队和服务地址，可手动刷新项目。
- **设置 → 高级设置**管理共用引擎。调试时可展开「引擎路径」。
- **浏览器开发**用 `npm run dev:browser`。默认与桌面端共用数据，请勿同时写入。

## 测试

| 命令 | 用途 |
|---|---|
| `npm test` | 运行单元和组件测试 |
| `npm run build` | 构建到 `out/`，真实窗口测试前先执行 |
| `npm run test:browser` | 用终端显示的临时账号在[浏览器](http://localhost:5185/)手动验证登录、建项目和发起对话 |
| `npm run test:live` | 运行真实窗口测试。只测基础对话可加 `-- codex_conversation_live` |

`test:browser` 和 `test:live` 都模拟团队服务。`test:live` 会调用真实模型、联网和写文件。审批用例会在用户主目录创建临时文件。

## 打包

执行 `npm run dist`，优先打包 Release 引擎，缺失时使用 Debug 版本。产物位于仓库根目录下的 `dist/windows/企业AI空间-Setup-<version>.exe`。
