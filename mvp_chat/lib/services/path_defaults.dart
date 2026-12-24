import 'dart:io';

import 'package:path/path.dart' as p;

export 'nar_runtime.dart' show defaultNarLibraryPath;

import 'nar_runtime.dart';

/// 探测本机可能的 NAR 共享库路径（可选，找不到则用开发默认值）。
Future<String?> detectDefaultNarLibraryPath() async {
  final candidates = <String>[
    defaultNarLibraryPath(),
    r'D:\code\native-agent-runtime\build\tdd\src\Release\agent_runtime.dll',
    r'D:\code\native-agent-runtime\build-v02\src\Debug\agent_runtime.dll',
    r'D:\code\native-agent-runtime\build-core\src\Debug\agent_runtime.dll',
    r'D:\code\native-agent-runtime\build-core\src\Release\agent_runtime.dll',
  ];

  for (final path in candidates) {
    if (await File(path).exists()) return path;
  }
  return null;
}

/// 安装目录 / 可执行文件旁（打包后优先）。
String _installRoot() => p.dirname(Platform.resolvedExecutable);

String defaultCodexHomePath() {
  return p.normalize(
    p.join(Directory.current.path, '..', 'runtime', 'codex-home'),
  );
}

/// `codex_harness` 自编译产物（非本机 PATH 安装的官方 Codex）。
String defaultCodexBinaryPath() {
  return r'D:\code\codex_harness\codex-rs\target\debug\codex.exe';
}

/// 优先安装包内 `engine/codex.exe`，再探测旁路仓自编译产物。
Future<String?> detectDefaultCodexBinaryPath() async {
  final candidates = <String>[
    // 安装包布局：{app}/engine/codex.exe
    p.join(_installRoot(), 'engine', 'codex.exe'),
    p.join(Directory.current.path, 'engine', 'codex.exe'),
    defaultCodexBinaryPath(),
    r'D:\code\codex_harness\codex-rs\target\release\codex.exe',
    p.normalize(
      p.join(
        Directory.current.path,
        '..',
        'codex_harness',
        'codex-rs',
        'target',
        'debug',
        'codex.exe',
      ),
    ),
    p.normalize(
      p.join(
        Directory.current.path,
        '..',
        'codex_harness',
        'codex-rs',
        'target',
        'release',
        'codex.exe',
      ),
    ),
  ];

  for (final path in candidates) {
    if (await File(path).exists()) return path;
  }
  return null;
}

Future<String> resolveDefaultCodexHomePath() async {
  final fromRepo = p.normalize(
    p.join(
      p.dirname(Platform.script.toFilePath()),
      '..',
      '..',
      'runtime',
      'codex-home',
    ),
  );
  // 安装包布局优先：{app}/runtime/codex-home
  final candidates = <String>[
    p.join(_installRoot(), 'runtime', 'codex-home'),
    p.normalize(p.join(Directory.current.path, 'runtime', 'codex-home')),
    p.normalize(p.join(Directory.current.path, '..', 'runtime', 'codex-home')),
    r'D:\code\codex_harness_client\runtime\codex-home',
    fromRepo,
  ];
  for (final path in candidates) {
    if (await Directory(path).exists()) return path;
  }
  final fallback = candidates.first;
  await Directory(fallback).create(recursive: true);
  return fallback;
}
