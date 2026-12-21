import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

import 'cloud_knowledge_service.dart';
import 'selection_skill_service.dart';

class ExpertPackageCache {
  const ExpertPackageCache({
    required this.employeeId,
    required this.version,
    required this.skills,
    required this.extraRoots,
    required this.requiresLocal,
    this.systemPrompt = '',
    this.systemPromptPath,
  });

  final String employeeId;
  final int version;
  final Map<String, SelectionSkill> skills;
  final List<String> extraRoots;
  final List<String> requiresLocal;
  /// 云端打进专家包的人设正文。
  final String systemPrompt;
  /// 本地能力缓存路径 `…/prompts/{version}/system.md`。
  final String? systemPromptPath;
}

/// 从云端专家包拉取 Skill（及知识文档）到 APP_ROOT 能力缓存。
class ExpertPackageService {
  const ExpertPackageService(this.cloud);

  final CloudKnowledgeService cloud;
  static final _pending = <String, Future<ExpertPackageCache>>{};
  static final _id = RegExp(r'^[a-zA-Z0-9_-]+$');
  static final _action = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
  static final _reserved =
      RegExp(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])$', caseSensitive: false);

  Future<ExpertPackageCache> synchronize({
    required String baseUrl,
    required int workspaceId,
    required String employeeId,
  }) async {
    if (!_id.hasMatch(employeeId) || workspaceId < 1) {
      throw const FormatException('无效的工作空间或专家档案标识。');
    }
    final home = Platform.environment['LOCALAPPDATA'] ??
        Platform.environment['USERPROFILE'] ??
        Directory.systemTemp.path;
    final origin =
        base64Url.encode(utf8.encode(baseUrl.trim())).replaceAll('=', '');
    final skillRoot = Directory(
      p.join(home, '企业AI空间', 'skills', origin, '$workspaceId', employeeId),
    );
    final knowledgeRoot = Directory(
      p.join(home, '企业AI空间', 'knowledge', origin, '$workspaceId', employeeId),
    );
    final promptRoot = Directory(
      p.join(home, '企业AI空间', 'prompts', origin, '$workspaceId', employeeId),
    );
    final key = '${skillRoot.path}|pkg';
    return _pending.putIfAbsent(
      key,
      () => _sync(
        skillRoot,
        knowledgeRoot,
        promptRoot,
        baseUrl,
        workspaceId,
        employeeId,
      ).whenComplete(() => _pending.remove(key)),
    );
  }

  Future<ExpertPackageCache> _sync(
    Directory skillRoot,
    Directory knowledgeRoot,
    Directory promptRoot,
    String baseUrl,
    int workspaceId,
    String employeeId,
  ) async {
    final result = await cloud.request(
      baseUrl,
      workspaceId,
      '/api/agent/employees/${Uri.encodeComponent(employeeId)}/expert-package/latest',
    );
    final version = result['version'];
    final skillsRaw = result['skills'];
    if (version is! int || version < 1 || skillsRaw is! List) {
      throw const FormatException('专家包数据格式无效。');
    }

    final published = <String, SelectionSkill>{};
    final roots = <String>{};
    for (final item in skillsRaw) {
      if (item
          case {
            'id': String id,
            'action': String action,
            'skillMd': String content,
            'publishedVersion': int skillVersion,
          }
          when _id.hasMatch(id) &&
              _action.hasMatch(action) &&
              skillVersion > 0 &&
              content.trim().isNotEmpty &&
              !published.containsKey(action)) {
        final folder = _reserved.hasMatch(action) ? '_$action' : action;
        final path = p.join(
          skillRoot.path,
          id,
          '$skillVersion',
          folder,
          'SKILL.md',
        );
        published[action] =
            SelectionSkill(name: action, path: path, content: content);
        roots.add(p.dirname(p.dirname(path)));
      } else {
        throw const FormatException('专家包内 Skill 标识、内容或版本无效。');
      }
    }
    if (published.isEmpty) {
      throw const FormatException('专家包内没有可用 Skill。');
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

    final knowledgeRaw = result['knowledge'];
    if (knowledgeRaw is List) {
      await knowledgeRoot.create(recursive: true);
      for (final item in knowledgeRaw) {
        if (item
            case {
              'path': String docPath,
              'content': String content,
            }
            when docPath.isNotEmpty &&
                !docPath.startsWith('/') &&
                !docPath.contains(r'\') &&
                !docPath.split('/').contains('..')) {
          final file = File(p.join(knowledgeRoot.path, docPath));
          await file.parent.create(recursive: true);
          if (!await file.exists() || await file.readAsString() != content) {
            await file.writeAsString(content, flush: true);
          }
        }
      }
    }

    final requires = <String>[];
    final requiresRaw = result['requiresLocal'];
    if (requiresRaw is List) {
      for (final item in requiresRaw) {
        if (item is String && item.trim().isNotEmpty) {
          requires.add(item.trim());
        }
      }
    }

    final systemPrompt = (result['systemPrompt'] as String?)?.trim() ?? '';
    String? systemPromptPath;
    if (systemPrompt.isNotEmpty) {
      final file = File(p.join(promptRoot.path, '$version', 'system.md'));
      await file.parent.create(recursive: true);
      if (!await file.exists() || await file.readAsString() != systemPrompt) {
        await file.writeAsString(systemPrompt, flush: true);
      }
      systemPromptPath = file.path;
    }

    return ExpertPackageCache(
      employeeId: employeeId,
      version: version,
      skills: published,
      extraRoots: roots.toList()..sort(),
      requiresLocal: requires,
      systemPrompt: systemPrompt,
      systemPromptPath: systemPromptPath,
    );
  }
}
