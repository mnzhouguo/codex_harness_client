import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/llm_provider.dart';

/// 旧版扁平字段仅迁移用户已有的连接。
List<LlmProvider> migrateFromLegacy({
  required String narBaseUrl,
  required String narApiKey,
  required String narModel,
  required String codexModel,
}) {
  if (narBaseUrl.trim().isEmpty && narApiKey.trim().isEmpty) return [];
  return [
    LlmProvider(
      id: 'legacy',
      name: '已迁移的服务',
      baseUrl: narBaseUrl.trim(),
      apiKey: narApiKey.trim(),
      defaultModel:
          codexModel.trim().isEmpty ? narModel.trim() : codexModel.trim(),
      wireApi: 'responses',
      envKey: 'LEGACY_API_KEY',
    )
  ];
}

LlmProvider? findProvider(List<LlmProvider> providers, String? id) {
  if (id == null || id.isEmpty) return null;
  for (final p in providers) {
    if (p.id == id) return p;
  }
  return null;
}

LlmProvider? resolveCodexProvider(
    List<LlmProvider> providers, String? activeId) {
  final active = findProvider(providers, activeId);
  return active != null && active.supportsCodex ? active : null;
}

/// 把 responses 提供商写入 CODEX_HOME/config.toml（保留既有 [projects.*]）。
Future<void> syncCodexHomeConfig({
  required String homePath,
  required List<LlmProvider> providers,
  required LlmProvider? codexProvider,
}) async {
  final home = homePath.trim();
  final active = codexProvider;
  if (home.isEmpty ||
      active == null ||
      !active.supportsCodex ||
      active.defaultModel.trim().isEmpty ||
      active.baseUrl.trim().isEmpty) return;
  final file = File(p.join(home, 'config.toml'));
  await file.parent.create(recursive: true);

  final projects = <String>[];
  if (await file.exists()) {
    final lines = await file.readAsLines();
    var collecting = false;
    final buf = <String>[];
    for (final line in lines) {
      if (line.startsWith('[projects.')) {
        if (collecting && buf.isNotEmpty) {
          projects.add(buf.join('\n'));
          buf.clear();
        }
        collecting = true;
        buf.add(line);
        continue;
      }
      if (collecting) {
        if (line.startsWith('[') && !line.startsWith('[projects.')) {
          projects.add(buf.join('\n'));
          buf.clear();
          collecting = false;
        } else {
          buf.add(line);
        }
      }
    }
    if (collecting && buf.isNotEmpty) projects.add(buf.join('\n'));
  }

  final responses = providers.where((p) => p.supportsCodex).toList();
  final model = active.defaultModel.trim();
  final providerId = active.id;

  final b = StringBuffer()
    ..writeln('# 由客户端模型提供商管理同步 —— 勿与官方 %USERPROFILE%\\.codex 混用')
    ..writeln('# Key 经启动子进程环境变量注入，不写进本文件。')
    ..writeln()
    ..writeln('model = ${_tomlString(model)}')
    ..writeln('model_provider = ${_tomlString(providerId)}')
    ..writeln();

  for (final provider in responses) {
    b
      ..writeln('[model_providers.${provider.id}]')
      ..writeln('name = ${_tomlString(provider.name)}')
      ..writeln('base_url = ${_tomlString(provider.baseUrl)}')
      ..writeln('env_key = ${_tomlString(provider.envKey)}')
      ..writeln('wire_api = "responses"')
      ..writeln();
  }

  for (final block in projects) {
    b.writeln(block.trim());
    b.writeln();
  }

  await file.writeAsString(b.toString());
}

String _tomlString(String value) {
  final escaped = value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return '"$escaped"';
}
