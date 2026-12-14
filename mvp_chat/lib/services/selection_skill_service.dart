import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import 'cloud_knowledge_service.dart';

class SelectionSkill {
  const SelectionSkill(
      {required this.name, required this.path, required this.content});

  final String name;
  final String path;
  final String content;
}

class SelectionSkillService {
  const SelectionSkillService(this.cloud);

  final CloudKnowledgeService cloud;
  static final _pending = <String, Future<Map<String, SelectionSkill>>>{};
  static final _id = RegExp(r'^[a-zA-Z0-9_-]+$');
  static final _action = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');

  Future<SelectionSkill> install({
    required String baseUrl,
    required int workspaceId,
    required String agentId,
    required String action,
  }) async {
    final published = await synchronize(
        baseUrl: baseUrl, workspaceId: workspaceId, agentId: agentId);
    return published[action] ??
        (throw StateError('该 Skill 尚未发布或已撤回，请在 Agent 档案中检查。'));
  }

  Future<Map<String, SelectionSkill>> synchronize({
    required String baseUrl,
    required int workspaceId,
    required String agentId,
    bool keepPreviousVersions = false,
  }) async {
    if (!_id.hasMatch(agentId) || workspaceId < 1) {
      throw const FormatException('无效的工作空间或 Agent 标识。');
    }
    final home = Platform.environment['LOCALAPPDATA'] ??
        Platform.environment['USERPROFILE'] ??
        Directory.systemTemp.path;
    final origin =
        base64Url.encode(utf8.encode(baseUrl.trim())).replaceAll('=', '');
    final root = Directory(
        p.join(home, '企业AI空间', 'skills', origin, '$workspaceId', agentId));
    return _pending.putIfAbsent(
        root.path,
        () => _sync(root, baseUrl, workspaceId, agentId, keepPreviousVersions)
                .whenComplete(() {
              _pending.remove(root.path);
            }));
  }

  Future<Map<String, SelectionSkill>> _sync(Directory root, String baseUrl,
      int workspaceId, String agentId, bool keepPreviousVersions) async {
    final result = await cloud.request(baseUrl, workspaceId,
        '/api/agent/employees/${Uri.encodeComponent(agentId)}/skills/published');
    final items = result['items'];
    if (items is! List) throw const FormatException('云端 Skill 数据格式无效。');
    final published = <String, SelectionSkill>{};
    for (final item in items) {
      if (item
          case {
            'id': String id,
            'action': String action,
            'content': String content,
            'publishedVersion': int version
          }
          when _id.hasMatch(id) &&
              _action.hasMatch(action) &&
              version > 0 &&
              content.trim().isNotEmpty &&
              !published.containsKey(action)) {
        // Prefix reserved Windows device names to keep their directories usable.
        final reserved =
            RegExp(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])$').hasMatch(action);
        final path = p.join(root.path, id, '$version',
            reserved ? '_$action' : action, 'SKILL.md');
        published[action] =
            SelectionSkill(name: action, path: path, content: content);
      } else {
        throw const FormatException('云端发布的 Skill 标识、内容或版本无效。');
      }
    }
    for (final skill in published.values) {
      final file = File(skill.path);
      if (await file.exists() && await file.readAsString() == skill.content) {
        continue;
      }
      await file.parent.create(recursive: true);
      final temp = await file.parent.createTemp('.install-');
      try {
        final staged = File(p.join(temp.path, 'SKILL.md'));
        await staged.writeAsString(skill.content, flush: true);
        await staged.rename(file.path);
      } finally {
        await temp.delete(recursive: true);
      }
    }
    if (!keepPreviousVersions && await root.exists()) {
      final currentPaths = published.values.map((skill) => skill.path).toSet();
      final entries =
          await root.list(recursive: true, followLinks: false).toList();
      for (final file in entries.whereType<File>()) {
        if (p.basename(file.path) == 'SKILL.md' &&
            !currentPaths.contains(file.path)) {
          await file.delete();
        }
      }
      final directories = entries.whereType<Directory>().toList()
        ..sort((a, b) => b.path.length.compareTo(a.path.length));
      for (final dir in directories) {
        if (await dir.list().isEmpty) await dir.delete();
      }
    }
    return published;
  }
}

/// Sources returned by this turn's search tool on the Agent's managed connector.
class SearchEvidence {
  SearchEvidence(this.toolName);

  final String toolName;
  final sources = <String>{};

  void observe(Object? name, Object? result) {
    if (name != toolName || result is! Map || result['isError'] == true) return;
    final content = result['content'];
    if (content is! List) return;
    for (final part in content.whereType<Map>()) {
      if (part['type'] != 'text' || part['text'] is! String) continue;
      for (final match
          in RegExp(r'^\s*URL:\s*(https?://\S+)\s*$', multiLine: true)
              .allMatches(part['text'] as String)) {
        final url = Uri.tryParse(match[1]!);
        if (url != null && url.host.isNotEmpty) sources.add(url.toString());
      }
    }
  }
}
