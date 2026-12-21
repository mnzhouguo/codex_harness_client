import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/conversation.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/widgets/chat_side_pane.dart';

void main() {
  testWidgets('activity summary expands to short call lines, not tool cards',
      (tester) async {
    final now = DateTime.now();
    final conversation = Conversation(
      id: 'test',
      title: '活动摘要',
      updatedAt: now,
      messages: [
        TimelineItem(
          id: 'A',
          kind: TimelineKind.command,
          title: 'Get-ChildItem -Name',
          text: '输出 A',
          createdAt: now,
        ),
        TimelineItem(
          id: 'B',
          kind: TimelineKind.command,
          title: '搜索 · weather',
          text: '输出 B',
          createdAt: now,
        ),
      ],
    );
    final store = AppStore()..activeId = conversation.id;
    store.conversations.add(conversation);
    final focus = FocusNode();
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: ChatSidePane(
          store: store,
          inputFocus: focus,
          onShowDocument: () {},
        ),
      ),
    ));

    expect(find.textContaining('执行了'), findsOneWidget);
    expect(find.text('工具输出'), findsNothing);
    expect(find.text('思考过程'), findsNothing);
    expect(find.text('输出 A'), findsNothing);
    expect(find.text('鸿蒙 AI 大脑'), findsNothing);

    await tester.tap(find.textContaining('执行了'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));

    expect(find.text('工具输出'), findsNothing);
    expect(find.text('思考过程'), findsNothing);
    expect(find.text('Get-ChildItem -Name'), findsOneWidget);
    expect(find.textContaining('搜索'), findsWidgets);

    await tester.tap(find.text('Get-ChildItem -Name'));
    await tester.pump();
    expect(find.text('输出 A'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    focus.dispose();
  });
}
