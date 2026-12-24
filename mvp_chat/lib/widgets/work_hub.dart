import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../services/app_store.dart';
import '../services/work_node.dart';
import '../theme.dart';
import 'work_project_workspace.dart';
import 'work_projects_home.dart';

/// 提供共享 [WorkNode]，供侧栏入口与主区页面共用。
class WorkScope extends StatefulWidget {
  const WorkScope({
    super.key,
    required this.base,
    required this.space,
    required this.child,
  });

  final String base;
  final int space;
  final Widget child;

  static WorkHost of(BuildContext context) {
    final host = context.dependOnInheritedWidgetOfExactType<_WorkInherited>()?.host;
    assert(host != null, 'WorkScope not found');
    return host!;
  }

  static WorkHost? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<_WorkInherited>()?.host;

  @override
  State<WorkScope> createState() => _WorkScopeState();
}

class WorkHost extends ChangeNotifier {
  WorkHost(this.node);
  final WorkNode node;

  void bump() => notifyListeners();
}

class _WorkScopeState extends State<WorkScope> {
  static const endpoint = String.fromEnvironment('WORK_URL');
  late final WorkHost host = WorkHost(
      WorkNode(endpoint.isEmpty ? widget.base : endpoint, widget.space));
  Timer? timer;

  @override
  void initState() {
    super.initState();
    _open();
  }

  Future<void> _open() async {
    try {
      await host.node.open();
      if (!mounted) return;
      timer = Timer.periodic(const Duration(seconds: 15), (_) => sync());
      await sync();
    } catch (e) {
      host.node.error = e.toString();
      host.bump();
    }
  }

  Future<void> sync() async {
    await host.node.tick();
    if (mounted) host.bump();
  }

  @override
  void dispose() {
    timer?.cancel();
    host.node.closed = true;
    host.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      _WorkInherited(host: host, child: widget.child);
}

class _WorkInherited extends InheritedWidget {
  const _WorkInherited({required this.host, required super.child});
  final WorkHost host;

  @override
  bool updateShouldNotify(_WorkInherited old) => host != old.host;
}

/// 主内容区项目 / 任务工作台。
class WorkBoard extends StatefulWidget {
  const WorkBoard({
    super.key,
    required this.projects,
    required this.store,
    required this.onShowDocument,
  });
  final bool projects;
  final AppStore store;
  final VoidCallback onShowDocument;

  @override
  State<WorkBoard> createState() => _BoardState();
}

class _BoardState extends State<WorkBoard> {
  String? projectId, taskId;
  String filter = '全部';
  bool saving = false;
  int section = 0;

  WorkHost get host => WorkScope.of(context);
  WorkNode get node => host.node;

  @override
  void didUpdateWidget(WorkBoard old) {
    super.didUpdateWidget(old);
    if (old.projects != widget.projects) {
      projectId = null;
      taskId = null;
      filter = '全部';
      section = 0;
    }
  }

  Future<void> act(String op, WorkData p,
      {WorkData? task, WorkData extra = const {}}) async {
    if (saving) return;
    setState(() => saving = true);
    try {
      await node.request(op, {
        'project': p['id'],
        if (task != null) ...{'id': task['id'], 'rev': task['rev']},
        ...extra
      });
      await node.refresh();
      host.bump();
    } catch (e) {
      if (mounted) {
        await showDialog<void>(
            context: context,
            builder: (c) => AlertDialog(
                    title: const Text('操作未完成'),
                    content: Text('$e'),
                    actions: [
                      TextButton(
                          onPressed: () => Navigator.pop(c),
                          child: const Text('关闭'))
                    ]));
      }
    } finally {
      if (mounted) setState(() => saving = false);
    }
  }

  Future<String?> ask(String title) async {
    String value = '';
    return showDialog<String>(
        context: context,
        builder: (c) => AlertDialog(
                title: Text(title),
                content: SizedBox(
                    width: 460,
                    child: TextField(
                        autofocus: true,
                        minLines: 3,
                        maxLines: 9,
                        onChanged: (v) => value = v.trim())),
                actions: [
                  TextButton(
                      onPressed: () => Navigator.pop(c),
                      child: const Text('取消')),
                  FilledButton(
                      onPressed: () {
                        if (value.isNotEmpty) Navigator.pop(c, value);
                      },
                      child: const Text('提交'))
                ]));
  }

  String person(String id) => id == node.me
      ? '我'
      : id == 'system'
          ? '系统'
          : (id.length <= 8 ? id : id.substring(0, 8));

  String role(String id) =>
      node.agents.where((a) => a['id'] == id).firstOrNull?['role'] ?? '未绑定';

  String due(WorkData t) =>
      DateTime.parse(t['due']).toLocal().toString().substring(0, 10);

  bool blocked(WorkData p, WorkData t) => (t['depends'] as List).any((id) =>
      (p['tasks'] as List).any((a) => a['id'] == id && a['status'] != 'done'));

  Future<void> _refresh() async {
    await host.node.tick();
    host.bump();
  }

  Widget _taskDetail(WorkData p, WorkData t) => _TaskDetail(
        project: p,
        task: t,
        person: person,
        role: role,
        due: due(t),
        blocked: blocked(p, t),
        saving: saving,
        onBack: () => setState(() => taskId = null),
        onAct: (op, {input = false}) async {
          final value = input
              ? await ask(op == 'return'
                  ? '退回并说明'
                  : op == 'message'
                      ? '补充要求'
                      : '提交成果')
              : null;
          if (!input || value != null) {
            await act(op, p, task: t, extra: {if (value != null) 'text': value});
          }
        },
      );

  Widget _projectDetail(WorkData p) => WorkProjectWorkspace(
        project: p,
        node: node,
        catalog: node.catalog,
        store: widget.store,
        person: person,
        role: role,
        due: due,
        blocked: blocked,
        saving: saving,
        onBack: () => setState(() {
          projectId = null;
          taskId = null;
          section = 0;
        }),
        onOpenTask: (id) => setState(() => taskId = id),
        onInvite: () async {
          final id = await ask('输入成员公开编号');
          if (id != null) await act('invite', p, extra: {'member': id});
        },
        onRefresh: () async {
          await node.refresh();
          host.bump();
        },
        onAsk: ask,
        onShowDocument: widget.onShowDocument,
      );

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: host,
      builder: (context, _) {
        final ps = node.projects;
        final p = ps.where((x) => x['id'] == projectId).firstOrNull;
        final t = (p?['tasks'] as List?)
            ?.cast<WorkData>()
            .where((x) => x['id'] == taskId)
            .firstOrNull;

        if (widget.projects) {
          if (p == null) {
            return WorkProjectsHome(
              node: node,
              onOpen: (id) => setState(() {
                projectId = id;
                taskId = null;
                section = 0;
              }),
              onCreated: (id) => setState(() {
                projectId = id;
                taskId = null;
                section = 0;
              }),
              onRefresh: _refresh,
              onArchive: (id) async {
                await node.archiveProject(id);
                host.bump();
                if (projectId == id) {
                  setState(() {
                    projectId = null;
                    taskId = null;
                  });
                }
              },
            );
          }
          if (t != null) return _taskDetail(p, t);
          return _projectDetail(p);
        }

        final filters = const ['全部', '待处理', '执行中', '待确认', '已完成'];
        final rows = <(WorkData, WorkData)>[
          for (final x in ps)
            for (final a in (x['tasks'] as List).cast<WorkData>())
              if (a['assignee'] == node.me ||
                  (x['owner'] == node.me && a['status'] == 'review'))
                (x, a)
        ];
        int priority(WorkData a) => [
              'review',
              'help',
              'failed',
              'pending',
              'paused',
              'running',
              'queued',
              'done'
            ].indexOf(a['status']);
        rows.sort((a, b) => priority(a.$2).compareTo(priority(b.$2)));
        final filteredTasks = [
          for (final r in rows)
            if (filter == '全部' ||
                filter == stages[r.$2['status']] ||
                (filter == '待处理' &&
                    ['help', 'failed', 'paused', 'queued']
                        .contains(r.$2['status'])))
              r
        ];

        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _BoardHeader(
            title: '我的任务',
            subtitle: node.error ??
                (node.me.isEmpty
                    ? '连接任务平台…'
                    : '节点在线 · 在项目中授权本机接单'),
            offline: node.error != null,
            me: node.me,
            onRefresh: _refresh,
          ),
          const Divider(height: 1, color: AppTheme.line),
          Expanded(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              SizedBox(
                width: 280,
                child: _SideList(
                  filters: filters,
                  filter: filter,
                  onFilter: (f) => setState(() => filter = f),
                  empty: ps.isEmpty
                      ? '复制成员编号，由云端项目负责人添加成员并派发任务。'
                      : null,
                  children: [
                    for (final r in filteredTasks)
                      _SideItem(
                        selected: taskId == r.$2['id'],
                        title: r.$2['title'] as String,
                        subtitle:
                            '${r.$1['title']} · ${blocked(r.$1, r.$2) ? '等待前置' : stages[r.$2['status']]} · ${due(r.$2)}',
                        trailing: _StatusPill(r.$2['status'] as String),
                        onTap: () => setState(() {
                          projectId = r.$1['id'];
                          taskId = r.$2['id'];
                        }),
                      ),
                  ],
                ),
              ),
              const VerticalDivider(width: 1, color: AppTheme.line),
              Expanded(
                child: t != null && p != null
                    ? _taskDetail(p, t)
                    : const Center(
                        child: Text('选择左侧任务处理', style: AppTheme.subhead),
                      ),
              ),
            ]),
          ),
        ]);
      },
    );
  }
}

class _BoardHeader extends StatelessWidget {
  const _BoardHeader({
    required this.title,
    required this.subtitle,
    required this.offline,
    required this.me,
    required this.onRefresh,
  });

  final String title;
  final String subtitle;
  final bool offline;
  final String me;
  final Future<void> Function() onRefresh;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 14, 12, 14),
      child: Row(children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: AppTheme.title3),
              const SizedBox(height: 4),
              Row(children: [
                Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: offline ? AppTheme.danger : AppTheme.ok,
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                    child: Text(subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTheme.footnote)),
              ]),
            ],
          ),
        ),
        if (me.isNotEmpty)
          TextButton(
            onPressed: () => Clipboard.setData(ClipboardData(text: me)),
            child: const Text('复制成员编号'),
          ),
        IconButton(
          tooltip: '刷新',
          onPressed: onRefresh,
          icon: const Icon(Icons.refresh, size: 20),
        ),
      ]),
    );
  }
}

class _SideList extends StatelessWidget {
  const _SideList({
    required this.filters,
    required this.filter,
    required this.onFilter,
    required this.children,
    this.empty,
  });

  final List<String> filters;
  final String filter;
  final ValueChanged<String> onFilter;
  final List<Widget> children;
  final String? empty;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: AppTheme.surfaceSubtle,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final f in filters)
                FilterChip(
                  label: Text(f, style: const TextStyle(fontSize: 12)),
                  selected: filter == f,
                  visualDensity: VisualDensity.compact,
                  materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  selectedColor: AppTheme.accentSoft,
                  checkmarkColor: AppTheme.accent,
                  side: BorderSide(
                      color: filter == f ? AppTheme.accentBorder : AppTheme.line),
                  onSelected: (_) => onFilter(f),
                ),
            ],
          ),
        ),
        Expanded(
          child: children.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(empty ?? '暂无内容', style: AppTheme.subhead),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
                  children: children,
                ),
        ),
      ]),
    );
  }
}

class _SideItem extends StatelessWidget {
  const _SideItem({
    required this.selected,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.trailing,
  });

  final bool selected;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Material(
        color: selected ? AppTheme.accentSoft : AppTheme.surface,
        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
        child: InkWell(
          borderRadius: BorderRadius.circular(AppTheme.radiusMd),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppTheme.radiusMd),
              border: Border.all(
                  color: selected ? AppTheme.accentBorder : AppTheme.line),
            ),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTheme.headline),
                    const SizedBox(height: 4),
                    Text(subtitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTheme.footnote),
                  ],
                ),
              ),
              if (trailing != null) ...[const SizedBox(width: 8), trailing!],
            ]),
          ),
        ),
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill(this.status);
  final String status;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = switch (status) {
      'done' => (AppTheme.okSoft, AppTheme.ok, AppTheme.okBorder),
      'review' => (AppTheme.warnSoft, AppTheme.warn, AppTheme.warnBorder),
      'help' || 'failed' =>
        (AppTheme.dangerSoft, AppTheme.danger, AppTheme.dangerBorder),
      'running' || 'queued' =>
        (AppTheme.accentSoft, AppTheme.accent, AppTheme.accentBorder),
      _ => (AppTheme.fill, AppTheme.inkMuted, AppTheme.line),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: border),
      ),
      child: Text(stages[status] ?? status,
          style: TextStyle(
              fontSize: 11, fontWeight: FontWeight.w600, color: fg)),
    );
  }
}

class _MetaChip extends StatelessWidget {
  const _MetaChip(this.label, this.bg, this.fg);
  final String label;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(label,
          style: TextStyle(
              fontSize: 12, fontWeight: FontWeight.w600, color: fg)),
    );
  }
}

class _TaskDetail extends StatelessWidget {
  const _TaskDetail({
    required this.project,
    required this.task,
    required this.person,
    required this.role,
    required this.due,
    required this.blocked,
    required this.saving,
    required this.onAct,
    this.onBack,
  });

  final WorkData project;
  final WorkData task;
  final String Function(String) person;
  final String Function(String) role;
  final String due;
  final bool blocked;
  final bool saving;
  final VoidCallback? onBack;
  final Future<void> Function(String op, {bool input}) onAct;

  @override
  Widget build(BuildContext context) {
    final s = task['status'] as String;
    final owner = project['owner'] == WorkScope.of(context).node.me;
    final worker = task['assignee'] == WorkScope.of(context).node.me;
    final versions = (task['versions'] as List).asMap().entries.toList().reversed;
    final events = (task['events'] as List).reversed;

    Widget action(String op, String name, {bool input = false, bool filled = false}) {
      final child = Text(name);
      return filled
          ? FilledButton(
              onPressed: saving ? null : () => onAct(op, input: input),
              child: child)
          : OutlinedButton(
              onPressed: saving ? null : () => onAct(op, input: input),
              child: child);
    }

    return ListView(
      key: ValueKey(task['id']),
      padding: const EdgeInsets.fromLTRB(28, 20, 28, 40),
      children: [
        if (onBack != null)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back, size: 16),
              label: Text(project['title'] as String),
            ),
          ),
        const SizedBox(height: 4),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
              child: Text(task['title'] as String, style: AppTheme.title2)),
          _StatusPill(s),
        ]),
        if (blocked) ...[
          const SizedBox(height: 8),
          Text('等待前置任务验收通过后可继续', style: AppTheme.footnote),
        ],
        const SizedBox(height: 14),
        Wrap(spacing: 8, runSpacing: 8, children: [
          _MetaChip(person(task['assignee'] as String), AppTheme.fill, AppTheme.inkMuted),
          _MetaChip(role(task['agent'] as String), AppTheme.fill, AppTheme.inkMuted),
          _MetaChip('截止 $due', AppTheme.fill, AppTheme.inkMuted),
          if (task['device'] != null)
            _MetaChip('节点 ${person(task['device'] as String)}', AppTheme.fill,
                AppTheme.inkMuted),
        ]),
        const SizedBox(height: 24),
        Text('验收标准', style: AppTheme.caption),
        const SizedBox(height: 8),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppTheme.surfaceSubtle,
            borderRadius: BorderRadius.circular(AppTheme.radiusMd),
            border: Border.all(color: AppTheme.line),
          ),
          child: SelectableText(task['criteria'] as String, style: AppTheme.body),
        ),
        const SizedBox(height: 20),
        Wrap(spacing: 8, runSpacing: 8, children: [
          action('message', '补充要求', input: true),
          if (owner && s == 'review') ...[
            action('accept', '验收通过', filled: true),
            action('return', '退回并说明', input: true),
          ],
          if (worker && s == 'pending' && task['mode'] == 'manual')
            action('submit', '提交成果', input: true, filled: true),
          if ((owner || worker) &&
              task['mode'] != 'manual' &&
              ['pending', 'help', 'paused', 'failed'].contains(s))
            action('start', '开始执行', filled: true),
          if ((owner || worker) && ['queued', 'running'].contains(s))
            action('pause', '暂停'),
        ]),
        if (versions.isNotEmpty) ...[
          const SizedBox(height: 28),
          Text('成果版本', style: AppTheme.caption),
          const SizedBox(height: 8),
          for (final v in versions)
            ExpansionTile(
              key: ValueKey(v.key),
              initiallyExpanded: v.key == (task['versions'] as List).length - 1,
              tilePadding: EdgeInsets.zero,
              title: Text('成果 v${v.key + 1}', style: AppTheme.headline),
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  margin: const EdgeInsets.only(bottom: 8),
                  decoration: BoxDecoration(
                    border: Border.all(color: AppTheme.line),
                    borderRadius: BorderRadius.circular(AppTheme.radiusMd),
                  ),
                  child: MarkdownBody(
                      data: v.value['text'] as String, selectable: true),
                ),
              ],
            ),
        ],
        const SizedBox(height: 28),
        Text('执行记录', style: AppTheme.caption),
        const SizedBox(height: 8),
        for (final e in events)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 6,
                height: 6,
                margin: const EdgeInsets.only(top: 6),
                decoration: const BoxDecoration(
                    color: AppTheme.inkSubtle, shape: BoxShape.circle),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      (e['text'] as String).isEmpty
                          ? e['action'] as String
                          : e['text'] as String,
                      style: AppTheme.callout,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${DateTime.fromMillisecondsSinceEpoch(e['at'] as int).toString().substring(0, 16)} · ${person(e['actor'] as String)}',
                      style: AppTheme.footnote,
                    ),
                  ],
                ),
              ),
            ]),
          ),
      ],
    );
  }
}
