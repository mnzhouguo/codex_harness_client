import 'package:flutter/material.dart';

import '../models/brainstorm_session.dart';
import '../services/app_store.dart';
import '../services/work_node.dart';
import '../theme.dart';
import 'brainstorm_session_page.dart';
import 'work_hub.dart';

/// 头脑风暴列表 / 新建 / 进入会话。
class BrainstormBoard extends StatelessWidget {
  const BrainstormBoard({super.key, required this.store});

  final AppStore store;

  @override
  Widget build(BuildContext context) {
    final active = store.activeBrainstorm;
    if (active != null) {
      return BrainstormSessionPage(store: store, session: active);
    }
    return _BrainstormList(store: store);
  }
}

class _BrainstormList extends StatelessWidget {
  const _BrainstormList({required this.store});
  final AppStore store;

  @override
  Widget build(BuildContext context) {
    final host = WorkScope.maybeOf(context);
    final items = store.brainstorms;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Row(
            children: [
              const Expanded(
                child: Text('头脑风暴', style: AppTheme.headline),
              ),
              FilledButton.icon(
                onPressed:
                    host == null ? null : () => _create(context, host.node),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('新建头脑风暴'),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: items.isEmpty
              ? const Center(
                  child: Text(
                    '还没有头脑风暴。新建后可开启实时会议记录。',
                    style: TextStyle(color: AppTheme.inkMuted),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    final s = items[i];
                    return ListTile(
                      leading: Icon(
                        s.status == BrainstormStatus.live
                            ? Icons.mic
                            : Icons.lightbulb_outline,
                        color: s.status == BrainstormStatus.live
                            ? Colors.redAccent
                            : AppTheme.inkMuted,
                      ),
                      title: Text(s.title),
                      subtitle: Text(
                        '${s.projectTitle.isEmpty ? '未关联项目' : s.projectTitle}'
                        ' · ${_statusLabel(s.status)}'
                        ' · ${_fmt(s.updatedAt ?? s.createdAt)}',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => store.selectBrainstorm(s.id),
                    );
                  },
                ),
        ),
      ],
    );
  }

  static String _statusLabel(BrainstormStatus s) => switch (s) {
        BrainstormStatus.draft => '草稿',
        BrainstormStatus.live => '进行中',
        BrainstormStatus.ended => '待确认',
        BrainstormStatus.committed => '已入库',
      };

  static String _fmt(DateTime t) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${t.month}/${t.day} ${two(t.hour)}:${two(t.minute)}';
  }

  Future<void> _create(BuildContext context, WorkNode node) async {
    final projects = node.projects;
    if (projects.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('请先创建或加入一个项目，再新建头脑风暴。')),
      );
      return;
    }
    final titleCtrl = TextEditingController(text: '头脑风暴');
    var projectId = projects.first['id'] as String;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('新建头脑风暴'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: titleCtrl,
                  decoration: const InputDecoration(labelText: '标题'),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: projectId,
                  decoration: const InputDecoration(labelText: '关联项目'),
                  items: [
                    for (final p in projects)
                      DropdownMenuItem(
                        value: p['id'] as String,
                        child: Text(p['title'] as String? ?? '未命名'),
                      ),
                  ],
                  onChanged: (v) {
                    if (v != null) setLocal(() => projectId = v);
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('取消')),
            FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('创建并开启')),
          ],
        ),
      ),
    );
    if (ok != true || !context.mounted) return;
    final p = projects.firstWhere((e) => e['id'] == projectId);
    store.createBrainstorm(
      title: titleCtrl.text,
      projectId: projectId,
      projectTitle: p['title'] as String? ?? '',
    );
    await store.markBrainstormLive();
  }
}
