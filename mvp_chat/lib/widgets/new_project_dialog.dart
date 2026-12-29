import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/work_node.dart';
import '../theme.dart';

class NewProjectDraft {
  const NewProjectDraft({
    required this.title,
    required this.goal,
    this.template = '',
    this.experts = const [],
    this.skills = const [],
    this.connectors = const [],
  });

  final String title;
  final String goal;
  final String template;
  final List<WorkData> experts;
  final List<String> skills;
  final List<String> connectors;
}

Future<NewProjectDraft?> showNewProjectDialog(
  BuildContext context, {
  required WorkNode node,
  String name = '',
  String goal = '',
  String template = '',
}) {
  return showDialog<NewProjectDraft>(
    context: context,
    barrierDismissible: false,
    builder: (_) => _NewProjectDialog(
      node: node,
      initialName: name,
      initialGoal: goal,
      initialTemplate: template,
    ),
  );
}

class _NewProjectDialog extends StatefulWidget {
  const _NewProjectDialog({
    required this.node,
    required this.initialName,
    required this.initialGoal,
    required this.initialTemplate,
  });

  final WorkNode node;
  final String initialName;
  final String initialGoal;
  final String initialTemplate;

  @override
  State<_NewProjectDialog> createState() => _NewProjectDialogState();
}

class _NewProjectDialogState extends State<_NewProjectDialog> {
  static const maxName = 15;

  late final TextEditingController _title;
  late final TextEditingController _goal;
  late String _template;
  final _experts = <WorkData>[];
  final _skills = <WorkData>[];
  final _connectors = <WorkData>[];
  var _loadingCatalog = true;
  String? _catalogError;
  List<WorkData> _expertCatalog = const [];
  List<WorkData> _skillCatalog = const [];
  List<WorkData> _connectorCatalog = const [];

  @override
  void initState() {
    super.initState();
    _title = TextEditingController(text: widget.initialName);
    _goal = TextEditingController(text: widget.initialGoal);
    _template = widget.initialTemplate;
    _title.addListener(() => setState(() {}));
    _goal.addListener(() => setState(() {}));
    _loadCatalog();
  }

  @override
  void dispose() {
    _title.dispose();
    _goal.dispose();
    super.dispose();
  }

  Future<void> _loadCatalog() async {
    setState(() {
      _loadingCatalog = true;
      _catalogError = null;
    });
    try {
      final data = await Future.wait([
        widget.node.listExperts(),
        widget.node.listCollabSkills(),
        widget.node.listCollabConnectors(),
      ]);
      if (!mounted) return;
      setState(() {
        _expertCatalog = data[0];
        _skillCatalog = data[1];
        _connectorCatalog = data[2];
        _loadingCatalog = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _catalogError = '$e';
        _loadingCatalog = false;
      });
    }
  }

  bool get _canSubmit {
    final name = _title.text.trim();
    return name.isNotEmpty && name.length <= maxName;
  }

  Future<void> _pickExperts() async {
    final picked = await _showCardPicker(
      title: '选择专家',
      searchHint: '搜索专家',
      items: _expertCatalog,
      selectedIds: {for (final e in _experts) e['id'] as String},
      titleOf: (e) => e['name'] as String? ?? '',
      subtitleOf: (e) =>
          '${e['agentNickname'] ?? ''}${((e['agentNickname'] as String?)?.isNotEmpty ?? false) ? ' · ' : ''}${e['agentRole'] ?? ''}',
      descriptionOf: (e) => e['description'] as String? ?? '',
      tagsOf: (e) =>
          ((e['tags'] as List?) ?? const []).cast<String>(),
    );
    if (picked == null) return;
    setState(() {
      _experts
        ..clear()
        ..addAll(picked);
    });
  }

  Future<void> _pickSkills() async {
    final picked = await _showCardPicker(
      title: '选择技能',
      searchHint: '搜索技能',
      items: _skillCatalog,
      selectedIds: {for (final s in _skills) s['id'] as String},
      titleOf: (e) => e['name'] as String? ?? '',
      subtitleOf: (e) => e['category'] as String? ?? '',
      descriptionOf: (e) => e['description'] as String? ?? '',
      tagsOf: (_) => const [],
    );
    if (picked == null) return;
    setState(() {
      _skills
        ..clear()
        ..addAll(picked);
    });
  }

  Future<void> _pickConnectors() async {
    final picked = await showDialog<List<WorkData>>(
      context: context,
      builder: (c) => _ConnectorPickerDialog(
        items: _connectorCatalog,
        selectedIds: {for (final x in _connectors) x['id'] as String},
      ),
    );
    if (picked == null) return;
    setState(() {
      _connectors
        ..clear()
        ..addAll(picked);
    });
  }

  Future<List<WorkData>?> _showCardPicker({
    required String title,
    required String searchHint,
    required List<WorkData> items,
    required Set<String> selectedIds,
    required String Function(WorkData) titleOf,
    required String Function(WorkData) subtitleOf,
    required String Function(WorkData) descriptionOf,
    required List<String> Function(WorkData) tagsOf,
  }) {
    return showDialog<List<WorkData>>(
      context: context,
      builder: (c) => _CardPickerDialog(
        title: title,
        searchHint: searchHint,
        items: items,
        selectedIds: selectedIds,
        titleOf: titleOf,
        subtitleOf: subtitleOf,
        descriptionOf: descriptionOf,
        tagsOf: tagsOf,
      ),
    );
  }

  void _submit() {
    if (!_canSubmit) return;
    Navigator.pop(
      context,
      NewProjectDraft(
        title: _title.text.trim(),
        goal: _goal.text.trim().isEmpty
            ? '围绕项目指令持续推进并交付可验收成果。'
            : _goal.text.trim(),
        template: _template,
        experts: [
          for (final e in _experts)
            {
              'id': e['id'],
              'agentId': e['agentId'],
              'action': e['action'] ?? '',
              'name': e['name'] ?? '',
            }
        ],
        skills: [for (final s in _skills) s['id'] as String],
        connectors: [for (final c in _connectors) c['id'] as String],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final nameLen = _title.text.characters.length;
    return Dialog(
      backgroundColor: AppTheme.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 640, maxHeight: 720),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 8, 0),
              child: Row(
                children: [
                  const Expanded(
                    child: Text('新建项目', style: AppTheme.title3),
                  ),
                  IconButton(
                    tooltip: '关闭',
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('项目名称', style: AppTheme.headline),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _title,
                      autofocus: true,
                      maxLength: maxName,
                      inputFormatters: [
                        LengthLimitingTextInputFormatter(maxName),
                      ],
                      decoration: InputDecoration(
                        hintText: '请输入项目名称',
                        counterText: '$nameLen/$maxName',
                        filled: true,
                        fillColor: AppTheme.surfaceSubtle,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppTheme.line),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppTheme.line),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        const Expanded(
                          child: Text('指令', style: AppTheme.headline),
                        ),
                        TextButton(
                          onPressed: () async {
                            final next = await showModalBottomSheet<String>(
                              context: context,
                              builder: (c) => SafeArea(
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    for (final t
                                        in WorkProjectsTemplates.templates)
                                      ListTile(
                                        title: Text(t.title),
                                        subtitle: Text(t.blurb),
                                        onTap: () => Navigator.pop(c, t.id),
                                      ),
                                  ],
                                ),
                              ),
                            );
                            if (next == null) return;
                            final preset = WorkProjectsTemplates.templates
                                .where((t) => t.id == next)
                                .firstOrNull;
                            if (preset == null) return;
                            setState(() {
                              _template = preset.id;
                              if (_title.text.trim().isEmpty) {
                                _title.text = preset.title.characters
                                    .take(maxName)
                                    .toString();
                              }
                              _goal.text = preset.goal;
                            });
                          },
                          child: const Text('选择模板 ▾'),
                        ),
                      ],
                    ),
                    TextField(
                      controller: _goal,
                      minLines: 4,
                      maxLines: 8,
                      decoration: InputDecoration(
                        hintText:
                            '提供当前项目的背景信息与规范，让回复更准确、更贴合要求。例如：项目目标、团队习惯、风格偏好、输出约束等。',
                        filled: true,
                        fillColor: AppTheme.surfaceSubtle,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppTheme.line),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(10),
                          borderSide: const BorderSide(color: AppTheme.line),
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    if (_loadingCatalog)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Center(
                            child: SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(strokeWidth: 2))),
                      )
                    else if (_catalogError != null)
                      Text('目录加载失败：$_catalogError',
                          style: AppTheme.footnote
                              .copyWith(color: AppTheme.danger))
                    else ...[
                      _OptionalRow(
                        label: '连接器',
                        count: _connectors.length,
                        names: [
                          for (final c in _connectors) c['name'] as String? ?? ''
                        ],
                        onAdd: _pickConnectors,
                      ),
                      const SizedBox(height: 8),
                      _OptionalRow(
                        label: '专家',
                        count: _experts.length,
                        names: [
                          for (final e in _experts) e['name'] as String? ?? ''
                        ],
                        onAdd: _pickExperts,
                      ),
                      const SizedBox(height: 8),
                      _OptionalRow(
                        label: '技能',
                        count: _skills.length,
                        names: [
                          for (final s in _skills) s['name'] as String? ?? ''
                        ],
                        onAdd: _pickSkills,
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '切换模板会覆盖当前编辑内容',
                      style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint),
                    ),
                  ),
                  TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('取消'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: _canSubmit ? _submit : null,
                    style: FilledButton.styleFrom(
                      backgroundColor: AppTheme.ink,
                      disabledBackgroundColor: const Color(0xFFD1D5DB),
                      foregroundColor: Colors.white,
                    ),
                    child: const Text('确定'),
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

/// 供模板列表复用，避免循环依赖整页状态。
class WorkProjectsTemplates {
  static const templates =
      <({String id, String title, String goal, String blurb})>[
    (
      id: 'product-req',
      title: '产品需求全流程',
      goal: '从需求规划、PRD 到研发测试验收，形成可追溯交付与验收结论。',
      blurb: '从需求规划、PRD 到研发测试验收',
    ),
    (
      id: 'market-research',
      title: '市场调研与竞品分析',
      goal: '完成深度调研、竞品拆解与报告评审，输出可执行的市场判断。',
      blurb: '深度调研、竞品拆解、报告评审',
    ),
    (
      id: 'team-kb',
      title: '团队知识库',
      goal: '持续沉淀 SOP、经验与 FAQ，形成可检索的团队知识资产。',
      blurb: '持续沉淀 SOP、经验和 FAQ',
    ),
    (
      id: 'delivery',
      title: '项目交付',
      goal: '管理客户需求、目标计划、风险和周报，按节点验收交付成果。',
      blurb: '管理客户需求、目标计划、风险和周报',
    ),
    (
      id: 'bug-qa',
      title: 'Bug 跟踪 / 测试验收',
      goal: '持续跟踪缺陷，统一测试用例与验收结论，闭环质量问题。',
      blurb: '持续跟踪 Bug，统一测试用例和验收结论',
    ),
    (
      id: 'harmony-policy',
      title: '鸿蒙政策与商机研判',
      goal: '核对政策来源与业务适用边界，形成可签收的商机与经营建议。',
      blurb: '政策核验、商机研判与经营建议',
    ),
  ];
}

class _OptionalRow extends StatelessWidget {
  const _OptionalRow({
    required this.label,
    required this.count,
    required this.names,
    required this.onAdd,
  });

  final String label;
  final int count;
  final List<String> names;
  final VoidCallback onAdd;

  @override
  Widget build(BuildContext context) {
    final summary = names.where((n) => n.isNotEmpty).take(3).join('、');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppTheme.line),
      ),
      child: Row(
        children: [
          Text(label, style: AppTheme.headline),
          const SizedBox(width: 6),
          Text('(可选)',
              style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint)),
          if (summary.isNotEmpty) ...[
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                count > 3 ? '$summary 等$count项' : summary,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTheme.footnote,
              ),
            ),
          ] else
            const Spacer(),
          TextButton(onPressed: onAdd, child: const Text('+ 添加')),
        ],
      ),
    );
  }
}

class _CardPickerDialog extends StatefulWidget {
  const _CardPickerDialog({
    required this.title,
    required this.searchHint,
    required this.items,
    required this.selectedIds,
    required this.titleOf,
    required this.subtitleOf,
    required this.descriptionOf,
    required this.tagsOf,
  });

  final String title;
  final String searchHint;
  final List<WorkData> items;
  final Set<String> selectedIds;
  final String Function(WorkData) titleOf;
  final String Function(WorkData) subtitleOf;
  final String Function(WorkData) descriptionOf;
  final List<String> Function(WorkData) tagsOf;

  @override
  State<_CardPickerDialog> createState() => _CardPickerDialogState();
}

class _CardPickerDialogState extends State<_CardPickerDialog> {
  final _search = TextEditingController();
  late final Set<String> _selected = {...widget.selectedIds};

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.trim().toLowerCase();
    final visible = [
      for (final item in widget.items)
        if (q.isEmpty ||
            '${widget.titleOf(item)}${widget.descriptionOf(item)}${widget.subtitleOf(item)}'
                .toLowerCase()
                .contains(q))
          item
    ];
    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
      child: SizedBox(
        width: 860,
        height: 620,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 8, 8),
              child: Row(
                children: [
                  Expanded(child: Text(widget.title, style: AppTheme.title3)),
                  SizedBox(
                    width: 220,
                    height: 36,
                    child: TextField(
                      controller: _search,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        hintText: widget.searchHint,
                        prefixIcon: const Icon(Icons.search, size: 18),
                        isDense: true,
                        filled: true,
                        fillColor: AppTheme.surfaceSubtle,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(20),
                          borderSide: const BorderSide(color: AppTheme.line),
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
            ),
            Expanded(
              child: visible.isEmpty
                  ? Center(
                      child: Text('暂无数据', style: AppTheme.subhead),
                    )
                  : GridView.builder(
                      padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 3,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        childAspectRatio: 1.35,
                      ),
                      itemCount: visible.length,
                      itemBuilder: (context, i) {
                        final item = visible[i];
                        final id = item['id'] as String;
                        final on = _selected.contains(id);
                        final tags = widget.tagsOf(item);
                        return Material(
                          color: AppTheme.surface,
                          borderRadius: BorderRadius.circular(12),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () => setState(() {
                              if (on) {
                                _selected.remove(id);
                              } else {
                                _selected.add(id);
                              }
                            }),
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: on
                                      ? AppTheme.accent
                                      : const Color(0xFFEEEEEE),
                                  width: on ? 1.5 : 1,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        width: 32,
                                        height: 32,
                                        decoration: BoxDecoration(
                                          color: AppTheme.surfaceSubtle,
                                          borderRadius:
                                              BorderRadius.circular(8),
                                        ),
                                        child: const Icon(Icons.person_outline,
                                            size: 18),
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(widget.titleOf(item),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: AppTheme.headline),
                                            Text(widget.subtitleOf(item),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: AppTheme.footnote),
                                          ],
                                        ),
                                      ),
                                      Icon(
                                        on
                                            ? Icons.check_circle
                                            : Icons.circle_outlined,
                                        size: 18,
                                        color: on
                                            ? AppTheme.accent
                                            : AppTheme.inkSubtle,
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 8),
                                  Expanded(
                                    child: Text(
                                      widget.descriptionOf(item),
                                      maxLines: 3,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTheme.footnote,
                                    ),
                                  ),
                                  if (tags.isNotEmpty)
                                    Wrap(
                                      spacing: 4,
                                      runSpacing: 4,
                                      children: [
                                        for (final t in tags.take(3))
                                          Container(
                                            padding: const EdgeInsets.symmetric(
                                                horizontal: 8, vertical: 2),
                                            decoration: BoxDecoration(
                                              color: AppTheme.surfaceSubtle,
                                              borderRadius:
                                                  BorderRadius.circular(20),
                                              border: Border.all(
                                                  color: AppTheme.line),
                                            ),
                                            child: Text(t,
                                                style: AppTheme.footnote),
                                          ),
                                      ],
                                    ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              child: Row(
                children: [
                  Text('已选 ${_selected.length} 项', style: AppTheme.footnote),
                  const Spacer(),
                  TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('取消'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: () {
                      Navigator.pop(context, [
                        for (final item in widget.items)
                          if (_selected.contains(item['id'])) item
                      ]);
                    },
                    style: FilledButton.styleFrom(
                      backgroundColor: AppTheme.ink,
                      foregroundColor: Colors.white,
                    ),
                    child: const Text('确认'),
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

class _ConnectorPickerDialog extends StatefulWidget {
  const _ConnectorPickerDialog({
    required this.items,
    required this.selectedIds,
  });

  final List<WorkData> items;
  final Set<String> selectedIds;

  @override
  State<_ConnectorPickerDialog> createState() => _ConnectorPickerDialogState();
}

class _ConnectorPickerDialogState extends State<_ConnectorPickerDialog> {
  late final Set<String> _selected = {...widget.selectedIds};

  @override
  Widget build(BuildContext context) {
    return Dialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: SizedBox(
        width: 560,
        height: 560,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 8, 4),
              child: Row(
                children: [
                  const Expanded(
                    child: Text('添加个人授权连接器', style: AppTheme.title3),
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close, size: 20),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                '添加后成员可使用个人账号授权连接。如需配置公共连接器，可在项目创建完成后配置。',
                style: AppTheme.footnote.copyWith(color: AppTheme.inkFaint),
              ),
            ),
            Expanded(
              child: widget.items.isEmpty
                  ? Center(child: Text('暂无连接器', style: AppTheme.subhead))
                  : ListView.separated(
                      padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
                      itemCount: widget.items.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (context, i) {
                        final item = widget.items[i];
                        final id = item['id'] as String;
                        final on = _selected.contains(id);
                        return Material(
                          color: AppTheme.surface,
                          borderRadius: BorderRadius.circular(12),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () => setState(() {
                              if (on) {
                                _selected.remove(id);
                              } else {
                                _selected.add(id);
                              }
                            }),
                            child: Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: on
                                      ? AppTheme.accent
                                      : const Color(0xFFEEEEEE),
                                ),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 40,
                                    height: 40,
                                    decoration: BoxDecoration(
                                      color: AppTheme.surfaceSubtle,
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: const Icon(Icons.hub_outlined,
                                        size: 20),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(item['name'] as String? ?? '',
                                            style: AppTheme.headline),
                                        const SizedBox(height: 4),
                                        Text(
                                          item['description'] as String? ?? '',
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: AppTheme.footnote,
                                        ),
                                      ],
                                    ),
                                  ),
                                  Icon(
                                    on
                                        ? Icons.check_box
                                        : Icons.check_box_outline_blank,
                                    color: on
                                        ? AppTheme.accent
                                        : AppTheme.inkSubtle,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
            ),
            const Divider(height: 1),
            Align(
              alignment: Alignment.centerRight,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                child: FilledButton(
                  onPressed: () {
                    Navigator.pop(context, [
                      for (final item in widget.items)
                        if (_selected.contains(item['id'])) item
                    ]);
                  },
                  style: FilledButton.styleFrom(
                    backgroundColor: AppTheme.ink,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(96, 40),
                  ),
                  child: const Text('完成'),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
