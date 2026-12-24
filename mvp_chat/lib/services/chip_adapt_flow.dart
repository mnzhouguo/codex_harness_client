import 'dart:convert';

import '../models/message.dart';

/// 对话内芯片适配门禁：挂在 TimelineItem.status.detail 的 JSON。
class ChipAdaptGate {
  static const intake = 'intake';
  static const gate1 = 'gate1';
  static const gate2 = 'gate2';
  static const dag = 'dag';
  static const gate4 = 'gate4';

  static const pending = 'pending';
  static const accepted = 'accepted';
  static const rejected = 'rejected';
  static const dismissed = 'dismissed';

  static String encode({
    required String gate,
    String state = pending,
    String? summary,
  }) =>
      jsonEncode({
        'chipAdaptGate': gate,
        'state': state,
        if (summary != null) 'summary': summary,
      });

  static Map<String, dynamic>? tryParse(TimelineItem item) {
    if (item.kind != TimelineKind.status) return null;
    final raw = item.detail?.trim();
    if (raw == null || !raw.startsWith('{')) return null;
    try {
      final map = jsonDecode(raw);
      if (map is! Map) return null;
      final gate = map['chipAdaptGate'];
      if (gate is! String || gate.isEmpty) return null;
      return Map<String, dynamic>.from(map);
    } catch (_) {
      return null;
    }
  }

  static bool isOpenGate(TimelineItem item) {
    final map = tryParse(item);
    return map != null && map['state'] == pending;
  }

  static String titleFor(String gate) => switch (gate) {
        intake => '适配门禁 · intake',
        gate1 => '适配门禁 · 门1 确认任务上下文',
        gate2 => '适配门禁 · 门2 确认执行计划',
        dag => '适配进度 · DAG',
        gate4 => '适配门禁 · 门4 验收',
        _ => '适配门禁',
      };

  static String bodyFor(String gate) => switch (gate) {
        intake =>
          'TaskContext 未齐。请确认芯片/板级/目标（L0）等字段后提交。未提交前不得生成计划。',
        gate1 => '请确认任务上下文已写入 PROJECT.md。未确认不得生成 DAG。',
        gate2 => '请确认下方执行计划。未确认不得调度（dispatch）。',
        dag => '计划节点（骨架）：intake → probe → compile → validate_compile → accept',
        gate4 => '流程到达验收点。请接受或驳回；不得自动自评为成功。',
        _ => '',
      };

  /// 粗判用户是否在说适配意图（用于弹出 intake）。
  static bool looksLikeAdaptIntent(String text) {
    final t = text.trim().toLowerCase();
    if (t.isEmpty) return false;
    const keys = [
      '适配',
      '驱动',
      '芯片',
      'hdf',
      'bsp',
      '板级',
      'l0',
      'compile',
      '编译验证',
      'device-cli',
      'conductor',
    ];
    return keys.any(t.contains);
  }
}
