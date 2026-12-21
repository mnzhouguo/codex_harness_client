import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../models/message.dart';
import '../services/app_store.dart';
import '../services/work_node.dart';
import '../theme.dart';
import 'chat_composer.dart';
import 'conversation_turn_list.dart';
import 'new_task_landing.dart';
import 'work_hub.dart';

class ChatSidePane extends StatefulWidget {
  const ChatSidePane({
    super.key,
    required this.store,
    required this.inputFocus,
    required this.onShowDocument,
  });
  final AppStore store;
  final FocusNode inputFocus;
  final VoidCallback onShowDocument;

  @override
  State<ChatSidePane> createState() => _ChatSidePaneState();
}

class _ChatSidePaneState extends State<ChatSidePane> {
  final _scroll = ScrollController();
  final _composerKey = GlobalKey<ChatComposerState>();
  final _messageKeys = <String, GlobalKey>{};
  bool _outlineHover = false;
  int _activeMessageIndex = -1;
  String? _id;

  AppStore get store => widget.store;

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
      _id = store.activeId;
      showLatest();
    }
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
    final count = store.active?.messages
            .where((m) => m.kind == TimelineKind.userText)
            .length ??
        0;
    if (count == 0) return;
    final extent = _scroll.position.maxScrollExtent;
    final index = extent == 0
        ? count - 1
        : ((1 - _scroll.offset / extent) * (count - 1))
            .round()
            .clamp(0, count - 1);
    if (_activeMessageIndex != index) {
      setState(() => _activeMessageIndex = index);
    }
  }

  void _jumpToMessage(TimelineItem message, int index) {
    final target = _messageKeys[message.id]?.currentContext;
    if (target == null) return;
    setState(() {
      _activeMessageIndex = index;
      _outlineHover = false;
    });
    Scrollable.ensureVisible(
      target,
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeOutCubic,
      alignment: .12,
    );
  }

  @override
  void dispose() {
    store.removeListener(_sync);
    _scroll.removeListener(_syncOutlinePosition);
    _scroll.dispose();
    super.dispose();
  }

  Widget _composer() => ChatComposer(
        key: _composerKey,
        store: store,
        inputFocus: widget.inputFocus,
        onShowDocument: widget.onShowDocument,
        onSent: showLatest,
      );

  @override
  Widget build(BuildContext context) => ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: ColoredBox(
          color: Colors.white,
          child: LayoutBuilder(builder: _buildConversation),
        ),
      );

  Widget _buildConversation(BuildContext context, BoxConstraints bounds) {
    final messages = store.active?.messages ?? const <TimelineItem>[];
    final contentMax = messages.isEmpty ? 920.0 : 760.0;
    final inset = math.max(
      bounds.maxWidth >= 640 ? 28.0 : 16.0,
      (bounds.maxWidth - contentMax) / 2,
    );
    if (messages.isEmpty) {
      void pick(String text) {
        _composerKey.currentState?.setDraft(text);
        widget.inputFocus.requestFocus();
      }

      final host = WorkScope.maybeOf(context);
      Widget landing([List<WorkData> projects = const []]) => NewTaskLanding(
            onPickPrompt: pick,
            projects: projects,
            composer: ChatComposer(
              key: _composerKey,
              store: store,
              inputFocus: widget.inputFocus,
              onShowDocument: widget.onShowDocument,
              onSent: showLatest,
              expanded: true,
              hintText: '今天帮你做些什么？@ 添加上下文，/ 调用技能与指令',
            ),
          );
      final stage = Padding(
        padding: EdgeInsets.symmetric(horizontal: inset),
        child: SizedBox(
          width: double.infinity,
          child: host == null
              ? landing()
              : ListenableBuilder(
                  listenable: host,
                  builder: (_, __) => landing(host.node.projects),
                ),
        ),
      );
      return Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Center(child: SingleChildScrollView(child: stage)),
      );
    }

    final prompts =
        messages.where((item) => item.kind == TimelineKind.userText).toList();
    return Column(children: [
      Expanded(
        child: Stack(children: [
          Positioned.fill(
            top: 14,
            bottom: 14,
            child: RawScrollbar(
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
                  child: ConversationTurnList(
                    store: store,
                    messages: messages,
                    messageKeys: _messageKeys,
                    trailing: store.turnRunning &&
                            !store.streamingReply &&
                            store.pendingPrompt == null
                        ? const _WorkingLine()
                        : null,
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            right: 0,
            top: 0,
            child: InkWell(
              onTap: () {
                if (_scroll.hasClients) {
                  _scroll.jumpTo(_scroll.position.maxScrollExtent);
                }
              },
              child: const SizedBox(
                width: 14,
                height: 14,
                child: Center(
                  child: Icon(Icons.arrow_drop_up,
                      size: 12, color: Color(0x47475467)),
                ),
              ),
            ),
          ),
          Positioned(
            right: 0,
            bottom: 0,
            child: InkWell(
              onTap: showLatest,
              child: const SizedBox(
                width: 14,
                height: 14,
                child: Center(
                  child: Icon(Icons.arrow_drop_down,
                      size: 12, color: Color(0x47475467)),
                ),
              ),
            ),
          ),
          if (prompts.isNotEmpty)
            Positioned(
              right: 15,
              top: 14,
              bottom: 14,
              child: MouseRegion(
                onEnter: (_) => setState(() => _outlineHover = true),
                onExit: (_) => setState(() => _outlineHover = false),
                child: SizedBox(
                  width: _outlineHover ? 330 : 22,
                  child: _outlineHover
                      ? Align(
                          alignment: Alignment.centerRight,
                          child: Container(
                            width: 320,
                            constraints: const BoxConstraints(maxHeight: 330),
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              border: Border.all(color: AppTheme.line),
                              borderRadius: BorderRadius.circular(17),
                              boxShadow: const [
                                BoxShadow(
                                  color: Color(0x16000000),
                                  blurRadius: 12,
                                  offset: Offset(0, 4),
                                )
                              ],
                            ),
                            child: ListView.builder(
                              shrinkWrap: true,
                              itemCount: prompts.length,
                              itemBuilder: (_, index) {
                                final item = prompts[index];
                                final active = index ==
                                    (_activeMessageIndex < 0
                                        ? prompts.length - 1
                                        : _activeMessageIndex);
                                return InkWell(
                                  onTap: () => _jumpToMessage(item, index),
                                  child: Padding(
                                    padding: const EdgeInsets.fromLTRB(
                                        14, 6, 14, 6),
                                    child: Row(children: [
                                      Expanded(
                                        child: Text(
                                          item.text
                                              .replaceAll(RegExp(r'\s+'), ' ')
                                              .trim(),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 12,
                                            color: active
                                                ? AppTheme.ink
                                                : AppTheme.inkMuted,
                                            fontWeight: active
                                                ? FontWeight.w600
                                                : FontWeight.normal,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Container(
                                        width: active ? 22 : 9,
                                        height: 2,
                                        color: active
                                            ? AppTheme.ink
                                            : AppTheme.lineStrong,
                                      ),
                                    ]),
                                  ),
                                );
                              },
                            ),
                          ),
                        )
                      : LayoutBuilder(
                          builder: (_, limits) => Center(
                            child: SizedBox(
                              height: math.min(
                                  limits.maxHeight, prompts.length * 14.0),
                              child: ListView.builder(
                                padding: EdgeInsets.zero,
                                itemCount: prompts.length,
                                itemExtent: 14,
                                itemBuilder: (_, index) => InkWell(
                                  onTap: () =>
                                      _jumpToMessage(prompts[index], index),
                                  child: SizedBox(
                                    width: 22,
                                    child: Align(
                                      alignment: Alignment.centerRight,
                                      child: Container(
                                        width: index ==
                                                (_activeMessageIndex < 0
                                                    ? prompts.length - 1
                                                    : _activeMessageIndex)
                                            ? 18
                                            : 12,
                                        height: 2,
                                        color: index ==
                                                (_activeMessageIndex < 0
                                                    ? prompts.length - 1
                                                    : _activeMessageIndex)
                                            ? AppTheme.ink
                                            : AppTheme.lineStrong,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                ),
              ),
            ),
        ]),
      ),
      Padding(
        padding: EdgeInsets.fromLTRB(inset, 0, inset, 14),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: bounds.maxHeight * .49),
          child: SingleChildScrollView(
            primary: false,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (store.queuedInput != null)
                  _QueuedInput(
                    text: store.queuedInput!,
                    onCancel: store.cancelQueuedInput,
                  ),
                _composer(),
              ],
            ),
          ),
        ),
      ),
    ]);
  }
}

class _WorkingLine extends StatelessWidget {
  const _WorkingLine();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(children: [
        const SizedBox.square(
          dimension: 12,
          child: CircularProgressIndicator(strokeWidth: 1.5),
        ),
        const SizedBox(width: 8),
        Text('正在工作', style: AppTheme.caption),
      ]),
    );
  }
}

class _QueuedInput extends StatelessWidget {
  const _QueuedInput({required this.text, required this.onCancel});
  final String text;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(children: [
        Expanded(
          child: Text(
            '排队中，本轮结束后发送：$text',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTheme.caption,
          ),
        ),
        TextButton(onPressed: onCancel, child: const Text('取回')),
      ]),
    );
  }
}
