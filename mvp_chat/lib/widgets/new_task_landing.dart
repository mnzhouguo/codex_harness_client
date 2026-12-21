import 'package:flutter/material.dart';

import '../services/work_node.dart';
import '../theme.dart';

/// 「新建任务」空态：版式固定；胶囊与推荐随参与项目（角色/目标）变化。
class NewTaskLanding extends StatelessWidget {
  const NewTaskLanding({
    super.key,
    required this.composer,
    required this.onPickPrompt,
    this.projects = const [],
  });

  final Widget composer;
  final ValueChanged<String> onPickPrompt;
  final List<WorkData> projects;

  static String _titleOf(WorkData p) =>
      (p['title'] as String?)?.trim().isNotEmpty == true
          ? (p['title'] as String).trim()
          : '未命名项目';

  static String _goalOf(WorkData p) => (p['goal'] as String?)?.trim() ?? '';

  static List<String> _expertNames(WorkData p) {
    final raw = p['experts'];
    if (raw is! List) return const [];
    final names = <String>[];
    for (final e in raw) {
      if (e is! Map) continue;
      for (final key in ['name', 'role', 'title', 'label']) {
        final v = e[key];
        if (v is String && v.trim().isNotEmpty) {
          names.add(v.trim());
          break;
        }
      }
    }
    return names;
  }

  static String _pillLabel(WorkData p) {
    final title = _titleOf(p);
    if (title.length <= 12) return title;
    return '${title.substring(0, 11)}…';
  }

  static String _promptFor(WorkData p) {
    final title = _titleOf(p);
    final goal = _goalOf(p);
    final experts = _expertNames(p);
    final buf = StringBuffer('请以「$title」项目的协同助手身份协助我。');
    if (goal.isNotEmpty) buf.write('项目目标：$goal。');
    if (experts.isNotEmpty) {
      buf.write('当前项目配置专家：${experts.take(4).join('、')}');
      if (experts.length > 4) buf.write('等');
      buf.write('。');
    }
    buf.write('请按该项目角色与目标，给出下一步可执行任务与验收要点。');
    return buf.toString();
  }

  static List<String> _suggestionsFor(List<WorkData> projects) {
    if (projects.isEmpty) {
      return const [
        '帮我创建一个鸿蒙生态相关项目并写清目标与验收标准',
        '按经营目标拆本周可领取任务与依赖',
      ];
    }
    final out = <String>[];
    for (final p in projects.take(4)) {
      final title = _titleOf(p);
      final goal = _goalOf(p);
      final tasks = (p['tasks'] as List? ?? const []);
      final pending = tasks.where((t) {
        if (t is! Map) return false;
        final s = t['status'];
        return s != 'done';
      }).length;
      if (pending > 0) {
        out.add('推进「$title」：梳理 $pending 项未完成任务的下一步与阻塞');
      } else if (goal.isNotEmpty) {
        out.add('围绕「$title」推进：$goal');
      } else {
        out.add('为「$title」拆本周可验收任务与依赖');
      }
    }
    return out;
  }

  @override
  Widget build(BuildContext context) {
    final pills = [
      for (final p in projects.take(8)) (label: _pillLabel(p), prompt: _promptFor(p)),
    ];
    final suggestions = _suggestionsFor(projects);

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text(
          '鸿蒙 AI 大脑，我帮你',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 28,
            fontWeight: FontWeight.w700,
            color: AppTheme.ink,
            height: 1.25,
          ),
        ),
        const SizedBox(height: 18),
        if (pills.isEmpty)
          const Padding(
            padding: EdgeInsets.only(bottom: 4),
            child: Text(
              '加入项目后，这里会按各项目角色生成快捷入口',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13, color: AppTheme.inkFaint),
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.center,
            children: [
              for (final item in pills)
                _Pill(
                  label: item.label,
                  onTap: () => onPickPrompt(item.prompt),
                ),
            ],
          ),
        const SizedBox(height: 18),
        composer,
        const SizedBox(height: 16),
        for (final text in suggestions) ...[
          _SuggestionTile(
            text: text,
            onTap: () => onPickPrompt(text),
          ),
          const SizedBox(height: 8),
        ],
      ],
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xFFF3F4F6),
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(999),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          child: Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: AppTheme.ink,
            ),
          ),
        ),
      ),
    );
  }
}

class _SuggestionTile extends StatefulWidget {
  const _SuggestionTile({required this.text, required this.onTap});
  final String text;
  final VoidCallback onTap;

  @override
  State<_SuggestionTile> createState() => _SuggestionTileState();
}

class _SuggestionTileState extends State<_SuggestionTile> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: Material(
        color: _hover ? const Color(0xFFF7F7F7) : Colors.white,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          onTap: widget.onTap,
          borderRadius: BorderRadius.circular(12),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppTheme.line),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    widget.text,
                    style: const TextStyle(
                      fontSize: 13.5,
                      color: AppTheme.ink,
                      height: 1.35,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Icon(
                  Icons.arrow_outward,
                  size: 16,
                  color: _hover ? AppTheme.ink : AppTheme.inkSubtle,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
