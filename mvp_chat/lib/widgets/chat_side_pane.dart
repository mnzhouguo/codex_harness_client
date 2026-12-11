import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../models/chat_engine.dart';
import '../models/document_edit.dart';
import '../models/message.dart';
import '../services/app_store.dart';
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
  final _drafts = <String?, String>{};
  final _attachments = <String?, Set<String>>{};
  String? _id;
  AppStore get store => widget.store;
  Set<String> get files => _attachments.putIfAbsent(_id, () => <String>{});
  @override
  void initState() {
    super.initState();
    _id = store.activeId;
    store.addListener(_sync);
  }

  void _sync() {
    final changed = _id != store.activeId;
    if (changed) {
      _drafts[_id] = _input.text;
      _id = store.activeId;
      _input.text = _drafts[_id] ?? '';
    }
    if (changed || (_scroll.hasClients && _scroll.position.extentAfter <= 1)) {
      final previousOffset = _scroll.hasClients ? _scroll.offset : null;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted &&
            _scroll.hasClients &&
            (changed ||
                (!_scroll.position.isScrollingNotifier.value &&
                    _scroll.offset == previousOffset &&
                    _scroll.position.extentAfter > 0))) {
          _scroll.jumpTo(_scroll.position.maxScrollExtent);
        }
      });
    }
  }

  @override
  void dispose() {
    store.removeListener(_sync);
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _send() {
    if (store.sending ||
        _input.text.trim().isEmpty ||
        !_input.value.composing.isCollapsed) return;
    if (store.documentSelection != null) {
      store.refreshCleanEditor();
      if (store.documentSelection == null) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('文档已更新，请重新选择要引用的内容。')));
        return;
      }
    }
    final body = [
      _input.text.trim(),
      if (files.isNotEmpty) '附件：\n${files.join("\n")}'
    ].join('\n\n');
    if (store.hasWorkDirectory) {
      _input.clear();
      setState(files.clear);
    }
    store.sendUserMessage(body);
    widget.inputFocus.requestFocus();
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
    return Stack(children: [
      Padding(
          padding: const EdgeInsets.only(top: 46),
          child: Container(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
              decoration: BoxDecoration(
                  gradient: const LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [Colors.white, Color(0xfff6f8fc)]),
                  border: Border.all(color: const Color(0xffbdcadc)),
                  borderRadius: BorderRadius.circular(22),
                  boxShadow: const [
                    BoxShadow(
                        color: Color(0x18374f77),
                        blurRadius: 16,
                        offset: Offset(0, 5))
                  ]),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (selection != null && store.openFilePath != null)
                      Row(children: [
                        const Icon(Icons.format_quote, size: 16, color: AppTheme.inkMuted),
                        const SizedBox(width: 6),
                        Expanded(child: Text('已选原文 · ${(store.selectionPreview ?? store.editorText.substring(selection.start, selection.end)).replaceAll(RegExp(r"\s+"), " ")}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: AppTheme.subhead)),
                        IconButton(tooltip: '取消引用选区', visualDensity: VisualDensity.compact,
                          onPressed: () => store.selectDocumentText(null), icon: const Icon(Icons.close, size: 15)),
                      ])
                    else if (store.openFilePath != null)
                      TextButton.icon(
                          onPressed: widget.onShowDocument,
                          icon:
                              const Icon(Icons.description_outlined, size: 14),
                          label: Text(store.openFileLabel,
                              overflow: TextOverflow.ellipsis, maxLines: 1)),
                    if (files.isNotEmpty)
                      ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 74),
                          child: SingleChildScrollView(
                              child: Wrap(spacing: 4, children: [
                            for (final path in files)
                              InputChip(
                                  label: Text(p.basename(path)),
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
                        child: TextField(
                            controller: _input,
                            focusNode: widget.inputFocus,
                            minLines: 2,
                            maxLines: 4,
                            decoration: const InputDecoration(
                                hintText: '输入问题，或描述你想完成的工作…',
                                border: InputBorder.none,
                                enabledBorder: InputBorder.none,
                                focusedBorder: InputBorder.none,
                                filled: false))),
                    Row(children: [
                      PopupMenuButton<String>(
                          tooltip: '新增文件',
                          icon: const Icon(Icons.add),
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
                                  final count = (utf8
                                              .encode([
                                                store.editorText,
                                                value.text,
                                                ...messages.map((m) => m.text)
                                              ].join('\n'))
                                              .length /
                                          3)
                                      .ceil();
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
                                  const Icon(Icons.expand_more, size: 16)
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
                                  backgroundColor: AppTheme.navy,
                                  foregroundColor: Colors.white),
                              onPressed:
                                  store.sending || value.text.trim().isEmpty
                                      ? null
                                      : _send,
                              icon: const Icon(CupertinoIcons.paperplane_fill,
                                  size: 17))),
                    ])
                  ]))),
      Positioned(top: 1, right: 22, child: _Mascot(working: store.sending)),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final messages = store.active?.messages ?? const <TimelineItem>[];
    final empty = messages.isEmpty;
    final stage = Padding(
        padding: const EdgeInsets.symmetric(horizontal: 18),
        child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 710),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (empty) ...[
                const Text('今天想从哪里开始？', style: AppTheme.largeTitle),
                const SizedBox(height: 8),
                const Text('围绕当前文档，和工作助理聊聊。', style: AppTheme.subhead)
              ],
              _composer(messages),
              if (empty)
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
    return ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: ColoredBox(
            color: Colors.white,
            child: Column(children: [
              if (empty)
                Expanded(
                    child: Center(child: SingleChildScrollView(child: stage)))
              else ...[
                Expanded(
                  child: LayoutBuilder(builder: (context, bounds) {
                    final inset = math.max(20.0, (bounds.maxWidth - 718) / 2);
                    return RawScrollbar(
                      controller: _scroll,
                      thumbVisibility: true,
                      interactive: true,
                      scrollbarOrientation: ScrollbarOrientation.right,
                      thickness: 6,
                      minThumbLength: 40,
                      radius: const Radius.circular(3),
                      thumbColor: const Color(0xffe4e4e5),
                      child: SingleChildScrollView(
                        controller: _scroll,
                        padding: EdgeInsets.symmetric(
                            horizontal: inset, vertical: 20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final message in messages)
                              _TimelineTile(
                                store: store,
                                key: ValueKey(message.id),
                                item: message,
                              ),
                          ],
                        ),
                      ),
                    );
                  }),
                ),
                ConstrainedBox(
                    constraints: BoxConstraints(
                        maxHeight: MediaQuery.sizeOf(context).height * .49),
                    child: SingleChildScrollView(child: stage)),
              ],
              const Padding(
                  padding: EdgeInsets.all(8),
                  child: Text('Enter 发送　·　Shift + Enter 换行',
                      style: AppTheme.caption)),
            ])));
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
      TimelineKind.userText => _UserBubble(text: item.text),
      TimelineKind.assistantText => _AssistantBlock(item: item, store: store),
      TimelineKind.command => _ToolCard(
          icon: CupertinoIcons.chevron_left_slash_chevron_right,
          title: item.title ?? '命令执行',
          detail: item.detail,
          running: item.running,
          tone: _ToolTone.command,
        ),
      TimelineKind.fileChange => _ToolCard(
          icon: CupertinoIcons.doc_on_doc,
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
  const _UserBubble({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 9),
        constraints: const BoxConstraints(maxWidth: 308),
        decoration: const BoxDecoration(
          color: Color(0xffeef1f6),
          borderRadius: BorderRadius.only(
            topLeft: Radius.circular(12),
            topRight: Radius.circular(12),
            bottomLeft: Radius.circular(12),
            bottomRight: Radius.circular(4),
          ),
        ),
        child: SelectableText(
          text,
          style: AppTheme.callout.copyWith(
            color: AppTheme.ink,
            fontSize: 13.5,
            height: 1.48,
          ),
        ),
      ),
    );
  }
}

class _AssistantBlock extends StatelessWidget {
  const _AssistantBlock({required this.item, required this.store});
  final AppStore store;
  final TimelineItem item;

  @override
  Widget build(BuildContext context) {
    final body = item.running ? item.text.split('```document-edit').first.trimRight() : item.text;
    final empty = body.trim().isEmpty;
    final isError = item.text.startsWith('错误：') ||
        item.text.startsWith('调用 Codex CLI 失败') ||
        item.text.startsWith('调用 自研 NAR 失败') ||
        item.text.startsWith('无法启动 ');
    if (isError && !item.running) {
      return Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(
          color: AppTheme.dangerSoft,
          borderRadius: BorderRadius.circular(AppTheme.radiusMd),
          border: Border.all(color: AppTheme.dangerBorder),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Padding(
              padding: EdgeInsets.only(top: 2),
              child: Icon(
                CupertinoIcons.exclamationmark_circle,
                size: 14,
                color: AppTheme.danger,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: SelectableText(
                item.text,
                style: AppTheme.subhead.copyWith(
                  fontSize: 12.5,
                  height: 1.48,
                  color: AppTheme.danger,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Row(children: [
            SizedBox.square(
                dimension: 25, child: CustomPaint(painter: _ReplyAvatar())),
            SizedBox(width: 6),
            Text('企业轻办公', style: AppTheme.headline)
          ]),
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
                : Text(item.edits.any((e) => e.status == '待确认') ? '等待你确认修改' : '已完成', style: AppTheme.caption),
          ),
          if (!empty || (!item.running && item.edits.isEmpty))
            MarkdownBody(
              data: empty ? '…' : body,
              selectable: true,
              styleSheet: MarkdownStyleSheet(
                p: AppTheme.body.copyWith(
                  fontSize: 13.5,
                  height: 1.58,
                  color: AppTheme.ink,
                ),
                h1: AppTheme.headline.copyWith(fontSize: 18),
                h2: AppTheme.headline.copyWith(fontSize: 16),
                h3: AppTheme.headline.copyWith(fontSize: 14.5),
                code: AppTheme.mono.copyWith(
                  fontSize: 12,
                  color: AppTheme.ink,
                  backgroundColor: AppTheme.surfaceSubtle,
                ),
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
                  fontSize: 13.5,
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
            icon: const Icon(Icons.copy_outlined, size: 15),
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
                      ? Icons.thumb_up_outlined
                      : Icons.thumb_down_outlined,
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
                      ? Icons.volume_up_outlined
                      : Icons.stop_outlined,
                  size: 16),
              onPressed: _speak),
      ]);
}

enum _ToolTone { command, file }

class _ToolCard extends StatelessWidget {
  const _ToolCard({
    required this.icon,
    required this.title,
    this.detail,
    required this.running,
    required this.tone,
  });

  final IconData icon;
  final String title;
  final String? detail;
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
                        ? CupertinoIcons.chevron_down
                        : CupertinoIcons.chevron_right,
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
            child: Icon(CupertinoIcons.info, size: 14, color: AppTheme.warn),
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
