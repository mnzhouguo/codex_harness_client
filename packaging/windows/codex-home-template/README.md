# 安装包内嵌 CODEX_HOME

本目录随「企业AI空间」安装，与官方 `%USERPROFILE%\.codex` 隔离。

- `codex.exe` 位于安装目录下的 `engine\codex.exe`（旁路仓 `codex_harness` 自编译）
- API Key 由客户端写入状态并注入环境变量，不落盘到本目录
