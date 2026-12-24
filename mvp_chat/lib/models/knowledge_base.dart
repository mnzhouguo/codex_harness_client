/// 将 `00_系统索引` / `1_行业层.md` 收成可读标题，仅影响展示。
String kbDisplayName(String raw) {
  var name = raw.trim();
  if (name.toLowerCase().endsWith('.md')) {
    name = name.substring(0, name.length - 3);
  } else if (name.toLowerCase().endsWith('.markdown')) {
    name = name.substring(0, name.length - 9);
  }
  final prefixed = RegExp(r'^(\d+)[_\-\.\s]+(.+)$').firstMatch(name);
  if (prefixed != null) return prefixed.group(2)!.trim();
  return name;
}

class KnowledgeBase {
  KnowledgeBase({
    required this.id,
    required this.name,
    required this.rootPath,
    this.cloudAgentId,
    DateTime? createdAt,
  }) : createdAt = createdAt ?? DateTime.now();

  final String id;
  String name;
  String rootPath;
  final String? cloudAgentId;
  final DateTime createdAt;

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'rootPath': rootPath,
        if (cloudAgentId != null) 'cloudAgentId': cloudAgentId,
        'createdAt': createdAt.toIso8601String(),
      };

  factory KnowledgeBase.fromJson(Map<String, dynamic> json) {
    return KnowledgeBase(
      id: json['id'] as String,
      name: json['name'] as String,
      rootPath: json['rootPath'] as String,
      cloudAgentId: json['cloudAgentId'] as String?,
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
