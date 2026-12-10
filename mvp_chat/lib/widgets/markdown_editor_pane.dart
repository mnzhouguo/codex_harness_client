import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;

import '../services/app_store.dart';
import '../theme.dart';
import 'create_kb_dialog.dart';
import 'markdown_doc_controller.dart';
import 'markdown_outline.dart';
import 'markdown_wysiwyg_editor.dart';
import 'studio_chrome.dart';

/// 中间文档工作室：左 = 可拖拽折叠的标题大纲；右 = 工具栏 + 所见即所得纸面。
class MarkdownEditorPane extends StatefulWidget {
  const MarkdownEditorPane({
    super.key,
    required this.store,
    this.usePlainEditor = false,
    this.onOpenSettings,
  });

  final AppStore store;

  /// 测试环境无法使用 WebView2 时走纯文本回退。
  final bool usePlainEditor;
  final VoidCallback? onOpenSettings;

  @override
  State<MarkdownEditorPane> createState() => _MarkdownEditorPaneState();
}

class _MarkdownEditorPaneState extends State<MarkdownEditorPane> {
  late final MarkdownDocController _controller;
  String? _boundPath;
  var _syncingFromStore = false;
  var _outlineOpen = true;
  double _outlineWidth = AppTheme.outlineWidth;
  int? _activeHeadingOffset;
  List<MarkdownHeading> _headings = const [];
  Timer? _outlineDebounce;

  static const _outlineMinWidth = 176.0;
  static const _outlineMaxWidth = 440.0;

  AppStore get store => widget.store;

  @override
  void initState() {
    super.initState();
    _controller = MarkdownDocController(text: store.editorText);
    _boundPath = store.openFilePath;
    _headings = parseMarkdownHeadings(store.editorText);
    _syncActiveHeading();
    _controller.addListener(_onControllerChanged);
    store.addListener(_syncFromStore);
  }

  @override
  void dispose() {
    _outlineDebounce?.cancel();
    store.removeListener(_syncFromStore);
    _controller.removeListener(_onControllerChanged);
    _controller.dispose();
    super.dispose();
  }

  void _onControllerChanged() {
    if (_syncingFromStore) return;
    store.updateEditorText(_controller.text);
    _outlineDebounce?.cancel();
    _outlineDebounce = Timer(const Duration(milliseconds: 120), () {
      if (!mounted) return;
      setState(() {
        _headings = parseMarkdownHeadings(_controller.text);
        _syncActiveHeading();
      });
    });
  }

  void _syncActiveHeading() {
    if (_headings.isEmpty) {
      _activeHeadingOffset = null;
      return;
    }
    final caret = _controller.caretOffset;
    int? active;
    for (final h in _headings) {
      if (h.offset <= caret) active = h.offset;
    }
    _activeHeadingOffset = active ?? _headings.first.offset;
  }

  void _syncFromStore() {
    if (store.openFilePath != _boundPath) {
      _boundPath = store.openFilePath;
      _syncingFromStore = true;
      _controller.setText(store.editorText);
      _syncingFromStore = false;
      _headings = parseMarkdownHeadings(store.editorText);
    } else if (!store.editorDirty && _controller.text != store.editorText) {
      _syncingFromStore = true;
      _controller.setText(store.editorText);
      _syncingFromStore = false;
      _headings = parseMarkdownHeadings(store.editorText);
    }
    _syncActiveHeading();
    if (mounted) setState(() {});
  }

  Future<void> _save() async {
    if (_controller.text != store.editorText) {
      store.updateEditorText(_controller.text);
    }
    await store.saveOpenFile();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('已保存文档'), duration: Duration(seconds: 1)),
    );
  }

  Future<void> _createKb() async {
    final result = await showCreateKbDialog(context);
    if (result == null) return;
    try {
      await store.createKnowledgeBase(name: result.name, rootPath: result.path);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('创建失败：$e')),
      );
    }
  }

  void _jumpTo(MarkdownHeading heading) {
    final offset = heading.offset.clamp(0, _controller.text.length);
    _controller.jumpTo(offset);
    _activeHeadingOffset = offset;
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final hasFile = store.openFilePath != null;

    return ColoredBox(
      color: AppTheme.paper,
      child: !hasFile
          ? _EmptyPaper(
              store: store,
              onCreateKb: _createKb,
              onOpenSettings: widget.onOpenSettings,
            )
          : CallbackShortcuts(
              bindings: {
                const SingleActivator(LogicalKeyboardKey.keyS, control: true):
                    _save,
                const SingleActivator(LogicalKeyboardKey.keyB, control: true):
                    _controller.bold,
                const SingleActivator(LogicalKeyboardKey.keyI, control: true):
                    _controller.italic,
                const SingleActivator(LogicalKeyboardKey.keyZ, control: true):
                    _controller.undo,
                const SingleActivator(
                  LogicalKeyboardKey.keyZ,
                  control: true,
                  shift: true,
                ): _controller.redo,
              },
              child: Focus(
                autofocus: true,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_outlineOpen) ...[
                      ColoredBox(
                        key: const Key('workspace-pane-outline'),
                        color: AppTheme.outlineRail,
                        child: SizedBox(
                          key: const Key('markdown-outline'),
                          width: _outlineWidth,
                          child: _OutlinePane(
                            fileName: store.openFileLabel,
                            headings: _headings,
                            activeOffset: _activeHeadingOffset,
                            onSelect: _jumpTo,
                            onCollapse: () =>
                                setState(() => _outlineOpen = false),
                          ),
                        ),
                      ),
                      _OutlineResizeHandle(
                        onDrag: (delta) {
                          setState(() {
                            _outlineWidth = (_outlineWidth + delta)
                                .clamp(_outlineMinWidth, _outlineMaxWidth);
                          });
                        },
                      ),
                    ],
                    Expanded(
                      child: ColoredBox(
                        color: AppTheme.paper,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            ListenableBuilder(
                              listenable: _controller,
                              builder: (context, _) {
                                return _FormatToolbar(
                                  dirty: store.editorDirty,
                                  canUndo: _controller.canUndo,
                                  canRedo: _controller.canRedo,
                                  outlineOpen: _outlineOpen,
                                  onExpandOutline: _outlineOpen
                                      ? null
                                      : () =>
                                          setState(() => _outlineOpen = true),
                                  onUndo: _controller.canUndo
                                      ? _controller.undo
                                      : null,
                                  onRedo: _controller.canRedo
                                      ? _controller.redo
                                      : null,
                                  controller: _controller,
                                  onSave: store.editorDirty ? _save : null,
                                );
                              },
                            ),
                            const Divider(
                              height: 1,
                              thickness: 1,
                              color: AppTheme.line,
                            ),
                            Expanded(
                              child: Stack(
                                children: [
                                  Positioned.fill(
                                    child: MarkdownWysiwygEditor(
                                      key: const Key('markdown-wysiwyg-editor'),
                                      controller: _controller,
                                      usePlainFallback: widget.usePlainEditor,
                                    ),
                                  ),
                                  ListenableBuilder(
                                    listenable: _controller,
                                    builder: (context, _) {
                                      if (_controller.text.trim().isNotEmpty) {
                                        return const SizedBox.shrink();
                                      }
                                      return const Positioned.fill(
                                        child: IgnorePointer(
                                          child: _BlankDocumentHint(),
                                        ),
                                      );
                                    },
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}

class _OutlineResizeHandle extends StatefulWidget {
  const _OutlineResizeHandle({required this.onDrag});

  final ValueChanged<double> onDrag;

  @override
  State<_OutlineResizeHandle> createState() => _OutlineResizeHandleState();
}

class _OutlineResizeHandleState extends State<_OutlineResizeHandle> {
  var _hover = false;
  var _dragging = false;

  @override
  Widget build(BuildContext context) {
    final active = _hover || _dragging;
    return MouseRegion(
      cursor: SystemMouseCursors.resizeColumn,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onHorizontalDragStart: (_) => setState(() => _dragging = true),
        onHorizontalDragEnd: (_) => setState(() => _dragging = false),
        onHorizontalDragCancel: () => setState(() => _dragging = false),
        onHorizontalDragUpdate: (details) => widget.onDrag(details.delta.dx),
        child: SizedBox(
          key: const Key('markdown-outline-resize'),
          width: 6,
          child: Center(
            child: AnimatedContainer(
              duration: AppTheme.motionFast,
              width: active ? 2 : 1,
              color: active ? AppTheme.accent : AppTheme.line,
            ),
          ),
        ),
      ),
    );
  }
}

class _OutlinePane extends StatefulWidget {
  const _OutlinePane({
    required this.fileName,
    required this.headings,
    required this.activeOffset,
    required this.onSelect,
    required this.onCollapse,
  });

  final String fileName;
  final List<MarkdownHeading> headings;
  final int? activeOffset;
  final ValueChanged<MarkdownHeading> onSelect;
  final VoidCallback onCollapse;

  @override
  State<_OutlinePane> createState() => _OutlinePaneState();
}

class _OutlinePaneState extends State<_OutlinePane> {
  final Set<int> _collapsed = {};

  @override
  void didUpdateWidget(covariant _OutlinePane oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.headings, widget.headings)) {
      final alive = {for (final h in widget.headings) h.offset};
      _collapsed.removeWhere((offset) => !alive.contains(offset));
    }
  }

  void _toggleFold(int offset) {
    setState(() {
      if (!_collapsed.remove(offset)) _collapsed.add(offset);
    });
  }

  @override
  Widget build(BuildContext context) {
    final headings = widget.headings;
    final visible = visibleMarkdownHeadings(headings, _collapsed);

    return ColoredBox(
      color: AppTheme.outlineRail,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: AppTheme.paneHeaderHeight,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Text('标题导航', style: AppTheme.paneTitleStyle),
                            if (headings.isNotEmpty) ...[
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5,
                                  vertical: 1,
                                ),
                                decoration: BoxDecoration(
                                  color: AppTheme.fill,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  '${headings.length}',
                                  style: AppTheme.mono.copyWith(
                                    fontSize: 10,
                                    color: AppTheme.inkMuted,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 2),
                        Text(
                          widget.fileName,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTheme.headline.copyWith(fontSize: 13.5),
                        ),
                      ],
                    ),
                  ),
                  StudioIconButton(
                    tooltip: '收起标题导航',
                    icon: CupertinoIcons.sidebar_left,
                    onPressed: widget.onCollapse,
                  ),
                ],
              ),
            ),
          ),
          const Divider(height: 1, thickness: 1, color: AppTheme.line),
          Expanded(
            child: headings.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(
                      '正文中的标题会自动提取为目录大纲',
                      style: AppTheme.footnote.copyWith(height: 1.5),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(8, 10, 8, 16),
                    itemCount: visible.length,
                    itemBuilder: (context, index) {
                      final h = visible[index];
                      final fullIndex =
                          headings.indexWhere((x) => x.offset == h.offset);
                      final hasChildren =
                          markdownHeadingHasChildren(headings, fullIndex);
                      return _OutlineTile(
                        key: Key('outline-heading-${h.offset}'),
                        heading: h,
                        selected: widget.activeOffset == h.offset,
                        hasChildren: hasChildren,
                        collapsed: _collapsed.contains(h.offset),
                        onToggleFold:
                            hasChildren ? () => _toggleFold(h.offset) : null,
                        onTap: () => widget.onSelect(h),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _OutlineTile extends StatefulWidget {
  const _OutlineTile({
    super.key,
    required this.heading,
    required this.selected,
    required this.hasChildren,
    required this.collapsed,
    required this.onToggleFold,
    required this.onTap,
  });

  final MarkdownHeading heading;
  final bool selected;
  final bool hasChildren;
  final bool collapsed;
  final VoidCallback? onToggleFold;
  final VoidCallback onTap;

  @override
  State<_OutlineTile> createState() => _OutlineTileState();
}

class _OutlineTileState extends State<_OutlineTile> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    final h = widget.heading;
    final selected = widget.selected;
    final bg = selected
        ? AppTheme.accentSoft
        : _hover
            ? AppTheme.fillHover
            : Colors.transparent;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(AppTheme.radiusSm),
          ),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              onTap: widget.onTap,
              hoverColor: Colors.transparent,
              child: Stack(
                alignment: Alignment.centerLeft,
                children: [
                  if (selected)
                    Positioned(
                      left: 0,
                      top: 5,
                      bottom: 5,
                      child: Container(
                        width: 2.5,
                        decoration: BoxDecoration(
                          color: AppTheme.accent,
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      6.0 + (h.level - 1) * 11,
                      6,
                      8,
                      6,
                    ),
                    child: Row(
                      children: [
                        if (widget.hasChildren)
                          IconButton(
                            key: Key('outline-fold-${h.offset}'),
                            tooltip: widget.collapsed ? '展开' : '折叠',
                            onPressed: widget.onToggleFold,
                            visualDensity: VisualDensity.compact,
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(
                              minWidth: 20,
                              minHeight: 22,
                            ),
                            icon: Icon(
                              widget.collapsed
                                  ? CupertinoIcons.chevron_right
                                  : CupertinoIcons.chevron_down,
                              size: 11,
                              color: AppTheme.inkFaint,
                            ),
                          )
                        else
                          const SizedBox(width: 20),
                        Expanded(
                          child: Text(
                            h.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: (h.level <= 1
                                    ? AppTheme.callout
                                    : AppTheme.subhead)
                                .copyWith(
                              fontSize: h.level <= 1 ? 13 : 12.5,
                              fontWeight: selected || h.level <= 2
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: selected
                                  ? AppTheme.accent
                                  : h.level <= 2
                                      ? AppTheme.ink
                                      : AppTheme.inkMuted,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

enum _BlockAction { h1, h2, h3, quote, code }

class _FormatToolbar extends StatelessWidget {
  const _FormatToolbar({
    required this.dirty,
    required this.canUndo,
    required this.canRedo,
    required this.outlineOpen,
    required this.onExpandOutline,
    required this.onUndo,
    required this.onRedo,
    required this.controller,
    required this.onSave,
  });

  final bool dirty;
  final bool canUndo;
  final bool canRedo;
  final bool outlineOpen;
  final VoidCallback? onExpandOutline;
  final VoidCallback? onUndo;
  final VoidCallback? onRedo;
  final MarkdownDocController controller;
  final VoidCallback? onSave;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: AppTheme.chromeBg,
      child: SizedBox(
        height: 44,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(
            children: [
              if (!outlineOpen) ...[
                StudioIconButton(
                  tooltip: '展开标题导航',
                  icon: CupertinoIcons.list_bullet_indent,
                  onPressed: onExpandOutline,
                ),
                const StudioToolbarDivider(),
              ],
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      StudioIconButton(
                        tooltip: '撤销 (Ctrl+Z)',
                        icon: CupertinoIcons.arrow_uturn_left,
                        onPressed: onUndo,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '重做 (Ctrl+Shift+Z)',
                        icon: CupertinoIcons.arrow_uturn_right,
                        onPressed: onRedo,
                      ),
                      const StudioToolbarDivider(),
                      _BlockMenu(controller: controller),
                      const StudioToolbarDivider(),
                      StudioIconButton(
                        tooltip: '加粗',
                        icon: CupertinoIcons.bold,
                        onPressed: controller.bold,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '斜体',
                        icon: CupertinoIcons.italic,
                        onPressed: controller.italic,
                      ),
                      const StudioToolbarDivider(),
                      StudioIconButton(
                        tooltip: '无序列表',
                        icon: CupertinoIcons.list_bullet,
                        onPressed: controller.unorderedList,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '有序列表',
                        icon: CupertinoIcons.list_number,
                        onPressed: controller.orderedList,
                      ),
                      const StudioToolbarDivider(),
                      StudioIconButton(
                        tooltip: '链接',
                        icon: CupertinoIcons.link,
                        onPressed: controller.link,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '图片',
                        icon: CupertinoIcons.photo,
                        onPressed: controller.image,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '表格',
                        icon: CupertinoIcons.table,
                        onPressed: controller.table,
                      ),
                      const SizedBox(width: 2),
                      StudioIconButton(
                        tooltip: '分割线',
                        icon: CupertinoIcons.minus,
                        onPressed: controller.horizontalRule,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: dirty ? AppTheme.warn : AppTheme.ok,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 5),
                  Text(
                    dirty ? '未保存' : '已同步',
                    style: AppTheme.footnote.copyWith(
                      fontSize: 11.5,
                      color: dirty ? AppTheme.warn : AppTheme.inkFaint,
                      fontWeight: dirty ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Tooltip(
                    message: '保存文档 (Ctrl+S)',
                    child: SizedBox(
                      height: 28,
                      child: FilledButton(
                        onPressed: onSave,
                        style: FilledButton.styleFrom(
                          backgroundColor:
                              onSave == null ? AppTheme.fill : AppTheme.accent,
                          foregroundColor:
                              onSave == null ? AppTheme.inkSubtle : Colors.white,
                          disabledBackgroundColor: AppTheme.fill,
                          disabledForegroundColor: AppTheme.inkSubtle,
                          minimumSize: const Size(0, 28),
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          shape: RoundedRectangleBorder(
                            borderRadius:
                                BorderRadius.circular(AppTheme.radiusSm),
                          ),
                          textStyle: AppTheme.footnote.copyWith(
                            fontWeight: FontWeight.w600,
                            fontSize: 12,
                          ),
                        ),
                        child: const Text('保存'),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BlockMenu extends StatelessWidget {
  const _BlockMenu({required this.controller});

  final MarkdownDocController controller;

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<_BlockAction>(
      tooltip: '段落样式',
      offset: const Offset(0, 6),
      onSelected: (action) {
        switch (action) {
          case _BlockAction.h1:
            controller.heading(1);
          case _BlockAction.h2:
            controller.heading(2);
          case _BlockAction.h3:
            controller.heading(3);
          case _BlockAction.quote:
            controller.blockquote();
          case _BlockAction.code:
            controller.fencedCode();
        }
      },
      itemBuilder: (context) => const [
        PopupMenuItem(
          value: _BlockAction.h1,
          height: 36,
          child: Text('标题 1', style: TextStyle(fontWeight: FontWeight.w700)),
        ),
        PopupMenuItem(
          value: _BlockAction.h2,
          height: 36,
          child: Text('标题 2', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
        PopupMenuItem(
          value: _BlockAction.h3,
          height: 36,
          child: Text('标题 3', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
        PopupMenuDivider(height: 8),
        PopupMenuItem(value: _BlockAction.quote, height: 36, child: Text('引用块')),
        PopupMenuItem(value: _BlockAction.code, height: 36, child: Text('代码块')),
      ],
      child: Container(
        height: 28,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(
          color: AppTheme.surface,
          borderRadius: BorderRadius.circular(AppTheme.radiusSm),
          border: Border.all(color: AppTheme.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '段落',
              style: AppTheme.subhead.copyWith(
                fontWeight: FontWeight.w500,
                fontSize: 12.5,
                color: AppTheme.ink,
              ),
            ),
            const SizedBox(width: 4),
            const Icon(
              CupertinoIcons.chevron_down,
              size: 11,
              color: AppTheme.inkFaint,
            ),
          ],
        ),
      ),
    );
  }
}

class _BlankDocumentHint extends StatelessWidget {
  const _BlankDocumentHint();

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: const Alignment(0, -0.35),
      child: Text(
        '文档为空，直接开始书写',
        style: AppTheme.callout.copyWith(color: AppTheme.inkSubtle),
      ),
    );
  }
}

class _EmptyPaper extends StatelessWidget {
  const _EmptyPaper({
    required this.store,
    required this.onCreateKb,
    this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback onCreateKb;
  final VoidCallback? onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final hasKb = store.activeKb != null;
    final hasWork = store.hasWorkDirectory;
    final workName =
        hasWork ? p.basename(store.workDirectory.trim()) : '尚未配置工程目录';

    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(32),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 540),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(
                  color: AppTheme.accentSoft,
                  borderRadius: BorderRadius.circular(AppTheme.radiusMd),
                  border: Border.all(color: AppTheme.accentBorder),
                ),
                alignment: Alignment.center,
                child: const Icon(
                  CupertinoIcons.doc_text,
                  size: 20,
                  color: AppTheme.accent,
                ),
              ),
              const SizedBox(height: 18),
              const Text('打开一篇文档开始工作', style: AppTheme.title1),
              const SizedBox(height: 8),
              Text(
                '在左侧知识库选择 Markdown 文档即可沉浸阅读与所见即所得编辑，右侧工作助理可随时协同改写或操作工程文件。',
                style: AppTheme.body.copyWith(
                  color: AppTheme.inkMuted,
                  height: 1.55,
                ),
              ),
              const SizedBox(height: 24),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: _ActionTileCard(
                      icon: CupertinoIcons.collections,
                      title: hasKb ? '切换或新增知识库' : '挂载本地知识库',
                      subtitle: hasKb
                          ? '当前已连接「${store.activeKb!.name}」，从左栏点选文档打开。'
                          : '将本机 Markdown 目录接入工作台作为只读参考库。',
                      actionLabel: hasKb ? '新建知识库' : '创建知识库',
                      onTap: onCreateKb,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _ActionTileCard(
                      icon: CupertinoIcons.folder,
                      title: hasWork ? '工程工作目录已就绪' : '配置工程工作目录',
                      subtitle: hasWork
                          ? '当前工程：$workName，工作助理可直接读写并执行命令。'
                          : '指定 Agent 的可写工作目录，解锁代码与文档自动化协作。',
                      actionLabel: hasWork ? '调整设置' : '配置工程',
                      highlight: !hasWork,
                      onTap: onOpenSettings,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 20),
              Wrap(
                spacing: 16,
                runSpacing: 8,
                children: const [
                  _KeyHint(keys: 'Ctrl + S', label: '保存文档'),
                  _KeyHint(keys: 'Ctrl + B', label: '加粗'),
                  _KeyHint(keys: 'Ctrl + ,', label: '打开设置'),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ActionTileCard extends StatefulWidget {
  const _ActionTileCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.actionLabel,
    this.highlight = false,
    this.onTap,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String actionLabel;
  final bool highlight;
  final VoidCallback? onTap;

  @override
  State<_ActionTileCard> createState() => _ActionTileCardState();
}

class _ActionTileCardState extends State<_ActionTileCard> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: widget.onTap != null
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: _hover ? AppTheme.surfaceSubtle : AppTheme.paper,
            borderRadius: BorderRadius.circular(AppTheme.radiusLg),
            border: Border.all(
              color: widget.highlight
                  ? AppTheme.warnBorder
                  : _hover
                      ? AppTheme.lineStrong
                      : AppTheme.line,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(
                    widget.icon,
                    size: 16,
                    color: widget.highlight ? AppTheme.warn : AppTheme.accent,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.title,
                      style: AppTheme.headline.copyWith(fontSize: 13.5),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                widget.subtitle,
                style: AppTheme.footnote.copyWith(
                  color: AppTheme.inkMuted,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    widget.actionLabel,
                    style: AppTheme.footnote.copyWith(
                      color: widget.highlight ? AppTheme.warn : AppTheme.accent,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 4),
                  Icon(
                    CupertinoIcons.arrow_right,
                    size: 12,
                    color: widget.highlight ? AppTheme.warn : AppTheme.accent,
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _KeyHint extends StatelessWidget {
  const _KeyHint({required this.keys, required this.label});

  final String keys;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(
            color: AppTheme.surfaceSubtle,
            borderRadius: BorderRadius.circular(4),
            border: Border.all(color: AppTheme.lineStrong),
          ),
          child: Text(
            keys,
            style: AppTheme.mono.copyWith(
              fontSize: 11,
              color: AppTheme.inkMuted,
            ),
          ),
        ),
        const SizedBox(width: 6),
        Text(label, style: AppTheme.footnote),
      ],
    );
  }
}
