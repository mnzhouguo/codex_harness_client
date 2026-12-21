import 'dart:convert';

import '../models/brainstorm_session.dart';
import '../models/conversation.dart';
import '../models/message.dart';
import 'app_server_session.dart';
import 'brainstorm_skill.dart';
import 'cloud_knowledge_service.dart';
import 'thread_turn_coordinator.dart';

class BrainstormSummaryResult {
  const BrainstormSummaryResult({
    required this.minutesMd,
    required this.todos,
    required this.skillName,
  });

  final String minutesMd;
  final List<BrainstormTodo> todos;
  final String skillName;
}

/// 用云端（或本地种子）Skill + Codex CLI 整理转写 → 纪要/待办。
class BrainstormCodexSummarizer {
  BrainstormCodexSummarizer({
    required this.cloud,
    required this.coordinator,
  });

  final CloudKnowledgeService cloud;
  final ThreadTurnCoordinator coordinator;

  Future<BrainstormSummaryResult> summarize({
    required AppServerSession session,
    required String cwd,
    required String transcript,
    required String baseUrl,
    required int workspaceId,
    String? agentId,
    String? model,
    String? modelProvider,
    List<String> runtimeWorkspaceRoots = const [],
    String Function()? newId,
  }) async {
    final text = transcript.trim();
    if (text.isEmpty) {
      throw StateError('转写为空，无法整理纪要。');
    }
    final skill = await BrainstormSkillLoader(cloud).load(
      baseUrl: baseUrl,
      workspaceId: workspaceId,
      agentId: agentId,
    );

    final conv = Conversation(
      id: 'brainstorm-hidden',
      title: '头脑风暴整理',
      updatedAt: DateTime.now(),
    );
    final assistant = TimelineItem(
      id: 'brainstorm-assistant',
      kind: TimelineKind.assistantText,
      text: '',
      createdAt: DateTime.now(),
      running: true,
    );
    final messages = <ChatMessage>[assistant];

    final prev = session.selectionSkill;
    session.selectionSkill = skill;
    try {
      final prompt = '请按 Skill「$brainstormMinutesAction」整理以下头脑风暴转写。'
          '只输出 JSON。\n\n---\n$text\n---';
      await coordinator.runTurnWithRecovery(
        session: session,
        conv: conv,
        cwd: cwd,
        userText: prompt,
        messages: messages,
        runtimeWorkspaceRoots: runtimeWorkspaceRoots,
        model: model,
        modelProvider: modelProvider,
      );
    } finally {
      session.selectionSkill = prev;
    }

    final parsed = _parseJsonObject(assistant.text);
    final minutes = '${parsed['minutesMd'] ?? ''}'.trim();
    final todosRaw = parsed['todos'];
    final idOf = newId ??
        () => '${DateTime.now().microsecondsSinceEpoch}';
    final todos = <BrainstormTodo>[];
    if (todosRaw is List) {
      for (final item in todosRaw) {
        if (item is! Map) continue;
        final title = '${item['title'] ?? ''}'.trim();
        if (title.isEmpty) continue;
        todos.add(BrainstormTodo(
          id: idOf(),
          title: title,
          description: '${item['description'] ?? ''}'.trim(),
        ));
      }
    }
    return BrainstormSummaryResult(
      minutesMd: minutes.isEmpty ? '（模型未返回纪要）' : minutes,
      todos: todos,
      skillName: skill.name,
    );
  }

  static Map<String, dynamic> _parseJsonObject(String raw) {
    final trimmed = raw.trim();
    // 允许模型偶尔包 ```json
    var body = trimmed;
    final fence = RegExp(r'```(?:json)?\s*([\s\S]*?)```', multiLine: true)
        .firstMatch(trimmed);
    if (fence != null) body = fence.group(1)!.trim();
    final start = body.indexOf('{');
    final end = body.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw FormatException('Skill 输出不是 JSON 对象：${trimmed.length > 200 ? '${trimmed.substring(0, 200)}…' : trimmed}');
    }
    final decoded = jsonDecode(body.substring(start, end + 1));
    if (decoded is! Map<String, dynamic>) {
      if (decoded is Map) return Map<String, dynamic>.from(decoded);
      throw const FormatException('JSON 根节点必须是对象');
    }
    return decoded;
  }
}
