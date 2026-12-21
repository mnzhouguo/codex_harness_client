# 二次开发 CODEX_HOME

此目录专供 codex_harness / pc_client 二次开发。`mvp_chat/` 本阶段保留对照。

- 官方本机 Codex：C:\Users\admin\.codex（与本目录隔离）
- 本目录不需要 OpenAI / ChatGPT 登录
- CLI / app-server 运行时不依赖 auth.json
- 只有当你接「需要鉴权的模型 Provider」时，才在 config.toml 或环境变量里配该 Provider 的 key

启动：
  set CODEX_HOME=D:\code\codex_harness_client\runtime\codex-home
