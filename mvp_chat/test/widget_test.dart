import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/main.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('workspace shows knowledge rail, document and assistant panes',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true;
    store.createConversation(select: true);

    await tester.binding.setSurfaceSize(const Size(1440, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(MvpChatApp(store: store));
    await tester.pump();
    expect(find.byKey(const Key('workspace-pane-files')), findsOneWidget);
    expect(find.byKey(const Key('workspace-pane-document')), findsOneWidget);
    expect(find.byKey(const Key('workspace-pane-assistant')), findsOneWidget);
    expect(find.text('知识库'), findsWidgets);
    expect(find.text('工作助理'), findsOneWidget);
    expect(find.text('打开一篇文档开始工作'), findsOneWidget);

    store.openFilePath = r'D:\tmp\README.md';
    store.editorText = '';
    store.notifyListeners();
    await tester.pump();
    expect(find.text('打开一篇文档开始工作'), findsNothing);
    expect(find.text('文档为空，直接开始书写'), findsOneWidget);
  });
}
