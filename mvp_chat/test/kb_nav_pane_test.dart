import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/knowledge_base.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/theme.dart';
import 'package:mvp_chat/widgets/kb_nav_pane.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('knowledge tree shows clean labels and expands folders', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true;
    store.knowledgeBases.add(
      KnowledgeBase(id: 'kb1', name: '研发知识库', rootPath: r'D:\kb'),
    );
    store.activeKbId = 'kb1';
    store.fileTree = [
      KbNode(
        name: '00_系统索引',
        path: r'D:\kb\00_系统索引',
        isDirectory: true,
        children: [
          KbNode(
            name: 'README.md',
            path: r'D:\kb\00_系统索引\README.md',
            isDirectory: false,
          ),
        ],
      ),
      KbNode(
        name: '10_概念库',
        path: r'D:\kb\10_概念库',
        isDirectory: true,
        children: const [],
      ),
    ];

    await tester.binding.setSurfaceSize(const Size(320, 720));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(body: KbNavPane(store: store)),
      ),
    );
    await tester.pump();

    expect(find.text('研发知识库'), findsOneWidget);
    // 编号前缀只用于文件系统，界面展示清洗后的名称
    expect(find.text('系统索引'), findsOneWidget);
    expect(find.text('概念库'), findsOneWidget);
    expect(find.text('00_系统索引'), findsNothing);
    expect(find.text('README'), findsOneWidget);

    // 知识库切换在文件树下方
    final switcherY = tester.getTopLeft(find.text('研发知识库')).dy;
    final treeY = tester.getTopLeft(find.text('系统索引')).dy;
    expect(switcherY, greaterThan(treeY));

    await tester.tap(find.text('系统索引'));
    await tester.pumpAndSettle();
    expect(find.text('README'), findsNothing);

    await tester.tap(find.text('系统索引'));
    await tester.pumpAndSettle();
    expect(find.text('README'), findsOneWidget);
  });
}
