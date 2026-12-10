import 'dart:io';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/screens/settings_screen.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/theme.dart';
import 'package:mvp_chat/widgets/create_kb_dialog.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('商业设计系统采用 Precision Architectural Light 语义色与圆角', () {
    expect(AppTheme.accent, const Color(0xFF2457C5));
    expect(AppTheme.paper, const Color(0xFFFFFFFF));
    expect(AppTheme.canvas, const Color(0xFFF4F6F8));
    expect(AppTheme.filesRail, const Color(0xFFF1F3F6));
    expect(AppTheme.outlineRail, const Color(0xFFF6F8FA));
    expect(AppTheme.assistantRail, const Color(0xFFF8F9FB));
    expect(AppTheme.line, const Color(0xFFE4E7EC));
    expect(AppTheme.ink, const Color(0xFF111827));
    expect(AppTheme.radiusMd, 8.0);
    expect(AppTheme.radiusLg, 12.0);
    expect(AppTheme.radiusXl, 14.0);

    final theme = AppTheme.light();
    expect(theme.colorScheme.primary, AppTheme.accent);
    expect(theme.scaffoldBackgroundColor, AppTheme.canvas);
    expect(theme.splashFactory, NoSplash.splashFactory);
    expect(
      theme.pageTransitionsTheme.builders[TargetPlatform.windows],
      isA<CupertinoPageTransitionsBuilder>(),
    );
  });

  test('所见即所得编辑器对齐商业纸面排版与单一强调色', () {
    final html = File('assets/md_wysiwyg/index.html').readAsStringSync();
    expect(html.contains('studio-editorial-paper'), isTrue);
    expect(html.contains('#2457C5'), isTrue);
    expect(html.contains('#FFFFFF'), isTrue);
    expect(html.contains('#111827'), isTrue);
    expect(html.contains('letter-spacing'), isTrue);
  });

  test('工作台与编辑器使用 StudioChrome 统一桌面图标体系', () {
    expect(File('lib/widgets/studio_chrome.dart').existsSync(), isTrue);
    expect(File('lib/widgets/apple_chrome.dart').existsSync(), isFalse);
    final workspace =
        File('lib/screens/workspace_screen.dart').readAsStringSync();
    final nav = File('lib/widgets/kb_nav_pane.dart').readAsStringSync();
    final editor =
        File('lib/widgets/markdown_editor_pane.dart').readAsStringSync();
    final chrome = File('lib/widgets/studio_chrome.dart').readAsStringSync();
    expect(workspace.contains('KbNavPane'), isTrue);
    expect(nav.contains('StudioIconButton'), isTrue);
    expect(editor.contains('StudioIconButton'), isTrue);
    expect(chrome.contains('StudioIconButton'), isTrue);
  });

  testWidgets('设置页使用桌面双栏配置与顶部操作栏', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true;

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: SettingsScreen(store: store),
      ),
    );
    await tester.pump();

    expect(find.byKey(const Key('settings-grouped')), findsOneWidget);
    expect(find.byKey(const Key('settings-section-work')), findsOneWidget);
    expect(find.byKey(const Key('settings-section-runtime')), findsOneWidget);
    expect(find.text('设置'), findsOneWidget);
    expect(find.text('工程'), findsOneWidget);
    expect(find.text('运行时'), findsOneWidget);
    expect(find.text('保存'), findsOneWidget);
    expect(find.text('保存并加载'), findsOneWidget);
  });

  testWidgets('创建知识库弹窗使用商业桌面表单布局', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => showCreateKbDialog(context),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('studio-dialog-create-kb')), findsOneWidget);
    expect(find.text('创建知识库'), findsOneWidget);
    expect(find.text('取消'), findsOneWidget);
    expect(find.text('创建'), findsOneWidget);
  });
}
