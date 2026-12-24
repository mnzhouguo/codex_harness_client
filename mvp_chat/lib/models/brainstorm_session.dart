class BrainstormTodo {
  BrainstormTodo({
    required this.id,
    required this.title,
    this.description = '',
    this.selected = true,
  });

  final String id;
  String title;
  String description;
  bool selected;

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'description': description,
        'selected': selected,
      };

  factory BrainstormTodo.fromJson(Map<String, dynamic> json) => BrainstormTodo(
        id: json['id'] as String? ?? '',
        title: json['title'] as String? ?? '',
        description: json['description'] as String? ?? '',
        selected: json['selected'] as bool? ?? true,
      );
}

enum BrainstormStatus { draft, live, ended, committed }

class BrainstormSession {
  BrainstormSession({
    required this.id,
    required this.title,
    required this.projectId,
    required this.projectTitle,
    required this.createdAt,
    this.status = BrainstormStatus.draft,
    this.transcript = '',
    this.minutesMd = '',
    List<BrainstormTodo>? todos,
    this.committedKbPath,
    this.updatedAt,
  }) : todos = todos ?? [];

  final String id;
  String title;
  final String projectId;
  String projectTitle;
  BrainstormStatus status;
  String transcript;
  String minutesMd;
  final List<BrainstormTodo> todos;
  String? committedKbPath;
  DateTime createdAt;
  DateTime? updatedAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'projectId': projectId,
        'projectTitle': projectTitle,
        'status': status.name,
        'transcript': transcript,
        'minutesMd': minutesMd,
        'todos': todos.map((t) => t.toJson()).toList(),
        'committedKbPath': committedKbPath,
        'createdAt': createdAt.toIso8601String(),
        'updatedAt': (updatedAt ?? createdAt).toIso8601String(),
      };

  factory BrainstormSession.fromJson(Map<String, dynamic> json) =>
      BrainstormSession(
        id: json['id'] as String? ?? '',
        title: json['title'] as String? ?? '头脑风暴',
        projectId: json['projectId'] as String? ?? '',
        projectTitle: json['projectTitle'] as String? ?? '',
        status: BrainstormStatus.values.firstWhere(
          (e) => e.name == json['status'],
          orElse: () => BrainstormStatus.draft,
        ),
        transcript: json['transcript'] as String? ?? '',
        minutesMd: json['minutesMd'] as String? ?? '',
        todos: [
          for (final t in (json['todos'] as List? ?? const []))
            if (t is Map<String, dynamic>) BrainstormTodo.fromJson(t),
        ],
        committedKbPath: json['committedKbPath'] as String?,
        createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ??
            DateTime.now(),
        updatedAt: DateTime.tryParse(json['updatedAt'] as String? ?? ''),
      );
}
