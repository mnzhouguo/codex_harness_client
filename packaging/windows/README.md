# Windows 安装包

在仓库根目录执行以下脚本。它调用 [README 中的打包命令](../../README.md#打包)，并检查生成的安装包。

```powershell
powershell -ExecutionPolicy Bypass -File packaging/windows/build_installer.ps1
```

[electron-builder 配置](../../pc_client/electron-builder.yml)将自编译引擎放在安装目录的 `resources/engine/codex.exe`，将引擎数据模板放在 `resources/runtime/codex-home/`。
