import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../models/chat_engine.dart';
import '../models/message.dart';
import '../services/app_store.dart';
import '../theme.dart';
import 'studio_chrome.dart';

class ChatSidePane extends StatefulWidget {
  const ChatSidePane({
    super.key,
    required this.store,
    this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback? onOpenSettings;

  @override
  State<ChatSidePane> createState() => _ChatSidePaneState();
}

class _ChatSidePaneState extends State<ChatSidePane> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  final _focus = FocusNode();

  AppStore get store => widget.store;

  @override
  void initState() {
    super.initState();
    store.addListener(_onStore);
    _focus.addListener(_onFocusChanged);
  }

  @override
  void dispose() {
    store.removeListener(_onStore);
    _focus.removeListener(_onFocusChanged);
    _input.dispose();
    _scroll.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _onFocusChanged() {
    if (mounted) setState(() {});
  }

  void _onStore() {
    if (!mounted) return;
    setState(() {});
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 160),
        curve: Curves.easeOut,
      );
    });
  }

  Future<void> _send() async {
    final text = _input.text;
    if (text.trim().isEmpty) return;
    _input.clear();
    await store.sendUserMessage(text);
    _focus.requestFocus();
  }

  void _applyStarter(String prompt) {
    _input.value = TextEditingValue(
      text: prompt,
      selection: TextSelection.collapsed(offset: prompt.length),
    );
    _focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final messages = store.active?.messages ?? const <TimelineItem>[];
    final hasDoc = store.openFilePath != null;

    return ColoredBox(
      color: AppTheme.assistantRail,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Header(store: store),
          if (store.conversations.length > 1) _SessionSwitcher(store: store),
          Expanded(
            child: messages.isEmpty
                ? _EmptyAgent(
                    hasWork: store.hasWorkDirectory,
                    hasDoc: hasDoc,
                    onPickStarter: _applyStarter,
                    onOpenSettings: widget.onOpenSettings,
                  )
                : ListView.builder(
                    controller: _scroll,
                    padding: const EdgeInsets.fromLTRB(14, 14, 14, 10),
                    itemCount: messages.length,
                    itemBuilder: (context, index) {
                      return _TimelineTile(item: messages[index]);
                    },
                  ),
          ),
          _Composer(
            controller: _input,
            focusNode: _focus,
            focused: _focus.hasFocus,
            sending: store.sending,
            enabled: true,
            docLabel: hasDoc ? store.openFileLabel : null,
            onSend: _send,
            hint: store.hasWorkDirectory
                ? '向助理提问或指令修改文件…'
                : '请先配置工程工作目录',
          ),
        ],
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.store});
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SizedBox(
          height: AppTheme.paneHeaderHeight,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 6, 8, 6),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Text('工作助理', style: AppTheme.headline),
                          const SizedBox(width: 8),
                          Flexible(
                            child: _EngineChip(store: store),
                          ),
                        ],
                      ),
                      const SizedBox(height: 1),
                      Text(
                        store.chatEngine == ChatEngine.codex
                            ? 'Codex app-server · JSON-RPC'
                            : '自研 NAR · JSON-RPC',
                        style: AppTheme.caption.copyWith(
                          fontWeight: FontWeight.w400,
                        ),
                      ),
                    ],
                  ),
                ),
                StudioIconButton(
                  tooltip: '新建会话',
                  icon: CupertinoIcons.square_pencil,
                  onPressed: () => store.createConversation(select: true),
                ),
              ],
            ),
          ),
        ),
        const Divider(height: 1, thickness: 1, color: AppTheme.line),
      ],
    );
  }
}

class _EngineChip extends StatelessWidget {
  const _EngineChip({required this.store});
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<ChatEngine>(
      tooltip: '选择对话引擎',
      offset: const Offset(0, 6),
      initialValue: store.chatEngine,
      onSelected: (engine) => store.setChatEngine(engine),
      itemBuilder: (context) => ChatEngine.values
          .map(
            (e) => PopupMenuItem<ChatEngine>(
              value: e,
              child: Row(
                children: [
                  Icon(
                    e == store.chatEngine
                        ? CupertinoIcons.checkmark_alt
                        : CupertinoIcons.circle,
                    size: 13,
                    color: e == store.chatEngine
                        ? AppTheme.accent
                        : AppTheme.inkFaint,
                  ),
                  const SizedBox(width: 8),
                  Text(e.label),
                ],
              ),
            ),
          )
          .toList(),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: AppTheme.surface,
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: AppTheme.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Flexible(
              child: Text(
                store.chatEngine.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTheme.mono.copyWith(
                  fontSize: 10.5,
                  color: AppTheme.inkMuted,
                ),
              ),
            ),
            const SizedBox(width: 2),
            const Icon(
              CupertinoIcons.chevron_down,
              size: 10,
              color: AppTheme.inkFaint,
            ),
          ],
        ),
      ),
    );
  }
}

class _SessionSwitcher extends StatelessWidget {
  const _SessionSwitcher({required this.store});
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    final active = store.active;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppTheme.line)),
      ),
      child: PopupMenuButton<String>(
        tooltip: '切换或管理会话',
        offset: const Offset(0, 6),
        onSelected: store.selectConversation,
        itemBuilder: (context) => store.conversations
            .take(12)
            .map(
              (c) => PopupMenuItem<String>(
                value: c.id,
                height: 38,
                child: Row(
                  children: [
                    Icon(
                      c.id == store.activeId
                          ? CupertinoIcons.checkmark_alt
                          : CupertinoIcons.chat_bubble,
                      size: 13,
                      color: c.id == store.activeId
                          ? AppTheme.accent
                          : AppTheme.inkFaint,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        c.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: c.id == store.activeId
                              ? FontWeight.w600
                              : FontWeight.w400,
                          color: c.id == store.activeId
                              ? AppTheme.accent
                              : AppTheme.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            )
            .toList(),
        child: Container(
          height: 32,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: AppTheme.surface,
            borderRadius: BorderRadius.circular(AppTheme.radiusSm),
            border: Border.all(color: AppTheme.line),
          ),
          child: Row(
            children: [
              const Icon(
                CupertinoIcons.chat_bubble_2,
                size: 13,
                color: AppTheme.inkFaint,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  active?.title ?? '会话',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTheme.subhead.copyWith(
                    fontWeight: FontWeight.w600,
                    color: AppTheme.ink,
                    fontSize: 12.5,
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(
                  color: AppTheme.surfaceSubtle,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: AppTheme.line),
                ),
                child: Text(
                  '${store.conversations.length}',
                  style: AppTheme.mono.copyWith(
                    fontSize: 10.5,
                    color: AppTheme.inkMuted,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              const Icon(
                CupertinoIcons.chevron_up_chevron_down,
                size: 11,
                color: AppTheme.inkFaint,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _EmptyAgent extends StatelessWidget {
  const _EmptyAgent({
    required this.hasWork,
    required this.hasDoc,
    required this.onPickStarter,
    this.onOpenSettings,
  });

  final bool hasWork;
  final bool hasDoc;
  final ValueChanged<String> onPickStarter;
  final VoidCallback? onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final starters = hasDoc
        ? const [
            '总结当前文档的核心要点与待办事项',
            '检查当前文档的结构与表述并提出优化建议',
            '根据当前文档内容修改工程中的相关文件',
          ]
        : const [
            '扫描当前工程目录结构并生成技术概览',
            '检查工程中的测试与构建配置状态',
            '帮我梳理当前项目的核心模块职责',
          ];

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: hasWork ? AppTheme.surface : AppTheme.warnSoft,
              borderRadius: BorderRadius.circular(AppTheme.radiusLg),
              border: Border.all(
                color: hasWork ? AppTheme.line : AppTheme.warnBorder,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: hasWork ? AppTheme.accentSoft : Colors.white,
                        borderRadius: BorderRadius.circular(AppTheme.radiusSm),
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        hasWork
                            ? CupertinoIcons.sparkles
                            : CupertinoIcons.exclamationmark_triangle,
                        size: 14,
                        color: hasWork ? AppTheme.accent : AppTheme.warn,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        hasWork ? '围绕当前文档协作' : '先配置工程目录',
                        style: AppTheme.headline,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  hasWork
                      ? '输入自然语言指令，助理会结合打开的知识库文档与工程目录执行检索、读写与命令操作。'
                      : '在设置中指定工程工作目录后，助理才能读写工程文件并执行命令行工具。',
                  style: AppTheme.footnote.copyWith(
                    color: AppTheme.inkMuted,
                    height: 1.55,
                  ),
                ),
                if (!hasWork && onOpenSettings != null) ...[
                  const SizedBox(height: 12),
                  SizedBox(
                    height: 32,
                    child: FilledButton(
                      onPressed: onOpenSettings,
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(0, 32),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        textStyle: AppTheme.footnote.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      child: const Text('前往配置工程'),
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (hasWork) ...[
            const SizedBox(height: 16),
            Text('常用指令', style: AppTheme.caption),
            const SizedBox(height: 8),
            for (final s in starters)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: _StarterChip(
                  label: s,
                  onTap: () => onPickStarter(s),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _StarterChip extends StatefulWidget {
  const _StarterChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  State<_StarterChip> createState() => _StarterChipState();
}

class _StarterChipState extends State<_StarterChip> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            color: _hover ? AppTheme.accentSoft : AppTheme.surface,
            borderRadius: BorderRadius.circular(AppTheme.radiusMd),
            border: Border.all(
              color: _hover ? AppTheme.accentBorder : AppTheme.line,
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  widget.label,
                  style: AppTheme.subhead.copyWith(
                    color: _hover ? AppTheme.accent : AppTheme.ink,
                    fontSize: 12.5,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Icon(
                CupertinoIcons.arrow_up_right,
                size: 12,
                color: _hover ? AppTheme.accent : AppTheme.inkSubtle,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.controller,
    required this.focusNode,
    required this.focused,
    required this.sending,
    required this.enabled,
    required this.onSend,
    required this.hint,
    this.docLabel,
  });

  final TextEditingController controller;
  final FocusNode focusNode;
  final bool focused;
  final bool sending;
  final bool enabled;
  final VoidCallback onSend;
  final String hint;
  final String? docLabel;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: AppTheme.line)),
        color: AppTheme.assistantRail,
      ),
      child: AnimatedContainer(
        duration: AppTheme.motionFast,
        curve: AppTheme.motionCurve,
        decoration: BoxDecoration(
          color: AppTheme.paper,
          borderRadius: BorderRadius.circular(AppTheme.radiusLg),
          border: Border.all(
            color: focused ? AppTheme.accent : AppTheme.lineStrong,
            width: focused ? 1.5 : 1.0,
          ),
          boxShadow: AppTheme.softShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: controller,
              focusNode: focusNode,
              minLines: 2,
              maxLines: 5,
              enabled: enabled && !sending,
              style: AppTheme.callout.copyWith(
                fontSize: 13.5,
                height: 1.5,
                color: AppTheme.ink,
              ),
              decoration: InputDecoration(
                hintText: hint,
                hintStyle: AppTheme.callout.copyWith(
                  color: AppTheme.inkSubtle,
                  fontSize: 13.5,
                ),
                filled: false,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: const EdgeInsets.fromLTRB(12, 11, 12, 4),
              ),
              textInputAction: TextInputAction.send,
              onSubmitted: (_) => onSend(),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 2, 8, 8),
              child: Row(
                children: [
                  if (docLabel != null)
                    Flexible(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: AppTheme.accentSoft,
                          borderRadius: BorderRadius.circular(AppTheme.radiusXs),
                          border: Border.all(color: AppTheme.accentBorder),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              CupertinoIcons.doc_text,
                              size: 11,
                              color: AppTheme.accent,
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                docLabel!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.caption.copyWith(
                                  fontSize: 10.5,
                                  color: AppTheme.accent,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    Text(
                      'Enter 发送',
                      style: AppTheme.caption.copyWith(
                        fontWeight: FontWeight.w400,
                        color: AppTheme.inkSubtle,
                      ),
                    ),
                  const Spacer(),
                  SizedBox(
                    height: 30,
                    child: FilledButton(
                      onPressed: sending || !enabled ? null : onSend,
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(0, 30),
                        padding: const EdgeInsets.symmetric(horizontal: 13),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(AppTheme.radiusSm),
                        ),
                        textStyle: AppTheme.footnote.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      child: sending
                          ? const SizedBox(
                              width: 13,
                              height: 13,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text('发送'),
                                SizedBox(width: 4),
                                Icon(CupertinoIcons.arrow_up, size: 12),
                              ],
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TimelineTile extends StatelessWidget {
  const _TimelineTile({required this.item});
  final TimelineItem item;

  @override
  Widget build(BuildContext context) {
    return switch (item.kind) {
      TimelineKind.userText => _UserBubble(text: item.text),
      TimelineKind.assistantText => _AssistantBlock(item: item),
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
          color: AppTheme.accent,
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
            color: Colors.white,
            fontSize: 13.5,
            height: 1.48,
          ),
        ),
      ),
    );
  }
}

class _AssistantBlock extends StatelessWidget {
  const _AssistantBlock({required this.item});
  final TimelineItem item;

  @override
  Widget build(BuildContext context) {
    final empty = item.text.trim().isEmpty;
    final isError = item.text.startsWith('错误') ||
        item.text.contains('失败') ||
        item.text.contains('无法连接') ||
        item.text.contains('401') ||
        item.text.contains('Unauthorized');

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

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.only(left: 10),
      decoration: const BoxDecoration(
        border: Border(left: BorderSide(color: AppTheme.lineStrong, width: 2)),
      ),
      child: empty && item.running
          ? Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const SizedBox(
                  width: 11,
                  height: 11,
                  child: CircularProgressIndicator(strokeWidth: 1.6),
                ),
                const SizedBox(width: 8),
                Text(
                  '正在生成回复…',
                  style: AppTheme.subhead.copyWith(color: AppTheme.inkFaint),
                ),
              ],
            )
          : MarkdownBody(
              data: empty ? '…' : item.text,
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
    );
  }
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
