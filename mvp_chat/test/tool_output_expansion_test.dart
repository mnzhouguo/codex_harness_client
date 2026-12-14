import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/conversation.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/widgets/chat_side_pane.dart';

void main() {
  testWidgets('tool group and individual outputs expand independently', (tester) async {
    final now = DateTime.now();
    final conversation = Conversation(id: 'test', title: '工具记录', updatedAt: now,
      messages: [
        for (final id in ['A', 'B'])
          TimelineItem(id: id, kind: TimelineKind.command, title: id,
              text: '输出 $id', createdAt: now),
      ]);
    final store = AppStore()..activeId = conversation.id;
    store.conversations.add(conversation);
    final focus = FocusNode();
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ChatSidePane(
        store: store, inputFocus: focus, onShowDocument: () {}))));
    Future<void> toggle(Finder target) async {
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      expect(tester.takeException(), isNull);
    }
    final group = find.text('工具记录 · 2 次调用');
    await toggle(group);
    final outputs = find.text('工具输出');
    await toggle(outputs.first);
    expect(find.text('输出 A'), findsOneWidget);
    expect(find.text('输出 B'), findsNothing);
    await toggle(outputs.first);
    expect(find.text('输出 A'), findsNothing);
    await toggle(outputs.last);
    expect(find.text('输出 B'), findsOneWidget);
    await toggle(group);
    await toggle(group);
    expect(find.text('输出 A'), findsNothing);
    expect(find.text('输出 B'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    focus.dispose();
  });
}
