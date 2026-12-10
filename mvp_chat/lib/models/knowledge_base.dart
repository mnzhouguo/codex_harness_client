class KnowledgeBase {
  KnowledgeBase({
    required this.id,
    required this.name,
    required this.rootPath,
    DateTime? createdAt,
  }) : createdAt = createdAt ?? DateTime.now();

  final String id;
  String name;
  String rootPath;
  final DateTime createdAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'rootPath': rootPath,
        'createdAt': createdAt.toIso8601String(),
      };

  factory KnowledgeBase.fromJson(Map<String, dynamic> json) {
    return KnowledgeBase(
      id: json['id'] as String,
      name: json['name'] as String,
      rootPath: json['rootPath'] as String,
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }
}

class KbNode {
  KbNode({
    required this.name,
    required this.path,
    required this.isDirectory,
    List<KbNode>? children,
  }) : children = children ?? <KbNode>[];

  final String name;
  final String path;
  final bool isDirectory;
  final List<KbNode> children;
}
