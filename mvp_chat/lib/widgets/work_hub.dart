import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import '../services/work_node.dart';

class WorkHub extends StatefulWidget {
  const WorkHub({super.key, required this.base, required this.space});
  final String base;
  final int space;
  @override
  State<WorkHub> createState() => _WorkHubState();
}

class _WorkHubState extends State<WorkHub> {
  static const endpoint = String.fromEnvironment('WORK_URL');
  late final node =
      WorkNode(endpoint.isEmpty ? widget.base : endpoint, widget.space);
  Timer? timer;
  @override
  void initState() {
    super.initState();
    init();
  }

  Future<void> init() async {
    try {
      await node.open();
      if (!mounted) return;
      timer = Timer.periodic(const Duration(seconds: 15), (_) => sync());
      await sync();
    } catch (e) {
      if (mounted) setState(() => node.error = e.toString());
    }
  }

  Future<void> sync() async {
    await node.tick();
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    timer?.cancel();
    node.closed = true;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pending = node.projects
        .expand((p) => p['tasks'] as List)
        .where((t) => t['assignee'] == node.me && t['status'] != 'done')
        .length;
    return Column(children: [
      for (final projects in [true, false])
        ListTile(
            dense: true,
            minTileHeight: 36,
            leading: Icon(projects ? Icons.folder_outlined : Icons.task_alt,
                size: 18),
            title: Text(projects ? '我的项目' : '我的任务'),
            trailing: Text(node.error != null
                ? '离线'
                : (projects ? node.projects.length : pending).toString()),
            onTap: () => showDialog<void>(
                context: context,
                builder: (_) => Dialog(
                    insetPadding: const EdgeInsets.all(28),
                    child: SizedBox(
                        width: 1050,
                        height: 730,
                        child: WorkBoard(node: node, projects: projects)))))
    ]);
  }
}

class WorkBoard extends StatefulWidget {
  const WorkBoard({super.key, required this.node, required this.projects});
  final WorkNode node;
  final bool projects;
  @override
  State<WorkBoard> createState() => _BoardState();
}

class _BoardState extends State<WorkBoard> {
  WorkNode get node => widget.node;
  String? projectId, taskId;
  String filter = '全部';
  Timer? timer;
  bool saving = false;
  @override
  void initState() {
    super.initState();
    timer = Timer.periodic(const Duration(seconds: 2), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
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
          : id.substring(0, 8);
  String role(String id) =>
      node.agents.where((a) => a['id'] == id).firstOrNull?['role'] ?? '未绑定';
  Widget taskRow(WorkData p, WorkData t) {
    final blocked = (t['depends'] as List).any((id) => (p['tasks'] as List)
        .any((a) => a['id'] == id && a['status'] != 'done'));
    return ListTile(
        selected: taskId == t['id'],
        title: Text(t['title']),
        subtitle: Text(
            '${role(t['agent'])} · ${blocked ? '等待前置验收' : stages[t['status']]!} · ${DateTime.parse(t['due']).toLocal().toString().substring(0, 10)}'),
        onTap: () => setState(() {
              projectId = p['id'];
              taskId = t['id'];
            }));
  }

  Widget detail(WorkData p, WorkData t) {
    final s = t['status'],
        owner = p['owner'] == node.me,
        worker = t['assignee'] == node.me;
    Widget action(String op, String name, [bool input = false]) =>
        OutlinedButton(
            onPressed: saving
                ? null
                : () async {
                    final value = input ? await ask(name) : null;
                    if (!input || value != null) {
                      await act(op, p,
                          task: t, extra: {if (value != null) 'text': value});
                    }
                  },
            child: Text(name));
    return ListView(
        key: ValueKey(t['id']),
        padding: const EdgeInsets.all(24),
        children: [
          Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                  onPressed: () => setState(() => taskId = null),
                  icon: const Icon(Icons.arrow_back, size: 16),
                  label: Text(p['title']))),
          Text(t['title'], style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 12),
          Text([
            stages[s],
            person(t['assignee']),
            role(t['agent']),
            DateTime.parse(t['due']).toLocal().toString().substring(0, 16),
            if (t['device'] != null) '节点 ${person(t['device'])}'
          ].join('   ·   ')),
          const Divider(height: 32),
          SelectableText('验收标准\n' + t['criteria']),
          const SizedBox(height: 18),
          Wrap(spacing: 8, children: [
            action('message', '补充要求', true),
            if (owner && s == 'review') ...[
              action('accept', '验收通过'),
              action('return', '退回并说明', true)
            ],
            if (worker && s == 'pending' && t['mode'] == 'manual')
              action('submit', '提交成果', true),
            if ((owner || worker) &&
                t['mode'] != 'manual' &&
                ['pending', 'help', 'paused', 'failed'].contains(s))
              action('start', '开始执行'),
            if ((owner || worker) && ['queued', 'running'].contains(s))
              action('pause', '暂停')
          ]),
          for (final v
              in (t['versions'] as List).asMap().entries.toList().reversed)
            ExpansionTile(
                key: ValueKey(v.key),
                initiallyExpanded: v.key == t['versions'].length - 1,
                title: Text('成果 v${v.key + 1}'),
                children: [
                  MarkdownBody(data: v.value['text'], selectable: true)
                ]),
          const Divider(height: 32),
          const Text('任务会话与执行记录'),
          for (final e in (t['events'] as List).reversed)
            ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(e['text'] == '' ? e['action'] : e['text']),
                subtitle: Text(
                    '${DateTime.fromMillisecondsSinceEpoch(e['at']).toString().substring(0, 16)} · ${person(e['actor'])}')),
        ]);
  }

  Widget overview(WorkData p) {
    final tasks = (p['tasks'] as List).cast<WorkData>();
    final enabled = List<String>.from(node.grants[p['id']] ?? []);
    final done = tasks.where((t) => t['status'] == 'done').length;
    return DefaultTabController(
        key: ValueKey(p['id']),
        length: 6,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
              padding: const EdgeInsets.all(22),
              child: Text(p['title'],
                  style: Theme.of(context).textTheme.titleLarge)),
          const TabBar(isScrollable: true, tabs: [
            Tab(text: '概览'),
            Tab(text: '任务'),
            Tab(text: '成员'),
            Tab(text: 'Agent'),
            Tab(text: '知识'),
            Tab(text: '成果')
          ]),
          Expanded(
              child: TabBarView(children: [
            ListView(padding: const EdgeInsets.all(24), children: [
              Text(p['goal']),
              const SizedBox(height: 24),
              LinearProgressIndicator(
                  value: tasks.isEmpty ? 0 : done / tasks.length),
              Text('已验收 $done / ${tasks.length}'),
              const Divider(height: 32),
              for (final t in tasks) taskRow(p, t)
            ]),
            ListView(children: [for (final t in tasks) taskRow(p, t)]),
            ListView(children: [
              for (final m in p['members'])
                ListTile(
                    title: SelectableText(m),
                    subtitle: Text(m == p['owner'] ? '负责人' : '参与人')),
              if (p['owner'] == node.me)
                TextButton(
                    onPressed: () async {
                      final id = await ask('输入成员公开编号');
                      if (id != null) {
                        await act('invite', p, extra: {'member': id});
                      }
                    },
                    child: const Text('添加成员'))
            ]),
            ListView(children: [
              const ListTile(
                  title: Text('允许本机自动执行'),
                  subtitle: Text('仅执行已分配给我的资料摘编与政策核验任务')),
              for (final a in node.agents)
                SwitchListTile(
                    title: Text(a['role']),
                    value: enabled.contains(a['id']),
                    onChanged: (v) async {
                      if (v) {
                        enabled.add(a['id']);
                      } else {
                        enabled.remove(a['id']);
                      }
                      node.grants[p['id']] = enabled;
                      await node.save();
                      await node.tick();
                      if (mounted) setState(() {});
                    })
            ]),
            SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: SelectableText(
                    p['knowledge'] == '' ? '暂无项目资料' : p['knowledge'])),
            ListView(children: [
              for (final t in tasks)
                if (t['versions'].isNotEmpty) taskRow(p, t)
            ])
          ]))
        ]));
  }

  @override
  Widget build(BuildContext context) {
    final ps = node.projects;
    final p =
        ps.where((x) => x['id'] == projectId).firstOrNull ?? ps.firstOrNull;
    final t = (p?['tasks'] as List?)
        ?.cast<WorkData>()
        .where((x) => x['id'] == taskId)
        .firstOrNull;
    final filters = widget.projects
        ? ['全部', '我负责', '我参与']
        : ['全部', '待处理', '执行中', '待确认', '已完成'];
    final rows = [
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
    return Column(children: [
      ListTile(
          title: Text(widget.projects ? '我的项目' : '我的任务'),
          subtitle: Text(node.error ?? '节点在线 · 在项目 Agent 页授权本机接单', maxLines: 2),
          trailing: Wrap(children: [
            TextButton(
                onPressed: node.me.isEmpty
                    ? null
                    : () async {
                        await Clipboard.setData(ClipboardData(text: node.me));
                      },
                child: const Text('复制成员编号')),
            IconButton(onPressed: node.tick, icon: const Icon(Icons.refresh)),
            IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close))
          ])),
      const Divider(height: 1),
      Expanded(child: LayoutBuilder(builder: (context, box) {
        final narrow = box.maxWidth < 660;
        final list = ListView(children: [
          Padding(
              padding: const EdgeInsets.all(12),
              child: Wrap(spacing: 6, children: [
                for (final f in filters)
                  ChoiceChip(
                      label: Text(f),
                      selected: filter == f,
                      onSelected: (_) => setState(() => filter = f))
              ])),
          if (widget.projects)
            for (final x in ps) ...[
              if (filter == '全部' ||
                  (filter == '我负责') == (x['owner'] == node.me))
                ListTile(
                    selected: p == x,
                    title: Text(x['title']),
                    subtitle: Text('任务 ${x['tasks'].length}'),
                    onTap: () => setState(() {
                          projectId = x['id'];
                          taskId = null;
                        }))
            ],
          if (!widget.projects)
            for (final r in rows)
              if (filter == '全部' ||
                  filter == stages[r.$2['status']] ||
                  (filter == '待处理' &&
                      ['help', 'failed', 'paused', 'queued']
                          .contains(r.$2['status'])))
                taskRow(r.$1, r.$2),
          if (ps.isEmpty)
            const Padding(
                padding: EdgeInsets.all(16),
                child: Text('复制成员编号，由云端项目负责人添加成员并派发任务。'))
        ]);
        final body = t != null && p != null
            ? detail(p, t)
            : p != null
                ? overview(p)
                : const Center(child: Text('尚未加入项目'));
        if (narrow) {
          return projectId == null
              ? list
              : Column(children: [
                  TextButton(
                      onPressed: () => setState(() {
                            projectId = null;
                            taskId = null;
                          }),
                      child: const Text('返回列表')),
                  Expanded(child: body)
                ]);
        }
        return Row(children: [
          SizedBox(width: 278, child: list),
          const VerticalDivider(width: 1),
          Expanded(child: body)
        ]);
      }))
    ]);
  }
}
