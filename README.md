# 企业 AI 空间 · 客户端

独立客户端仓库。新实现为 Electron Windows 工作台 `pc_client/`，通过 **JSON-RPC** 对话，引擎为本阶段唯一的 **Codex CLI**（拉起自编译 `codex app-server --stdio`）。

## 业务设计

人提出核心目标与验收标准，平台在授权范围内识别差距、规划工作、匹配执行者并汇总证据，由人最终验收。这是产品目标，现有客户端能力见运行时文档。

从[业务领域模型](./docs/业务领域模型.md)开始，查看[业务流程与状态](./docs/业务流程与状态.md)。[文档索引](./docs/README.md)列出业务与工程约定的维护边界。

## 目录

| 路径 | 说明 |
|------|------|
| [`pc_client/`](./pc_client/) | Electron + React 工作台实现 |
| [`docs/`](./docs/) | 业务领域模型、流程、验收及技术约定 |
| [`packaging/windows/`](./packaging/windows/) | Windows 安装包 |
| [`runtime/codex-home/`](./runtime/codex-home/) | 二次开发专用 `CODEX_HOME`（与官方 `~/.codex` 隔离） |
| [`AGENTS.md`](./AGENTS.md) | 工程规范 |

## 运行

```powershell
cd pc_client
npm install
npm run dev
```

默认启动 Electron 桌面客户端，支持界面热更新。使用 `npm run dev:browser` 可在浏览器打开[本机工作台](http://localhost:5173/)。首次进入工作台请点击「登录」，使用员工账号和密码登录。桌面端重启后保持登录，主动退出账号或服务端撤销会话后需要重新登录。登录、读取项目和任务需要配置的任务平台在线（默认 `http://127.0.0.1:3780`）。「我的项目」仅列出当前员工加入的云端团队项目，详情统一使用「动态、计划、任务、资产」四个页签。浏览器开发模式使用本机路径输入代替系统文件选择器。两种模式共用本地数据，请勿同时启动。

### 验证

在 `pc_client` 运行 `npm test` 和 `npm run build`。用 `npm run test:browser` 打开独立的桌面浏览器测试服务（Node 22.6+），访问 http://localhost:5185/，使用终端显示的临时测试账号。该模式用本机测试服务验证员工登录、项目创建与对话入口，不写入实际团队。项目按名称和目标创建，任务与计划来自平台。

构建后运行 `npm run test:live` 可在真实 Electron 窗口验证对话。测试隔离团队账号与项目，仍使用本机已配置的模型、自编译引擎和本仓 CODEX_HOME，会产生真实模型请求。

## Codex（自编译，非本机安装）

Codex 来自旁路仓库 [`codex_harness`](../codex_harness) 的 cargo 构建产物，**不**使用本机 PATH / 官方安装版。

1. 在 `codex_harness/codex-rs` 编译出 `target/debug/codex.exe`（或 `release`）
2. 客户端默认探测该路径；设置页也可手动指定
3. 使用本仓库 `runtime/codex-home` 作为 `CODEX_HOME`（与官方 `~/.codex` 隔离）
4. 使用本机提供商配置，启动时同步引擎配置。详见[运行时约定](./docs/领域-Agent运行时与对话引擎.md)。

## Windows 安装包

```powershell
powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1
```

产物：`dist/windows/企业AI空间-Setup-<version>.exe`（内含自编译 `engine\codex.exe` + `runtime\codex-home`）。细则见 [`packaging/windows/README.md`](./packaging/windows/README.md)。

## 开发约定

- 遵循根目录 [`AGENTS.md`](./AGENTS.md)：极简、改完即清理、验证后再交付。
- 技术栈与分层见 [`docs/技术与架构选型.md`](./docs/技术与架构选型.md)。
