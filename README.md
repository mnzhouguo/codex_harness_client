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

- **登录与团队** 用户只需输入用户名和密码。管理员在 `client.config.json` 设置 `team.baseUrl`，默认 `http://127.0.0.1:3780`。登录和项目请求沿用配置的 HTTP 或 HTTPS。HTTP 不加密传输，请仅在可信内网使用。更换地址或协议后重启并重新登录。
- **我的项目** 可切换列表和卡片。在详情页点「关注当前项目」，下次点侧栏「项目」就直达详情。点「全部项目」可改为关注其他项目，点「已关注」可取消。本机按账号和工作空间记住视图及一个关注项目。
- **[沟通](./docs/项目交流.md)** 在「动态」前进入项目群聊。用「项目配置 → 对话的文件存储目录」设置本机附件下载位置。
- **项目动态** 按日期查看项目进展和团队变更。进度条按完成比例计算，已取消任务不计入。点击待办任务可定位到任务列表。
- **目标计划** 看板各状态列（含空列）等高，卡片标题和描述各保留两行。拖动后立即显示新状态，保存失败时恢复原状态并提示。列表可按截止日期排序。切换视图保留搜索和筛选，点击任务进度查看关联任务。管理人员可新建、编辑和删除未关联任务的目标计划。
- **项目任务** 从「任务」或目标计划的任务进度进入。顶部显示项目或所选计划的完成进度，已取消任务不计入。单个计划下可预览任务说明或验收标准。点击任务行查看详情，管理人员可编辑，负责人可发起对话。历史对话在左侧项目分组，项目验收标准在「项目配置」。
- **Codex 内核** 在「设置 → 高级设置」选择「自编译」（默认）或「本机 Codex」。切换只影响新对话和未发送的草稿，历史对话保留原内核。本机模式沿用 Codex 登录和默认模型。点击输入框下方的模型名可为当前对话选模型或恢复「跟随本机默认」，不会修改本机配置。发送后显示 Codex 实际返回的模型。
- **对话记录** 侧栏只高亮点击的会话入口。「最近」和「分组」显示相同的对话标题，与项目同名时显示任务名、首条消息摘要或附件名。命令和连接器调用可分组展开，点击单条命令查看输出。项目写入和回滚默认显示结果，点击可查看原始回执。多轮对话的刻度在窗口左侧垂直居中，悬停可预览、添加本机书签，点击跳转。
- **模型配置** 自编译内核从对话框点「配置模型」，填写 Responses 服务地址和密钥，探测或填写模型 ID。首个服务保存后自动启用。切换默认服务只影响新对话，已有对话保留原模型。
- **项目技能** 在云端专家档案中关联共享技能，或在专家的技能页发布专属技能。项目「AI 能力」需分别授权专家、技能、成员。对话中直接描述需求，模型按需调用，也可输入 `/` 手动指定多项。
- **工作目录** 分别管理个人默认目录和项目工作空间。首条消息发送前，点「＋ → 连接器」，搜索并选择所属项目的连接器。进入项目后可多选、关闭或恢复默认，文件审批独立生效。目标计划和任务表单通过 MCP 发现动作，连接不可用时停止。
- **高级设置** 管理自动加载、联网搜索及自编译内核的路径和专用 CODEX_HOME。Windows x64 开发和打包优先使用同级仓库 codex_harness 的编译产物，找不到时自动使用 [预编译内核](runtime/engine/codex.exe)（Debug，已移除调试符号），无需自行编译。本机模式自动检测已安装的 Codex，找不到时请将 codex.exe 加入 PATH 并重启客户端。
- **开发与部署** [client.config.json](pc_client/client.config.json) 管理团队地址、协议、超时、同步、容量、状态文件名和组织策略。安装版位于 resources 下，修改后重启。policy.allowWebSearch 可禁止联网搜索。模型、独立 MCP 连接、密钥和使用偏好只在客户端设置。
- **浏览器开发** 用 `npm run dev:browser`，模型与语音密钥仅在当前服务进程有效。可用 PC_CLIENT_STORE_ROOT 隔离测试数据。

## 测试

| 命令 | 用途 |
|---|---|
| `npm test` | 运行单元和组件测试 |
| `npm run build` | 构建到 `out/`，真实窗口测试前先执行 |
| `npm run test:browser` | 用终端显示的临时账号在[浏览器](http://localhost:5185/)手动验证登录、建项目、维护目标计划和发起对话 |
| `npm run test:live` | 运行真实窗口测试。只测基础对话可加 `-- codex_conversation_live` |

`test:browser` 和 `test:live` 都模拟团队服务。`test:live` 会调用真实模型、联网和写文件。审批用例会在用户主目录创建临时文件。`npm run test:live -- installed_codex` 验证本机 Codex 的内核切换、对话选模和恢复默认。可用 `npm run test:live -- tests/live/project_chat.spec.ts tests/live/ontology.spec.ts` 验证项目目录与本体查询。

设置 `MCP_TEST_KERNEL=installed` 可用本机 Codex 运行 `npm run test:live -- tests/live/ontology.spec.ts`，验证连接器查询和调用记录。

独立 MCP 只读验收需设置 `ONTOLOGY_MCP_LIVE=1`、`ONTOLOGY_TEST_SPACE`、`ONTOLOGY_TEST_PROJECT` 和 `ONTOLOGY_TEST_MEMBER`，再运行 `npm test -- ontology_mcp`。仅使用有权访问的项目和成员。

真实项目验收使用已登录桌面账号。设置 ONTOLOGY_TEST_PROJECT、MCP_SMOKE=live 后运行 npm run test:live -- tests/live/ontology_acceptance.spec.ts。可用 MCP_CLI 和 MCP_TEST_MODEL 指定已登录的 Codex CLI 和模型。此用例在临时目录写摘要，项目变更仅验证回滚。

## 打包

执行 `npm run dist`，优先打包 Release 引擎，缺失时使用 Debug 版本。产物位于仓库根目录下的 `dist/windows/企业AI空间-Setup-<version>.exe`。
