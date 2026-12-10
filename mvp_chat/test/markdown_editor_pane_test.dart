import 'dart:io';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/services/app_store.dart';
import 'package:mvp_chat/theme.dart';
import 'package:mvp_chat/widgets/markdown_doc_controller.dart';
import 'package:mvp_chat/widgets/markdown_editor_pane.dart';
import 'package:mvp_chat/widgets/markdown_outline.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('WYSIWYG markdown pane with outline, no source-only editor', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\docs\demo.md'
      ..editorText = '# 黎曼猜想\n\n正文一段。\n\n## Lean 语言\n\n说明。\n';

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    expect(find.text('demo.md'), findsOneWidget);
    expect(find.byKey(const Key('markdown-wysiwyg-editor')), findsOneWidget);
    expect(find.byKey(const Key('markdown-wysiwyg-fallback')), findsOneWidget);
    expect(find.byKey(const Key('markdown-preview')), findsNothing);
    expect(find.byKey(const Key('markdown-source')), findsNothing);
    expect(find.byTooltip('加粗'), findsOneWidget);
    expect(find.text('保存'), findsOneWidget);

    final outlineSize = tester.getSize(find.byKey(const Key('markdown-outline')));
    expect(outlineSize.width, greaterThanOrEqualTo(240));
  });

  testWidgets('typing does not flood store listeners on every keystroke', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\docs\live.md'
      ..editorText = '# 标题\n\n';

    var notifies = 0;
    store.addListener(() => notifies++);

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    final field = tester.widget<TextField>(find.byType(TextField));
    field.controller!.text = '# 标题\n\n你好世界连续输入测试内容';
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 150));

    expect(store.editorText.contains('你好世界'), isTrue);
    expect(store.editorDirty, isTrue);
    expect(notifies, lessThanOrEqualTo(2));
  });

  testWidgets('Chinese IME composing works through plain text input client', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\docs\ime.md'
      ..editorText = '# 标题\n\n';

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    await tester.showKeyboard(find.byType(TextField));
    await tester.pump();

    const composing = TextEditingValue(
      text: '# 标题\n\nnihao',
      selection: TextSelection.collapsed(offset: 11),
      composing: TextRange(start: 6, end: 11),
    );
    tester.testTextInput.updateEditingValue(composing);
    await tester.pump();
    await tester.pump();

    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.controller!.value.composing, const TextRange(start: 6, end: 11));
    expect(field.controller!.text.endsWith('nihao'), isTrue);

    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '# 标题\n\n你好',
        selection: TextSelection.collapsed(offset: 8),
      ),
    );
    await tester.pump();
    expect(field.controller!.text.endsWith('你好'), isTrue);
    expect(store.editorText.contains('你好'), isTrue);
  });

  testWidgets('outline parent heading can fold and expand children', (tester) async {
    SharedPreferences.setMockInitialValues({});
    const source = '''
# 父标题

## 子标题甲

### 细节

## 子标题乙

# 另一章
''';
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\docs\fold.md'
      ..editorText = source;

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();

    final outline = find.byKey(const Key('markdown-outline'));
    Finder inOutline(String title) =>
        find.descendant(of: outline, matching: find.text(title));

    expect(inOutline('父标题'), findsOneWidget);
    expect(inOutline('子标题甲'), findsOneWidget);

    final parent = parseMarkdownHeadings(source).first;
    final fold = find.byKey(Key('outline-fold-${parent.offset}'));
    await tester.tap(fold);
    await tester.pumpAndSettle();

    expect(inOutline('子标题甲'), findsNothing);
    expect(inOutline('另一章'), findsOneWidget);

    await tester.tap(fold);
    await tester.pumpAndSettle();
    expect(inOutline('子标题甲'), findsOneWidget);
  });

  testWidgets('outline width can be dragged and long titles stay one line', (tester) async {
    SharedPreferences.setMockInitialValues({});
    const longTitle = '这是一个非常非常非常非常非常非常非常非常非常非常长的章节标题用来验证省略';
    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\docs\wide.md'
      ..editorText = '# $longTitle\n\n正文。\n';

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();

    final outline = find.byKey(const Key('markdown-outline'));
    final before = tester.getSize(outline).width;
    await tester.drag(find.byKey(const Key('markdown-outline-resize')), const Offset(80, 0));
    await tester.pumpAndSettle();
    expect(tester.getSize(outline).width, closeTo(before + 80, 1));

    final titleText = tester.widget<Text>(
      find.descendant(
        of: find.byKey(const Key('outline-heading-0')),
        matching: find.byType(Text),
      ),
    );
    expect(titleText.maxLines, 1);
    expect(titleText.overflow, TextOverflow.ellipsis);
  });

  testWidgets('outline jump updates caret in markdown controller', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final filler = List.filled(60, '很长一段正文用于把第二节顶出视口。').join('\n');
    final after = List.filled(40, '第二节后面还有很多正文，保证标题能钉到视口上方。').join('\n');
    final source = '# 第一节\n\n$filler\n\n## 第二节\n\n$after\n';
    final headings = parseMarkdownHeadings(source);
    final target = headings.firstWhere((h) => h.title == '第二节');

    final store = AppStore()
      ..autoStartRuntime = false
      ..loaded = true
      ..openFilePath = r'D:\kb\notes\research.md'
      ..editorText = source;

    await tester.binding.setSurfaceSize(const Size(1200, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light(),
        home: Scaffold(
          body: MarkdownEditorPane(store: store, usePlainEditor: true),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    final outlineItem = find.byKey(Key('outline-heading-${target.offset}'));
    final gesture = await tester.createGesture(kind: PointerDeviceKind.mouse);
    await gesture.addPointer(location: Offset.zero);
    addTearDown(gesture.removePointer);
    await tester.pump();
    await gesture.moveTo(tester.getCenter(outlineItem));
    await tester.pumpAndSettle();

    await tester.tap(outlineItem);
    await tester.pump();
    await tester.pump();

    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.controller!.selection.baseOffset, target.offset);
    final selected = tester.widget<AnimatedContainer>(
      find.descendant(
        of: outlineItem,
        matching: find.byType(AnimatedContainer),
      ).first,
    );
    expect((selected.decoration as BoxDecoration).color, AppTheme.accentSoft);
  });

  test('wysiwyg editor css keeps a single scroll container', () {
    final html = File('assets/md_wysiwyg/index.html').readAsStringSync();
    expect(html.contains('single-editor-scroll'), isTrue);
    expect(html.contains('.vditor-content'), isTrue);
    expect(html.contains('overflow: hidden'), isTrue);
  });

  test('wysiwyg editor hides block chrome and heading gutter labels', () {
    final html = File('assets/md_wysiwyg/index.html').readAsStringSync();
    expect(html.contains('hide-block-chrome'), isTrue);
    expect(html.contains('.vditor-panel'), isTrue);
    expect(html.contains("content: none"), isTrue);
    expect(html.contains('h1:before'), isTrue);
  });

  test('markdown doc controller host bridge applies changes without loops', () {
    final controller = MarkdownDocController(text: 'a');
    final host = _RecordingHost();
    controller.attachHost(host);
    controller.applyHostChange(text: 'ab', offset: 2, canUndo: true);
    expect(controller.text, 'ab');
    expect(host.setTextCalls, isEmpty);

    controller.setText('abc');
    expect(host.setTextCalls, ['abc']);
    controller.jumpTo(1);
    expect(host.jumpCalls, [1]);
  });
}

class _RecordingHost implements MarkdownDocHost {
  final setTextCalls = <String>[];
  final jumpCalls = <int>[];

  @override
  void setText(String text) => setTextCalls.add(text);

  @override
  void jumpTo(int offset) => jumpCalls.add(offset);

  @override
  void focus() {}

  @override
  void undo() {}

  @override
  void redo() {}

  @override
  void bold() {}

  @override
  void italic() {}

  @override
  void unorderedList() {}

  @override
  void orderedList() {}

  @override
  void link() {}

  @override
  void image() {}

  @override
  void table() {}

  @override
  void horizontalRule() {}

  @override
  void heading(int level) {}

  @override
  void blockquote() {}

  @override
  void fencedCode() {}
}
