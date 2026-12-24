import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;

import '../models/chat_engine.dart';
import '../models/digital_employee.dart';
import '../models/knowledge_base.dart';
import '../models/message.dart';
import '../models/turn_prompt.dart';
import '../services/app_store.dart';
import '../services/chat_attachments.dart';
import '../theme.dart';
import '../workspace_icons.dart';
import 'model_picker.dart';

/// 首页对话输入条：样式、附件、引擎/模型、发送逻辑的唯一实现。
/// 项目工作台等场景直接复用，禁止再造第二套 composer。
class ChatComposer extends StatefulWidget {
  const ChatComposer({
    super.key,
    required this.store,
    required this.inputFocus,
    required this.onShowDocument,
    this.contextLabel,
    this.showMascot = true,
    this.onSent,
    this.hintText = '输入消息…',
    this.expanded = false,
  });

  final AppStore store;
  final FocusNode inputFocus;
  final VoidCallback onShowDocument;
  final String? contextLabel;
  final bool showMascot;
  final VoidCallback? onSent;
  final String hintText;

  /// 新建任务空态：更高输入区，对齐 WorkBuddy 落地页比例。
  final bool expanded;

  @override
  State<ChatComposer> createState() => ChatComposerState();
}

class ChatComposerState extends State<ChatComposer> {
  final _input = TextEditingController();
  final _drafts = <String?, String>{};
  final _attachments = <String?, Set<String>>{};
  final _messageBytes = Expando<(String, int)>();
  (String, int) _documentBytes = ('', 0);
  String? _id;
  bool _preparing = false;

  AppStore get store => widget.store;
  Set<String> get files => _attachments.putIfAbsent(_id, () => <String>{});

  @override
  void initState() {
    super.initState();
    _id = store.activeId;
    _input.text = _drafts[_id] ?? '';
    store.addListener(_sync);
  }

  void _sync() {
    final restore = store.takeComposerRestore();
    if (restore != null) {
      _input.text = restore;
      _input.selection = TextSelection.collapsed(offset: restore.length);
      if (mounted) setState(() {});
    }
    final changed = _id != store.activeId;
    if (changed) {
      _drafts[_id] = _input.text;
      _id = store.activeId;
      _input.text = _drafts[_id] ?? '';
      if (mounted) setState(() {});
    }
  }

  @override
  void dispose() {
    store.removeListener(_sync);
    _input.dispose();
    super.dispose();
  }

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

  Iterable<KbNode> _leaves(List<KbNode> nodes) sync* {
    for (final node in nodes) {
      if (node.isDirectory) {
        yield* _leaves(node.children);
      } else {
        yield node;
      }
    }
  }

  Future<void> send() => _send();

  void setDraft(String text) {
    _input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }

  Future<void> _send() async {
    if (_preparing ||
        store.pendingPrompt != null ||
        (store.sending && !store.turnRunning) ||
        (_input.text.trim().isEmpty && files.isEmpty) ||
        !_input.value.composing.isCollapsed) {
      return;
    }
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
      if (!mounted ||
          store.sending ||
          store.activeId != id ||
          workspace != store.workDirectory ||
          store.openFilePath != path ||
          _input.text != draft ||
          files.length != sources.length ||
          !files.containsAll(sources)) {
        return;
      }
      if (selection != store.documentSelection) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('文档选区已变化，请核对后重新发送。')),
        );
        return;
      }
      var body = draft.trim().isEmpty ? '请查看本轮附件。' : draft.trim();
      final ctx = widget.contextLabel?.trim();
      if (ctx != null && ctx.isNotEmpty) {
        body = '【项目上下文：$ctx】\n$body';
      }
      if (store.hasWorkDirectory) {
        _input.clear();
        files.clear();
      }
      store.sendUserMessage(body, attachments: archived);
      pendingBatch = null;
      widget.onSent?.call();
      widget.inputFocus.requestFocus();
    } on FileSystemException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('无法准备附件：${e.path ?? e.message}')),
        );
      }
    } finally {
      if (mounted) setState(() => _preparing = false);
      await pendingBatch?.delete(recursive: true);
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
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('无法添加附件：$e')));
      }
    }
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final messages = store.active?.messages ?? const <TimelineItem>[];
    final selection = store.documentSelection;
    final contextBytes = _contextBytes(messages);
    final contextLabel = widget.contextLabel?.trim();

    final expanded = widget.expanded;
    final radius = expanded ? 28.0 : 17.0;
    final field = Focus(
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
      child: Actions(
        actions: {
          PasteTextIntent: _PasteFilesAction(
            (paths) => setState(() => files.addAll(paths)),
            (error) => ScaffoldMessenger.of(context)
                .showSnackBar(SnackBar(content: Text(error))),
          ),
        },
        child: TextField(
          controller: _input,
          focusNode: widget.inputFocus,
          minLines: expanded ? 3 : 1,
          maxLines: expanded ? 6 : 4,
          style: TextStyle(
            fontSize: expanded ? 15 : 14,
            height: 1.45,
            color: AppTheme.ink,
          ),
          decoration: InputDecoration(
            hintText: widget.hintText,
            hintStyle: TextStyle(
              fontSize: expanded ? 15 : 14,
              height: 1.45,
              color: AppTheme.inkSubtle,
            ),
            contentPadding: expanded
                ? const EdgeInsets.fromLTRB(4, 4, 4, 16)
                : const EdgeInsets.fromLTRB(7, 7, 7, 12),
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            filled: false,
          ),
        ),
      ),
    );

    final conv = store.active;
    final expertLabel = conv?.expertRole?.trim().isNotEmpty == true
        ? (conv!.isChipAdaptExpert && conv.expertPackageVersion != null
            ? '${conv.expertRole} · v${conv.expertPackageVersion}'
            : (conv.expertRole ?? '专家'))
        : '选择专家';

    final toolbar = Row(children: [
      PopupMenuButton<String>(
        tooltip: '新增文件',
        icon: const Icon(WorkspaceIcons.plusComposer, size: 22),
        position: PopupMenuPosition.under,
        onSelected: _attach,
        itemBuilder: (_) => [
          const PopupMenuItem(value: 'file', child: Text('本地文件')),
          const PopupMenuItem(value: 'folder', child: Text('文件夹')),
          for (final node in _leaves(store.fileTree))
            PopupMenuItem(value: node.path, child: Text(node.name)),
        ],
      ),
      PopupMenuButton<String>(
        tooltip: '选择本对话专家（能力随专家隔离）',
        enabled: !store.sending,
        position: PopupMenuPosition.under,
        onOpened: () {
          store.refreshExperts();
        },
        onSelected: (value) async {
          if (value == '__none__') {
            await store.selectConversationExpert(null);
            return;
          }
          DigitalEmployee? picked;
          for (final e in store.experts) {
            if (e.id == value) {
              picked = e;
              break;
            }
          }
          if (picked != null) await store.selectConversationExpert(picked);
        },
        itemBuilder: (_) {
          final items = <PopupMenuEntry<String>>[
            CheckedPopupMenuItem(
              value: '__none__',
              checked: conv?.expertEmployeeId == null,
              child: const Text('不指定专家'),
            ),
          ];
          if (store.expertsLoading && store.experts.isEmpty) {
            items.add(
              const PopupMenuItem(
                enabled: false,
                value: '__loading__',
                child: Text('正在加载专家…'),
              ),
            );
          } else if (store.experts.isEmpty) {
            items.add(
              const PopupMenuItem(
                enabled: false,
                value: '__empty__',
                child: Text('暂无专家（检查云端）'),
              ),
            );
          } else {
            for (final e in store.experts) {
              items.add(
                CheckedPopupMenuItem(
                  value: e.id,
                  checked: e.id == conv?.expertEmployeeId,
                  child: Text(
                    e.isChipAdapt ? '${e.label}（适配包）' : e.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              );
            }
          }
          return items;
        },
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.badge_outlined,
                size: 16,
                color: conv?.isChipAdaptExpert == true
                    ? AppTheme.ink
                    : AppTheme.inkMuted,
              ),
              const SizedBox(width: 4),
              ConstrainedBox(
                constraints: BoxConstraints(maxWidth: expanded ? 120 : 96),
                child: Text(
                  expertLabel,
                  style: AppTheme.subhead.copyWith(
                    color: conv?.isChipAdaptExpert == true
                        ? AppTheme.ink
                        : AppTheme.inkMuted,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              const Icon(WorkspaceIcons.chevronDown, size: 16),
            ],
          ),
        ),
      ),
      Expanded(
        child: Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: [
            if (!expanded)
              ValueListenableBuilder(
                valueListenable: _input,
                builder: (_, value, __) {
                  final count =
                      ((contextBytes + utf8.encode(value.text).length) / 3)
                          .ceil();
                  return Tooltip(
                    message: '上下文用量估算　$count / 128,000 tokens',
                    child: SizedBox.square(
                      dimension: 14,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        value: (count / 128000).clamp(0, 1),
                        backgroundColor: AppTheme.lineStrong,
                        color: AppTheme.inkMuted,
                      ),
                    ),
                  );
                },
              ),
            if (!expanded) const SizedBox(width: 8),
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
                    child: Text(e.label),
                  ),
              ],
              child: Container(
                padding: expanded
                    ? const EdgeInsets.symmetric(horizontal: 10, vertical: 6)
                    : EdgeInsets.zero,
                decoration: expanded
                    ? BoxDecoration(
                        color: const Color(0xFFF3F4F6),
                        borderRadius: BorderRadius.circular(999),
                      )
                    : null,
                child: Row(children: [
                  Text(store.chatEngine.label, style: AppTheme.subhead),
                  const Icon(WorkspaceIcons.chevronDown, size: 16),
                ]),
              ),
            ),
            if (store.chatEngine == ChatEngine.codex &&
                !store.activeProviderSupportsCurrentEngine)
              Flexible(
                child: Tooltip(
                  message:
                      '当前提供商「${store.activeLlmProvider.name}」不支持 Codex CLI。请切换为自研 NAR，或到设置改用 Talkweb / DeepSeek。',
                  child: Text(
                    '${store.activeLlmProvider.name} · 需 NAR',
                    style: AppTheme.subhead.copyWith(color: AppTheme.warn),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              )
            else if (store.chatEngine == ChatEngine.nar ||
                store.activeProviderSupportsCurrentEngine)
              Flexible(
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: expanded ? 180 : 160),
                  child: ModelPicker(
                    key: ValueKey(
                        '${store.chatEngine.name}_${store.activeProviderId}'),
                    selected: store.selectedModel,
                    enabled: !store.sending,
                    load: store.loadModelChoices,
                    onSelected: store.selectModel,
                  ),
                ),
              ),
          ],
        ),
      ),
      const SizedBox(width: 8),
      ValueListenableBuilder(
        valueListenable: _input,
        builder: (_, value, __) {
          final canSend = !_preparing &&
              store.pendingPrompt == null &&
              (!store.sending || store.turnRunning) &&
              (value.text.trim().isNotEmpty || files.isNotEmpty);
          final canStop = store.turnRunning &&
              store.pendingPrompt == null &&
              !canSend;
          return IconButton.filled(
            tooltip: canStop ? '停止' : (store.turnRunning ? '插话（Enter）' : '发送（Enter）'),
            style: IconButton.styleFrom(
              backgroundColor: canSend || canStop ? AppTheme.ink : const Color(0xFFE8E8E8),
              disabledBackgroundColor: const Color(0xFFE8E8E8),
              minimumSize: Size.square(expanded ? 36 : 32),
              foregroundColor: canSend || canStop ? Colors.white : AppTheme.inkMuted,
            ),
            onPressed: canSend ? _send : (canStop ? () { store.stopActiveTurn(); } : null),
            icon: _preparing && files.isNotEmpty
                ? const SizedBox.square(
                    dimension: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Icon(
                    canStop ? WorkspaceIcons.stopOutline : WorkspaceIcons.arrowUp,
                    size: expanded ? 18 : 18,
                  ),
          );
        },
      ),
    ]);

    final body = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (selection != null && store.openFilePath != null)
          Row(children: [
            const Icon(WorkspaceIcons.quote,
                size: 16, color: AppTheme.inkMuted),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                '已选原文 · ${(store.selectionPreview ?? store.editorText.substring(selection.start, selection.end)).replaceAll(RegExp(r'\s+'), ' ')}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTheme.subhead,
              ),
            ),
            IconButton(
              tooltip: '取消引用选区',
              visualDensity: VisualDensity.compact,
              onPressed: () => store.selectDocumentText(null),
              icon: const Icon(WorkspaceIcons.xCrossed, size: 15),
            ),
          ])
        else if (store.openFilePath != null)
          TextButton.icon(
            onPressed: widget.onShowDocument,
            icon: const Icon(WorkspaceIcons.fileDocument, size: 14),
            label: Text(store.openFileLabel,
                overflow: TextOverflow.ellipsis, maxLines: 1),
          )
        else if (contextLabel != null && contextLabel.isNotEmpty)
          Row(children: [
            const Icon(Icons.place_outlined,
                size: 14, color: AppTheme.inkMuted),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                contextLabel,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTheme.subhead.copyWith(
                  color: AppTheme.inkMuted,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ]),
        if (files.isNotEmpty)
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 74),
            child: SingleChildScrollView(
              child: Wrap(spacing: 4, children: [
                for (final path in files)
                  InputChip(
                    tooltip: path,
                    avatar: const Icon(WorkspaceIcons.paperclip, size: 15),
                    label: Text(p.basename(path),
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                    onDeleted: () => setState(() => files.remove(path)),
                  ),
              ]),
            ),
          ),
        if (store.pendingPrompt != null)
          _TurnPromptPanel(
            prompt: store.pendingPrompt!,
            onAnswer: store.resolveTurnPrompt,
            onStop: store.stopActiveTurn,
          )
        else ...[
          if (expanded)
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 88),
              child: field,
            )
          else
            field,
          toolbar,
        ],
      ],
    );

    final card = Container(
      padding: expanded
          ? const EdgeInsets.fromLTRB(16, 12, 16, 10)
          : const EdgeInsets.fromLTRB(10, 6, 10, 6),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: AppTheme.lineStrong),
        borderRadius: BorderRadius.circular(radius),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0c000000),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: body,
    );

    return Stack(children: [
      Padding(
        padding: EdgeInsets.only(
            top: widget.showMascot ? (expanded ? 36 : 27) : 0),
        child: expanded
            ? Container(
                padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
                decoration: BoxDecoration(
                  color: const Color(0xFFF3F4F6),
                  borderRadius: BorderRadius.circular(32),
                ),
                child: card,
              )
            : card,
      ),
      if (widget.showMascot)
        Positioned(
          top: 0,
          right: expanded ? 28 : 20,
          child: _Mascot(working: store.sending, size: expanded ? 62 : 39),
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
              painter: _RobotPainter(_motion.value, widget.working),
            ),
          ),
        ),
      );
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
    for (final x in [12.0, 55.0]) {
      capsule(x, 4, 13, 19, 6, const Color(0xff546f9c));
    }
    capsule(4, 12, 72, 41, 21, const Color(0xffb8c6dc));
    capsule(6, 12, 68, 37, 19, const Color(0xffedf2fb));
    capsule(13, 19, 54, 25, 12, const Color(0xff20334d));
    final blink = phase > .86 && phase < .90;
    for (final x in [27.0, 46.0]) {
      capsule(x, blink ? 32 : 26, 6, blink ? 2 : 9, 3, const Color(0xffa8e4ff));
    }
    c.restore();
    for (final x in [14.0, 52.0]) {
      capsule(x, 49, 14, 8, 4, const Color(0xffbacbe2));
    }
  }

  @override
  bool shouldRepaint(_RobotPainter old) =>
      old.phase != phase || old.working != working;
}

class _TurnPromptPanel extends StatefulWidget {
  const _TurnPromptPanel({
    required this.prompt,
    required this.onAnswer,
    required this.onStop,
  });

  final TurnPrompt prompt;
  final void Function(Map<String, dynamic> result) onAnswer;
  final Future<void> Function() onStop;

  @override
  State<_TurnPromptPanel> createState() => _TurnPromptPanelState();
}

class _TurnPromptPanelState extends State<_TurnPromptPanel> {
  final _answers = <String, String>{};
  final _fields = <String, TextEditingController>{};

  @override
  void dispose() {
    for (final field in _fields.values) {
      field.dispose();
    }
    super.dispose();
  }

  TextEditingController _field(String id) =>
      _fields.putIfAbsent(id, TextEditingController.new);

  bool get _ready => widget.prompt.questions.every(
        (question) => (_answers[question.id] ?? '').trim().isNotEmpty,
      );

  void _submitQuestions() {
    widget.onAnswer({
      'answers': {
        for (final question in widget.prompt.questions)
          question.id: {
            'answers': [(_answers[question.id] ?? '').trim()],
          },
      },
    });
  }

  void _accept() {
    final prompt = widget.prompt;
    if (prompt.kind == 'permissions') {
      widget.onAnswer({'permissions': prompt.permissions, 'scope': 'turn'});
      return;
    }
    widget.onAnswer({'decision': 'accept'});
  }

  void _decline() {
    if (widget.prompt.kind == 'permissions') {
      widget.onAnswer({'permissions': <String, dynamic>{}});
      return;
    }
    widget.onAnswer({'decision': 'decline'});
  }

  @override
  Widget build(BuildContext context) {
    final prompt = widget.prompt;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(prompt.title, style: AppTheme.headline),
        if (prompt.kind != 'questions' && prompt.detail.trim().isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(prompt.detail, style: AppTheme.mono.copyWith(fontSize: 12, height: 1.4)),
        ],
        if (prompt.kind == 'questions')
          for (final question in prompt.questions) ...[
            const SizedBox(height: 8),
            if (question.header.isNotEmpty)
              Text(question.header, style: AppTheme.caption),
            Text(question.question, style: AppTheme.body),
            const SizedBox(height: 6),
            if (question.options.isEmpty)
              TextField(
                controller: _field(question.id),
                decoration: const InputDecoration(isDense: true, hintText: '回答'),
                onChanged: (value) => setState(() => _answers[question.id] = value),
              )
            else
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final option in question.options)
                    ChoiceChip(
                      label: Text(option),
                      selected: _answers[question.id] == option,
                      onSelected: (_) => setState(() => _answers[question.id] = option),
                    ),
                ],
              ),
          ],
        const SizedBox(height: 10),
        Row(children: [
          if (prompt.kind == 'questions')
            FilledButton(
              onPressed: _ready ? _submitQuestions : null,
              child: const Text('提交'),
            )
          else ...[
            FilledButton(onPressed: _accept, child: const Text('允许')),
            const SizedBox(width: 8),
            TextButton(onPressed: _decline, child: const Text('拒绝')),
          ],
          const SizedBox(width: 8),
          TextButton(onPressed: () { widget.onStop(); }, child: const Text('停止')),
        ]),
      ],
    );
  }
}
