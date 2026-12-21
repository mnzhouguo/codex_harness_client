import 'package:flutter/material.dart';

import '../models/knowledge_base.dart';
import '../services/app_store.dart';
import '../theme.dart';
import '../workspace_icons.dart';
import 'kb_settings_dialog.dart';
import 'studio_chrome.dart';
import 'work_hub.dart';

const appSideNavWidth = 264.0;

/// WorkBuddy 风格固定侧栏：项目/任务/资料库/头脑风暴 + 最近 + 分支 + 底栏。
/// 侧栏骨架不变，只驱动主内容区切换。
class AppSideNav extends StatelessWidget {
  const AppSideNav({
    super.key,
    required this.store,
    this.onOpenSettings,
    this.onOpenDocument,
  });

  final AppStore store;
  final VoidCallback? onOpenSettings;
  final VoidCallback? onOpenDocument;

  static const _navTabs = [
    AppNavTab.projects,
    AppNavTab.tasks,
    AppNavTab.library,
    AppNavTab.brainstorm,
  ];

  static IconData _icon(AppNavTab tab) => switch (tab) {
        AppNavTab.projects => Icons.folder_outlined,
        AppNavTab.tasks => Icons.task_alt_outlined,
        AppNavTab.library => WorkspaceIcons.bookOpen,
        AppNavTab.brainstorm => Icons.lightbulb_outline,
        AppNavTab.home => Icons.chat_bubble_outline,
      };

  @override
  Widget build(BuildContext context) {
    final host = WorkScope.maybeOf(context);
    return Material(
      color: const Color(0xFFF7F7F7),
      child: SizedBox(
        width: appSideNavWidth,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const _SideHeader(),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 4, 10, 8),
              child: Column(
                children: [
                  _NavRow(
                    icon: Icons.add_circle_outline,
                    label: '新建任务',
                    selected: false,
                    onTap: () => store.createConversation(select: true),
                  ),
                  for (final tab in _navTabs)
                    _NavRow(
                      icon: _icon(tab),
                      label: tab.label,
                      selected: store.navTab == tab,
                      onTap: () => store.selectNavTab(tab),
                      badge: switch (tab) {
                        AppNavTab.projects when host != null =>
                          ListenableBuilder(
                            listenable: host,
                            builder: (_, __) {
                              final n = host.node.projects.length;
                              return n == 0
                                  ? const SizedBox.shrink()
                                  : _CountBadge('$n');
                            },
                          ),
                        AppNavTab.tasks when host != null => ListenableBuilder(
                            listenable: host,
                            builder: (_, __) {
                              final node = host.node;
                              final n = node.projects
                                  .expand((p) => p['tasks'] as List)
                                  .where((t) =>
                                      t['assignee'] == node.me &&
                                      t['status'] != 'done')
                                  .length;
                              return n == 0
                                  ? const SizedBox.shrink()
                                  : _CountBadge('$n');
                            },
                          ),
                        _ => null,
                      },
                    ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.only(bottom: 8),
                children: [
                  _SectionLabel('最近'),
                  for (final chat in store.conversations.take(8))
                    _RecentRow(
                      title: chat.title,
                      time: _relativeTime(chat.updatedAt),
                      selected: store.navTab == AppNavTab.home &&
                          chat.id == store.activeId,
                      onTap: () => store.selectConversation(chat.id),
                    ),
                  if (store.conversations.length > 8)
                    _MoreRow(count: store.conversations.length - 8),
                  const SizedBox(height: 10),
                  _SectionLabel('分支'),
                  if (host != null)
                    ListenableBuilder(
                      listenable: host,
                      builder: (_, __) => Column(
                        children: [
                          for (final p in host.node.projects)
                            _BranchGroup(
                              icon: Icons.hub_outlined,
                              title: p['title'] as String? ?? '未命名项目',
                              children: [
                                for (final t in (p['tasks'] as List).take(4))
                                  _BranchChild(
                                    title: t['title'] as String? ?? '任务',
                                    time: null,
                                    onTap: () =>
                                        store.selectNavTab(AppNavTab.tasks),
                                  ),
                              ],
                              onTitleTap: () =>
                                  store.selectNavTab(AppNavTab.projects),
                            ),
                        ],
                      ),
                    ),
                  for (final kb in store.knowledgeBases)
                    _BranchGroup(
                      icon: Icons.folder_outlined,
                      title: kbDisplayName(kb.name),
                      children: [
                        if (store.activeKbId == kb.id)
                          for (final node in store.fileTree.take(6))
                            _BranchChild(
                              title: node.name,
                              time: null,
                              onTap: () async {
                                if (node.isDirectory) return;
                                await store.openFile(node.path);
                                onOpenDocument?.call();
                              },
                            ),
                      ],
                      onTitleTap: () async {
                        try {
                          await store.selectKnowledgeBase(kb.id);
                          store.selectNavTab(AppNavTab.library);
                        } catch (e) {
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('切换失败：$e')));
                          }
                        }
                      },
                    ),
                ],
              ),
            ),
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            _SideFooter(
              store: store,
              onOpenSettings: onOpenSettings ??
                  () => showKbSettingsDialog(context, store: store),
            ),
          ],
        ),
      ),
    );
  }
}

class _SideHeader extends StatelessWidget {
  const _SideHeader();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 14, 12, 10),
      child: Row(
        children: [
          const WorkspaceLogo(size: 22),
          const SizedBox(width: 8),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('鸿蒙 AI 大脑',
                    style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: AppTheme.ink,
                        height: 1.2)),
                Text('工作台',
                    style: TextStyle(
                        fontSize: 11,
                        color: AppTheme.inkFaint,
                        height: 1.2)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _NavRow extends StatefulWidget {
  const _NavRow({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    this.badge,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Widget? badge;

  @override
  State<_NavRow> createState() => _NavRowState();
}

class _NavRowState extends State<_NavRow> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    final active = widget.selected || _hover;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: InkWell(
          onTap: widget.onTap,
          borderRadius: BorderRadius.circular(8),
          child: AnimatedContainer(
            duration: AppTheme.motionFast,
            height: 36,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: widget.selected
                  ? const Color(0xFFE8E8E8)
                  : _hover
                      ? const Color(0xFFEEEEEE)
                      : Colors.transparent,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Row(
              children: [
                Icon(widget.icon,
                    size: 18,
                    color: active ? AppTheme.ink : AppTheme.inkMuted),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(widget.label,
                      style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: widget.selected
                              ? FontWeight.w600
                              : FontWeight.w400,
                          color: AppTheme.ink)),
                ),
                if (widget.badge != null) widget.badge!,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 14, 4),
      child: Text(text,
          style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: AppTheme.inkFaint)),
    );
  }
}

class _RecentRow extends StatefulWidget {
  const _RecentRow({
    required this.title,
    required this.time,
    required this.selected,
    required this.onTap,
  });

  final String title;
  final String time;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_RecentRow> createState() => _RecentRowState();
}

class _RecentRowState extends State<_RecentRow> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 1),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: InkWell(
          onTap: widget.onTap,
          borderRadius: BorderRadius.circular(7),
          child: AnimatedContainer(
            duration: AppTheme.motionFast,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: widget.selected
                  ? const Color(0xFFEAEAEA)
                  : _hover
                      ? const Color(0xFFF0F0F0)
                      : Colors.transparent,
              borderRadius: BorderRadius.circular(7),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(widget.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                          fontSize: 13,
                          fontWeight: widget.selected
                              ? FontWeight.w600
                              : FontWeight.w400,
                          color: AppTheme.ink)),
                ),
                const SizedBox(width: 8),
                Text(widget.time,
                    style: const TextStyle(
                        fontSize: 11, color: AppTheme.inkSubtle)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _MoreRow extends StatelessWidget {
  const _MoreRow({required this.count});
  final int count;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
      child: Text('查看更多 ($count)',
          style: const TextStyle(fontSize: 12, color: AppTheme.inkFaint)),
    );
  }
}

class _BranchGroup extends StatefulWidget {
  const _BranchGroup({
    required this.icon,
    required this.title,
    required this.children,
    this.onTitleTap,
  });

  final IconData icon;
  final String title;
  final List<Widget> children;
  final VoidCallback? onTitleTap;

  @override
  State<_BranchGroup> createState() => _BranchGroupState();
}

class _BranchGroupState extends State<_BranchGroup> {
  var _open = true;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 1),
          child: InkWell(
            onTap: () {
              setState(() => _open = !_open);
              widget.onTitleTap?.call();
            },
            borderRadius: BorderRadius.circular(7),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
              child: Row(
                children: [
                  Icon(widget.icon, size: 16, color: AppTheme.inkMuted),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(widget.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: AppTheme.ink)),
                  ),
                  Icon(
                    _open
                        ? WorkspaceIcons.chevronDown
                        : WorkspaceIcons.chevronRight,
                    size: 14,
                    color: AppTheme.inkSubtle,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (_open) ...widget.children,
      ],
    );
  }
}

class _BranchChild extends StatelessWidget {
  const _BranchChild({
    required this.title,
    required this.time,
    required this.onTap,
  });

  final String title;
  final String? time;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 22, right: 10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(6),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          child: Row(
            children: [
              Expanded(
                child: Text(title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 12.5, color: AppTheme.ink)),
              ),
              if (time != null)
                Text(time!,
                    style: const TextStyle(
                        fontSize: 11, color: AppTheme.inkSubtle)),
            ],
          ),
        ),
      ),
    );
  }
}

class _SideFooter extends StatelessWidget {
  const _SideFooter({
    required this.store,
    required this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback onOpenSettings;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 52,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Row(
          children: [
            const CircleAvatar(
              radius: 14,
              backgroundColor: Color(0xFF16A34A),
              foregroundColor: Colors.white,
              child: Icon(Icons.person, size: 16),
            ),
            const SizedBox(width: 8),
            const Expanded(
              child: Text('滴水',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.ink)),
            ),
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

class _CountBadge extends StatelessWidget {
  const _CountBadge(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
      decoration: BoxDecoration(
        color: AppTheme.ink,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(text,
          style: const TextStyle(
              color: Colors.white, fontSize: 10, fontWeight: FontWeight.w600)),
    );
  }
}

String _relativeTime(DateTime at) {
  final local = at.toLocal();
  final now = DateTime.now();
  final diff = now.difference(local);
  if (diff.inMinutes < 1) return '刚刚';
  if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
  if (diff.inHours < 24) return '${diff.inHours} 小时前';
  if (diff.inDays < 7) return '${diff.inDays} 天前';
  return '${local.month}月${local.day}日';
}
