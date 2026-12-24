import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/llm_provider.dart';

const talkwebProviderId = 'talkweb';
const deepseekProviderId = 'deepseek';

LlmProvider builtinTalkweb({String apiKey = '', String model = 'gpt-6.3-astra'}) {
  return LlmProvider(
    id: talkwebProviderId,
    name: 'Talkweb',
    baseUrl: 'https://llm.talkweb.com.cn/v1',
    apiKey: apiKey,
    defaultModel: model.isEmpty ? 'gpt-6.3-astra' : model,
    wireApi: 'responses',
    envKey: 'NAR_API_KEY',
    builtin: true,
  );
}

LlmProvider builtinDeepseek({String apiKey = '', String model = 'deepseek-flash'}) {
  return LlmProvider(
    id: deepseekProviderId,
    name: 'DeepSeek',
    // 官方 Codex 集成：base_url = https://api.deepseek.com/ ，wire_api = responses
    baseUrl: 'https://api.deepseek.com',
    apiKey: apiKey,
    defaultModel: model.isEmpty ? 'deepseek-flash' : model,
    wireApi: 'responses',
    envKey: 'DEEPSEEK_API_KEY',
    builtin: true,
  );
}

List<LlmProvider> defaultProviders() => [
      builtinTalkweb(),
      builtinDeepseek(),
    ];

/// 合并已存列表与内置预置；内置项保留用户 Key / 模型 / 可改 URL。
List<LlmProvider> mergeProviders(List<LlmProvider> saved) {
  final byId = {for (final p in saved) if (p.id.isNotEmpty) p.id: p};
  final out = <LlmProvider>[];
  for (final builtin in defaultProviders()) {
    final existing = byId.remove(builtin.id);
    if (existing == null) {
      out.add(builtin);
      continue;
    }
    // wireApi / envKey 以预置为准；DeepSeek baseUrl 固定官方根地址（Codex responses）。
    final baseUrl = builtin.id == deepseekProviderId ||
            existing.baseUrl.trim().isEmpty
        ? builtin.baseUrl
        : existing.baseUrl;
    out.add(LlmProvider(
      id: builtin.id,
      name: builtin.name,
      baseUrl: baseUrl,
      apiKey: existing.apiKey,
      defaultModel: existing.defaultModel.trim().isEmpty
          ? builtin.defaultModel
          : existing.defaultModel,
      wireApi: builtin.wireApi,
      envKey: builtin.envKey,
      builtin: true,
    ));
  }
  for (final custom in byId.values) {
    if (custom.id.isEmpty) continue;
    out.add(custom);
  }
  return out;
}

/// 从旧版扁平字段迁移。
List<LlmProvider> migrateFromLegacy({
  required String? narBaseUrl,
  required String? narApiKey,
  required String? narModel,
  required String? codexModel,
}) {
  final key = (narApiKey ?? '').trim();
  final url = (narBaseUrl ?? '').trim();
  final talkwebModel = (codexModel ?? '').trim().isNotEmpty
      ? codexModel!.trim()
      : ((narModel ?? '').trim().isNotEmpty ? narModel!.trim() : 'gpt-6.3-astra');
  final talkweb = builtinTalkweb(
    apiKey: key,
    model: talkwebModel,
  );
  if (url.isNotEmpty && !url.contains('talkweb.com.cn') && !url.contains('deepseek')) {
    // 旧 Base URL 若不是预置，仍把 Key 放进 Talkweb，自定义 URL 留给用户在 UI 改。
  } else if (url.contains('deepseek')) {
    return [
      builtinTalkweb(model: 'gpt-6.3-astra'),
      builtinDeepseek(apiKey: key, model: (narModel ?? '').trim().isEmpty ? 'deepseek-flash' : narModel!.trim()),
    ];
  }
  if (url.isNotEmpty && url.contains('talkweb')) {
    talkweb.baseUrl = url;
  }
  return mergeProviders([talkweb, builtinDeepseek()]);
}

LlmProvider? findProvider(List<LlmProvider> providers, String? id) {
  if (id == null || id.isEmpty) return null;
  for (final p in providers) {
    if (p.id == id) return p;
  }
  return null;
}

/// NAR OpenAI Completions 用的 Base URL（DeepSeek 需带 `/v1`；Codex responses 仍用官方根地址）。
String narCompatibleBaseUrl(LlmProvider provider) {
  final url = provider.baseUrl.trim().replaceAll(RegExp(r'/+$'), '');
  if (provider.id == deepseekProviderId && !url.endsWith('/v1')) {
    return '$url/v1';
  }
  return url;
}

/// Codex 实际使用的提供商：当前可用则用之，否则回退第一个有 Key 的 responses 提供商。
LlmProvider? resolveCodexProvider(List<LlmProvider> providers, String? activeId) {
  final active = findProvider(providers, activeId);
  if (active != null && active.supportsCodex) return active;
  for (final p in providers) {
    if (p.supportsCodex && p.hasKey) return p;
  }
  for (final p in providers) {
    if (p.supportsCodex) return p;
  }
  return null;
}

/// 把 responses 提供商写入 CODEX_HOME/config.toml（保留既有 [projects.*]）。
Future<void> syncCodexHomeConfig({
  required String homePath,
  required List<LlmProvider> providers,
  required LlmProvider? codexProvider,
}) async {
  final home = homePath.trim();
  if (home.isEmpty) return;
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

  if (projects.isEmpty) {
    projects.addAll([
      "[projects.'d:\\code\\codex_harness']\ntrust_level = \"trusted\"",
      "[projects.'d:\\code\\codex_harness_client']\ntrust_level = \"trusted\"",
    ]);
  }

  final responses = providers.where((p) => p.supportsCodex).toList();
  final active = codexProvider ??
      (responses.isNotEmpty ? responses.first : null);
  final model = (active?.defaultModel.trim().isNotEmpty ?? false)
      ? active!.defaultModel.trim()
      : 'gpt-6.3-astra';
  final providerId = active?.id ?? talkwebProviderId;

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
