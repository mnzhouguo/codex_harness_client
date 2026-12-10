import 'dart:io';

import 'package:path/path.dart' as p;

import '../models/knowledge_base.dart';

class KnowledgeService {
  /// 扫描知识库根下的 Markdown 文件树（仅 .md / .markdown）。
  Future<List<KbNode>> buildTree(String rootPath) async {
    final root = Directory(rootPath);
    if (!await root.exists()) {
      throw FileSystemException('知识库路径不存在', rootPath);
    }
    return _scanDir(root);
  }

  Future<List<KbNode>> _scanDir(Directory dir) async {
    final entries = await dir.list(followLinks: false).toList();
    entries.sort((a, b) {
      final aDir = a is Directory;
      final bDir = b is Directory;
      if (aDir != bDir) return aDir ? -1 : 1;
      return p.basename(a.path).toLowerCase().compareTo(p.basename(b.path).toLowerCase());
    });

    final nodes = <KbNode>[];
    for (final entity in entries) {
      final name = p.basename(entity.path);
      if (name.startsWith('.')) continue;
      if (entity is Directory) {
        final children = await _scanDir(entity);
        if (children.isEmpty) continue;
        nodes.add(KbNode(
          name: name,
          path: entity.path,
          isDirectory: true,
          children: children,
        ));
      } else if (entity is File) {
        final lower = name.toLowerCase();
        if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
          nodes.add(KbNode(name: name, path: entity.path, isDirectory: false));
        }
      }
    }
    return nodes;
  }

  Future<String> readFile(String path) async {
    return File(path).readAsString();
  }

  Future<void> writeFile(String path, String content) async {
    final file = File(path);
    await file.parent.create(recursive: true);
    await file.writeAsString(content);
  }

  /// 轻量关键词检索：按文件名/标题/正文命中排序，返回 top-N 短片段。
  Future<List<KbSnippet>> searchSnippets({
    required String rootPath,
    required String query,
    int topN = 3,
    int maxCharsPerSnippet = 1800,
  }) async {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return const [];
    final tokens = q
        .split(RegExp(r'[\s，。、；;,.!?？！]+'))
        .where((t) => t.length >= 2)
        .toList();
    if (tokens.isEmpty) tokens.add(q);

    final tree = await buildTree(rootPath);
    final files = <KbNode>[];
    void walk(List<KbNode> nodes) {
      for (final n in nodes) {
        if (n.isDirectory) {
          walk(n.children);
        } else {
          files.add(n);
        }
      }
    }
    walk(tree);

    final scored = <({KbNode file, int score, String snippet})>[];
    for (final f in files) {
      String body;
      try {
        body = await readFile(f.path);
      } catch (_) {
        continue;
      }
      final name = f.name.toLowerCase();
      final lower = body.toLowerCase();
      var score = 0;
      for (final t in tokens) {
        if (name.contains(t)) score += 8;
        final idx = lower.indexOf(t);
        if (idx >= 0) score += 3;
      }
      if (score <= 0) continue;

      // 取首个命中附近片段
      var start = 0;
      for (final t in tokens) {
        final idx = lower.indexOf(t);
        if (idx >= 0) {
          start = (idx - 120).clamp(0, body.length);
          break;
        }
      }
      var end = (start + maxCharsPerSnippet).clamp(0, body.length);
      var snip = body.substring(start, end);
      if (start > 0) snip = '…$snip';
      if (end < body.length) snip = '$snip…';
      scored.add((file: f, score: score, snippet: snip));
    }

    scored.sort((a, b) => b.score.compareTo(a.score));
    return scored.take(topN).map((e) {
      return KbSnippet(path: e.file.path, name: e.file.name, text: e.snippet);
    }).toList();
  }
}

class KbSnippet {
  KbSnippet({required this.path, required this.name, required this.text});
  final String path;
  final String name;
  final String text;
}
