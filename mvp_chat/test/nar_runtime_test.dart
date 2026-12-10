import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/services/nar_runtime.dart';
import 'package:path/path.dart' as p;

void main() {
  test('NarRuntime.executeAsync edits markdown off-isolate without blocking caller',
      () async {
    final apiKey = Platform.environment['NAR_API_KEY'] ?? '';
    expect(apiKey.isNotEmpty, isTrue, reason: 'NAR_API_KEY is required');

    final libraryPath = Platform.environment['NAR_LIBRARY_PATH']?.trim().isNotEmpty == true
        ? Platform.environment['NAR_LIBRARY_PATH']!.trim()
        : defaultNarLibraryPath();

    final workspace = await Directory.systemTemp.createTemp('mvp_nar_md_');
    addTearDown(() async {
      if (await workspace.exists()) {
        await workspace.delete(recursive: true);
      }
    });

    final request = NarRunRequest(
      libraryPath: libraryPath,
      baseUrl: Platform.environment['NAR_BASE_URL']?.trim().isNotEmpty == true
          ? Platform.environment['NAR_BASE_URL']!.trim()
          : 'https://llm.talkweb.com.cn/v1',
      apiKey: apiKey,
      model: Platform.environment['NAR_MODEL']?.trim().isNotEmpty == true
          ? Platform.environment['NAR_MODEL']!.trim()
          : 'glm-5.3-flash',
      workspace: workspace.path,
      prompt: '请用 bash 在工作区创建 notes/overview.md，内容包含标题 `# 模型层笔记` 和一行 '
          '`来源：知识库/4_模型层`。创建后用 cat 验证。',
    );

    var pulses = 0;
    final sawPulse = Completer<void>();
    final timer = Timer.periodic(const Duration(milliseconds: 40), (_) {
      pulses++;
      if (pulses >= 2 && !sawPulse.isCompleted) {
        sawPulse.complete();
      }
    });
    addTearDown(timer.cancel);

    final resultFuture = NarRuntime.executeAsync(request);
    final raced = await Future.any<bool>([
      sawPulse.future.then((_) => true),
      resultFuture.then((_) => false),
    ]);
    expect(
      raced,
      isTrue,
      reason: 'caller event loop must stay alive while native run is in progress',
    );

    final result = await resultFuture;
    timer.cancel();

    expect(result.reply.trim().isNotEmpty, isTrue, reason: 'reply=${result.reply}');
    final steps = jsonDecode(result.trace) as List<dynamic>;
    expect(steps.any((e) => (e as Map)['name'] == 'bash'), isTrue,
        reason: 'trace=${result.trace}');

    final created = File(p.join(workspace.path, 'notes', 'overview.md'));
    expect(await created.exists(), isTrue);
    final text = await created.readAsString();
    expect(text.contains('# 模型层笔记'), isTrue);
    expect(text.contains('来源：知识库/4_模型层'), isTrue);
  });
}
