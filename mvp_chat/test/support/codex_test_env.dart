import 'dart:convert';
import 'dart:io';

import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/local_store.dart';
import 'package:mvp_chat/services/path_defaults.dart';
import 'package:path/path.dart' as p;

/// 从本机「企业AI空间」状态读取真实业务用的 Codex 路径与 API Key。
class CodexTestEnv {
  CodexTestEnv({
    required this.codexBinary,
    required this.codexHome,
    required this.model,
    required this.modelProvider,
    required this.apiEnv,
  });

  final String codexBinary;
  final String codexHome;
  final String model;
  final String modelProvider;
  final Map<String, String> apiEnv;

  static Future<CodexTestEnv?> load() async {
    final binary = await detectDefaultCodexBinaryPath();
    if (binary == null || !await File(binary).exists()) return null;

    final home = await resolveDefaultCodexHomePath();
    final store = await LocalStore.open('mvp_chat_state_v2.json');
    final raw = await store.read();
    if (raw == null || raw.trim().isEmpty) return null;

    final data = jsonDecode(raw);
    if (data is! Map) return null;
    final state = Map<String, dynamic>.from(data);

    final providers = state['llmProviders'];
    if (providers is! List) return null;

    final activeId =
        (state['activeProviderId'] ?? state['codexModelProvider'] ?? '')
            .toString();
    Map<String, dynamic>? active;
    for (final entry in providers.whereType<Map>()) {
      final item = Map<String, dynamic>.from(entry);
      if (item['id']?.toString() == activeId) {
        active = item;
        break;
      }
    }
    active ??= providers.whereType<Map>().isEmpty
        ? null
        : Map<String, dynamic>.from(providers.whereType<Map>().first);
    if (active == null) return null;

    final key = (active['apiKey'] ?? state['narApiKey'] ?? '').toString().trim();
    if (key.isEmpty) return null;

    final envKey = (active['envKey'] ?? 'DEEPSEEK_API_KEY').toString().trim();
    final model = (state['codexModel'] ?? active['model'] ?? 'deepseek-flash')
        .toString()
        .trim();
    final modelProvider =
        (state['codexModelProvider'] ?? active['id'] ?? 'deepseek')
            .toString()
            .trim();

    final apiEnv = <String, String>{
      envKey: key,
      if (envKey != 'NAR_API_KEY') 'NAR_API_KEY': key,
    };

    final configuredBinary = state['codexBinaryPath']?.toString().trim();
    final configuredHome = state['codexHomePath']?.toString().trim();

    return CodexTestEnv(
      codexBinary: (configuredBinary != null &&
              configuredBinary.isNotEmpty &&
              await File(configuredBinary).exists())
          ? configuredBinary
          : binary,
      codexHome: (configuredHome != null &&
              configuredHome.isNotEmpty &&
              await Directory(configuredHome).exists())
          ? configuredHome
          : home,
      model: model,
      modelProvider: modelProvider,
      apiEnv: apiEnv,
    );
  }

  /// 临时 cwd，带可核对的标记文件。
  static Future<Directory> createWorkspace() async {
    final root = await Directory.systemTemp.createTemp('codex_live_');
    await File(p.join(root.path, 'marker_for_codex_live_test.txt'))
        .writeAsString('LIVE_TEST_OK\n');
    return root;
  }
}

/// 从时间线抽出业务内容快照（忽略 id / 时间）。
List<Map<String, Object?>> timelineSnapshot(
  List<TimelineItem> items, {
  bool skipUser = true,
}) {
  final out = <Map<String, Object?>>[];
  for (final item in items) {
    if (skipUser && item.kind == TimelineKind.userText) continue;
    if (item.kind == TimelineKind.status) continue;
    out.add({
      'kind': item.kind.name,
      if (item.title != null && item.title!.isNotEmpty) 'title': item.title,
      if (item.text.isNotEmpty) 'text': item.text,
      if (item.phase != null && item.phase!.isNotEmpty) 'phase': item.phase,
    });
  }
  return out;
}

/// 从真实 wire 事件抽出已完成条目顺序（Codex 真源）。
List<Map<String, Object?>> completedItemsFromWire(
  List<Map<String, dynamic>> wireEvents,
) {
  final out = <Map<String, Object?>>[];
  for (final event in wireEvents) {
    if (event['method'] != 'item/completed') continue;
    final params = event['params'];
    if (params is! Map) continue;
    final item = params['item'];
    if (item is! Map) continue;
    final type = item['type']?.toString();
    if (type == null) continue;
    switch (type) {
      case 'agentMessage':
        out.add({
          'type': type,
          'text': item['text']?.toString() ?? '',
          if (item['phase'] != null) 'phase': item['phase'].toString(),
        });
      case 'commandExecution':
        out.add({
          'type': type,
          'command': item['command']?.toString() ?? '',
          'output': (item['aggregatedOutput']?.toString() ?? '').trim(),
        });
      case 'reasoning':
        final summary = item['summary'];
        out.add({
          'type': type,
          'summary': summary is List
              ? summary.map((e) => e.toString()).join('\n')
              : (item['text']?.toString() ?? ''),
        });
      case 'fileChange':
      case 'webSearch':
      case 'mcpToolCall':
      case 'dynamicToolCall':
      case 'plan':
        out.add({'type': type});
      default:
        break;
    }
  }
  return out;
}
