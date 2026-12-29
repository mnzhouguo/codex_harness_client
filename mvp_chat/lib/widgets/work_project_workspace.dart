import 'package:flutter/material.dart';

import '../services/app_store.dart';
import '../services/work_node.dart';
import '../theme.dart';
import 'chat_composer.dart';

String _assetKindLabel(WorkData asset) {
  if (asset['kind'] == 'folder') return '文件夹';
  final mime = asset['mime'] as String?;
  if (mime != null && mime.isNotEmpty) return mime;
  return '文件';
}

/// 选中项目后的商业级工作台：动态 / 目标计划 / 任务 / 资产 + 右侧项目配置。
class WorkProjectWorkspace extends StatefulWidget {
  const WorkProjectWorkspace({
    super.key,
    required this.project,
    required this.node,
    required this.catalog,
    required this.store,
    required this.person,
    required this.role,
    required this.due,
    required this.blocked,
    required this.saving,
    required this.onBack,
    required this.onOpenTask,
    required this.onInvite,
    required this.onRefresh,
    required this.onAsk,
    required this.onShowDocument,
  });

  final WorkData project;
  final WorkNode node;
  final WorkData catalog;
  final AppStore store;
  final String Function(String) person;
  final String Function(String) role;
  final String Function(WorkData) due;
  final bool Function(WorkData, WorkData) blocked;
  final bool saving;
  final VoidCallback onBack;
  final ValueChanged<String> onOpenTask;
  final Future<void> Function() onInvite;
  final Future<void> Function() onRefresh;
  final Future<String?> Function(String title) onAsk;
  final VoidCallback onShowDocument;

  @override
  State<WorkProjectWorkspace> createState() => _WorkProjectWorkspaceState();
}

class _WorkProjectWorkspaceState extends State<WorkProjectWorkspace> {
  int _tab = 0;
  final _inputFocus = FocusNode();
  bool _busy = false;

  static const _tabs = [
    (Icons.forum_outlined, '动态'),
    (Icons.view_kanban_outlined, '目标计划'),
    (Icons.checklist_rtl_outlined, '任务'),
    (Icons.folder_open_outlined, '资产'),
  ];
  static const _planCols = [
    ('todo', '待开始', AppTheme.inkSubtle, AppTheme.surfaceSubtle),
    ('doing', '进行中', AppTheme.accent, AppTheme.accentSoft),
    ('paused', '已暂停', AppTheme.warn, AppTheme.warnSoft),
    ('done', '已完成', AppTheme.ok, AppTheme.okSoft),
  ];

  @override
  void dispose() {
    _inputFocus.dispose();
    super.dispose();
  }

  WorkData get p => widget.project;
  List<WorkData> get tasks => (p['tasks'] as List? ?? const []).cast<WorkData>();
  List<WorkData> get feed => (p['feed'] as List? ?? const []).cast<WorkData>();
  List<WorkData> get plans =>
      (p['planItems'] as List? ?? const []).cast<WorkData>();
  List<WorkData> get assets => (p['assets'] as List? ?? const []).cast<WorkData>();
  List<WorkData> get schedules =>
      (p['schedules'] as List? ?? const []).cast<WorkData>();
  List<WorkData> get experts =>
      (p['experts'] as List? ?? const []).cast<WorkData>();
  List<String> get skillIds =>
      (p['skills'] as List? ?? const []).map((e) => '$e').toList();
  List<String> get connectorIds =>
      (p['connectors'] as List? ?? const []).map((e) => '$e').toList();
  int get memberCount => (p['members'] as List? ?? const []).length;

  Map<String, dynamic> get _connectorsById => Map<String, dynamic>.from(
      (widget.catalog['connectors'] as Map?) ?? const {});
  Map<String, dynamic> get _skillsById => Map<String, dynamic>.from(
      (widget.catalog['skills'] as Map?) ?? const {});

  Future<void> _run(Future<void> Function() op) async {
    if (_busy || widget.saving) return;
    setState(() => _busy = true);
    try {
      await op();
      await widget.onRefresh();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('$e')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _postFeed(String text) async {
    final body = text.trim();
    if (body.isEmpty) return;
    await _run(() => widget.node.addFeed(p['id'] as String, body));
  }

  Future<void> _addPlan({String status = 'todo'}) async {
    final title = await widget.onAsk('请输入待办标题');
    if (title == null || title.trim().isEmpty) return;
    final desc = await widget.onAsk('添加描述（可选，可留空）') ?? '';
    await _run(() => widget.node.addPlan(
          p['id'] as String,
          title: title.trim(),
          description: desc.trim(),
          status: status,
        ));
  }

  Future<void> _movePlan(WorkData item, String status) async {
    await _run(() => widget.node.updatePlan(
          p['id'] as String,
          item['id'] as String,
          status: status,
        ));
  }

  Future<void> _addAsset({required bool folder}) async {
    final name = await widget.onAsk(folder ? '文件夹名称' : '文件名称');
    if (name == null || name.trim().isEmpty) return;
    await _run(() => widget.node.addAsset(
          p['id'] as String,
          name: name.trim(),
          kind: folder ? 'folder' : 'file',
          mime: folder ? '' : 'file',
        ));
  }

  Future<void> _editConfig() async {
    final connectors = await widget.node.listCollabConnectors();
    final skills = await widget.node.listCollabSkills();
    final expertsCatalog = await widget.node.listExperts();
    if (!mounted) return;
    final draft = await showDialog<_ConfigDraft>(
      context: context,
      builder: (c) => _ConfigDialog(
        goal: p['goal'] as String? ?? '',
        selectedConnectors: {...connectorIds},
        selectedSkills: {...skillIds},
        selectedExperts: {for (final e in experts) e['id'] as String},
        connectors: connectors,
        skills: skills,
        experts: expertsCatalog,
      ),
    );
    if (draft == null) return;
    await _run(() => widget.node.configureProject(
          p['id'] as String,
          goal: draft.goal,
          connectors: draft.connectors,
          skills: draft.skills,
          experts: draft.experts,
        ));
  }

  int _tabCount(int i) => switch (i) {
        0 => feed.length,
        1 => plans.length,
        2 => tasks.length,
        _ => assets.length,
      };

  /// 输入框顶部上下文：优先进行中目标计划，否则项目名。
  String get _composerContext {
    for (final item in plans) {
      if (item['status'] == 'doing') {
        final t = (item['title'] as String?)?.trim() ?? '';
        if (t.isNotEmpty) return t;
      }
    }
    return p['title'] as String? ?? '当前项目';
  }

  @override
  Widget build(BuildContext context) {
    final title = p['title'] as String? ?? '未命名项目';
    final owner = p['owner'] == widget.node.me;
    return ColoredBox(
      color: AppTheme.canvas,
      child: Column(
        children: [
          _HeaderBar(
            title: title,
            owner: owner,
            memberCount: memberCount,
            connectorCount: connectorIds.length,
            busy: _busy,
            onBack: widget.onBack,
            onInvite: widget.onInvite,
            onConfigure: _editConfig,
          ),
          _TabBar(
            tabs: _tabs,
            selected: _tab,
            countOf: _tabCount,
            onSelect: (i) => setState(() => _tab = i),
          ),
          Expanded(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: Column(
                    children: [
                      Expanded(child: _mainPane()),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                        child: ListenableBuilder(
                          listenable: widget.store,
                          builder: (_, __) => ChatComposer(
                            store: widget.store,
                            inputFocus: _inputFocus,
                            onShowDocument: widget.onShowDocument,
                            contextLabel: _composerContext,
                            hintText: '输入消息，或描述需要协同处理的事项…',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const VerticalDivider(width: 1, color: AppTheme.line),
                SizedBox(width: 336, child: _configPane()),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _mainPane() {
    return AnimatedSwitcher(
      duration: AppTheme.motion,
      switchInCurve: AppTheme.motionCurve,
      child: KeyedSubtree(
        key: ValueKey(_tab),
        child: switch (_tab) {
          0 => _feedPane(),
          1 => _planPane(),
          2 => _tasksPane(),
          _ => _assetsPane(),
        },
      ),
    );
  }

  Widget _feedPane() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Toolbar(
          leading: Text(
            feed.isEmpty ? '项目动态' : '${feed.length} 条动态',
            style: AppTheme.caption,
          ),
          actions: [
            _GhostButton(
              icon: Icons.edit_outlined,
              label: '发布留言',
              onPressed: _busy
                  ? null
                  : () async {
                      final text = await widget.onAsk('发布留言');
                      if (text != null) await _postFeed(text);
                    },
            ),
          ],
        ),
        Expanded(
          child: feed.isEmpty
              ? _EmptyState(
                  icon: Icons.forum_outlined,
                  title: '还没有项目动态',
                  body: '发布第一条留言，同步进展、风险与需要协同的事项。',
                  actionLabel: '发布留言',
                  onAction: _busy
                      ? null
                      : () async {
                          final text = await widget.onAsk('发布留言');
                          if (text != null) await _postFeed(text);
                        },
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(24, 4, 24, 20),
                  itemCount: feed.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                  itemBuilder: (_, i) {
                    final item = feed[i];
                    final name = item['name'] as String? ?? '成员';
                    return _SurfaceCard(
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _Avatar(label: name),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(name, style: AppTheme.headline),
                                    const SizedBox(width: 8),
                                    Text(
                                      WorkNode.relativeTime(
                                          item['at'] as int? ?? 0),
                                      style: AppTheme.footnote,
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Text(item['text'] as String? ?? '',
                                    style: AppTheme.body),
                              ],
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _planPane() {
    return Column(
      children: [
        _Toolbar(
          leading: Text(
            plans.isEmpty ? '目标计划看板' : '${plans.length} 项目标计划',
            style: AppTheme.caption,
          ),
          actions: [
            _GhostButton(
              icon: Icons.add,
              label: '新建待办',
              onPressed: _busy ? null : () => _addPlan(),
            ),
          ],
        ),
        Expanded(
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(20, 4, 20, 20),
            children: [
              for (final col in _planCols)
                _KanbanColumn(
                  title: col.$2,
                  accent: col.$3,
                  tint: col.$4,
                  count: plans.where((x) => x['status'] == col.$1).length,
                  onAdd: _busy ? null : () => _addPlan(status: col.$1),
                  child: Builder(builder: (_) {
                    final rows =
                        plans.where((x) => x['status'] == col.$1).toList();
                    if (rows.isEmpty) {
                      return Padding(
                        padding: const EdgeInsets.symmetric(vertical: 28),
                        child: Text(
                          '暂无事项',
                          textAlign: TextAlign.center,
                          style: AppTheme.footnote
                              .copyWith(color: AppTheme.inkSubtle),
                        ),
                      );
                    }
                    return Column(
                      children: [
                        for (final item in rows)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: _PlanCard(
                              title: item['title'] as String? ?? '',
                              description:
                                  item['description'] as String? ?? '',
                              menu: [
                                for (final c in _planCols)
                                  if (c.$1 != col.$1)
                                    PopupMenuItem(
                                      value: c.$1,
                                      child: Text('移到${c.$2}'),
                                    ),
                              ],
                              onMove: (v) => _movePlan(item, v),
                            ),
                          ),
                      ],
                    );
                  }),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _tasksPane() {
    return Column(
      children: [
        _Toolbar(
          leading: Text(
            tasks.isEmpty ? '执行任务' : '${tasks.length} 个任务',
            style: AppTheme.caption,
          ),
        ),
        Expanded(
          child: tasks.isEmpty
              ? const _EmptyState(
                  icon: Icons.checklist_rtl_outlined,
                  title: '还没有执行任务',
                  body: '在云端或客户端派发任务后，可在此跟踪领取、执行与验收。',
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(24, 4, 24, 20),
                  itemCount: tasks.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (_, i) {
                    final t = tasks[i];
                    final status = t['status'] as String? ?? '';
                    return _SurfaceCard(
                      onTap: () => widget.onOpenTask(t['id'] as String),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(t['title'] as String? ?? '',
                                    style: AppTheme.headline),
                                const SizedBox(height: 6),
                                Text(
                                  '${widget.person(t['assignee'] as String)} · ${widget.role(t['agent'] as String)} · ${widget.due(t)}',
                                  style: AppTheme.footnote,
                                ),
                              ],
                            ),
                          ),
                          _StatusChip(
                            widget.blocked(p, t)
                                ? '等待前置'
                                : (stages[status] ?? status),
                            status,
                          ),
                          const SizedBox(width: 4),
                          const Icon(Icons.chevron_right,
                              size: 18, color: AppTheme.inkSubtle),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _assetsPane() {
    return Column(
      children: [
        _Toolbar(
          leading: Text(
            assets.isEmpty ? '项目资产' : '${assets.length} 项资产',
            style: AppTheme.caption,
          ),
          actions: [
            _GhostButton(
              icon: Icons.create_new_folder_outlined,
              label: '新建文件夹',
              onPressed: _busy ? null : () => _addAsset(folder: true),
            ),
            const SizedBox(width: 8),
            _PrimaryButton(
              icon: Icons.upload_file_outlined,
              label: '登记文件',
              onPressed: _busy ? null : () => _addAsset(folder: false),
            ),
          ],
        ),
        Expanded(
          child: assets.isEmpty
              ? _EmptyState(
                  icon: Icons.folder_open_outlined,
                  title: '还没有项目资产',
                  body: '登记文件夹或文件元数据，团队资料统一沉淀在云端项目中。',
                  actionLabel: '登记文件',
                  onAction: _busy ? null : () => _addAsset(folder: false),
                )
              : ListView(
                  padding: const EdgeInsets.fromLTRB(24, 4, 24, 20),
                  children: [
                    _SurfaceCard(
                      padding: EdgeInsets.zero,
                      child: Column(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 14, vertical: 10),
                            decoration: const BoxDecoration(
                              color: AppTheme.surfaceSubtle,
                              border: Border(
                                bottom: BorderSide(color: AppTheme.line),
                              ),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                    child: Text('名称', style: AppTheme.caption)),
                                SizedBox(
                                    width: 88,
                                    child:
                                        Text('类型', style: AppTheme.caption)),
                                SizedBox(
                                    width: 120,
                                    child:
                                        Text('更新时间', style: AppTheme.caption)),
                              ],
                            ),
                          ),
                          for (var i = 0; i < assets.length; i++) ...[
                            if (i > 0)
                              const Divider(height: 1, color: AppTheme.line),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 14, vertical: 12),
                              child: Row(
                                children: [
                                  Icon(
                                    assets[i]['kind'] == 'folder'
                                        ? Icons.folder_outlined
                                        : Icons.insert_drive_file_outlined,
                                    size: 18,
                                    color: assets[i]['kind'] == 'folder'
                                        ? AppTheme.accent
                                        : AppTheme.inkMuted,
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                      assets[i]['name'] as String? ?? '',
                                      style: AppTheme.headline,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 88,
                                    child: Text(
                                      _assetKindLabel(assets[i]),
                                      style: AppTheme.footnote,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 120,
                                    child: Text(
                                      WorkNode.relativeTime(
                                          assets[i]['updatedAt'] as int? ?? 0),
                                      style: AppTheme.footnote,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }

  Widget _configPane() {
    return ColoredBox(
      color: AppTheme.surface,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
        children: [
          Row(
            children: [
              const Expanded(child: Text('项目配置', style: AppTheme.title3)),
              IconButton(
                tooltip: '编辑配置',
                onPressed: _busy ? null : _editConfig,
                icon: const Icon(Icons.tune, size: 18),
              ),
            ],
          ),
          Text('指令、连接器与能力在此统一维护，变更即时同步云端。',
              style: AppTheme.footnote),
          const SizedBox(height: 14),
          _ConfigSection(
            icon: Icons.article_outlined,
            title: '指令',
            onAdd: _busy ? null : _editConfig,
            child: Text(
              (p['goal'] as String?)?.trim().isNotEmpty == true
                  ? p['goal'] as String
                  : '尚未填写项目指令。点击编辑补充角色、目标与输出约束。',
              maxLines: 7,
              overflow: TextOverflow.ellipsis,
              style: AppTheme.callout.copyWith(
                color: (p['goal'] as String?)?.trim().isNotEmpty == true
                    ? AppTheme.ink
                    : AppTheme.inkFaint,
                height: 1.5,
              ),
            ),
          ),
          _ConfigSection(
            icon: Icons.hub_outlined,
            title: '连接器',
            count: connectorIds.length,
            onAdd: _busy ? null : _editConfig,
            child: connectorIds.isEmpty
                ? Text('未绑定连接器',
                    style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint))
                : Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final id in connectorIds)
                        _Pill(
                          (_connectorsById[id] as Map?)?['name'] as String? ??
                              id.substring(0, 6),
                          accent: true,
                        ),
                    ],
                  ),
          ),
          _ConfigSection(
            icon: Icons.psychology_outlined,
            title: '专家',
            count: experts.length,
            onAdd: _busy ? null : _editConfig,
            child: experts.isEmpty
                ? Text('未绑定专家',
                    style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint))
                : Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final e in experts.take(8))
                        _Avatar(
                          label: e['name'] as String? ?? '专',
                          size: 28,
                          filled: true,
                        ),
                      if (experts.length > 8)
                        _Pill('+${experts.length - 8}'),
                    ],
                  ),
          ),
          _ConfigSection(
            icon: Icons.extension_outlined,
            title: '技能',
            count: skillIds.length,
            onAdd: _busy ? null : _editConfig,
            child: skillIds.isEmpty
                ? Text('未绑定技能',
                    style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint))
                : Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final id in skillIds)
                        _Pill((_skillsById[id] as Map?)?['name'] as String? ??
                            id.substring(0, 6)),
                    ],
                  ),
          ),
          _ConfigSection(
            icon: Icons.schedule_outlined,
            title: '定时任务',
            count: schedules.length,
            child: schedules.isEmpty
                ? Text('让 AI 按计划自动执行重复工作',
                    style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint))
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final s in schedules)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            children: [
                              const Icon(Icons.alarm_outlined,
                                  size: 14, color: AppTheme.inkMuted),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  '${s['title']}${((s['cron'] as String?)?.isNotEmpty ?? false) ? ' · ${s['cron']}' : ''}',
                                  style: AppTheme.footnote
                                      .copyWith(color: AppTheme.inkMuted),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _HeaderBar extends StatelessWidget {
  const _HeaderBar({
    required this.title,
    required this.owner,
    required this.memberCount,
    required this.connectorCount,
    required this.busy,
    required this.onBack,
    required this.onInvite,
    required this.onConfigure,
  });

  final String title;
  final bool owner;
  final int memberCount;
  final int connectorCount;
  final bool busy;
  final VoidCallback onBack;
  final Future<void> Function() onInvite;
  final VoidCallback onConfigure;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppTheme.surface,
      padding: const EdgeInsets.fromLTRB(12, 10, 16, 10),
      child: Row(
        children: [
          IconButton(
            tooltip: '返回全部项目',
            onPressed: onBack,
            icon: const Icon(Icons.arrow_back, size: 18),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTheme.title2),
                    ),
                    const SizedBox(width: 8),
                    _Pill(owner ? '我负责' : '我参与', accent: owner),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  '$memberCount 位成员 · $connectorCount 个连接器',
                  style: AppTheme.footnote,
                ),
              ],
            ),
          ),
          _GhostButton(
            icon: Icons.tune,
            label: '配置',
            onPressed: busy ? null : onConfigure,
          ),
          const SizedBox(width: 8),
          _PrimaryButton(
            icon: Icons.person_add_alt_1_outlined,
            label: '邀请',
            onPressed: busy ? null : () => onInvite(),
          ),
        ],
      ),
    );
  }
}

class _TabBar extends StatelessWidget {
  const _TabBar({
    required this.tabs,
    required this.selected,
    required this.countOf,
    required this.onSelect,
  });

  final List<(IconData, String)> tabs;
  final int selected;
  final int Function(int) countOf;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 0),
      decoration: const BoxDecoration(
        color: AppTheme.surface,
        border: Border(bottom: BorderSide(color: AppTheme.line)),
      ),
      child: Row(
        children: [
          for (var i = 0; i < tabs.length; i++)
            Padding(
              padding: const EdgeInsets.only(right: 4),
              child: InkWell(
                borderRadius: BorderRadius.circular(8),
                onTap: () => onSelect(i),
                child: AnimatedContainer(
                  duration: AppTheme.motionFast,
                  padding: const EdgeInsets.fromLTRB(10, 12, 10, 12),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(
                        color:
                            selected == i ? AppTheme.accent : Colors.transparent,
                        width: 2,
                      ),
                    ),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        tabs[i].$1,
                        size: 15,
                        color: selected == i
                            ? AppTheme.accent
                            : AppTheme.inkSubtle,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        tabs[i].$2,
                        style: AppTheme.headline.copyWith(
                          color:
                              selected == i ? AppTheme.ink : AppTheme.inkMuted,
                          fontWeight:
                              selected == i ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                      if (countOf(i) > 0) ...[
                        const SizedBox(width: 6),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 6, vertical: 1),
                          decoration: BoxDecoration(
                            color: selected == i
                                ? AppTheme.accentSoft
                                : AppTheme.fill,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            '${countOf(i)}',
                            style: AppTheme.caption.copyWith(
                              color: selected == i
                                  ? AppTheme.accent
                                  : AppTheme.inkFaint,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Toolbar extends StatelessWidget {
  const _Toolbar({required this.leading, this.actions = const []});
  final Widget leading;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 14, 24, 10),
      child: Row(
        children: [
          Expanded(child: leading),
          ...actions,
        ],
      ),
    );
  }
}

class _KanbanColumn extends StatelessWidget {
  const _KanbanColumn({
    required this.title,
    required this.accent,
    required this.tint,
    required this.count,
    required this.child,
    this.onAdd,
  });

  final String title;
  final Color accent;
  final Color tint;
  final int count;
  final Widget child;
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 260,
      margin: const EdgeInsets.only(right: 12),
      decoration: BoxDecoration(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppTheme.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 6, 10),
            decoration: BoxDecoration(
              color: tint,
              borderRadius:
                  const BorderRadius.vertical(top: Radius.circular(11)),
            ),
            child: Row(
              children: [
                Container(
                  width: 8,
                  height: 8,
                  decoration:
                      BoxDecoration(color: accent, shape: BoxShape.circle),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('$title  $count', style: AppTheme.headline),
                ),
                IconButton(
                  tooltip: '添加',
                  visualDensity: VisualDensity.compact,
                  onPressed: onAdd,
                  icon: const Icon(Icons.add, size: 18),
                ),
              ],
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
              child: child,
            ),
          ),
        ],
      ),
    );
  }
}

class _PlanCard extends StatelessWidget {
  const _PlanCard({
    required this.title,
    required this.description,
    required this.menu,
    required this.onMove,
  });

  final String title;
  final String description;
  final List<PopupMenuEntry<String>> menu;
  final ValueChanged<String> onMove;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppTheme.surface,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: () {},
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: AppTheme.line),
            boxShadow: AppTheme.softShadow,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: AppTheme.headline),
                    if (description.trim().isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        description,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTheme.footnote,
                      ),
                    ],
                  ],
                ),
              ),
              PopupMenuButton<String>(
                tooltip: '移动',
                onSelected: onMove,
                itemBuilder: (_) => menu,
                icon: const Icon(Icons.more_horiz, size: 18),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ConfigSection extends StatelessWidget {
  const _ConfigSection({
    required this.icon,
    required this.title,
    required this.child,
    this.count,
    this.onAdd,
  });

  final IconData icon;
  final String title;
  final Widget child;
  final int? count;
  final VoidCallback? onAdd;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
      decoration: BoxDecoration(
        color: AppTheme.surfaceSubtle,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppTheme.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 15, color: AppTheme.inkMuted),
              const SizedBox(width: 6),
              Text(title, style: AppTheme.headline),
              if (count != null) ...[
                const SizedBox(width: 6),
                Text('$count',
                    style:
                        AppTheme.footnote.copyWith(color: AppTheme.inkSubtle)),
              ],
              const Spacer(),
              if (onAdd != null)
                IconButton(
                  tooltip: '编辑',
                  visualDensity: VisualDensity.compact,
                  onPressed: onAdd,
                  icon: const Icon(Icons.add, size: 16),
                ),
            ],
          ),
          const SizedBox(height: 8),
          child,
        ],
      ),
    );
  }
}

class _SurfaceCard extends StatelessWidget {
  const _SurfaceCard({
    required this.child,
    this.onTap,
    this.padding = const EdgeInsets.all(14),
  });

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppTheme.surface,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFEEEEEE)),
            boxShadow: AppTheme.softShadow,
          ),
          child: child,
        ),
      ),
    );
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({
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
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 360),
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: AppTheme.accentSoft,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Icon(icon, color: AppTheme.accent),
              ),
              const SizedBox(height: 16),
              Text(title, style: AppTheme.title3, textAlign: TextAlign.center),
              const SizedBox(height: 8),
              Text(body,
                  style: AppTheme.subhead, textAlign: TextAlign.center),
              if (actionLabel != null && onAction != null) ...[
                const SizedBox(height: 18),
                _PrimaryButton(
                  icon: Icons.add,
                  label: actionLabel!,
                  onPressed: onAction,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.label, this.size = 32, this.filled = false});
  final String label;
  final double size;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final ch = label.characters.isEmpty ? '·' : label.characters.first;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: filled ? AppTheme.accentSoft : AppTheme.surfaceSubtle,
        shape: BoxShape.circle,
        border: Border.all(color: filled ? AppTheme.accentBorder : AppTheme.line),
      ),
      child: Text(
        ch,
        style: AppTheme.footnote.copyWith(
          color: filled ? AppTheme.accent : AppTheme.inkMuted,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill(this.label, {this.accent = false});
  final String label;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: accent ? AppTheme.accentSoft : AppTheme.fill,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
            color: accent ? AppTheme.accentBorder : AppTheme.line),
      ),
      child: Text(
        label,
        style: AppTheme.caption.copyWith(
          color: accent ? AppTheme.accent : AppTheme.inkMuted,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip(this.label, this.status);
  final String label;
  final String status;

  @override
  Widget build(BuildContext context) {
    final Color bg;
    final Color fg;
    switch (status) {
      case 'done':
        bg = AppTheme.okSoft;
        fg = AppTheme.ok;
      case 'review':
        bg = AppTheme.accentSoft;
        fg = AppTheme.accent;
      case 'running':
      case 'queued':
        bg = AppTheme.accentSoft;
        fg = AppTheme.accent;
      case 'failed':
      case 'help':
        bg = AppTheme.dangerSoft;
        fg = AppTheme.danger;
      case 'paused':
        bg = AppTheme.warnSoft;
        fg = AppTheme.warn;
      default:
        bg = AppTheme.fill;
        fg = AppTheme.inkMuted;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(label,
          style: TextStyle(
              fontSize: 11, fontWeight: FontWeight.w600, color: fg)),
    );
  }
}

class _GhostButton extends StatelessWidget {
  const _GhostButton({
    required this.icon,
    required this.label,
    this.onPressed,
  });
  final IconData icon;
  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: onPressed,
      icon: Icon(icon, size: 16),
      label: Text(label),
      style: OutlinedButton.styleFrom(
        foregroundColor: AppTheme.ink,
        side: const BorderSide(color: AppTheme.lineStrong),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }
}

class _PrimaryButton extends StatelessWidget {
  const _PrimaryButton({
    required this.icon,
    required this.label,
    this.onPressed,
  });
  final IconData icon;
  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return FilledButton.icon(
      onPressed: onPressed,
      icon: Icon(icon, size: 16),
      label: Text(label),
      style: FilledButton.styleFrom(
        backgroundColor: AppTheme.ink,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }
}

class _ConfigDraft {
  const _ConfigDraft({
    required this.goal,
    required this.connectors,
    required this.skills,
    required this.experts,
  });
  final String goal;
  final List<String> connectors;
  final List<String> skills;
  final List<WorkData> experts;
}

class _ConfigDialog extends StatefulWidget {
  const _ConfigDialog({
    required this.goal,
    required this.selectedConnectors,
    required this.selectedSkills,
    required this.selectedExperts,
    required this.connectors,
    required this.skills,
    required this.experts,
  });

  final String goal;
  final Set<String> selectedConnectors;
  final Set<String> selectedSkills;
  final Set<String> selectedExperts;
  final List<WorkData> connectors;
  final List<WorkData> skills;
  final List<WorkData> experts;

  @override
  State<_ConfigDialog> createState() => _ConfigDialogState();
}

class _ConfigDialogState extends State<_ConfigDialog> {
  late final TextEditingController _goal;
  late final Set<String> _connectors = {...widget.selectedConnectors};
  late final Set<String> _skills = {...widget.selectedSkills};
  late final Set<String> _experts = {...widget.selectedExperts};

  @override
  void initState() {
    super.initState();
    _goal = TextEditingController(text: widget.goal);
  }

  @override
  void dispose() {
    _goal.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('编辑项目配置'),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      content: SizedBox(
        width: 540,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _goal,
                minLines: 3,
                maxLines: 6,
                decoration: const InputDecoration(
                  labelText: '指令',
                  alignLabelWithHint: true,
                ),
              ),
              const SizedBox(height: 16),
              Text('连接器', style: AppTheme.headline),
              const SizedBox(height: 4),
              for (final c in widget.connectors)
                CheckboxListTile(
                  dense: true,
                  value: _connectors.contains(c['id']),
                  title: Text(c['name'] as String? ?? ''),
                  subtitle: Text(c['description'] as String? ?? '',
                      maxLines: 1, overflow: TextOverflow.ellipsis),
                  onChanged: (v) => setState(() {
                    if (v == true) {
                      _connectors.add(c['id'] as String);
                    } else {
                      _connectors.remove(c['id']);
                    }
                  }),
                ),
              const SizedBox(height: 8),
              Text('专家', style: AppTheme.headline),
              for (final e in widget.experts)
                CheckboxListTile(
                  dense: true,
                  value: _experts.contains(e['id']),
                  title: Text(e['name'] as String? ?? ''),
                  subtitle: Text('${e['agentRole'] ?? ''}'),
                  onChanged: (v) => setState(() {
                    if (v == true) {
                      _experts.add(e['id'] as String);
                    } else {
                      _experts.remove(e['id']);
                    }
                  }),
                ),
              const SizedBox(height: 8),
              Text('技能', style: AppTheme.headline),
              for (final s in widget.skills)
                CheckboxListTile(
                  dense: true,
                  value: _skills.contains(s['id']),
                  title: Text(s['name'] as String? ?? ''),
                  subtitle: Text(s['description'] as String? ?? '',
                      maxLines: 1, overflow: TextOverflow.ellipsis),
                  onChanged: (v) => setState(() {
                    if (v == true) {
                      _skills.add(s['id'] as String);
                    } else {
                      _skills.remove(s['id']);
                    }
                  }),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context), child: const Text('取消')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: AppTheme.ink),
          onPressed: () {
            final goal = _goal.text.trim();
            if (goal.isEmpty) return;
            Navigator.pop(
              context,
              _ConfigDraft(
                goal: goal,
                connectors: _connectors.toList(),
                skills: _skills.toList(),
                experts: [
                  for (final e in widget.experts)
                    if (_experts.contains(e['id']))
                      {
                        'id': e['id'],
                        'agentId': e['agentId'],
                        'action': e['action'] ?? '',
                        'name': e['name'] ?? '',
                      }
                ],
              ),
            );
          },
          child: const Text('保存'),
        ),
      ],
    );
  }
}
