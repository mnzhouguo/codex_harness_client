# Windows 安装包

用 **electron-builder（NSIS）** 打出 `企业AI空间-Setup-x.y.z.exe`。`mvp_chat/` 本阶段保留作对照，不作为新安装包载体。

## 前置

1. Node 能在 `pc_client/` 执行 `npm run dist`
2. 旁路仓已自编译 `codex.exe`

## 一键打包

在仓库根目录：

```powershell
powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1
```

可选附带 `runtime/codex-home` 模板：

```powershell
powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1 -BundleCodexHome
```

产物：`dist/windows/企业AI空间-Setup-<version>.exe`

## 说明

- 安装包内含：
  - Electron 客户端
  - 旁路仓自编译引擎 `{app}\engine\codex.exe`
  - `{app}\runtime\codex-home` 模板（与官方 `%USERPROFILE%\.codex` 隔离）
- 客户端启动时优先探测安装目录下的 `engine\codex.exe`。
