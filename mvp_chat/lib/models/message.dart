enum MessageRole { user, assistant, system, tool }

enum TimelineKind {
  userText,
  assistantText,
  reasoning,
  command,
  fileChange,
  status,
}

/// 对话时间线条目（用户话 / 助手流 / 工具与改文件）。
class TimelineItem {
  TimelineItem({
    required this.id,
    required this.kind,
    required this.createdAt,
    this.text = '',
    this.title,
    this.detail,
    this.paths = const [],
    this.running = false,
  });

  final String id;
  final TimelineKind kind;
  final DateTime createdAt;
  String text;
  String? title;
  String? detail;
  List<String> paths;
  bool running;

  MessageRole get role => switch (kind) {
        TimelineKind.userText => MessageRole.user,
        TimelineKind.assistantText => MessageRole.assistant,
        TimelineKind.reasoning => MessageRole.assistant,
        TimelineKind.command => MessageRole.tool,
        TimelineKind.fileChange => MessageRole.tool,
        TimelineKind.status => MessageRole.system,
      };

  Map<String, dynamic> toJson() => {
        'id': id,
        'kind': kind.name,
        'createdAt': createdAt.toIso8601String(),
        'text': text,
        'title': title,
        'detail': detail,
        'paths': paths,
        'running': running,
      };

  factory TimelineItem.fromJson(Map<String, dynamic> json) {
    final kindName = json['kind'] as String? ?? 'assistantText';
    // 兼容旧版 ChatMessage 持久化
    if (json.containsKey('role') && !json.containsKey('kind')) {
      final role = json['role'] as String? ?? 'assistant';
      return TimelineItem(
        id: json['id'] as String,
        kind: role == 'user' ? TimelineKind.userText : TimelineKind.assistantText,
        text: json['text'] as String? ?? '',
        createdAt: DateTime.parse(json['createdAt'] as String),
      );
    }
    return TimelineItem(
      id: json['id'] as String,
      kind: TimelineKind.values.firstWhere(
        (e) => e.name == kindName,
        orElse: () => TimelineKind.assistantText,
      ),
      text: json['text'] as String? ?? '',
      title: json['title'] as String?,
      detail: json['detail'] as String?,
      paths: (json['paths'] as List<dynamic>? ?? []).map((e) => e.toString()).toList(),
      running: json['running'] as bool? ?? false,
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }
}

/// 兼容旧命名。
typedef ChatMessage = TimelineItem;
