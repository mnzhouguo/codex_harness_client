import '../models/message.dart';

/// 对话面投影块种类（L0–L1；L2/L3 挂在活动块上）。
enum SurfaceKind { user, commentary, answer, activity, status }

/// L2 短调用行。
class ActivityLine {
  const ActivityLine({
    required this.id,
    required this.label,
    required this.kind,
    this.paths = const [],
    this.detail = '',
    this.failed = false,
  });

  final String id;
  final String label;
  final TimelineKind kind;
  final List<String> paths;
  final String detail;
  final bool failed;
}

/// L1 活动摘要。
class ActivityBundle {
  const ActivityBundle({
    required this.items,
    required this.label,
    required this.lines,
    this.running = false,
  });

  final List<TimelineItem> items;
  final String label;
  final List<ActivityLine> lines;
  final bool running;

  List<String> get filePaths => [
        for (final item in items)
          if (item.kind == TimelineKind.fileChange) ...item.paths,
      ];
}

/// 投影后的一行对话面。
class SurfaceBlock {
  SurfaceBlock.user(this.item)
      : kind = SurfaceKind.user,
        activity = null,
        leadingActivity = null;
  SurfaceBlock.commentary(this.item)
      : kind = SurfaceKind.commentary,
        activity = null,
        leadingActivity = null;
  SurfaceBlock.answer(this.item, {this.leadingActivity})
      : kind = SurfaceKind.answer,
        activity = null;
  SurfaceBlock.activity(this.activity)
      : kind = SurfaceKind.activity,
        item = null,
        leadingActivity = null;
  SurfaceBlock.status(this.item)
      : kind = SurfaceKind.status,
        activity = null,
        leadingActivity = null;

  final SurfaceKind kind;
  final TimelineItem? item;
  final ActivityBundle? activity;

  /// 紧挨终稿前的活动（画在终稿正文之上）。
  final ActivityBundle? leadingActivity;
}

bool _isSearch(TimelineItem item) {
  final title = item.title ?? '';
  return title.startsWith('搜索') || title.toLowerCase().contains('search');
}

bool _isActivity(TimelineItem item) =>
    item.kind == TimelineKind.command ||
    item.kind == TimelineKind.fileChange ||
    item.kind == TimelineKind.reasoning;

bool _isFinalAssistant(TimelineItem item) {
  final phase = item.phase;
  return phase == null || phase.isEmpty || phase == 'final_answer';
}

String _basename(String path) {
  final normalized = path.replaceAll('\\', '/');
  final index = normalized.lastIndexOf('/');
  return index < 0 ? path : normalized.substring(index + 1);
}

String shortCommandLabel(String command) {
  var text = command.replaceAll(RegExp(r'\s+'), ' ').trim();
  final ps = RegExp(
    r'''powershell(?:\.exe)?["']?\s+(?:-NoProfile\s+)?-Command\s+(.+)$''',
    caseSensitive: false,
  ).firstMatch(text);
  if (ps != null) {
    var inner = (ps.group(1) ?? '').trim();
    if ((inner.startsWith("'") && inner.endsWith("'")) ||
        (inner.startsWith('"') && inner.endsWith('"'))) {
      inner = inner.substring(1, inner.length - 1).trim();
    }
    if (inner.isNotEmpty) text = inner;
  }
  if (text.length <= 88) return text;
  return '${text.substring(0, 85)}…';
}

String activityLineLabel(TimelineItem item) {
  switch (item.kind) {
    case TimelineKind.command:
      return shortCommandLabel(item.title ?? '命令');
    case TimelineKind.fileChange:
      if (item.paths.isEmpty) return '编辑文件';
      final names = item.paths.map(_basename).join(', ');
      return names.length <= 72 ? '编辑 $names' : '编辑 ${names.substring(0, 69)}…';
    case TimelineKind.reasoning:
    case TimelineKind.userText:
    case TimelineKind.assistantText:
    case TimelineKind.status:
      return '';
  }
}

String summarizeActivity(List<TimelineItem> entries) {
  var files = 0;
  var commands = 0;
  var searches = 0;
  for (final entry in entries) {
    switch (entry.kind) {
      case TimelineKind.fileChange:
        files += entry.paths.isEmpty ? 1 : entry.paths.length;
      case TimelineKind.command:
        if (_isSearch(entry)) {
          searches += 1;
        } else {
          commands += 1;
        }
      case TimelineKind.reasoning:
      case TimelineKind.userText:
      case TimelineKind.assistantText:
      case TimelineKind.status:
        break;
    }
  }
  final parts = <String>[];
  if (files > 0) parts.add('编辑了 $files 个文件');
  if (commands > 0) parts.add('执行了 $commands 个命令');
  if (searches > 0) {
    parts.add(searches == 1 ? '搜索了网络' : '搜索了网络 $searches 次');
  }
  if (parts.isEmpty) {
    final running = entries.any((entry) => entry.running);
    return running ? '正在工作' : '已完成工作';
  }
  return parts.join('，');
}

ActivityBundle buildActivityBundle(List<TimelineItem> items) {
  final lines = <ActivityLine>[
    for (final item in items)
      if (item.kind == TimelineKind.command ||
          item.kind == TimelineKind.fileChange)
        ActivityLine(
          id: item.id,
          label: activityLineLabel(item),
          kind: item.kind,
          paths: item.paths,
          detail: item.text.trim(),
          failed: (item.detail ?? '').toLowerCase().contains('fail') ||
              (item.title ?? '').contains('失败'),
        ),
  ];
  return ActivityBundle(
    items: List<TimelineItem>.from(items),
    label: summarizeActivity(items),
    lines: lines,
    running: items.any((e) => e.running),
  );
}

/// 引擎时间线 → Codex 对话面。
List<SurfaceBlock> projectConversationSurface(List<TimelineItem> messages) {
  final rows = <SurfaceBlock>[];
  final pending = <TimelineItem>[];

  void flushActivity() {
    if (pending.isEmpty) return;
    rows.add(SurfaceBlock.activity(buildActivityBundle(pending)));
    pending.clear();
  }

  for (final item in messages) {
    if (_isActivity(item)) {
      pending.add(item);
      continue;
    }
    switch (item.kind) {
      case TimelineKind.userText:
        flushActivity();
        rows.add(SurfaceBlock.user(item));
      case TimelineKind.assistantText:
        final phase = item.phase;
        if (phase == 'commentary' || phase == 'partial_answer') {
          flushActivity();
          rows.add(SurfaceBlock.commentary(item));
        } else if (_isFinalAssistant(item) && pending.isNotEmpty) {
          rows.add(SurfaceBlock.answer(
            item,
            leadingActivity: buildActivityBundle(pending),
          ));
          pending.clear();
        } else {
          flushActivity();
          rows.add(SurfaceBlock.answer(item));
        }
      case TimelineKind.status:
        flushActivity();
        rows.add(SurfaceBlock.status(item));
      case TimelineKind.command:
      case TimelineKind.fileChange:
      case TimelineKind.reasoning:
        break;
    }
  }
  flushActivity();
  return rows;
}
