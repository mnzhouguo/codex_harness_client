import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/conversation_surface.dart';

void main() {
  test('tools before final answer attach under the answer block', () {
    final now = DateTime.now();
    final blocks = projectConversationSurface([
      TimelineItem(
        id: 'u1',
        kind: TimelineKind.userText,
        text: '查天气',
        createdAt: now,
      ),
      TimelineItem(
        id: 'c1',
        kind: TimelineKind.assistantText,
        text: '我先查一下',
        phase: 'commentary',
        createdAt: now,
      ),
      TimelineItem(
        id: 'r1',
        kind: TimelineKind.reasoning,
        text: 'need network',
        createdAt: now,
      ),
      TimelineItem(
        id: 'cmd1',
        kind: TimelineKind.command,
        title: 'curl weather',
        text: '{}',
        createdAt: now,
      ),
      TimelineItem(
        id: 'cmd2',
        kind: TimelineKind.command,
        title: '搜索 · changsha',
        text: 'hits',
        createdAt: now,
      ),
      TimelineItem(
        id: 'f1',
        kind: TimelineKind.fileChange,
        title: '文件变更',
        paths: ['a.txt', 'b.txt'],
        createdAt: now,
      ),
      TimelineItem(
        id: 'a1',
        kind: TimelineKind.assistantText,
        text: '明天有雪',
        phase: 'final_answer',
        createdAt: now,
      ),
    ]);

    expect(blocks.map((b) => b.kind).toList(), [
      SurfaceKind.user,
      SurfaceKind.commentary,
      SurfaceKind.answer,
    ]);
    expect(blocks[1].leadingActivity, isNull);
    final lead = blocks[2].leadingActivity!;
    expect(lead.label, '编辑了 2 个文件，执行了 1 个命令，搜索了网络');
    expect(lead.lines.map((l) => l.kind).toList(), [
      TimelineKind.command,
      TimelineKind.command,
      TimelineKind.fileChange,
    ]);
    expect(lead.lines.any((l) => l.label.contains('need network')), isFalse);
  });

  test('orphan tools become a standalone activity block', () {
    final now = DateTime.now();
    final blocks = projectConversationSurface([
      TimelineItem(
        id: 'cmd1',
        kind: TimelineKind.command,
        title: 'ls',
        text: 'a',
        running: true,
        createdAt: now,
      ),
    ]);
    expect(blocks.single.kind, SurfaceKind.activity);
    expect(blocks.single.activity!.label, '执行了 1 个命令');
    expect(blocks.single.activity!.running, isTrue);
  });

  test('powershell wrapper is stripped from short labels', () {
    final label = shortCommandLabel(
      r'''powershell.exe -NoProfile -Command "Invoke-RestMethod https://x"''',
    );
    expect(label, contains('Invoke-RestMethod'));
    expect(label, isNot(contains('powershell.exe')));
  });
}
