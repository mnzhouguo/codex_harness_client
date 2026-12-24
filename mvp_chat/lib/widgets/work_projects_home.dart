import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/work_node.dart';
import '../theme.dart';
import 'new_project_dialog.dart';

/// 产品级「项目」落地页：标题区、我的项目、从模板创建。
class WorkProjectsHome extends StatefulWidget {
  const WorkProjectsHome({
    super.key,
    required this.node,
    required this.onOpen,
    required this.onCreated,
    required this.onRefresh,
    required this.onArchive,
  });

  final WorkNode node;
  final ValueChanged<String> onOpen;
  final ValueChanged<String> onCreated;
  final Future<void> Function() onRefresh;
  final Future<void> Function(String id) onArchive;

  @override
  State<WorkProjectsHome> createState() => _WorkProjectsHomeState();
}

class _WorkProjectsHomeState extends State<WorkProjectsHome> {
  final _search = TextEditingController();
  bool _busy = false;

  static const templates = WorkProjectsTemplates.templates;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _create({String? templateId, String? title, String? goal}) async {
    if (_busy) return;
    final preset = templates.where((t) => t.id == templateId).firstOrNull;
    final draft = await showNewProjectDialog(
      context,
      node: widget.node,
      name: title ?? preset?.title ?? '',
      goal: goal ?? preset?.goal ?? '',
      template: templateId ?? '',
    );
    if (draft == null) return;
    setState(() => _busy = true);
    try {
      final id = await widget.node.createProject(
        title: draft.title,
        goal: draft.goal,
        template: draft.template,
        experts: draft.experts,
        skills: draft.skills,
        connectors: draft.connectors,
      );
      widget.onCreated(id);
    } catch (e) {
      if (mounted) {
        await showDialog<void>(
          context: context,
          builder: (c) => AlertDialog(
            title: const Text('创建失败'),
            content: Text('$e'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('关闭')),
            ],
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.trim().toLowerCase();
    final projects = [
      for (final p in widget.node.projects)
        if (q.isEmpty || (p['title'] as String).toLowerCase().contains(q)) p
    ];
    final offline = widget.node.error != null;

    return ColoredBox(
      color: AppTheme.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(36, 12, 24, 0),
            child: Row(
              children: [
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: offline ? AppTheme.danger : AppTheme.ok,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    widget.node.error ??
                        (widget.node.me.isEmpty ? '连接任务平台…' : '节点在线'),
                    style: AppTheme.footnote,
                  ),
                ),
                if (widget.node.me.isNotEmpty)
                  TextButton(
                    onPressed: () => Clipboard.setData(
                        ClipboardData(text: widget.node.me)),
                    child: const Text('复制成员编号'),
                  ),
                IconButton(
                  tooltip: '刷新',
                  onPressed: _busy ? null : widget.onRefresh,
                  icon: const Icon(Icons.refresh, size: 20),
                ),
              ],
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(36, 8, 36, 48),
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('项目', style: AppTheme.largeTitle),
                          const SizedBox(height: 10),
                          Text(
                            '多人协同，打造超级团队',
                            style: AppTheme.subhead.copyWith(fontSize: 15),
                          ),
                          const SizedBox(height: 22),
                          FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: AppTheme.ink,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 18, vertical: 14),
                              shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(10)),
                            ),
                            onPressed: _busy ? null : () => _create(),
                            child: const Text('+  新建项目',
                                style: TextStyle(
                                    fontWeight: FontWeight.w600, fontSize: 14)),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 24),
                    const _HeroArt(),
                  ],
                ),
                const SizedBox(height: 40),
                Row(
                  children: [
                    const Expanded(
                        child: Text('我的项目', style: AppTheme.title3)),
                    SizedBox(
                      width: 220,
                      height: 36,
                      child: TextField(
                        controller: _search,
                        onChanged: (_) => setState(() {}),
                        style: AppTheme.callout,
                        decoration: InputDecoration(
                          hintText: '搜索项目',
                          hintStyle: AppTheme.footnote,
                          prefixIcon: const Icon(Icons.search, size: 18),
                          isDense: true,
                          contentPadding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 8),
                          filled: true,
                          fillColor: AppTheme.surfaceSubtle,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(20),
                            borderSide: const BorderSide(color: AppTheme.line),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(20),
                            borderSide: const BorderSide(color: AppTheme.line),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                if (projects.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(28),
                    decoration: BoxDecoration(
                      border: Border.all(color: AppTheme.line),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      q.isEmpty
                          ? '还没有项目。点击「新建项目」或从下方模板创建。'
                          : '没有匹配的项目',
                      style: AppTheme.subhead,
                    ),
                  )
                else
                  Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: [
                      for (final p in projects)
                        _ProjectCard(
                          title: p['title'] as String,
                          subtitle: WorkNode.relativeTime(
                              p['createdAt'] as int? ?? 0),
                          onOpen: () => widget.onOpen(p['id'] as String),
                          onArchive: p['owner'] == widget.node.me
                              ? () => widget.onArchive(p['id'] as String)
                              : null,
                        ),
                    ],
                  ),
                const SizedBox(height: 36),
                const Text('从模板创建', style: AppTheme.title3),
                const SizedBox(height: 14),
                LayoutBuilder(builder: (context, box) {
                  final cols = box.maxWidth >= 1100
                      ? 4
                      : box.maxWidth >= 820
                          ? 3
                          : 2;
                  final w = (box.maxWidth - (cols - 1) * 12) / cols;
                  return Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: [
                      for (final t in templates)
                        SizedBox(
                          width: w,
                          child: _TemplateCard(
                            title: t.title,
                            blurb: t.blurb,
                            onTap: _busy ? null : () => _create(templateId: t.id),
                          ),
                        ),
                    ],
                  );
                }),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ProjectCard extends StatelessWidget {
  const _ProjectCard({
    required this.title,
    required this.subtitle,
    required this.onOpen,
    this.onArchive,
  });

  final String title;
  final String subtitle;
  final VoidCallback onOpen;
  final VoidCallback? onArchive;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 320,
      child: Material(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onOpen,
          child: Container(
            padding: const EdgeInsets.fromLTRB(14, 14, 8, 14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFEEEEEE)),
            ),
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: AppTheme.surfaceSubtle,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppTheme.line),
                  ),
                  child: const Icon(Icons.account_tree_outlined,
                      size: 20, color: AppTheme.inkMuted),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTheme.headline),
                      const SizedBox(height: 4),
                      Text(subtitle, style: AppTheme.footnote),
                    ],
                  ),
                ),
                PopupMenuButton<String>(
                  tooltip: '更多',
                  onSelected: (v) {
                    if (v == 'open') onOpen();
                    if (v == 'archive') onArchive?.call();
                  },
                  itemBuilder: (_) => [
                    const PopupMenuItem(value: 'open', child: Text('打开')),
                    if (onArchive != null)
                      const PopupMenuItem(value: 'archive', child: Text('归档')),
                  ],
                  icon: const Icon(Icons.more_vert, size: 18),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _TemplateCard extends StatelessWidget {
  const _TemplateCard({
    required this.title,
    required this.blurb,
    required this.onTap,
  });

  final String title;
  final String blurb;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppTheme.surface,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFEEEEEE)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: AppTheme.surfaceSubtle,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppTheme.line),
                ),
                child: const Icon(Icons.hub_outlined,
                    size: 18, color: AppTheme.inkMuted),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: AppTheme.headline),
                    const SizedBox(height: 4),
                    Text(blurb,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTheme.footnote),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HeroArt extends StatelessWidget {
  const _HeroArt();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 220,
      height: 140,
      child: CustomPaint(painter: _HeroPainter()),
    );
  }
}

class _HeroPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final ink = Paint()
      ..color = const Color(0xFF2A2A2A)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..strokeCap = StrokeCap.round;
    final soft = Paint()
      ..color = const Color(0xFF9CA3AF)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;

    void person(Offset o, double s) {
      canvas.drawCircle(o.translate(0, -18 * s), 7 * s, ink);
      canvas.drawLine(o.translate(0, -10 * s), o.translate(0, 10 * s), ink);
      canvas.drawLine(o.translate(0, -2 * s), o.translate(-10 * s, 8 * s), ink);
      canvas.drawLine(o.translate(0, -2 * s), o.translate(10 * s, 8 * s), ink);
      canvas.drawLine(o.translate(0, 10 * s), o.translate(-7 * s, 24 * s), ink);
      canvas.drawLine(o.translate(0, 10 * s), o.translate(7 * s, 24 * s), ink);
    }

    person(Offset(size.width * .22, size.height * .55), 1);
    person(Offset(size.width * .48, size.height * .48), .95);
    person(Offset(size.width * .72, size.height * .58), 1);
    // robot-ish
    final r = RRect.fromRectAndRadius(
        Rect.fromCenter(
            center: Offset(size.width * .9, size.height * .42),
            width: 22,
            height: 28),
        const Radius.circular(4));
    canvas.drawRRect(r, ink);
    canvas.drawCircle(Offset(size.width * .87, size.height * .4), 2, ink);
    canvas.drawCircle(Offset(size.width * .93, size.height * .4), 2, ink);

    canvas.drawRRect(
        RRect.fromRectAndRadius(
            Rect.fromLTWH(size.width * .34, size.height * .72, 36, 22),
            const Radius.circular(3)),
        soft);
    canvas.drawCircle(Offset(size.width * .18, size.height * .22), 10, soft);
    canvas.drawLine(Offset(size.width * .55, size.height * .18),
        Offset(size.width * .68, size.height * .28), soft);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
