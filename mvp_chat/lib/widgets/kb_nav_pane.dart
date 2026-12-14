import 'dart:io';

import 'package:flutter/material.dart';

import '../workspace_icons.dart';
import '../models/knowledge_base.dart';
import '../services/app_store.dart';
import '../theme.dart';
import 'work_hub.dart';
import 'kb_create_entry.dart';
import 'kb_settings_dialog.dart';
import 'studio_chrome.dart';

export '../models/knowledge_base.dart' show kbDisplayName;

/// 工作区侧栏，包含最近对话、知识库文件树和底部工作区切换入口。
class KbNavPane extends StatelessWidget {
  const KbNavPane({super.key, required this.store, this.onLibrary, this.dragHandle});

  final AppStore store;
  final VoidCallback? onLibrary;
  final Widget? dragHandle;

  Future<void> _openSettings(BuildContext context) {
    return showKbSettingsDialog(context, store: store);
  }

  Future<void> _openCloudPlatform(BuildContext context) async {
    final base = Uri.tryParse(store.cloudBaseUrl.trim());
    if (base == null || !{'http', 'https'}.contains(base.scheme) || base.host.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('请先在知识库设置中配置云端平台地址')));
      return;
    }
    try {
      await Process.start('explorer.exe', [base.replace(path: '/home', query: null, fragment: null).toString()],
          mode: ProcessStartMode.detached);
    } catch (error) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('无法打开云端平台：$error')));
    }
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
                Padding(
                    padding: const EdgeInsets.fromLTRB(16, 10, 10, 10),
                    child: Row(children: [
                      Tooltip(
                        message: '打开鸿蒙 AI 大脑云端平台',
                        child: InkWell(
                          borderRadius: BorderRadius.circular(6),
                          onTap: () => _openCloudPlatform(context),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(vertical: 3),
                            child: Row(mainAxisSize: MainAxisSize.min, children: [
                              WorkspaceLogo(size: 21),
                              SizedBox(width: 8),
                              Text('鸿蒙 AI 大脑', style: TextStyle(
                                color: Color(0xff344054),
                                fontWeight: FontWeight.w600, fontSize: 16)),
                            ]),
                          ),
                        ),
                      ),
                      if (dragHandle != null) ...[const Spacer(), dragHandle!],
                    ])),
                ListTile(
                    dense: true,
                    leading: const Icon(WorkspaceIcons.composeEditSquare, size: 18),
                    title: const Text('新建对话'),
                    trailing: const Text('Alt + N', style: AppTheme.caption),
                    onTap: () => store.createConversation(select: true)),
                WorkHub(key: ValueKey((store.cloudBaseUrl,store.cloudWorkspaceId)), base:store.cloudBaseUrl,space:store.cloudWorkspaceId),
                Semantics(
                    expanded: store.recentExpanded,
                    button: true,
                    child: InkWell(
                        onTap: store.toggleRecent,
                        child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 10, 14, 8),
                            child: Row(children: [
                              const Expanded(
                                  child: Text('最近对话', style: AppTheme.caption)),
                              AnimatedRotation(
                                  turns: store.recentExpanded ? .25 : 0,
                                  duration: AppTheme.motionFast,
                                  child: const Icon(
                                      WorkspaceIcons.chevronRight,
                                      size: 13,
                                      color: AppTheme.inkMuted)),
                            ])))),
                if (store.recentExpanded)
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
                                    ? const Color(0xffeaeaea)
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(7),
                                child: ListTile(
                                    dense: true,
                                    visualDensity: VisualDensity.compact,
                                    minTileHeight: 32,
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
                Expanded(
                  child: _FileTree(
                    key: ValueKey((store.activeKbId, store.activeKb?.rootPath)),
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
                    onSelected: (id) async {
                      try {
                        await store.selectKnowledgeBase(id);
                      } catch (error) {
                        if (context.mounted) ScaffoldMessenger.of(context)
                            .showSnackBar(SnackBar(content: Text('切换失败：$error')));
                      }
                    },
                    itemBuilder: (_) => [
                          for (final item in store.knowledgeBases)
                            CheckedPopupMenuItem(
                                value: item.id,
                                checked: item.id == store.activeKbId,
                                child: Text(kbDisplayName(item.name)))
                        ],
                    child: Row(children: [
                      const CircleAvatar(
                          radius: 14, backgroundColor: Color(0xffe6e6e6),
                          foregroundColor: AppTheme.inkMuted,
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
                      const Icon(WorkspaceIcons.chevronUp, size: 16),
                    ]))),
            StudioIconButton(
              tooltip: '设置',
              icon: WorkspaceIcons.settingsCog,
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
    super.key,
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
  bool _seeded = false;

  AppStore get store => widget.store;

  void _ensureSeed() {
    if (_seeded || store.fileTree.isEmpty) return;
    _seeded = true;
    _expanded.addAll(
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
    final kb = store.activeKb;
    return Column(children: [
      ListTile(
        dense: true,
        leading: const Icon(WorkspaceIcons.bookOpen, size: 18),
        title: const Text('知识库'),
        trailing: kb == null
            ? null
            : KbCreateMenu(
                location: '知识库根目录',
                allowFolders: kb.cloudAgentId == null,
                onCreate: (kind) => _create(kb.rootPath, kind)),
        onTap: widget.onOpenDocument,
      ),
      Expanded(child: _treeBody()),
    ]);
  }

  Future<void> _create(String parent, KbEntryKind kind) async {
    final kb = store.activeKb;
    if (kb == null) return;
    final path = await showDialog<String>(
        context: context,
        barrierDismissible: false,
        builder: (_) => KbCreateDialog(
            kb: kb, parent: parent, kind: kind,
            onCreate: (name) => store.createKnowledgeEntry(parent, name, folder: kind == KbEntryKind.folder)));
    if (!mounted || path == null) return;
    _expanded.add(parent);
    if (kind == KbEntryKind.folder) _expanded.add(path);
    await store.refreshFileTree();
    if (!mounted || kind == KbEntryKind.folder) return;
    try {
      await store.openFile(path);
      if (mounted && store.openFilePath == path) widget.onOpenDocument?.call();
    } catch (error) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('文档已创建，打开失败：$error')));
    }
  }

  Widget _treeBody() {
    if (store.activeKb == null) {
      return _EmptyHint(
        icon: WorkspaceIcons.folders,
        title: '尚未选择知识库',
        body: '通过底部「设置」连接云端，并选择团队知识库。',
        actionLabel: '打开设置',
        onAction: widget.onOpenSettings,
      );
    }
    if (store.kbError != null) {
      return _EmptyHint(
        icon: WorkspaceIcons.triangleExclamationErrorWarning,
        title: '无法读取目录',
        body: store.kbError!,
        actionLabel: '打开设置',
        onAction: widget.onOpenSettings,
      );
    }
    if (store.fileTree.isEmpty) {
      return _EmptyHint(
        icon: WorkspaceIcons.fileDocument,
        title: '目录下暂无文档',
        body: '创建第一篇 Markdown 文档，或用文件夹整理内容。',
        actionLabel: '新建知识文档',
        onAction: () => _create(store.activeKb!.rootPath, KbEntryKind.document),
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
          key: ValueKey(row.node.path),
          onCreate: (kind) => _create(row.node.path, kind),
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
    super.key,
    required this.onCreate,
    required this.store,
    required this.node,
    required this.depth,
    required this.expanded,
    this.onOpenDocument,
    required this.onToggle,
  });

  final AppStore store;
  final ValueChanged<KbEntryKind> onCreate;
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

  Future<void> _manageCloudDocument(String action) async {
    final node = widget.node;
    try {
      if (action == 'rename') {
        var name = node.name;
        final submitted = await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            title: const Text('重命名文档'),
            content: TextFormField(initialValue: name, autofocus: true,
              onChanged: (value) => name = value),
            actions: [
              TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
              FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('保存')),
            ],
          ),
        );
        if (submitted == true) await widget.store.renameCloudDocument(node.path, name);
      } else {
        final confirmed = await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            title: const Text('删除文档'),
            content: Text('确定删除云端文档「${node.name}」？'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
              FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('删除')),
            ],
          ),
        );
        if (confirmed == true) await widget.store.deleteCloudDocument(node.path);
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('操作失败：$error')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final node = widget.node;
    final selected =
        !node.isDirectory && widget.store.openFilePath == node.path;
    final label = kbDisplayName(node.name);
    final indent = 8.0 + widget.depth.clamp(0, 6) * 12.0;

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
                ? const Color(0xffeaeaea)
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
                      try {
                        await widget.store.openFile(node.path);
                        if (mounted && widget.store.openFilePath == node.path) widget.onOpenDocument?.call();
                      } catch (error) {
                        if (mounted) ScaffoldMessenger.of(context)
                            .showSnackBar(SnackBar(content: Text('打开失败：$error')));
                      }
                    },
              child: SizedBox(
                height: 30,
                child: Stack(
                  alignment: Alignment.centerLeft,
                  children: [
                    Padding(
                      padding: EdgeInsets.only(left: indent, right: 8),
                      child: Row(
                        children: [
                          SizedBox(
                            width: 16,
                            child: node.isDirectory
                                ? Icon(
                                    widget.expanded
                                        ? WorkspaceIcons.chevronDown
                                        : WorkspaceIcons.chevronRight,
                                    size: 11,
                                    color: AppTheme.inkFaint,
                                  )
                                : const SizedBox.shrink(),
                          ),
                          Icon(
                            node.isDirectory
                                ? (widget.expanded
                                    ? WorkspaceIcons.folderOpen
                                    : WorkspaceIcons.folder)
                                : WorkspaceIcons.fileDocument,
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
                                    AppTheme.ink,
                              ),
                            ),
                          ),
                          if (node.isDirectory)
                            KbCreateMenu(
                                location: label,
                                allowFolders: widget.store.activeKb?.cloudAgentId == null,
                                onCreate: widget.onCreate),
                          if (!node.isDirectory && widget.store.activeKb?.cloudAgentId != null && _hover)
                            PopupMenuButton<String>(
                              tooltip: '文档操作',
                              padding: EdgeInsets.zero,
                              icon: const Icon(Icons.more_horiz, size: 16),
                              onSelected: _manageCloudDocument,
                              itemBuilder: (_) => const [
                                PopupMenuItem(value: 'rename', child: Text('重命名')),
                                PopupMenuItem(value: 'delete', child: Text('删除')),
                              ],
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

