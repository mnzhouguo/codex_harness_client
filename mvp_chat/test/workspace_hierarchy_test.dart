import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/main.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/theme.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('工作台文件轨、标题导航、文档纸面与助理坞背景可区分且角色可读', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true;
    store.createConversation(select: true);
    store.openFilePath = r'D:\docs\层级验收.md';
    store.editorText = '# 章节一\n\n正文\n\n## 小节\n\n内容\n';

    await tester.binding.setSurfaceSize(const Size(1440, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(MvpChatApp(store: store));
    await tester.pump();
    await tester.pump();

    expect(find.text('标题导航'), findsOneWidget);
    expect(find.text('工作助理'), findsOneWidget);
    expect(find.textContaining('层级验收'), findsWidgets);

    final files = tester.widget<ColoredBox>(
      find.byKey(const Key('workspace-pane-files')),
    );
    final outline = tester.widget<ColoredBox>(
      find.byKey(const Key('workspace-pane-outline')),
    );
    final document = tester.widget<ColoredBox>(
      find.byKey(const Key('workspace-pane-document')),
    );
    final assistant = tester.widget<ColoredBox>(
      find.byKey(const Key('workspace-pane-assistant')),
    );

    expect(files.color, AppTheme.filesRail);
    expect(outline.color, AppTheme.outlineRail);
    expect(document.color, AppTheme.paper);
    expect(assistant.color, AppTheme.assistantRail);

    expect(files.color, isNot(outline.color));
    expect(outline.color, isNot(document.color));
    expect(document.color, isNot(assistant.color));
    expect(files.color, isNot(assistant.color));
    expect(files.color, isNot(document.color));

    // 苹果风亮度阶：侧栏退后 → 大纲 → 助理 → 白纸面最亮
    double luma(Color c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    expect(luma(files.color!), lessThan(luma(outline.color!)));
    expect(luma(outline.color!), lessThanOrEqualTo(luma(assistant.color!)));
    expect(luma(assistant.color!), lessThan(luma(document.color!)));
  });
}
