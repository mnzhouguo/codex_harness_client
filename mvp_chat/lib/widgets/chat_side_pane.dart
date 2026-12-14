import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../workspace_icons.dart';
import '../models/chat_engine.dart';
import '../models/document_edit.dart';
import '../models/message.dart';
import '../services/app_store.dart';
import '../services/chat_attachments.dart';
import 'model_picker.dart';
import '../theme.dart';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';
import 'package:path/path.dart' as p;
import '../models/knowledge_base.dart';

class ChatSidePane extends StatefulWidget {
  const ChatSidePane(
      {super.key,
      required this.store,
      required this.inputFocus,
      required this.onShowDocument});
  final AppStore store;
  final FocusNode inputFocus;
  final VoidCallback onShowDocument;
  @override
  State<ChatSidePane> createState() => _ChatSidePaneState();
}

class _ChatSidePaneState extends State<ChatSidePane> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  final _messageKeys = <String, GlobalKey>{};
  bool _outlineHover = false;
  int _activeMessageIndex = -1;
  final _drafts = <String?, String>{};
  final _attachments = <String?, Set<String>>{};
  String? _id;
  bool _preparing = false;
  final _messageBytes = Expando<(String, int)>();
  (String, int) _documentBytes = ('', 0);

  int _contextBytes(List<TimelineItem> messages) {
    final doc = store.editorText;
    if (!identical(_documentBytes.$1, doc)) {
      _documentBytes = (doc, utf8.encode(doc).length);
    }
    var bytes = _documentBytes.$2 + 1 + messages.length;
    for (final message in messages) {
      var cached = _messageBytes[message];
      if (cached == null || !identical(cached.$1, message.text)) {
        cached = (message.text, utf8.encode(message.text).length);
        _messageBytes[message] = cached;
      }
      bytes += cached.$2;
    }
    return bytes;
  }
  AppStore get store => widget.store;
  Set<String> get files => _attachments.putIfAbsent(_id, () => <String>{});
  @override
  void initState() {
    super.initState();
    _id = store.activeId;
    _scroll.addListener(_syncOutlinePosition);
    store.addListener(_sync);
  }

  void _sync() {
    final changed = _id != store.activeId;
    if (changed) {
      _messageKeys.clear();
      _activeMessageIndex = -1;
      _drafts[_id] = _input.text;
      _id = store.activeId;
      _input.text = _drafts[_id] ?? '';
    }
    if (changed) showLatest();
  }

  void showLatest() {
    if (_scroll.hasClients && _scroll.position.hasContentDimensions) {
      _scroll.jumpTo(_scroll.position.minScrollExtent);
      return;
    }
    final id = store.activeId;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && store.activeId == id && _scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.minScrollExtent);
      }
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  void _syncOutlinePosition() {
    if (!_scroll.hasClients || !_scroll.position.hasContentDimensions) return;
    final count = store.active?.messages.where((m) => m.kind == TimelineKind.userText).length ?? 0;
    if (count == 0) return;
    final extent = _scroll.position.maxScrollExtent;
    final index = extent == 0 ? count - 1 :
        ((1 - _scroll.offset / extent) * (count - 1)).round().clamp(0, count - 1);
    if (_activeMessageIndex != index) setState(() => _activeMessageIndex = index);
  }

  void _jumpToMessage(TimelineItem message, int index) {
    final target = _messageKeys[message.id]?.currentContext;
    if (target == null) return;
    setState(() {
      _activeMessageIndex = index;
      _outlineHover = false;
    });
    Scrollable.ensureVisible(target,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOutCubic,
        alignment: .12);
  }

  @override
  void dispose() {
    store.removeListener(_sync);
    _scroll.removeListener(_syncOutlinePosition);
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (_preparing || store.sending ||
        (_input.text.trim().isEmpty && files.isEmpty) ||
        !_input.value.composing.isCollapsed) return;
    final selection = store.documentSelection;
    final id = store.activeId;
    final path = store.openFilePath;
    final draft = _input.text;
    final sources = files.toList();
    final workspace = store.workDirectory;
    var archived = <String>[];
    Directory? pendingBatch;
    setState(() => _preparing = true);
    try {
      await store.refreshCleanEditor();
      if (sources.isNotEmpty && workspace.trim().isNotEmpty && id != null) {
        final result = await archiveChatFiles(workspace, id, sources);
        archived = result.paths;
        pendingBatch = result.batch;
      }
      if (!mounted || store.sending || store.activeId != id ||
          workspace != store.workDirectory || store.openFilePath != path ||
          _input.text != draft || files.length != sources.length ||
          !files.containsAll(sources)) return;
      if (selection != store.documentSelection) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('文档选区已变化，请核对后重新发送。')));
        return;
      }
      final body = draft.trim().isEmpty ? '请查看本轮附件。' : draft.trim();
      if (store.hasWorkDirectory) {
        _input.clear();
        files.clear();
      }
      store.sendUserMessage(body, attachments: archived);
      pendingBatch = null;
      showLatest();
      widget.inputFocus.requestFocus();
    } on FileSystemException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('无法准备附件：${e.path ?? e.message}')));
    } finally {
      if (mounted) setState(() => _preparing = false);
      await pendingBatch?.delete(recursive: true);
    }
  }

  Iterable<KbNode> _leaves(List<KbNode> nodes) sync* {
    for (final node in nodes) {
      if (node.isDirectory) {
        yield* _leaves(node.children);
      } else {
        yield node;
      }
    }
  }

  Future<void> _attach(String value) async {
    final target = files;
    try {
      if (value == 'file') {
        final picked = await FilePicker.pickFiles();
        target.addAll(picked.map((f) => f.path).whereType<String>());
      } else if (value == 'folder') {
        final picked = await FilePicker.getDirectoryPath();
        if (picked != null) target.add(picked);
      } else {
        target.add(value);
      }
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('无法添加附件：$e')));
    }
    if (mounted) setState(() {});
  }

  Widget _composer(List<TimelineItem> messages) {
    final selection = store.documentSelection;
    final contextBytes = _contextBytes(messages);
    return Stack(children: [
      Padding(
          padding: const EdgeInsets.only(top: 27),
          child: Container(
              padding: const EdgeInsets.fromLTRB(10, 6, 10, 6),
              decoration: BoxDecoration(
                  color: AppTheme.surface,
                  border: Border.all(color: AppTheme.lineStrong),
                  borderRadius: BorderRadius.circular(17),
                  boxShadow: const [
                    BoxShadow(
                        color: Color(0x0c000000),
                        blurRadius: 8,
                        offset: Offset(0, 2))
                  ]),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (selection != null && store.openFilePath != null)
                      Row(children: [
                        const Icon(WorkspaceIcons.quote, size: 16, color: AppTheme.inkMuted),
                        const SizedBox(width: 6),
                        Expanded(child: Text('已选原文 · ${(store.selectionPreview ?? store.editorText.substring(selection.start, selection.end)).replaceAll(RegExp(r"\s+"), " ")}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: AppTheme.subhead)),
                        IconButton(tooltip: '取消引用选区', visualDensity: VisualDensity.compact,
                          onPressed: () => store.selectDocumentText(null), icon: const Icon(WorkspaceIcons.xCrossed, size: 15)),
                      ])
                    else if (store.openFilePath != null)
                      TextButton.icon(
                          onPressed: widget.onShowDocument,
                          icon:
                              const Icon(WorkspaceIcons.fileDocument, size: 14),
                          label: Text(store.openFileLabel,
                              overflow: TextOverflow.ellipsis, maxLines: 1)),
                    if (files.isNotEmpty)
                      ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 74),
                          child: SingleChildScrollView(
                              child: Wrap(spacing: 4, children: [
                            for (final path in files)
                              InputChip(
                                  tooltip: path,
                                  avatar: const Icon(WorkspaceIcons.paperclip, size: 15),
                                  label: Text(p.basename(path), maxLines: 1, overflow: TextOverflow.ellipsis),
                                  onDeleted: () =>
                                      setState(() => files.remove(path)))
                          ]))),
                    Focus(
                        onKeyEvent: (_, event) {
                          if (event is KeyDownEvent &&
                              event.logicalKey == LogicalKeyboardKey.enter &&
                              !HardwareKeyboard.instance.isShiftPressed &&
                              _input.value.composing.isCollapsed) {
                            _send();
                            return KeyEventResult.handled;
                          }
                          return KeyEventResult.ignored;
                        },
                        child: Actions(actions: {
                          PasteTextIntent: _PasteFilesAction((paths) {
                            setState(() => files.addAll(paths));
                          }, (error) => ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text(error)))),
                        }, child: TextField(
                            controller: _input,
                            focusNode: widget.inputFocus,
                            minLines: 1,
                            maxLines: 4,
                            decoration: const InputDecoration(
                                hintText: '输入消息…',
                                contentPadding: EdgeInsets.fromLTRB(7, 7, 7, 12),
                                border: InputBorder.none,
                                enabledBorder: InputBorder.none,
                                focusedBorder: InputBorder.none,
                                filled: false)))),
                    Row(children: [
                      PopupMenuButton<String>(
                          tooltip: '新增文件',
                          icon: const Icon(WorkspaceIcons.plusComposer, size: 20),
                          position: PopupMenuPosition.under,
                          onSelected: _attach,
                          itemBuilder: (_) => [
                                const PopupMenuItem(
                                    value: 'file', child: Text('本地文件')),
                                const PopupMenuItem(
                                    value: 'folder', child: Text('文件夹')),
                                for (final node in _leaves(store.fileTree))
                                  PopupMenuItem(
                                      value: node.path, child: Text(node.name)),
                              ]),
                      Expanded(
                          child: Row(
                              mainAxisAlignment: MainAxisAlignment.end,
                              children: [
                            ValueListenableBuilder(
                                valueListenable: _input,
                                builder: (_, value, __) {
                                  final count = ((contextBytes + utf8.encode(value.text).length) / 3).ceil();
                                  return Tooltip(
                                      message:
                                          '上下文用量估算　$count / 128,000 tokens',
                                      child: SizedBox.square(
                                          dimension: 14,
                                          child: CircularProgressIndicator(
                                              strokeWidth: 2.5,
                                              value:
                                                  (count / 128000).clamp(0, 1),
                                              backgroundColor:
                                                  AppTheme.lineStrong,
                                              color: AppTheme.inkMuted)));
                                }),
                            const SizedBox(width: 8),
                            PopupMenuButton<ChatEngine>(
                                tooltip: '选择对话引擎',
                                enabled: !store.sending,
                                position: PopupMenuPosition.under,
                                onSelected: store.setChatEngine,
                                itemBuilder: (_) => [
                                      for (final e in ChatEngine.values)
                                        CheckedPopupMenuItem(
                                            value: e,
                                            checked: e == store.chatEngine,
                                            child: Text(e.label))
                                    ],
                                child: Row(children: [
                                  Text(store.chatEngine.label,
                                      style: AppTheme.subhead),
                                  const Icon(WorkspaceIcons.chevronDown, size: 16)
                                ])),
                            if (store.chatEngine == ChatEngine.nar ||
                                store.codexCatalog != null)
                              Flexible(
                                child: ConstrainedBox(
                                  constraints:
                                      const BoxConstraints(maxWidth: 160),
                                  child: ModelPicker(
                                    key: ValueKey(store.chatEngine),
                                    selected: store.selectedModel,
                                    enabled: !store.sending,
                                    load: store.loadModelChoices,
                                    onSelected: store.selectModel,
                                  ),
                                ),
                              ),
                          ])),
                      const SizedBox(width: 8),
                      ValueListenableBuilder(
                          valueListenable: _input,
                          builder: (_, value, __) => IconButton.filled(
                              tooltip: '发送（Enter）',
                              style: IconButton.styleFrom(
                                  backgroundColor: AppTheme.ink,
                                  minimumSize: const Size.square(32),
                                  foregroundColor: Colors.white),
                              onPressed:
                                  _preparing || store.sending || (value.text.trim().isEmpty && files.isEmpty)
                                      ? null
                                      : _send,
                              icon: _preparing && files.isNotEmpty
                                  ? const SizedBox.square(dimension: 16, child: CircularProgressIndicator(strokeWidth: 2))
                                  : const Icon(WorkspaceIcons.arrowUp, size: 18))),
                    ])
                  ]))),
      Positioned(top: 0, right: 20, child: _Mascot(working: store.sending, size: 39)),
    ]);
  }

  @override
  Widget build(BuildContext context) => ScrollConfiguration(
      behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
      child: ColoredBox(
          color: Colors.white, child: LayoutBuilder(builder: _buildConversation)));

  Widget _buildConversation(BuildContext context, BoxConstraints bounds) {
    final messages = store.active?.messages ?? const <TimelineItem>[];
    final inset = math.max(bounds.maxWidth >= 640 ? 32.0 : 20.0, (bounds.maxWidth - 760) / 2);
    if (messages.isEmpty) {
      final stage = Padding(
          padding: EdgeInsets.symmetric(horizontal: inset),
          child: SizedBox(
              width: double.infinity,
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Text('今天想从哪里开始？', style: AppTheme.largeTitle),
                const SizedBox(height: 8),
                const Text('围绕当前文档，和工作助理聊聊。', style: AppTheme.subhead),
                _composer(messages),
                Padding(
                    padding: const EdgeInsets.only(top: 14),
                    child: Wrap(
                        spacing: 8,
                        runSpacing: 4,
                        alignment: WrapAlignment.center,
                        children: [
                          for (final item in const [
                            ('总结文档', '请总结当前文档。'),
                            ('提取要点', '请提取当前文档的要点。'),
                            ('整理提纲', '请根据当前文档整理一份提纲。')
                          ])
                            ActionChip(
                                side: const BorderSide(color: AppTheme.line),
                                backgroundColor: AppTheme.surfaceSubtle,
                                label: Text(item.$1, style: AppTheme.subhead),
                                onPressed: () {
                                  _input.value = TextEditingValue(
                                      text: item.$2,
                                      selection: TextSelection.collapsed(
                                          offset: item.$2.length));
                                  widget.inputFocus.requestFocus();
                                }),
                        ])),
              ])));
      return Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Center(child: SingleChildScrollView(child: stage)),
      );
    }

    final groups = <List<TimelineItem>>[];
    for (final item in messages) {
      if (groups.isNotEmpty && item.kind == TimelineKind.command &&
          groups.last.last.kind == TimelineKind.command) {
        groups.last.add(item);
      } else {
        groups.add([item]);
      }
    }
    final prompts = messages.where((item) => item.kind == TimelineKind.userText).toList();
    return Column(children: [
      Expanded(child: Stack(children: [
      Positioned.fill(top: 14, bottom: 14, child: RawScrollbar(
      controller: _scroll,
      thumbVisibility: true,
      interactive: true,
      scrollbarOrientation: ScrollbarOrientation.right,
      thickness: 8,
      minThumbLength: 40,
      radius: const Radius.circular(8),
      thumbColor: const Color(0x47475467),
      child: SingleChildScrollView(
        reverse: true,
        controller: _scroll,
        child: Padding(
            padding: EdgeInsets.fromLTRB(inset, 20, inset + 14, 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [for (final group in groups) Builder(builder: (_) {
                if (group.first.kind != TimelineKind.command) {
                  return _TimelineTile(store: store,
                    key: group.first.kind == TimelineKind.userText
                        ? _messageKeys.putIfAbsent(group.first.id, GlobalKey.new)
                        : ValueKey(group.first.id), item: group.first);
                }
                return Material(
                  key: ValueKey(group.first.id),
                  color: Colors.transparent,
                  child: ExpansionTile(
                    key: PageStorageKey(group.first.id),
                    dense: true,
                    tilePadding: EdgeInsets.zero,
                    shape: const Border(),
                    collapsedShape: const Border(),
                    title: Text('工具记录 · ${group.length} 次调用', style: AppTheme.subhead),
                    children: [for (final item in group) _TimelineTile(store: store, item: item)],
                  ),
                );
              })],
            ),
          ),
      ))),
      Positioned(right: 0, top: 0, child: InkWell(
        onTap: () {
          if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
        },
        child: const SizedBox(width: 14, height: 14,
          child: Center(child: Icon(Icons.arrow_drop_up, size: 12, color: Color(0x47475467)))),
      )),
      Positioned(right: 0, bottom: 0, child: InkWell(
        onTap: showLatest,
        child: const SizedBox(width: 14, height: 14,
          child: Center(child: Icon(Icons.arrow_drop_down, size: 12, color: Color(0x47475467)))),
      )),
      if (prompts.isNotEmpty)
        Positioned(right: 15, top: 14, bottom: 14,
          child: MouseRegion(
            onEnter: (_) => setState(() => _outlineHover = true),
            onExit: (_) => setState(() => _outlineHover = false),
            child: SizedBox(width: _outlineHover ? 330 : 22,
              child: _outlineHover
                  ? Align(alignment: Alignment.centerRight,
                      child: Container(
                        width: 320,
                        constraints: const BoxConstraints(maxHeight: 330),
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        decoration: BoxDecoration(color: Colors.white,
                          border: Border.all(color: AppTheme.line),
                          borderRadius: BorderRadius.circular(17),
                          boxShadow: const [BoxShadow(color: Color(0x16000000), blurRadius: 12, offset: Offset(0, 4))]),
                        child: ListView.builder(shrinkWrap: true,
                          itemCount: prompts.length,
                          itemBuilder: (_, index) {
                            final item = prompts[index];
                            final active = index == (_activeMessageIndex < 0 ? prompts.length - 1 : _activeMessageIndex);
                            return InkWell(onTap: () => _jumpToMessage(item, index),
                              child: Padding(
                                padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
                                child: Row(children: [
                                  Expanded(child: Text(item.text.replaceAll(RegExp(r'\s+'), ' ').trim(),
                                    maxLines: 1, overflow: TextOverflow.ellipsis,
                                    style: TextStyle(fontSize: 12, color: active ? AppTheme.ink : AppTheme.inkMuted,
                                      fontWeight: active ? FontWeight.w600 : FontWeight.normal))),
                                  const SizedBox(width: 12),
                                  Container(width: active ? 22 : 9, height: 2,
                                    color: active ? AppTheme.ink : AppTheme.lineStrong),
                                ]),
                              ));
                          }),
                      ))
                  : LayoutBuilder(builder: (_, limits) => Center(
                      child: SizedBox(
                        height: math.min(limits.maxHeight, prompts.length * 14.0),
                        child: ListView.builder(
                          padding: EdgeInsets.zero,
                          itemCount: prompts.length,
                          itemExtent: 14,
                          itemBuilder: (_, index) => InkWell(
                            onTap: () => _jumpToMessage(prompts[index], index),
                            child: SizedBox(width: 22,
                              child: Align(alignment: Alignment.centerRight,
                                child: Container(
                                  width: index == (_activeMessageIndex < 0 ? prompts.length - 1 : _activeMessageIndex) ? 18 : 12,
                                  height: 2,
                                  color: index == (_activeMessageIndex < 0 ? prompts.length - 1 : _activeMessageIndex)
                                      ? AppTheme.ink : AppTheme.lineStrong))),
                          ),
                        ),
                      ),
                    )),
            ),
          ),
        ),
      ])),
      Padding(
        padding: EdgeInsets.fromLTRB(inset, 0, inset, 14),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: bounds.maxHeight * .49),
          child: SingleChildScrollView(primary: false, child: _composer(messages)),
        ),
      ),
    ]);
  }
}

class _PasteFilesAction extends Action<PasteTextIntent> {
  _PasteFilesAction(this.onFiles, this.onError);
  final ValueChanged<List<String>> onFiles;
  final ValueChanged<String> onError;

  @override
  Object? invoke(PasteTextIntent intent) {
    try {
      final paths = clipboardFilePaths();
      if (paths == null) return callingAction?.invoke(intent);
      onFiles(paths);
    } on FileSystemException catch (error) {
      onError(error.message);
    }
    return null;
  }
}

class _Mascot extends StatefulWidget {
  const _Mascot({this.working = false, this.size = 65});
  final bool working;
  final double size;
  @override
  State<_Mascot> createState() => _MascotState();
}

class _MascotState extends State<_Mascot> with SingleTickerProviderStateMixin {
  late final _motion = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 4200))
    ..repeat();
  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Semantics(
      label: '小栖',
      image: true,
      child: SizedBox(
          width: widget.size,
          height: widget.size * .76,
          child: AnimatedBuilder(
              animation: _motion,
              builder: (_, __) => CustomPaint(
                  painter: _RobotPainter(_motion.value, widget.working)))));
}

class _RobotPainter extends CustomPainter {
  _RobotPainter(this.phase, this.working);
  final double phase;
  final bool working;
  @override
  void paint(Canvas c, Size size) {
    c.scale(size.width / 80);
    final pen = Paint()..isAntiAlias = true;
    void capsule(
        double x, double y, double w, double h, double radius, Color color) {
      c.drawRRect(
          RRect.fromRectAndRadius(
              Rect.fromLTWH(x, y, w, h), Radius.circular(radius)),
          pen..color = color);
    }

    c.save();
    c.translate(40, 45);
    c.rotate(-.09 + math.sin(phase * math.pi * 2) * (working ? 0.065 : 0.022));
    c.translate(-40, -45);
    for (final x in [12.0, 55.0])
      capsule(x, 4, 13, 19, 6, const Color(0xff546f9c));
    capsule(4, 12, 72, 41, 21, const Color(0xffb8c6dc));
    capsule(6, 12, 68, 37, 19, const Color(0xffedf2fb));
    capsule(13, 19, 54, 25, 12, const Color(0xff20334d));
    final blink = phase > .86 && phase < .90;
    for (final x in [27.0, 46.0])
      capsule(x, blink ? 32 : 26, 6, blink ? 2 : 9, 3, const Color(0xffa8e4ff));
    c.restore();
    for (final x in [14.0, 52.0])
      capsule(x, 49, 14, 8, 4, const Color(0xffbacbe2));
  }

  @override
  bool shouldRepaint(_RobotPainter old) =>
      old.phase != phase || old.working != working;
}

class _TimelineTile extends StatelessWidget {
  const _TimelineTile({super.key, required this.item, required this.store});
  final AppStore store;
  final TimelineItem item;

  @override
  Widget build(BuildContext context) {
    return switch (item.kind) {
      TimelineKind.userText => _UserBubble(text: item.text, paths: item.paths),
      TimelineKind.assistantText => _AssistantBlock(item: item, store: store),
      TimelineKind.command => _ToolCard(
          key: PageStorageKey('command-output-${item.id}'),
          icon: WorkspaceIcons.terminal,
          title: item.title ?? '命令执行',
          detail: item.detail,
          output: item.text,
          running: item.running,
          tone: _ToolTone.command,
        ),
      TimelineKind.fileChange => _ToolCard(
          icon: WorkspaceIcons.copy,
          title: item.title ?? '文件变更',
          detail: item.paths.isEmpty ? item.detail : item.paths.join('\n'),
          running: item.running,
          tone: _ToolTone.file,
        ),
      TimelineKind.reasoning => _ReasoningCard(item: item),
      TimelineKind.status => _StatusLine(item: item),
    };
  }
}

class _UserBubble extends StatelessWidget {
  const _UserBubble({required this.text, required this.paths});
  final String text;
  final List<String> paths;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, bounds) => Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.only(bottom: 24),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
        constraints: BoxConstraints(
          maxWidth: math.min(bounds.maxWidth, math.max(288.0, bounds.maxWidth * .70)),
        ),
        decoration: const BoxDecoration(
          color: Color(0xffe8f2fd),
          borderRadius: BorderRadius.all(Radius.circular(22)),
        ),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (paths.isNotEmpty) ...[
            Text('附录 · ${paths.length}', style: AppTheme.caption),
            for (final path in paths)
              Tooltip(message: path, child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(WorkspaceIcons.paperclip, size: 14),
                const SizedBox(width: 4),
                Flexible(child: Text(p.basename(path), maxLines: 1, overflow: TextOverflow.ellipsis)),
              ])),
            const SizedBox(height: 6),
          ],
          SelectableText(
            text,
            textWidthBasis: TextWidthBasis.longestLine,
            style: AppTheme.callout.copyWith(
              color: const Color(0xff233e60),
              fontSize: 14,
              height: 1.65,
            ),
          ),
        ]),
      ),
    ));
  }
}

class _AssistantBlock extends StatelessWidget {
  const _AssistantBlock({required this.item, required this.store});
  final AppStore store;
  final TimelineItem item;

  String _completionLabel(int seconds) {
    if (seconds == 0) return '已完成 <1s';
    if (seconds < 60) return '已完成 ${seconds}s';
    return '已完成 ${seconds ~/ 60}m${seconds % 60}s';
  }

  @override
  Widget build(BuildContext context) {
    final body = item.running ? item.text.split('```document-edit').first.trimRight() : item.text;
    final empty = body.trim().isEmpty;
    final noticePrefix = RegExp(r'^(?:错误[：:]\s*|调用 (?:Codex CLI|自研 NAR) 失败[：:]\s*)').firstMatch(body);
    if (!item.running && (noticePrefix != null || body.startsWith('无法启动 '))) {
      var notice = body.substring(noticePrefix?.end ?? 0);
      if (notice.startsWith('已达到本轮步骤上限')) {
        notice = '本轮已暂停。发送“继续”，即可接着处理。';
      }
      return Padding(
        padding: const EdgeInsets.fromLTRB(2, 4, 2, 12),
        child: Semantics(
          liveRegion: true,
          child: SelectableText.rich(TextSpan(
            style: AppTheme.body.copyWith(fontSize: 13, height: 1.55, color: AppTheme.inkMuted),
            children: [
              const TextSpan(text: '提示　', style: AppTheme.caption),
              TextSpan(text: notice),
            ],
          )),
        ),
      );
    }

    return Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            SizedBox.square(
                dimension: 25, child: CustomPaint(painter: _ReplyAvatar())),
            SizedBox(width: 6),
            Text('鸿蒙 AI 大脑', style: AppTheme.headline)
          ]),
          if (!item.running && item.elapsedSeconds != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(_completionLabel(item.elapsedSeconds!),
                  style: AppTheme.caption.copyWith(
                      fontSize: 13, fontWeight: FontWeight.w400)),
            ),
          if (item.running || item.edits.any((e) => e.status == '待确认'))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: item.running
                ? Semantics(
                    liveRegion: true,
                    child: Row(children: [
                      const ExcludeSemantics(
                          child: SizedBox.square(
                        dimension: 11,
                        child: CircularProgressIndicator(strokeWidth: 1.5),
                      )),
                      const SizedBox(width: 7),
                      Flexible(
                          child: Text(item.progress,
                              style: AppTheme.caption,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis)),
                    ]),
                  )
                : const Text('等待你确认修改', style: AppTheme.caption),
          ),
          const SizedBox(height: 10),
          if (!empty || (!item.running && item.edits.isEmpty))
            MarkdownBody(
              data: empty ? '…' : body,
              selectable: true,
              styleSheet: MarkdownStyleSheet(
                p: AppTheme.body.copyWith(
                  fontSize: 15.5,
                  height: 1.75,
                  color: AppTheme.ink,
                ),
                blockSpacing: 12,
                h1: AppTheme.headline.copyWith(fontSize: 22, height: 1.4),
                h2: AppTheme.headline.copyWith(fontSize: 19, height: 1.45),
                h3: AppTheme.headline.copyWith(fontSize: 17, height: 1.45),
                h1Padding: const EdgeInsets.only(top: 10),
                h2Padding: const EdgeInsets.only(top: 10),
                h3Padding: const EdgeInsets.only(top: 6),
                strong: const TextStyle(fontWeight: FontWeight.w700),
                tableHeadAlign: TextAlign.left,
                tableHead: AppTheme.headline.copyWith(fontSize: 14),
                tableBody: AppTheme.body.copyWith(fontSize: 14, height: 1.55),
                tableCellsPadding: const EdgeInsets.fromLTRB(6, 9, 12, 9),
                tableHeadCellsPadding: const EdgeInsets.fromLTRB(6, 9, 12, 9),
                tableBorder: const TableBorder(
                  horizontalInside: BorderSide(color: AppTheme.line),
                ),
                horizontalRuleDecoration: const BoxDecoration(
                  border: Border(top: BorderSide(color: AppTheme.line)),
                ),
                code: AppTheme.mono.copyWith(
                  fontSize: 13,
                  color: AppTheme.ink,
                  backgroundColor: AppTheme.surfaceSubtle,
                ),
                codeblockPadding: const EdgeInsets.all(14),
                codeblockDecoration: BoxDecoration(
                  color: AppTheme.surfaceSubtle,
                  borderRadius: BorderRadius.circular(AppTheme.radiusSm),
                  border: Border.all(color: AppTheme.line),
                ),
                blockquoteDecoration: const BoxDecoration(
                  border: Border(
                    left: BorderSide(color: AppTheme.lineStrong, width: 3),
                  ),
                ),
                listBullet: AppTheme.body.copyWith(
                  fontSize: 15,
                  color: AppTheme.ink,
                ),
              ),
            ),
          for (final edit in item.edits)
            _EditCard(edit: edit, item: item, store: store),
          if (!item.running && !empty) _ReplyActions(item: item, store: store),
        ]));
  }
}

class _EditCard extends StatelessWidget {
  const _EditCard({required this.edit, required this.item, required this.store});
  final DocumentEdit edit;
  final TimelineItem item;
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    Future<void> decide(bool confirm) async {
      final error = await store.decideEdit(item, edit, confirm: confirm);
      if (error != null && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error)));
      }
    }
    Widget excerpt(String label, String content) => Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: AppTheme.caption),
        SelectableText(content, style: AppTheme.body),
      ]),
    );
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: AppTheme.surfaceSubtle,
        border: Border.all(color: AppTheme.line), borderRadius: BorderRadius.circular(8)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${edit.label} · ${p.basename(edit.path)} · 第 ${edit.line} 行', style: AppTheme.headline),
        if (edit.original.isNotEmpty) excerpt('原文', edit.original),
        if (edit.replacement.isNotEmpty) excerpt('拟写入', edit.replacement),
        const SizedBox(height: 8),
        if (edit.status == '待确认')
          Wrap(spacing: 6, children: [
            FilledButton(onPressed: () => decide(true), child: const Text('确认修改')),
            TextButton(onPressed: () => decide(false), child: const Text('取消')),
          ])
        else Text(edit.status, style: AppTheme.caption),
      ]),
    );
  }
}

class _ReplyAvatar extends CustomPainter {
  const _ReplyAvatar();
  @override
  void paint(Canvas c, Size size) {
    final brush = Paint();
    final bounds = Offset.zero & size;
    c.clipPath(Path()..addOval(bounds));
    c.drawOval(bounds, brush..color = const Color(0xff565872));
    c.translate(15, 15);
    c.rotate(-.33);
    c.drawOval(const Rect.fromLTWH(-12, -8, 24, 23),
        brush..color = const Color(0xffdfdef0));
    c.drawOval(const Rect.fromLTWH(-7, -5, 18, 13),
        brush..color = const Color(0xff303447));
    for (final x in [-1.0, 6.0])
      c.drawOval(Rect.fromLTWH(x, -1, 2.4, 3.6),
          brush..color = const Color(0xffcef6ec));
  }

  @override
  bool shouldRepaint(_ReplyAvatar old) => false;
}

class _ReplyActions extends StatefulWidget {
  const _ReplyActions({required this.item, required this.store});
  final AppStore store;
  final TimelineItem item;
  @override
  State<_ReplyActions> createState() => _ReplyActionsState();
}

class _ReplyActionsState extends State<_ReplyActions> {
  Process? _voice;
  Future<void> _speak() async {
    if (_voice != null) {
      _voice!.kill();
      return;
    }
    try {
      final voice = await Process.start('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-Command',
        r"[Console]::InputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Speech; $speaker=New-Object System.Speech.Synthesis.SpeechSynthesizer; $speaker.Speak([Console]::In.ReadToEnd())"
      ]);
      if (!mounted) {
        voice.kill();
        return;
      }
      setState(() => _voice = voice);
      voice.stdin.add(utf8.encode(widget.item.text));
      await voice.stdin.close();
      final result = await voice.exitCode;
      if (mounted && result != 0 && result != -1)
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('朗读未完成')));
    } finally {
      if (mounted) setState(() => _voice = null);
    }
  }

  @override
  void dispose() {
    _voice?.kill();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Row(children: [
        IconButton(
            tooltip: '复制回复',
            icon: const Icon(WorkspaceIcons.copy, size: 15),
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: widget.item.text));
              if (context.mounted)
                ScaffoldMessenger.of(context)
                    .showSnackBar(const SnackBar(content: Text('已复制回复')));
            }),
        for (final vote in [1, -1])
          IconButton(
              tooltip: vote == 1 ? '有帮助' : '无帮助',
              icon: Icon(
                  vote == 1
                      ? WorkspaceIcons.thumbUp
                      : WorkspaceIcons.thumbDown,
                  size: 15,
                  color: widget.item.feedback == vote
                      ? AppTheme.accent
                      : AppTheme.inkMuted),
              onPressed: () {
                setState(() => widget.item.feedback =
                    widget.item.feedback == vote ? 0 : vote);
                widget.store.save();
              }),
        if (Platform.isWindows)
          IconButton(
              tooltip: _voice == null ? '朗读回复' : '停止朗读',
              icon: Icon(
                  _voice == null
                      ? WorkspaceIcons.soundOnReadOutLoudSpeaker
                      : WorkspaceIcons.stopOutline,
                  size: 16),
              onPressed: _speak),
      ]);
}

enum _ToolTone { command, file }

class _ToolCard extends StatelessWidget {
  const _ToolCard({
    super.key,
    required this.icon,
    required this.title,
    this.detail,
    this.output = '',
    required this.running,
    required this.tone,
  });

  final IconData icon;
  final String title;
  final String? detail;
  final String output;
  final bool running;
  final _ToolTone tone;

  @override
  Widget build(BuildContext context) {
    final isFile = tone == _ToolTone.file;
    final headerBg = isFile ? AppTheme.okSoft : AppTheme.surfaceSubtle;
    final accentColor = isFile ? AppTheme.ok : AppTheme.navySoft;
    final hasDetail = detail != null && detail!.trim().isNotEmpty;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
        border: Border.all(color: isFile ? AppTheme.okBorder : AppTheme.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
            color: headerBg,
            child: Row(
              children: [
                Icon(icon, size: 13, color: accentColor),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AppTheme.mono.copyWith(
                      fontSize: 11.5,
                      color: accentColor,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (running)
                  const Padding(
                    padding: EdgeInsets.only(left: 6),
                    child: SizedBox(
                      width: 11,
                      height: 11,
                      child: CircularProgressIndicator(strokeWidth: 1.5),
                    ),
                  )
                else
                  Padding(
                    padding: const EdgeInsets.only(left: 6),
                    child: Text(
                      isFile ? '已更新' : '完成',
                      style: AppTheme.caption.copyWith(
                        fontSize: 10.5,
                        color: isFile ? AppTheme.ok : AppTheme.inkFaint,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (output.isNotEmpty)
            Material(
              color: AppTheme.surface,
              child: ExpansionTile(
                dense: true,
                title: Text('工具输出', style: AppTheme.caption),
                expandedAlignment: Alignment.centerLeft,
                childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
                children: [
                  SelectableText(output,
                      key: const PageStorageKey('output-text'),
                      style: AppTheme.mono),
                ],
              ),
            ),
          if (hasDetail) ...[
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 7, 10, 8),
              child: Text(
                detail!,
                style: AppTheme.mono.copyWith(
                  fontSize: 11,
                  fontWeight: FontWeight.w400,
                  color: AppTheme.inkMuted,
                  height: 1.45,
                ),
                maxLines: 20,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ReasoningCard extends StatefulWidget {
  const _ReasoningCard({required this.item});
  final TimelineItem item;

  @override
  State<_ReasoningCard> createState() => _ReasoningCardState();
}

class _ReasoningCardState extends State<_ReasoningCard> {
  var _open = false;

  @override
  Widget build(BuildContext context) {
    final body = widget.item.text.trim().isNotEmpty
        ? widget.item.text
        : (widget.item.detail ?? '');
    if (body.isEmpty && !widget.item.running) return const SizedBox.shrink();

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
        border: Border.all(color: AppTheme.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(AppTheme.radiusMd),
            onTap: () => setState(() => _open = !_open),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              child: Row(
                children: [
                  Icon(
                    _open
                        ? WorkspaceIcons.chevronDown
                        : WorkspaceIcons.chevronRight,
                    size: 11,
                    color: AppTheme.inkFaint,
                  ),
                  const SizedBox(width: 7),
                  Text(
                    widget.item.running ? '思考中…' : '思考过程',
                    style: AppTheme.footnote.copyWith(
                      color: AppTheme.inkMuted,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  if (widget.item.running) ...[
                    const Spacer(),
                    const SizedBox(
                      width: 10,
                      height: 10,
                      child: CircularProgressIndicator(strokeWidth: 1.4),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (_open) ...[
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
              child: SelectableText(
                body.isEmpty ? '…' : body,
                style: AppTheme.footnote.copyWith(
                  height: 1.5,
                  color: AppTheme.inkFaint,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StatusLine extends StatelessWidget {
  const _StatusLine({required this.item});
  final TimelineItem item;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppTheme.warnSoft,
        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
        border: Border.all(color: AppTheme.warnBorder),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 1),
            child: Icon(WorkspaceIcons.infoCircle, size: 14, color: AppTheme.warn),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              item.title == null || item.title!.isEmpty
                  ? item.text
                  : '${item.title}\n${item.text}',
              style: AppTheme.subhead.copyWith(
                fontSize: 12.5,
                height: 1.45,
                color: AppTheme.warn,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
