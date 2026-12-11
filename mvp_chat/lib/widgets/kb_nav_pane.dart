import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../models/knowledge_base.dart';
import '../services/app_store.dart';
import '../theme.dart';
import 'kb_settings_dialog.dart';
import 'studio_chrome.dart';

export '../models/knowledge_base.dart' show kbDisplayName;

/// 工作区侧栏，包含最近对话、知识库文件树和底部工作区切换入口。
class KbNavPane extends StatelessWidget {
  const KbNavPane({super.key, required this.store, this.onLibrary});

  final AppStore store;
  final VoidCallback? onLibrary;

  Future<void> _openSettings(BuildContext context) {
    return showKbSettingsDialog(context, store: store);
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppTheme.filesRail,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                const Padding(
                    padding: EdgeInsets.fromLTRB(16, 18, 12, 14),
                    child: Row(children: [
                      WorkspaceLogo(size: 26),
                      SizedBox(width: 9),
                      Text('企业轻办公',
                          style: TextStyle(
                              fontWeight: FontWeight.w700, fontSize: 18))
                    ])),
                ListTile(
                    dense: true,
                    leading: const Icon(Icons.edit_square, size: 18),
                    title: const Text('新建对话'),
                    trailing: const Text('Alt + N', style: AppTheme.caption),
                    onTap: () => store.createConversation(select: true)),
                const Padding(
                    padding: EdgeInsets.fromLTRB(16, 14, 12, 6),
                    child: Text('最近对话', style: AppTheme.caption)),
                Flexible(
                    child: ListView.builder(
                        shrinkWrap: true,
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        itemCount: store.conversations.length,
                        itemBuilder: (context, index) {
                          final chat = store.conversations[index];
                          final selected = chat.id == store.activeId;
                          final working = store.sending &&
                              chat.messages.any((m) => m.running);
                          final day = chat.updatedAt.toLocal();
                          final today = DateTime.now();
                          final date = DateUtils.isSameDay(day, today)
                              ? '今天'
                              : '${day.month}/${day.day}';
                          return Material(
                              color: selected
                                  ? const Color(0xffe5e7eb)
                                  : Colors.transparent,
                              borderRadius: BorderRadius.circular(7),
                              child: ListTile(
                                  dense: true,
                                  visualDensity: VisualDensity.compact,
                                  minTileHeight: 36,
                                  contentPadding: const EdgeInsets.symmetric(
                                      horizontal: 10),
                                  title: Text(chat.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                          fontSize: 13,
                                          fontWeight: selected
                                              ? FontWeight.w600
                                              : FontWeight.w400)),
                                  trailing: working
                                      ? const SizedBox.square(
                                          dimension: 14,
                                          child: CircularProgressIndicator(
                                              strokeWidth: 2,
                                              semanticsLabel: '正在回答'))
                                      : Text(date, style: AppTheme.caption),
                                  onTap: () =>
                                      store.selectConversation(chat.id)));
                        })),
                ListTile(
                    dense: true,
                    leading: const Icon(Icons.auto_stories_outlined, size: 18),
                    title: const Text('知识库'),
                    onTap: onLibrary),
                Expanded(
                  child: _FileTree(
                    onOpenDocument: onLibrary,
                    store: store,
                    onOpenSettings: () => _openSettings(context),
                  ),
                ),
              ])),
          const Divider(height: 1, thickness: 1, color: AppTheme.line),
          _KbFooter(
            store: store,
            onOpenSettings: () => _openSettings(context),
          ),
        ],
      ),
    );
  }
}

class _KbFooter extends StatelessWidget {
  const _KbFooter({
    required this.store,
    required this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final kb = store.activeKb;
    final title = kb == null ? '未选择知识库' : kbDisplayName(kb.name);
    return SizedBox(
      height: 44,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8),
        child: Row(
          children: [
            Expanded(
                child: PopupMenuButton<String>(
                    tooltip: '切换知识库',
                    enabled: store.knowledgeBases.isNotEmpty,
                    onSelected: store.selectKnowledgeBase,
                    itemBuilder: (_) => [
                          for (final item in store.knowledgeBases)
                            CheckedPopupMenuItem(
                                value: item.id,
                                checked: item.id == store.activeKbId,
                                child: Text(kbDisplayName(item.name)))
                        ],
                    child: Row(children: [
                      const CircleAvatar(
                          radius: 14,
                          child: Text('个', style: TextStyle(fontSize: 14))),
                      const SizedBox(width: 8),
                      Expanded(
                          child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                            const Text('个人工作区', style: AppTheme.headline),
                            Text(title,
                                style: AppTheme.caption,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis)
                          ])),
                      const Icon(Icons.expand_less, size: 16),
                    ]))),
            StudioIconButton(
              tooltip: '设置',
              icon: CupertinoIcons.gear_alt,
              onPressed: onOpenSettings,
            ),
          ],
        ),
      ),
    );
  }
}

class _FileTree extends StatefulWidget {
  const _FileTree({
    required this.store,
    this.onOpenDocument,
    required this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback? onOpenDocument;
  final VoidCallback onOpenSettings;

  @override
  State<_FileTree> createState() => _FileTreeState();
}

class _FileTreeState extends State<_FileTree> {
  final Set<String> _expanded = {};
  List<KbNode>? _seededFor;

  AppStore get store => widget.store;

  void _ensureSeed() {
    if (identical(_seededFor, store.fileTree)) return;
    _seededFor = store.fileTree;
    _expanded
      ..clear()
      ..addAll(
        store.fileTree.where((n) => n.isDirectory).map((n) => n.path),
      );
  }

  void _toggle(String path) {
    setState(() {
      if (_expanded.contains(path)) {
        _expanded.remove(path);
      } else {
        _expanded.add(path);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    if (store.activeKb == null) {
      return _EmptyHint(
        icon: CupertinoIcons.collections,
        title: '尚未选择知识库',
        body: '通过底部「设置」添加本机 Markdown 目录，并选择当前使用的知识库。',
        actionLabel: '打开设置',
        onAction: widget.onOpenSettings,
      );
    }
    if (store.kbError != null) {
      return _EmptyHint(
        icon: CupertinoIcons.exclamationmark_triangle,
        title: '无法读取目录',
        body: store.kbError!,
        actionLabel: '打开设置',
        onAction: widget.onOpenSettings,
      );
    }
    if (store.fileTree.isEmpty) {
      return const _EmptyHint(
        icon: CupertinoIcons.doc_text,
        title: '目录下暂无文档',
        body: '在该知识库目录放入 .md / .markdown 文件后即可在此浏览。',
      );
    }

    _ensureSeed();

    final rows = <_TreeRow>[];
    void walk(KbNode node, int depth) {
      rows.add(_TreeRow(node: node, depth: depth));
      final isExpanded = _expanded.contains(node.path);
      if (node.isDirectory && isExpanded) {
        for (final child in node.children) {
          walk(child, depth + 1);
        }
      }
    }

    for (final root in store.fileTree) {
      walk(root, 0);
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 16),
      itemCount: rows.length,
      itemBuilder: (context, index) {
        final row = rows[index];
        return _TreeTile(
          onOpenDocument: widget.onOpenDocument,
          store: store,
          node: row.node,
          depth: row.depth,
          expanded: _expanded.contains(row.node.path),
          onToggle: () => _toggle(row.node.path),
        );
      },
    );
  }
}

class _TreeRow {
  const _TreeRow({required this.node, required this.depth});
  final KbNode node;
  final int depth;
}

class _TreeTile extends StatefulWidget {
  const _TreeTile({
    required this.store,
    required this.node,
    required this.depth,
    required this.expanded,
    this.onOpenDocument,
    required this.onToggle,
  });

  final AppStore store;
  final KbNode node;
  final int depth;
  final bool expanded;
  final VoidCallback? onOpenDocument;
  final VoidCallback onToggle;

  @override
  State<_TreeTile> createState() => _TreeTileState();
}

class _TreeTileState extends State<_TreeTile> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    final node = widget.node;
    final selected =
        !node.isDirectory && widget.store.openFilePath == node.path;
    final label = kbDisplayName(node.name);
    final indent = 8.0 + widget.depth * 14.0;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 1),
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          decoration: BoxDecoration(
            color: selected
                ? AppTheme.accentSoft
                : _hover
                    ? AppTheme.fillHover
                    : Colors.transparent,
            borderRadius: BorderRadius.circular(AppTheme.radiusSm),
          ),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              onTap: node.isDirectory
                  ? widget.onToggle
                  : () async {
                      await widget.store.openFile(node.path);
                      if (mounted) widget.onOpenDocument?.call();
                    },
              child: SizedBox(
                height: 30,
                child: Stack(
                  alignment: Alignment.centerLeft,
                  children: [
                    if (selected)
                      Positioned(
                        left: 0,
                        top: 6,
                        bottom: 6,
                        child: Container(
                          width: 2.5,
                          decoration: BoxDecoration(
                            color: AppTheme.accent,
                            borderRadius: BorderRadius.circular(2),
                          ),
                        ),
                      ),
                    Padding(
                      padding: EdgeInsets.only(left: indent, right: 8),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 16,
                            child: node.isDirectory
                                ? Icon(
                                    widget.expanded
                                        ? CupertinoIcons.chevron_down
                                        : CupertinoIcons.chevron_right,
                                    size: 11,
                                    color: AppTheme.inkFaint,
                                  )
                                : const SizedBox.shrink(),
                          ),
                          Icon(
                            node.isDirectory
                                ? (widget.expanded
                                    ? CupertinoIcons.folder_open
                                    : CupertinoIcons.folder)
                                : CupertinoIcons.doc_text,
                            size: 14,
                            color: selected
                                ? AppTheme.accent
                                : node.isDirectory
                                    ? AppTheme.inkMuted
                                    : AppTheme.inkFaint,
                          ),
                          const SizedBox(width: 7),
                          Expanded(
                            child: Text(
                              label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTheme.subhead.copyWith(
                                fontSize: 13,
                                fontWeight: selected
                                    ? FontWeight.w600
                                    : node.isDirectory
                                        ? FontWeight.w500
                                        : FontWeight.w400,
                                color:
                                    selected ? AppTheme.accent : AppTheme.ink,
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
      ),
    );
  }
}

class _EmptyHint extends StatelessWidget {
  const _EmptyHint({
    required this.icon,
    required this.title,
    required this.body,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppTheme.surface,
          borderRadius: BorderRadius.circular(AppTheme.radiusMd),
          border: Border.all(color: AppTheme.line),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                color: AppTheme.accentSoft,
                borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              ),
              alignment: Alignment.center,
              child: Icon(icon, size: 15, color: AppTheme.accent),
            ),
            const SizedBox(height: 12),
            Text(title, style: AppTheme.headline),
            const SizedBox(height: 6),
            Text(
              body,
              style: AppTheme.footnote.copyWith(
                height: 1.5,
                color: AppTheme.inkMuted,
              ),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 14),
              SizedBox(
                height: 32,
                child: FilledButton(
                  onPressed: onAction,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(0, 32),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    textStyle: AppTheme.footnote.copyWith(
                      color: Colors.white,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  child: Text(actionLabel!),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
