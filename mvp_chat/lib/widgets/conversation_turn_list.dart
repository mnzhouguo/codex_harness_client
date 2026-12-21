import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:path/path.dart' as p;

import '../models/document_edit.dart';
import '../models/message.dart';
import '../services/app_store.dart';
import '../services/chip_adapt_flow.dart';
import '../services/conversation_surface.dart';
import '../services/file_citation.dart';
import '../theme.dart';
import '../workspace_icons.dart';

/// Codex 对话面：只渲染投影块，不直接碰工具卡。
class ConversationTurnList extends StatelessWidget {
  const ConversationTurnList({
    super.key,
    required this.store,
    required this.messages,
    required this.messageKeys,
    this.trailing,
  });

  final AppStore store;
  final List<TimelineItem> messages;
  final Map<String, GlobalKey> messageKeys;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final blocks = projectConversationSurface(messages);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final block in blocks)
          _SurfaceTile(
            key: block.kind == SurfaceKind.user && block.item != null
                ? messageKeys.putIfAbsent(block.item!.id, GlobalKey.new)
                : ValueKey(
                    block.item?.id ??
                        'activity-${block.activity?.items.map((e) => e.id).join('-')}',
                  ),
            store: store,
            block: block,
          ),
        if (trailing != null) trailing!,
      ],
    );
  }
}

class _SurfaceTile extends StatelessWidget {
  const _SurfaceTile({super.key, required this.store, required this.block});
  final AppStore store;
  final SurfaceBlock block;

  @override
  Widget build(BuildContext context) {
    switch (block.kind) {
      case SurfaceKind.user:
        return _UserBubble(text: block.item!.text, paths: block.item!.paths);
      case SurfaceKind.commentary:
        return _MarkdownReply(
          text: block.item!.text,
          running: block.item!.running,
          muted: true,
          onOpenPath: store.openDeliveredPath,
        );
      case SurfaceKind.answer:
        final gate = ChipAdaptGate.tryParse(block.item!);
        if (gate != null) {
          return _ChipAdaptGateCard(
            item: block.item!,
            gate: gate,
            store: store,
          );
        }
        return _AnswerBlock(
          item: block.item!,
          store: store,
          leading: block.leadingActivity,
        );
      case SurfaceKind.activity:
        return _ActivityDisclosure(bundle: block.activity!, store: store);
      case SurfaceKind.status:
        return _StatusLine(item: block.item!);
    }
  }
}

class _ActivityDisclosure extends StatefulWidget {
  const _ActivityDisclosure({required this.bundle, required this.store});
  final ActivityBundle bundle;
  final AppStore store;

  @override
  State<_ActivityDisclosure> createState() => _ActivityDisclosureState();
}

class _ActivityDisclosureState extends State<_ActivityDisclosure> {
  var _open = false;
  String? _detailId;

  @override
  Widget build(BuildContext context) {
    final bundle = widget.bundle;
    return Padding(
      padding: const EdgeInsets.fromLTRB(2, 2, 2, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: () => setState(() {
              _open = !_open;
              if (!_open) _detailId = null;
            }),
            borderRadius: BorderRadius.circular(6),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(
                    _open
                        ? Icons.keyboard_arrow_down
                        : Icons.keyboard_arrow_right,
                    size: 16,
                    color: AppTheme.inkMuted,
                  ),
                  const SizedBox(width: 2),
                  if (bundle.running) ...[
                    const SizedBox.square(
                      dimension: 10,
                      child: CircularProgressIndicator(strokeWidth: 1.4),
                    ),
                    const SizedBox(width: 7),
                  ],
                  Expanded(
                    child: Text(
                      bundle.label,
                      style: AppTheme.caption.copyWith(
                        fontSize: 13,
                        color: AppTheme.inkMuted,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_open)
            Padding(
              padding: const EdgeInsets.only(left: 18, top: 2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final line in bundle.lines) ...[
                    InkWell(
                      onTap: () async {
                        if (line.paths.isNotEmpty) {
                          await widget.store.openDeliveredPath(line.paths.first);
                          return;
                        }
                        setState(() {
                          _detailId =
                              _detailId == line.id ? null : line.id;
                        });
                      },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        child: Text(
                          line.label,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: AppTheme.caption.copyWith(
                            fontSize: 12.5,
                            height: 1.35,
                            color: line.failed
                                ? AppTheme.danger
                                : AppTheme.inkMuted,
                          ),
                        ),
                      ),
                    ),
                    if (_detailId == line.id && line.detail.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6, left: 2),
                        child: SelectableText(
                          line.detail,
                          style: AppTheme.mono.copyWith(
                            fontSize: 11.5,
                            height: 1.4,
                            color: AppTheme.inkMuted,
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _MarkdownReply extends StatelessWidget {
  const _MarkdownReply({
    required this.text,
    required this.onOpenPath,
    this.running = false,
    this.muted = false,
  });

  final String text;
  final bool running;
  final bool muted;
  final Future<void> Function(String path, {int? line}) onOpenPath;

  @override
  Widget build(BuildContext context) {
    final raw = text.trim();
    if (raw.isEmpty && running) return const SizedBox.shrink();
    final data = FileCitationParser.toMarkdownWithLinks(raw.isEmpty ? '…' : raw);
    return Padding(
      padding: EdgeInsets.fromLTRB(2, muted ? 4 : 0, 2, muted ? 10 : 0),
      child: MarkdownBody(
        data: data,
        selectable: true,
        onTapLink: (label, href, title) async {
          if (href == null) return;
          final cite = FileCitationParser.decodeHref(href);
          if (cite != null) {
            await onOpenPath(cite.path, line: cite.line);
            return;
          }
          if (href.startsWith('http://') || href.startsWith('https://')) {
            if (Platform.isWindows) {
              await Process.start('cmd', ['/c', 'start', '', href]);
            }
          }
        },
        styleSheet: MarkdownStyleSheet(
          p: AppTheme.body.copyWith(
            fontSize: 15.5,
            height: 1.75,
            color: muted ? AppTheme.inkMuted : AppTheme.ink,
          ),
          a: TextStyle(
            color: AppTheme.accent,
            decoration: TextDecoration.underline,
            decorationColor: AppTheme.accentBorder,
          ),
          blockSpacing: 10,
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
        ),
      ),
    );
  }
}

class _AnswerBlock extends StatelessWidget {
  const _AnswerBlock({
    required this.item,
    required this.store,
    this.leading,
  });
  final TimelineItem item;
  final AppStore store;
  final ActivityBundle? leading;

  String _completionLabel(int seconds) {
    if (seconds == 0) return '已完成 <1s';
    if (seconds < 60) return '已完成 ${seconds}s';
    return '已完成 ${seconds ~/ 60}m${seconds % 60}s';
  }

  @override
  Widget build(BuildContext context) {
    final body =
        item.running ? item.text.split('```document-edit').first.trimRight() : item.text;
    final empty = body.trim().isEmpty;
    final noticePrefix = RegExp(
            r'^(?:错误[：:]\s*|调用 (?:Codex CLI|自研 NAR) 失败[：:]\s*)')
        .firstMatch(body);
    if (!item.running &&
        (noticePrefix != null || body.startsWith('无法启动 '))) {
      var notice = body.substring(noticePrefix?.end ?? 0);
      if (notice.startsWith('已达到本轮步骤上限')) {
        notice = '本轮已暂停。发送“继续”，即可接着处理。';
      }
      return Padding(
        padding: const EdgeInsets.fromLTRB(2, 4, 2, 12),
        child: SelectableText.rich(TextSpan(
          style: AppTheme.body
              .copyWith(fontSize: 13, height: 1.55, color: AppTheme.inkMuted),
          children: [
            const TextSpan(text: '提示　', style: AppTheme.caption),
            TextSpan(text: notice),
          ],
        )),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!item.running && item.elapsedSeconds != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                _completionLabel(item.elapsedSeconds!),
                style: AppTheme.caption.copyWith(fontSize: 12.5),
              ),
            ),
          if (leading != null)
            _ActivityDisclosure(bundle: leading!, store: store),
          if ((item.running && empty) ||
              item.edits.any((e) => e.status == '待确认'))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: item.running
                  ? Row(children: [
                      const SizedBox.square(
                        dimension: 11,
                        child: CircularProgressIndicator(strokeWidth: 1.5),
                      ),
                      const SizedBox(width: 7),
                      Text('正在回复', style: AppTheme.caption),
                    ])
                  : const Text('等待你确认修改', style: AppTheme.caption),
            ),
          if (!empty || (!item.running && item.edits.isEmpty))
            _MarkdownReply(
              text: empty ? '…' : body,
              running: item.running,
              onOpenPath: store.openDeliveredPath,
            ),
          for (final edit in item.edits)
            _EditCard(edit: edit, item: item, store: store),
          if (!item.running && !empty) _ReplyActions(item: item, store: store),
        ],
      ),
    );
  }
}

class _UserBubble extends StatelessWidget {
  const _UserBubble({required this.text, required this.paths});
  final String text;
  final List<String> paths;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, bounds) => Align(
        alignment: Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.only(bottom: 20),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
          constraints: BoxConstraints(
            maxWidth: math.min(
                bounds.maxWidth, math.max(288.0, bounds.maxWidth * .70)),
          ),
          decoration: const BoxDecoration(
            color: Color(0xffe8f2fd),
            borderRadius: BorderRadius.all(Radius.circular(22)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (paths.isNotEmpty) ...[
                Text('附录 · ${paths.length}', style: AppTheme.caption),
                for (final path in paths)
                  Tooltip(
                    message: path,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(WorkspaceIcons.paperclip, size: 14),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            p.basename(path),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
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
            ],
          ),
        ),
      ),
    );
  }
}

class _ChipAdaptGateCard extends StatelessWidget {
  const _ChipAdaptGateCard({
    required this.item,
    required this.gate,
    required this.store,
  });

  final TimelineItem item;
  final Map<String, dynamic> gate;
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    final name = gate['chipAdaptGate'] as String? ?? '';
    final state = gate['state'] as String? ?? ChipAdaptGate.pending;
    final pending = state == ChipAdaptGate.pending;
    final isDag = name == ChipAdaptGate.dag;
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
      decoration: BoxDecoration(
        color: const Color(0xFFF7FAFC),
        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
        border: Border.all(
          color: pending ? const Color(0xFF5B8DEF) : AppTheme.lineStrong,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            item.title ?? ChipAdaptGate.titleFor(name),
            style: AppTheme.subhead.copyWith(
              fontWeight: FontWeight.w600,
              color: AppTheme.ink,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            item.text,
            style: AppTheme.callout.copyWith(
              fontSize: 13,
              height: 1.5,
              color: AppTheme.inkMuted,
            ),
          ),
          if (pending && !isDag) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                FilledButton(
                  onPressed: store.sending
                      ? null
                      : () => store.resolveChipAdaptGate(
                            item.id,
                            accepted: true,
                          ),
                  child: Text(name == ChipAdaptGate.gate4 ? '接受' : '确认'),
                ),
                const SizedBox(width: 8),
                TextButton(
                  onPressed: store.sending
                      ? null
                      : () => store.resolveChipAdaptGate(
                            item.id,
                            accepted: false,
                          ),
                  child: Text(name == ChipAdaptGate.gate4 ? '驳回' : '返回修改'),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _EditCard extends StatelessWidget {
  const _EditCard({
    required this.edit,
    required this.item,
    required this.store,
  });
  final DocumentEdit edit;
  final TimelineItem item;
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    Future<void> decide(bool confirm) async {
      final error = await store.decideEdit(item, edit, confirm: confirm);
      if (error != null && context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error)));
      }
    }

    Widget excerpt(String label, String content) => Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: AppTheme.caption),
              SelectableText(content, style: AppTheme.body),
            ],
          ),
        );

    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppTheme.surfaceSubtle,
        border: Border.all(color: AppTheme.line),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: () => store.openDeliveredPath(edit.path, line: edit.line),
            child: Text(
              '${edit.label} · ${p.basename(edit.path)} · 第 ${edit.line} 行',
              style: AppTheme.headline.copyWith(color: AppTheme.accent),
            ),
          ),
          if (edit.original.isNotEmpty) excerpt('原文', edit.original),
          if (edit.replacement.isNotEmpty) excerpt('拟写入', edit.replacement),
          const SizedBox(height: 8),
          if (edit.status == '待确认')
            Wrap(
              spacing: 6,
              children: [
                FilledButton(
                    onPressed: () => decide(true),
                    child: const Text('确认修改')),
                TextButton(
                    onPressed: () => decide(false), child: const Text('取消')),
              ],
            )
          else
            Text(edit.status, style: AppTheme.caption),
        ],
      ),
    );
  }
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
      if (mounted && result != 0 && result != -1) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('朗读未完成')));
      }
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
            if (context.mounted) {
              ScaffoldMessenger.of(context)
                  .showSnackBar(const SnackBar(content: Text('已复制回复')));
            }
          },
        ),
        for (final vote in [1, -1])
          IconButton(
            tooltip: vote == 1 ? '有帮助' : '无帮助',
            icon: Icon(
              vote == 1 ? WorkspaceIcons.thumbUp : WorkspaceIcons.thumbDown,
              size: 15,
              color: widget.item.feedback == vote
                  ? AppTheme.accent
                  : AppTheme.inkMuted,
            ),
            onPressed: () {
              setState(() => widget.item.feedback =
                  widget.item.feedback == vote ? 0 : vote);
              widget.store.save();
            },
          ),
        if (Platform.isWindows)
          IconButton(
            tooltip: _voice == null ? '朗读回复' : '停止朗读',
            icon: Icon(
              _voice == null
                  ? WorkspaceIcons.soundOnReadOutLoudSpeaker
                  : WorkspaceIcons.stopOutline,
              size: 16,
            ),
            onPressed: _speak,
          ),
      ]);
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
            child: Icon(WorkspaceIcons.infoCircle,
                size: 14, color: AppTheme.warn),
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
