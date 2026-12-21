import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/codex_conversation.dart';

import 'support/codex_test_env.dart';

/// 真实 Codex `app-server` 业务流单测。
/// 不接页面；深模块 [CodexConversation] 测通后再移植 UI。
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late CodexTestEnv env;

  setUpAll(() async {
    final loaded = await CodexTestEnv.load();
    if (loaded == null) {
      throw StateError(
        '无法加载真实 Codex 测试环境：需要 codex.exe、CODEX_HOME、以及 '
        r'%LOCALAPPDATA%\企业AI空间\mvp_chat_state_v2.json 里的 API Key',
      );
    }
    env = loaded;
  });

  test(
    '问候回合：真实 Codex 事件流投影到时间线，内容与 wire 一致',
    () async {
      final cwd = await CodexTestEnv.createWorkspace();
      final conversation = CodexConversation(
        codexBinary: env.codexBinary,
        codexHome: env.codexHome,
      );
      addTearDown(() async {
        await conversation.dispose();
        try {
          await cwd.delete(recursive: true);
        } catch (_) {}
      });

      await conversation.start(
        cwd: cwd.path,
        apiEnv: env.apiEnv,
        model: env.model,
        modelProvider: env.modelProvider,
      );

      final turn = await conversation.send('你好');
      expect(conversation.pendingPrompt, isNull);
      expect(conversation.turnRunning, isFalse);

      final assistants = turn
          .where((item) => item.kind == TimelineKind.assistantText)
          .toList();
      expect(assistants, isNotEmpty, reason: '问候至少要有一条助手回复');
      expect(assistants.last.text.trim(), isNotEmpty);
      expect(
        turn.any((item) => item.kind == TimelineKind.command),
        isFalse,
        reason: '问候不应无故跑命令',
      );

      expectTimelineMatchesCodexWire(
        messages: turn,
        wireEvents: conversation.wireEvents,
      );
    },
    timeout: const Timeout(Duration(minutes: 3)),
  );

  test(
    '列目录回合：命令与终稿分条，时间线顺序对齐真实 Codex 完成事件',
    () async {
      final cwd = await CodexTestEnv.createWorkspace();
      final conversation = CodexConversation(
        codexBinary: env.codexBinary,
        codexHome: env.codexHome,
      );
      addTearDown(() async {
        await conversation.dispose();
        try {
          await cwd.delete(recursive: true);
        } catch (_) {}
      });

      await conversation.start(
        cwd: cwd.path,
        apiEnv: env.apiEnv,
        model: env.model,
        modelProvider: env.modelProvider,
      );

      // 审批若出现：沙箱内应可直接执行；若仍请求审批则自动允许，继续真实流程。
      conversation.onChanged = () {
        final prompt = conversation.pendingPrompt;
        if (prompt == null) return;
        if (prompt.kind == 'command' || prompt.kind == 'file') {
          conversation.answerPrompt({'decision': 'accept'});
        } else if (prompt.kind == 'permissions') {
          conversation.answerPrompt({
            'permissions': prompt.permissions,
            'scope': 'turn',
          });
        }
      };

      final turn = await conversation.send(
        '请用命令列出当前目录的文件名，不要修改任何文件。'
        '列出后用一句话告诉我是否看到 marker_for_codex_live_test.txt。',
      );

      expect(conversation.pendingPrompt, isNull);
      expect(conversation.turnRunning, isFalse);

      final commands =
          turn.where((item) => item.kind == TimelineKind.command).toList();
      expect(commands, isNotEmpty, reason: '列目录必须产生独立命令条目，不能吞进助手气泡');
      expect(
        commands.any((item) =>
            item.text.contains('marker_for_codex_live_test.txt') ||
            item.title!.isNotEmpty),
        isTrue,
        reason: '命令卡片应有标题或输出',
      );

      final assistants = turn
          .where((item) => item.kind == TimelineKind.assistantText)
          .toList();
      expect(assistants, isNotEmpty);
      expect(assistants.last.text.trim(), isNotEmpty);

      // 命令与终稿是分开的条目，不是「一条气泡 + 折叠工具记录」。
      final kinds = turn
          .where((item) =>
              item.kind != TimelineKind.userText &&
              item.kind != TimelineKind.status)
          .map((item) => item.kind)
          .toList();
      expect(kinds.contains(TimelineKind.command), isTrue);
      expect(kinds.contains(TimelineKind.assistantText), isTrue);

      expectTimelineMatchesCodexWire(
        messages: turn,
        wireEvents: conversation.wireEvents,
      );

      final wireCommands = completedItemsFromWire(conversation.wireEvents)
          .where((item) => item['type'] == 'commandExecution')
          .toList();
      expect(wireCommands, isNotEmpty);
      expect(
        wireCommands.any((item) {
          final output = (item['output'] as String? ?? '');
          return output.contains('marker_for_codex_live_test.txt');
        }),
        isTrue,
        reason: '真实 Codex 命令输出应包含标记文件名',
      );
    },
    timeout: const Timeout(Duration(minutes: 4)),
  );

  test(
    '停止回合：真实 turn/interrupt 后时间线标记已停止',
    () async {
      final cwd = await CodexTestEnv.createWorkspace();
      final conversation = CodexConversation(
        codexBinary: env.codexBinary,
        codexHome: env.codexHome,
      );
      addTearDown(() async {
        await conversation.dispose();
        try {
          await cwd.delete(recursive: true);
        } catch (_) {}
      });

      await conversation.start(
        cwd: cwd.path,
        apiEnv: env.apiEnv,
        model: env.model,
        modelProvider: env.modelProvider,
      );

      final sendFuture = conversation.send(
        '请连续执行多条只读命令检查当前目录结构，尽量多跑一会儿，不要改文件。',
      );

      // 等到回合真正跑起来再停。
      final started = DateTime.now();
      while (!conversation.turnRunning &&
          DateTime.now().difference(started) < const Duration(seconds: 20)) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
      expect(conversation.turnRunning, isTrue);

      // 再等一小会儿让引擎进入工具/推理，再 interrupt。
      await Future<void>.delayed(const Duration(seconds: 2));
      await conversation.stop();
      await sendFuture;

      expect(conversation.turnRunning, isFalse);
      expect(
        conversation.messages.any((item) =>
            item.kind == TimelineKind.status && item.text.contains('已停止')),
        isTrue,
        reason: '中断后应出现「已停止」状态',
      );
      expect(
        conversation.wireEvents.any((event) {
          if (event['method'] != 'turn/completed') return false;
          final params = event['params'];
          if (params is! Map) return false;
          final turn = params['turn'];
          return turn is Map && turn['status']?.toString() == 'interrupted';
        }),
        isTrue,
        reason: '真实 Codex 应回报 turn status=interrupted',
      );
    },
    timeout: const Timeout(Duration(minutes: 3)),
  );
}

void expectTimelineMatchesCodexWire({
  required List<TimelineItem> messages,
  required List<Map<String, dynamic>> wireEvents,
}) {
  final wire = completedItemsFromWire(wireEvents);
  // Codex 真源：reasoning 的 completed.summary 经常为空，正文在 delta 里。
  final timeline = messages
      .where((item) =>
          item.kind != TimelineKind.userText &&
          item.kind != TimelineKind.status)
      .toList();

  final wireKinds = <String>[];
  for (final item in wire) {
    final type = item['type'] as String;
    switch (type) {
      case 'reasoning':
        wireKinds.add('reasoning');
      case 'agentMessage':
        final text = (item['text'] as String?)?.trim() ?? '';
        if (text.isNotEmpty) wireKinds.add('assistantText');
      case 'commandExecution':
      case 'webSearch':
      case 'mcpToolCall':
      case 'dynamicToolCall':
        wireKinds.add('command');
      case 'fileChange':
        wireKinds.add('fileChange');
      case 'plan':
        wireKinds.add('assistantText');
    }
  }

  final timelineKinds = timeline.map((item) => item.kind.name).toList();
  expect(
    timelineKinds,
    wireKinds,
    reason: '时间线种类顺序必须对齐真实 Codex item/completed\n'
        'wireItems=$wire\n'
        'timeline=${timelineSnapshot(timeline, skipUser: false)}',
  );

  for (final item in wire) {
    final type = item['type'] as String;
    if (type == 'agentMessage') {
      final text = (item['text'] as String?)?.trim() ?? '';
      if (text.isEmpty) continue;
      expect(
        timeline.any((m) =>
            m.kind == TimelineKind.assistantText && m.text.trim() == text),
        isTrue,
        reason: '缺少 Codex agentMessage 投影：$text',
      );
    } else if (type == 'commandExecution') {
      final command = (item['command'] as String?)?.trim() ?? '';
      final output = (item['output'] as String?)?.trim() ?? '';
      expect(
        timeline.any((m) {
          if (m.kind != TimelineKind.command) return false;
          final title = m.title ?? '';
          final titleOk = command.isEmpty ||
              title == command ||
              title.contains(command) ||
              command.contains(title);
          final textOk = output.isEmpty ||
              m.text.trim() == output ||
              m.text.contains(output) ||
              output.contains(m.text.trim());
          return titleOk && (output.isEmpty || textOk);
        }),
        isTrue,
        reason: '缺少 Codex commandExecution 投影：command=$command output=$output',
      );
    }
  }
}
