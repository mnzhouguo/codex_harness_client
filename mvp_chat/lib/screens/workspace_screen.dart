import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/app_store.dart';
import '../theme.dart';
import '../widgets/chat_side_pane.dart';
import '../widgets/kb_nav_pane.dart';
import '../widgets/markdown_editor_pane.dart';
import 'settings_screen.dart';

const _assistantResizeHandleWidth = 6.0;

/// 企业轻办公桌面工作台。
class WorkspaceScreen extends StatefulWidget {
  const WorkspaceScreen({super.key, required this.store});

  final AppStore store;

  @override
  State<WorkspaceScreen> createState() => _WorkspaceScreenState();
}

class _WorkspaceScreenState extends State<WorkspaceScreen> {
  double? _docWidth;
  bool _showDoc = true;
  bool _showSide = true;
  bool _drawerDoc = false;
  final _scaffold = GlobalKey<ScaffoldState>();
  final _inputFocus = FocusNode();
  final _chatKey = GlobalKey();
  final _editorKey = GlobalKey();
  final _visits = <String>[];
  int _visit = -1;
  bool _navigating = false;
  String? _lastFile;
  Object? _lastEditMark;

  static const _caption = MethodChannel('workspace/caption');
  final _captionActions = <String, VoidCallback?>{};
  (bool, bool, bool, bool)? _captionState;

  void _syncCaption(
      bool visible,
      bool compact,
      VoidCallback side,
      VoidCallback? back,
      VoidCallback? forward,
      Map<String, Map<String, VoidCallback>> menus) {
    _captionActions
      ..clear()
      ..addAll({'side': side, 'back': back, 'forward': forward});
    for (final menu in menus.values) {
      _captionActions.addAll(menu);
    }
    final state = (visible, back != null, forward != null, compact);
    if (_captionState == state) return;
    _captionState = state;
    _caption.invokeMethod<void>('update', [
      visible,
      back != null,
      forward != null,
      compact,
      for (final menu in menus.entries) [menu.key, ...menu.value.keys],
    ]);
  }

  @override
  void initState() {
    super.initState();
    if (Platform.isWindows) {
      _caption.setMethodCallHandler((call) async {
        if (call.method == 'select' && mounted)
          _captionActions[call.arguments]?.call();
      });
    }
    _record();
    widget.store.addListener(_record);
  }

  void _record() {
    final store = widget.store;
    if (store.editMark != _lastEditMark) {
      _lastEditMark = store.editMark;
      if (store.editMark != null) {
        _showDoc = true;
        _drawerDoc = true;
      }
    }
    if (_lastFile != store.openFilePath) {
      _lastFile = store.openFilePath;
      if (_lastFile != null) {
        _showDoc = true;
        _drawerDoc = true;
        if (_scaffold.currentState?.isDrawerOpen == true)
          Navigator.pop(context);
      }
    }
    final id = store.activeId;
    if (id == null || _navigating || (_visit >= 0 && _visits[_visit] == id))
      return;
    _visits.removeRange(_visit + 1, _visits.length);
    _visits.add(id);
    _visit++;
  }

  void _navigate(int step) {
    _navigating = true;
    widget.store.selectConversation(_visits[_visit += step]);
    _navigating = false;
  }

  @override
  void dispose() {
    if (Platform.isWindows) {
      _caption.setMethodCallHandler(null);
      _caption.invokeMethod<void>('hide');
    }
    widget.store.removeListener(_record);
    _inputFocus.dispose();
    super.dispose();
  }

  void _openSettings(BuildContext context) {
    Navigator.of(context).push(
      CupertinoPageRoute<void>(
        builder: (_) => SettingsScreen(store: widget.store),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    return ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          return LayoutBuilder(builder: (context, box) {
            final compact = box.maxWidth < 960;
            final narrow = box.maxWidth < 640;
            final sideWidth = narrow || !_showSide
                ? 0.0
                : (box.maxWidth * .16).clamp(205.0, 258.0);
            final maxDoc = math.max(280.0, box.maxWidth - sideWidth - 426);
            final width =
                (_docWidth ?? (box.maxWidth * .24).clamp(292.0, 394.0))
                    .clamp(280.0, maxDoc);
            final visible = compact ? _drawerDoc : _showDoc;
            void toggleSide() {
              if (narrow) {
                _scaffold.currentState?.openDrawer();
              } else {
                setState(() => _showSide = !_showSide);
              }
            }

            void document(bool show) => setState(() {
                  _drawerDoc = show;
                  _showDoc = show;
                });
            final side = KbNavPane(
                store: store,
                onLibrary: () {
                  if (_scaffold.currentState?.isDrawerOpen == true)
                    Navigator.pop(context);
                  document(true);
                });
            final editor = ColoredBox(
                color: Colors.white,
                child: Column(children: [
                  SizedBox(
                      height: 48,
                      child: Row(children: [
                        const SizedBox(width: 16),
                        Expanded(
                            child: Text(
                                store.openFilePath == null
                                    ? '文档'
                                    : store.openFileLabel,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.headline)),
                        IconButton(
                            tooltip: '收起文档',
                            onPressed: () => document(false),
                            icon: const Icon(Icons.last_page, size: 19)),
                      ])),
                  const Divider(height: 1),
                  Expanded(
                      child: MarkdownEditorPane(
                          key: _editorKey,
                          store: store,
                          onOpenSettings: () => _openSettings(context))),
                ]));
            void newChat() {
              store.createConversation(select: true);
              _inputFocus.requestFocus();
            }

            final menus = <String, Map<String, VoidCallback>>{
              '文件': {
                '新建对话': newChat,
                '保存文档': store.saveOpenFile,
                '设置': () => _openSettings(context)
              },
              '编辑': {'输入对话内容': _inputFocus.requestFocus},
              '视图': {
                '显示或隐藏侧栏': toggleSide,
                '显示或隐藏文档': () => document(!visible)
              },
              '帮助': {
                'Alt + N　新建对话': newChat,
                'Shift + Enter　换行': _inputFocus.requestFocus
              },
            };
            final back = _visit > 0 ? () => _navigate(-1) : null;
            final forward =
                _visit + 1 < _visits.length ? () => _navigate(1) : null;
            final useCaption = Platform.isWindows;
            if (Platform.isWindows) {
              _syncCaption(
                  useCaption && (ModalRoute.isCurrentOf(context) ?? false),
                  box.maxWidth < 540,
                  toggleSide,
                  back,
                  forward,
                  menus);
            }
            return CallbackShortcuts(
                bindings: {
                  const SingleActivator(LogicalKeyboardKey.keyN, alt: true):
                      newChat,
                  const SingleActivator(LogicalKeyboardKey.comma,
                      control: true): () => _openSettings(context),
                },
                child: Scaffold(
                    key: _scaffold,
                    drawer: narrow ? Drawer(width: 228, child: side) : null,
                    body: Column(children: [
                      if (useCaption)
                        const ColoredBox(
                          color: Color(0xffeeeff2),
                          child: SizedBox(width: double.infinity, height: 4),
                        ),
                      if (!useCaption)
                        Container(
                            height: 38,
                            decoration: const BoxDecoration(
                                color: Color(0xffeeeff2),
                                border: Border(
                                    bottom: BorderSide(
                                        color: AppTheme.lineStrong))),
                            child: Row(children: [
                              IconButton(
                                  tooltip: '显示或隐藏侧栏',
                                  onPressed: toggleSide,
                                  icon: const Icon(Icons.menu, size: 17)),
                              IconButton(
                                  tooltip: '后退',
                                  onPressed: back,
                                  icon: const Icon(Icons.chevron_left)),
                              IconButton(
                                  tooltip: '前进',
                                  onPressed: forward,
                                  icon: const Icon(Icons.chevron_right)),
                              for (final menu in menus.entries)
                                PopupMenuButton<String>(
                                    position: PopupMenuPosition.under,
                                    onSelected: (key) =>
                                        menu.value[key]?.call(),
                                    itemBuilder: (_) => [
                                          for (final key in menu.value.keys)
                                            PopupMenuItem(
                                                value: key, child: Text(key))
                                        ],
                                    child: Padding(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 9),
                                        child: Text(menu.key))),
                            ])),
                      Expanded(
                          child: Stack(children: [
                        Row(children: [
                          if (sideWidth > 0)
                            SizedBox(width: sideWidth, child: side),
                          if (sideWidth > 0) const VerticalDivider(width: 1),
                          Expanded(
                              child: Column(children: [
                            SizedBox(
                                height: 48,
                                child: Row(children: [
                                  const SizedBox(width: 16),
                                  const Icon(Icons.home_outlined, size: 16),
                                  const Text('  工作台  /  '),
                                  Expanded(
                                      child: Text(store.active?.title ?? '新建对话',
                                          overflow: TextOverflow.ellipsis,
                                          style: AppTheme.headline)),
                                  if (!visible)
                                    TextButton.icon(
                                        onPressed: () => document(true),
                                        icon: const Icon(
                                            Icons.view_sidebar_outlined,
                                            size: 16),
                                        label: const Text('文档')),
                                ])),
                            const Divider(height: 1),
                            Expanded(
                                child: ChatSidePane(
                                    key: _chatKey,
                                    store: store,
                                    inputFocus: _inputFocus,
                                    onShowDocument: () => document(true))),
                          ])),
                          if (!compact) ...[
                            if (visible)
                              _AssistantResizeHandle(
                                  onDrag: (delta) => setState(() => _docWidth =
                                      (width - delta).clamp(280.0, maxDoc))),
                            Offstage(
                                offstage: !visible,
                                child: SizedBox(width: width, child: editor)),
                          ],
                        ]),
                        if (compact && visible) ...[
                          Positioned.fill(
                              child: GestureDetector(
                                  onTap: () => document(false),
                                  child:
                                      const ColoredBox(color: Colors.black26))),
                          Align(
                              alignment: Alignment.centerRight,
                              child: SizedBox(
                                  width: math.min(440.0, box.maxWidth * .9),
                                  child: editor)),
                        ],
                      ])),
                    ])));
          });
        });
  }
}

class _AssistantResizeHandle extends StatefulWidget {
  const _AssistantResizeHandle({required this.onDrag});

  final ValueChanged<double> onDrag;

  @override
  State<_AssistantResizeHandle> createState() => _AssistantResizeHandleState();
}

class _AssistantResizeHandleState extends State<_AssistantResizeHandle> {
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
          key: const Key('workspace-assistant-resize'),
          width: _assistantResizeHandleWidth,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AnimatedContainer(
                duration: AppTheme.motionFast,
                width: active ? 2 : 1,
                color: active ? AppTheme.accent : AppTheme.line,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
