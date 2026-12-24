import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/cupertino.dart';
import 'package:flutter/gestures.dart' show DragStartBehavior;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../workspace_icons.dart';
import '../services/app_store.dart';
import '../theme.dart';
import '../widgets/app_side_nav.dart';
import '../widgets/brainstorm_board.dart';
import '../widgets/chat_side_pane.dart';
import '../widgets/kb_settings_dialog.dart';
import '../widgets/file_delivery_pane.dart';
import '../widgets/work_hub.dart';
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
    _lastFile = widget.store.openFilePath;
    _record();
    widget.store.addListener(_record);
  }

  void _record() {
    final store = widget.store;
    if (store.editMark != _lastEditMark) {
      _lastEditMark = store.editMark;
      if (store.editMark != null) {
        store.documentVisible = store.documentDrawerOpen = true;
      }
    }
    if (_lastFile != store.openFilePath) {
      _lastFile = store.openFilePath;
      if (_lastFile != null) {
        store.documentVisible = store.documentDrawerOpen = true;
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

  Future<void> _openSettings(BuildContext context,
      {SettingsTab tab = SettingsTab.models}) {
    return showSettingsDialog(context, store: widget.store, initialTab: tab);
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    return WorkScope(
        key: ValueKey((store.cloudBaseUrl, store.cloudWorkspaceId)),
        base: store.cloudBaseUrl,
        space: store.cloudWorkspaceId,
        child: ListenableBuilder(
        listenable: store,
        child: FileDeliveryPane(
            key: _editorKey,
            store: store,
            onOpenSettings: () => _openSettings(context)),
        builder: (context, editorPane) {
          return LayoutBuilder(builder: (context, box) {
            final compact = box.maxWidth < 960;
            final narrow = box.maxWidth < 640;
            final work = store.workSurface;
            final workMode = work != null;
            final visible =
                compact ? store.documentDrawerOpen : store.documentVisible;
            final dockedDoc = !workMode && visible && !compact;
            final railVisible = !narrow && store.navigationVisible;
            // 固定宽侧栏；只切换右侧内容，不再叠次级导航。
            final navColumnWidth = railVisible
                ? (store.navigationWidth ?? appSideNavWidth).clamp(220.0, 320.0)
                : 0.0;
            final maxDoc = math.max(
                280.0,
                box.maxWidth -
                    navColumnWidth -
                    426 -
                    (navColumnWidth > 0 ? _assistantResizeHandleWidth : 0));
            final width =
                (store.documentWidth ?? (box.maxWidth * .24).clamp(292.0, 394.0))
                    .clamp(280.0, maxDoc);
            void toggleSide() {
              if (narrow) {
                _scaffold.currentState?.openDrawer();
              } else {
                setState(() => store.navigationVisible = !store.navigationVisible);
                store.save();
              }
            }

            void document(bool show) => setState(() {
                  if (show) store.selectNavTab(AppNavTab.library);
                  store.documentDrawerOpen = store.documentVisible = show;
                  store.save();
                });
            final reorder = !compact && !workMode;
            Widget buildNav() {
              return AppSideNav(
                store: store,
                onOpenSettings: () => _openSettings(context),
                onOpenDocument: () {
                  if (_scaffold.currentState?.isDrawerOpen == true) {
                    Navigator.pop(context);
                  }
                  document(true);
                },
              );
            }

            final side = navColumnWidth <= 0
                ? const SizedBox.shrink()
                : SizedBox(width: navColumnWidth, child: buildNav());
            final drawerSide = buildNav();
            final workPage = Material(
                color: AppTheme.surface,
                child: work == WorkSurface.brainstorm
                    ? BrainstormBoard(store: store)
                    : WorkBoard(
                        projects: work == WorkSurface.projects,
                        store: store,
                        onShowDocument: () => document(true),
                      ));
            final editor = ColoredBox(
                color: Colors.white,
                child: Stack(children: [
                  Positioned.fill(child: editorPane!),
                  if (reorder)
                    const Positioned(
                      top: 10,
                      right: 44,
                      child: _PaneGrip(WorkspacePane.document),
                    ),
                  Positioned(
                    top: 2,
                    right: 2,
                    child: IconButton(
                      tooltip: '收起交付区',
                      onPressed: () => document(false),
                      icon: const Icon(
                          WorkspaceIcons.sidebarCollapseRight, size: 19),
                    ),
                  ),
                ]));
            final chat = Material(
                color: AppTheme.surface,
                child: Column(children: [
                  SizedBox(
                      height: 44,
                      child: Row(children: [
                        const SizedBox(width: 16),
                        Expanded(
                            child: Text(store.active?.title ?? '新建对话',
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.headline)),
                        if (reorder) const _PaneGrip(WorkspacePane.chat),
                        if (!visible)
                          TextButton.icon(
                              onPressed: () => document(true),
                              icon: const Icon(WorkspaceIcons.sidebarRight,
                                  size: 16),
                              label: const Text('交付')),
                      ])),
                  const Divider(height: 1),
                  Expanded(
                      child: ChatSidePane(
                          key: _chatKey,
                          store: store,
                          inputFocus: _inputFocus,
                          onShowDocument: () => document(true))),
                ]));
            final columns = <Widget>[];
            if (workMode) {
              if (navColumnWidth > 0) {
                columns.add(SizedBox(
                    key: const ValueKey(WorkspacePane.navigation),
                    width: navColumnWidth,
                    child: side));
                columns.add(const ColoredBox(
                    color: AppTheme.line,
                    child: SizedBox(width: 1, height: double.infinity)));
              }
              columns.add(Expanded(
                  key: ValueKey(work),
                  child: workPage));
            } else {
              final order = store.paneOrder.where((pane) => switch (pane) {
                    WorkspacePane.navigation => navColumnWidth > 0,
                    WorkspacePane.document => !compact && visible,
                    WorkspacePane.chat => true,
                  }).toList();
              final chatWidth = box.maxWidth -
                  navColumnWidth -
                  (dockedDoc ? width : 0) -
                  (order.length - 1) * _assistantResizeHandleWidth;
              final slack = {
                WorkspacePane.navigation: navColumnWidth - 220,
                WorkspacePane.document: width - 280,
                WorkspacePane.chat: math.max(0.0, chatWidth - 420),
              };
              for (var i = 0; i < order.length; i++) {
                final pane = order[i];
                if (i > 0) {
                  final left = order[i - 1];
                  columns.add(_AssistantResizeHandle(
                    onDrag: (delta) => setState(() {
                      final change = delta.clamp(-slack[left]!, slack[pane]!);
                      if (left == WorkspacePane.navigation ||
                          pane == WorkspacePane.navigation) {
                        store.navigationWidth = navColumnWidth +
                            (left == WorkspacePane.navigation
                                ? change
                                : -change);
                      }
                      if (left == WorkspacePane.document ||
                          pane == WorkspacePane.document) {
                        store.documentWidth = width +
                            (left == WorkspacePane.document
                                ? change
                                : -change);
                      }
                    }),
                    onCommit: store.save,
                  ));
                }
                final content = switch (pane) {
                  WorkspacePane.navigation => side,
                  WorkspacePane.chat => chat,
                  WorkspacePane.document => editor,
                };
                final child = reorder
                    ? _PaneTarget(
                        pane: pane, onSwap: store.swapPanes, child: content)
                    : content;
                columns.add(pane == WorkspacePane.chat
                    ? Expanded(key: ValueKey(pane), child: child)
                    : SizedBox(
                        key: ValueKey(pane),
                        width: pane == WorkspacePane.document
                            ? width
                            : navColumnWidth,
                        child: child));
              }
              if (!compact && !visible) {
                columns.add(
                    Offstage(child: SizedBox(width: width, child: editor)));
              }
            }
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
                '显示或隐藏交付区': () => document(!visible)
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
                    drawer: narrow
                        ? Drawer(width: appSideNavWidth + 16, child: drawerSide)
                        : null,
                    body: Column(children: [
                      if (useCaption)
                        const ColoredBox(
                          color: AppTheme.canvas,
                          child: SizedBox(width: double.infinity, height: 4),
                        ),
                      if (!useCaption)
                        Container(
                            height: 38,
                            decoration: const BoxDecoration(
                                color: AppTheme.canvas,
                                border: Border(
                                    bottom: BorderSide(
                                        color: AppTheme.lineStrong))),
                            child: Row(children: [
                              IconButton(
                                  tooltip: '显示或隐藏侧栏',
                                  onPressed: toggleSide,
                                  icon: const Icon(WorkspaceIcons.sidebarLeft, size: 17)),
                              IconButton(
                                  tooltip: '后退',
                                  onPressed: back,
                                  icon: const Icon(WorkspaceIcons.chevronLeft)),
                              IconButton(
                                  tooltip: '前进',
                                  onPressed: forward,
                                  icon: const Icon(WorkspaceIcons.chevronRight)),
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
                        ColoredBox(color: AppTheme.surface, child: Row(children: columns)),
                        if (!workMode && compact && visible) ...[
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
        }));
  }
}

class _PaneGrip extends StatelessWidget {
  const _PaneGrip(this.pane);
  final WorkspacePane pane;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: '拖动交换${pane.label}的位置',
      child: MouseRegion(
        cursor: SystemMouseCursors.grab,
        child: Draggable<WorkspacePane>(
          data: pane,
          hitTestBehavior: HitTestBehavior.opaque,
          maxSimultaneousDrags: 1,
          dragAnchorStrategy: pointerDragAnchorStrategy,
          feedback: Material(
            elevation: 3,
            color: AppTheme.surface,
            borderRadius: BorderRadius.circular(6),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: Text(pane.label, style: AppTheme.headline),
            ),
          ),
          child: const CustomPaint(
            size: Size.square(28),
            painter: _GripDots(),
          ),
        ),
      ),
    );
  }
}

class _GripDots extends CustomPainter {
  const _GripDots();

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final paint = Paint()..color = const Color(0xFFADB5C0);
    for (var row = -1; row <= 1; row++) {
      for (var column = -1; column <= 1; column++) {
        canvas.drawCircle(center.translate(column * 3.5, row * 3.5), 0.8, paint);
      }
    }
  }

  @override
  bool shouldRepaint(_GripDots oldDelegate) => false;
}

class _PaneTarget extends StatelessWidget {
  const _PaneTarget({required this.pane, required this.onSwap, required this.child});
  final WorkspacePane pane;
  final void Function(WorkspacePane, WorkspacePane) onSwap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return DragTarget<WorkspacePane>(
      onWillAcceptWithDetails: (details) => details.data != pane,
      onAcceptWithDetails: (details) => onSwap(details.data, pane),
      builder: (context, candidates, rejected) => Stack(
        fit: StackFit.expand,
        children: [
          child,
          if (candidates.isNotEmpty)
            IgnorePointer(child: DecoratedBox(decoration: BoxDecoration(
              color: AppTheme.accent.withValues(alpha: .06),
              border: Border.all(color: AppTheme.accent, width: 2),
            ))),
        ],
      ),
    );
  }
}

class _AssistantResizeHandle extends StatefulWidget {
  const _AssistantResizeHandle({required this.onDrag, required this.onCommit});

  final ValueChanged<double> onDrag;
  final VoidCallback onCommit;

  @override
  State<_AssistantResizeHandle> createState() => _AssistantResizeHandleState();
}

class _AssistantResizeHandleState extends State<_AssistantResizeHandle> {
  var _hover = false;
  double _startX = 0;
  ValueChanged<double>? _resizeFromStart;

  @override
  Widget build(BuildContext context) {
    final active = _hover || _resizeFromStart != null;
    return MouseRegion(
      cursor: SystemMouseCursors.resizeColumn,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        dragStartBehavior: DragStartBehavior.down,
        onHorizontalDragStart: (details) => setState(() {
          _startX = details.globalPosition.dx;
          _resizeFromStart = widget.onDrag;
        }),
        onHorizontalDragEnd: (_) => _finishDrag(),
        onHorizontalDragCancel: _finishDrag,
        onHorizontalDragUpdate: (details) =>
            _resizeFromStart?.call(details.globalPosition.dx - _startX),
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

  void _finishDrag() {
    if (_resizeFromStart == null) return;
    setState(() => _resizeFromStart = null);
    widget.onCommit();
  }
}
