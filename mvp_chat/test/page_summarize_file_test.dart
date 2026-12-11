import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/additional_context_builder.dart';
import 'package:mvp_chat/services/app_server_session.dart';
import 'package:mvp_chat/services/path_defaults.dart';
import 'package:mvp_chat/services/runtime_supervisor.dart';
import 'package:path/path.dart' as p;

/// 模拟页面发送：只告诉 Agent 当前文件路径，让它自行读文件并总结提炼。
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('页面模拟：总结提炼单个打开文件的内容', () async {
    final apiKey = Platform.environment['NAR_API_KEY']?.trim() ?? '';
    final codexBinary = await detectDefaultCodexBinaryPath();
    if (apiKey.isEmpty) {
      // ignore: avoid_print
      print('skip: NAR_API_KEY 未设置');
      return;
    }
    if (codexBinary == null || !File(codexBinary).existsSync()) {
      // ignore: avoid_print
      print('skip: codex_harness 构建产物不存在');
      return;
    }

    final codexHome = await resolveDefaultCodexHomePath();
    final workDir = Directory(r'D:\code\codex_harness');
    expect(await workDir.exists(), isTrue);

    // 在工程 cwd 下落一份真实 md，路径进入 additionalContext（与页面一致：只传路径）。
    // UTF-8 BOM，避免 Windows 默认代码页把中文读成乱码。
    final file = File(p.join(workDir.path, '_mvp_chat_summarize_fixture.md'));
    const marker = 'MVPCHAT_FIXTURE_QKV';
    const body = '''
# Fixture: Self-Attention notes ($marker)

## Points
- Self-Attention uses Query/Key/Value weights ($marker)
- Models long-range dependency
- Cost grows with sequence length squared

## Todos
- Add one formula figure
- Compare multi-head attention in a table
''';
    await file.writeAsBytes([0xEF, 0xBB, 0xBF, ...utf8.encode(body)]);
    addTearDown(() async {
      if (await file.exists()) await file.delete();
    });

    final openPath = file.path;
    const builder = AdditionalContextBuilder();
    final additional = builder.build(
      knowledgeBaseLabel:
          '知识库「测试」为只读参考资料，路径：${workDir.path}。工程可写目录：${workDir.path}。',
      openDocumentText: '当前打开文档：${p.basename(openPath)}（$openPath）',
    );

    // 页面契约：不得带 untrusted name / 不得塞正文。
    expect(additional.containsKey('kb_snippet_1'), isFalse);
    expect(additional['open_document']!['value'].toString(), contains(openPath));
    expect(additional['open_document']!['value'].toString().contains('Query/Key'), isFalse);

    final supervisor = RuntimeSupervisor();
    addTearDown(() async {
      await supervisor.stop();
    });

    final rpc = await supervisor.start(
      codexBinary: codexBinary,
      codexHome: codexHome,
      extraEnv: {'NAR_API_KEY': apiKey},
    );
    final session = AppServerSession(rpc);
    await session.initialize();

    final threadId = await session.startThread(
      cwd: workDir.path,
      runtimeWorkspaceRoots: [workDir.path],
    );

    final messages = <TimelineItem>[];
    final assistant = TimelineItem(
      id: 'assistant',
      kind: TimelineKind.assistantText,
      text: '',
      createdAt: DateTime.now(),
      running: true,
    );
    messages.add(assistant);

    // 与页面发送一致：user 文本 + additionalContext（仅路径）。
    const userText =
        '请用 UTF-8 阅读当前打开的 Markdown 文件，总结提炼核心要点与待办；'
        '回复中必须出现文件里的标记 MVPCHAT_FIXTURE_QKV，并用中文列出要点。';
    await session.runTurn(
      threadId: threadId,
      userText: userText,
      messages: messages,
      assistant: assistant,
      additionalContext: additional,
    );

    expect(assistant.running, isFalse);
    expect(assistant.text.trim(), isNotEmpty);
    expect(assistant.text.contains('input[3].name'), isFalse);
    expect(assistant.text.contains('invalid_parameter'), isFalse);
    expect(assistant.text.contains('参数不合法'), isFalse);

    final lower = assistant.text.toLowerCase();
    final mentionsTopic = assistant.text.contains(marker) ||
        assistant.text.contains('Self-Attention') ||
        lower.contains('attention') ||
        assistant.text.contains('Query') ||
        assistant.text.contains('待办') ||
        assistant.text.contains('要点');
    expect(
      mentionsTopic,
      isTrue,
      reason: '模型应基于文件内容总结，实际回复：${assistant.text}',
    );
  }, timeout: const Timeout(Duration(minutes: 4)));
}
