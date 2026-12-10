import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;

import '../models/knowledge_base.dart';
import '../services/app_store.dart';
import '../theme.dart';
import 'create_kb_dialog.dart';
import 'studio_chrome.dart';

/// 知识库文件轨：可筛选目录树、左强调选态；底部切换/新建知识库。
class KbNavPane extends StatefulWidget {
  const KbNavPane({super.key, required this.store});

  final AppStore store;

  @override
  State<KbNavPane> createState() => _KbNavPaneState();
}

class _KbNavPaneState extends State<KbNavPane> {
  final _filterCtrl = TextEditingController();
  String _query = '';

  AppStore get store => widget.store;

  @override
  void dispose() {
    _filterCtrl.dispose();
    super.dispose();
  }

  Future<void> _createKb(BuildContext context) async {
    final result = await showCreateKbDialog(context);
    if (result == null) return;
    try {
      await store.createKnowledgeBase(name: result.name, rootPath: result.path);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('已创建知识库「${result.name}」')),
        );
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('创建失败：$e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final showFilter = store.activeKb != null && store.fileTree.isNotEmpty;
    return ColoredBox(
      color: AppTheme.filesRail,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (showFilter)
            _TreeFilterBar(
              controller: _filterCtrl,
              hasQuery: _query.isNotEmpty,
              onChanged: (v) => setState(() => _query = v.trim()),
              onClear: () {
                _filterCtrl.clear();
                setState(() => _query = '');
              },
            ),
          Expanded(
            child: _FileTree(
              store: store,
              query: _query,
              onCreateKb: () => _createKb(context),
            ),
          ),
          const Divider(height: 1, thickness: 1, color: AppTheme.line),
          _KbSwitcher(
            store: store,
            onCreateKb: () => _createKb(context),
          ),
        ],
      ),
    );
  }
}

/// 将 `00_系统索引` / `1_行业层.md` 收成可读标题，仅影响展示。
String kbDisplayName(String raw) {
  var name = raw.trim();
  if (name.toLowerCase().endsWith('.md')) {
    name = name.substring(0, name.length - 3);
  } else if (name.toLowerCase().endsWith('.markdown')) {
    name = name.substring(0, name.length - 9);
  }
  final prefixed = RegExp(r'^(\d+)[_\-\.\s]+(.+)$').firstMatch(name);
  if (prefixed != null) return prefixed.group(2)!.trim();
  return name;
}

class _KbSwitcher extends StatelessWidget {
  const _KbSwitcher({
    required this.store,
    required this.onCreateKb,
  });

  final AppStore store;
  final VoidCallback onCreateKb;

  @override
  Widget build(BuildContext context) {
    final kb = store.activeKb;
    final title = kb == null ? '未选择知识库' : kbDisplayName(kb.name);
    final folderHint = kb == null ? null : p.basename(kb.rootPath);
    final showHint = kb != null &&
        folderHint != null &&
        folderHint != kb.name &&
        kbDisplayName(folderHint) != title;

    return SizedBox(
      height: AppTheme.paneHeaderHeight,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 6, 8, 6),
        child: Row(
          children: [
            Expanded(
              child: store.knowledgeBases.isEmpty
                  ? Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('知识库', style: AppTheme.paneTitleStyle),
                        const SizedBox(height: 2),
                        Text('尚未挂载目录', style: AppTheme.headline),
                      ],
                    )
                  : PopupMenuButton<String>(
                      tooltip: '切换知识库',
                      offset: const Offset(0, -8),
                      onSelected: store.selectKnowledgeBase,
                      itemBuilder: (context) => store.knowledgeBases
                          .map(
                            (k) => PopupMenuItem<String>(
                              value: k.id,
                              height: 46,
                              child: Row(
                                children: [
                                  Icon(
                                    k.id == store.activeKbId
                                        ? CupertinoIcons.checkmark_alt
                                        : CupertinoIcons.collections,
                                    size: 14,
                                    color: k.id == store.activeKbId
                                        ? AppTheme.accent
                                        : AppTheme.inkFaint,
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      children: [
                                        Text(
                                          kbDisplayName(k.name),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 13,
                                            fontWeight: k.id == store.activeKbId
                                                ? FontWeight.w600
                                                : FontWeight.w500,
                                            color: k.id == store.activeKbId
                                                ? AppTheme.accent
                                                : AppTheme.ink,
                                          ),
                                        ),
                                        Text(
                                          k.rootPath,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontSize: 11,
                                            color: AppTheme.inkFaint,
                                            fontFamily: AppTheme.monoFamily,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          )
                          .toList(),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 2,
                          vertical: 2,
                        ),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    title,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTheme.headline,
                                  ),
                                ),
                                const SizedBox(width: 4),
                                const Icon(
                                  CupertinoIcons.chevron_up_chevron_down,
                                  size: 12,
                                  color: AppTheme.inkFaint,
                                ),
                              ],
                            ),
                            if (showHint)
                              Text(
                                folderHint!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.caption.copyWith(
                                  fontWeight: FontWeight.w400,
                                ),
                              )
                            else
                              Text(
                                '知识库 · 只读参考',
                                style: AppTheme.caption.copyWith(
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
            ),
            StudioIconButton(
              tooltip: '刷新目录树',
              icon: CupertinoIcons.refresh,
              onPressed: kb == null ? null : store.refreshFileTree,
            ),
            const SizedBox(width: 2),
            StudioIconButton(
              tooltip: '创建知识库',
              icon: CupertinoIcons.plus,
              onPressed: onCreateKb,
            ),
          ],
        ),
      ),
    );
  }
}

class _TreeFilterBar extends StatelessWidget {
  const _TreeFilterBar({
    required this.controller,
    required this.hasQuery,
    required this.onChanged,
    required this.onClear,
  });

  final TextEditingController controller;
  final bool hasQuery;
  final ValueChanged<String> onChanged;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
      child: SizedBox(
        height: 32,
        child: TextField(
          controller: controller,
          onChanged: onChanged,
          style: AppTheme.subhead.copyWith(color: AppTheme.ink),
          decoration: InputDecoration(
            hintText: '筛选文档…',
            hintStyle: AppTheme.footnote.copyWith(color: AppTheme.inkSubtle),
            filled: true,
            fillColor: AppTheme.paper,
            isDense: true,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 8,
              vertical: 6,
            ),
            prefixIcon: const Icon(
              CupertinoIcons.search,
              size: 13,
              color: AppTheme.inkFaint,
            ),
            prefixIconConstraints: const BoxConstraints(
              minWidth: 30,
              minHeight: 30,
            ),
            suffixIcon: hasQuery
                ? IconButton(
                    icon: const Icon(
                      CupertinoIcons.xmark_circle_fill,
                      size: 13,
                      color: AppTheme.inkSubtle,
                    ),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(
                      minWidth: 26,
                      minHeight: 26,
                    ),
                    onPressed: onClear,
                  )
                : null,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              borderSide: const BorderSide(color: AppTheme.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              borderSide: const BorderSide(color: AppTheme.line),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppTheme.radiusSm),
              borderSide: const BorderSide(color: AppTheme.accent, width: 1.2),
            ),
          ),
        ),
      ),
    );
  }
}

class _FileTree extends StatefulWidget {
  const _FileTree({
    required this.store,
    required this.query,
    required this.onCreateKb,
  });

  final AppStore store;
  final String query;
  final VoidCallback onCreateKb;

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

  List<KbNode> _filterNodes(List<KbNode> nodes, String q) {
    final lower = q.toLowerCase();
    final out = <KbNode>[];
    for (final node in nodes) {
      final matchesSelf = kbDisplayName(node.name).toLowerCase().contains(lower) ||
          node.name.toLowerCase().contains(lower);
      if (!node.isDirectory) {
        if (matchesSelf) out.add(node);
        continue;
      }
      final filteredChildren = _filterNodes(node.children, q);
      if (matchesSelf || filteredChildren.isNotEmpty) {
        out.add(
          KbNode(
            name: node.name,
            path: node.path,
            isDirectory: true,
            children: matchesSelf ? node.children : filteredChildren,
          ),
        );
      }
    }
    return out;
  }

  @override
  Widget build(BuildContext context) {
    if (store.activeKb == null) {
      return _EmptyHint(
        icon: CupertinoIcons.collections,
        title: '挂载本地知识库',
        body: '将本机 Markdown 目录关联为只读资料库，助理与编辑器可随时引用。',
        actionLabel: '创建知识库',
        onAction: widget.onCreateKb,
      );
    }
    if (store.kbError != null) {
      return _EmptyHint(
        icon: CupertinoIcons.exclamationmark_triangle,
        title: '无法读取目录',
        body: store.kbError!,
        actionLabel: '重试刷新',
        onAction: store.refreshFileTree,
      );
    }
    if (store.fileTree.isEmpty) {
      return _EmptyHint(
        icon: CupertinoIcons.doc_text,
        title: '目录下暂无文档',
        body: '放入 .md / .markdown 文件后点击刷新即可显示。',
        actionLabel: '刷新目录',
        onAction: store.refreshFileTree,
      );
    }

    _ensureSeed();

    final searching = widget.query.isNotEmpty;
    final tree =
        searching ? _filterNodes(store.fileTree, widget.query) : store.fileTree;

    if (searching && tree.isEmpty) {
      return const _EmptyHint(
        icon: CupertinoIcons.search,
        title: '无匹配文档',
        body: '换个关键词试试，或清空筛选条件查看全部文件。',
      );
    }

    final rows = <_TreeRow>[];
    void walk(KbNode node, int depth) {
      rows.add(_TreeRow(node: node, depth: depth));
      final isExpanded = searching || _expanded.contains(node.path);
      if (node.isDirectory && isExpanded) {
        for (final child in node.children) {
          walk(child, depth + 1);
        }
      }
    }

    for (final root in tree) {
      walk(root, 0);
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 16),
      itemCount: rows.length,
      itemBuilder: (context, index) {
        final row = rows[index];
        return _TreeTile(
          store: store,
          node: row.node,
          depth: row.depth,
          expanded: searching || _expanded.contains(row.node.path),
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
    required this.onToggle,
  });

  final AppStore store;
  final KbNode node;
  final int depth;
  final bool expanded;
  final VoidCallback onToggle;

  @override
  State<_TreeTile> createState() => _TreeTileState();
}

class _TreeTileState extends State<_TreeTile> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    final node = widget.node;
    final selected = !node.isDirectory && widget.store.openFilePath == node.path;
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
                  : () => widget.store.openFile(node.path),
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
                                color: selected ? AppTheme.accent : AppTheme.ink,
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
