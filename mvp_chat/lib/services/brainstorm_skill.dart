import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;

import 'cloud_knowledge_service.dart';
import 'selection_skill_service.dart';

/// 头脑风暴纪要 Skill 的云端 action 名（Agent 档案中发布并维护）。
const brainstormMinutesAction = 'brainstorm-minutes';

/// 从云端已发布 Skill 安装；若未发布则落盘内置种子 SKILL.md，保证 Codex 可加载。
class BrainstormSkillLoader {
  BrainstormSkillLoader(this.cloud);

  final CloudKnowledgeService cloud;

  Future<SelectionSkill> load({
    required String baseUrl,
    required int workspaceId,
    String? agentId,
  }) async {
    final id = agentId?.trim();
    if (id != null && id.isNotEmpty) {
      try {
        return await SelectionSkillService(cloud).install(
          baseUrl: baseUrl,
          workspaceId: workspaceId,
          agentId: id,
          action: brainstormMinutesAction,
        );
      } catch (_) {
        // 云端未发布时回退本地种子，便于开发与演示。
      }
    }
    return _installBundledSeed();
  }

  Future<SelectionSkill> _installBundledSeed() async {
    final content =
        await rootBundle.loadString('assets/prompts/brainstorm-minutes/SKILL.md');
    final home = Platform.environment['LOCALAPPDATA'] ??
        Platform.environment['USERPROFILE'] ??
        Directory.systemTemp.path;
    final path = p.join(
      home,
      '企业AI空间',
      'skills',
      'local',
      'brainstorm',
      '1',
      brainstormMinutesAction,
      'SKILL.md',
    );
    final file = File(path);
    await file.parent.create(recursive: true);
    if (!await file.exists() || await file.readAsString() != content) {
      await file.writeAsString(content, flush: true);
    }
    return SelectionSkill(
      name: brainstormMinutesAction,
      path: path,
      content: content,
    );
  }
}
