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
      return p
          .basename(a.path)
          .toLowerCase()
          .compareTo(p.basename(b.path).toLowerCase());
    });

    final nodes = <KbNode>[];
    for (final entity in entries) {
      final name = p.basename(entity.path);
      if (name.startsWith('.')) continue;
      if (entity is Directory) {
        final children = await _scanDir(entity);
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

  Future<String> createEntry(String rootPath, String parent, String name,
      {required bool folder}) async {
    var leaf = name.trim();
    if (!folder) {
      leaf = leaf.replaceFirst(
          RegExp(r'\.(md|markdown)$', caseSensitive: false), '');
    }
    if (leaf.isEmpty ||
        leaf.startsWith('.') ||
        leaf.endsWith('.') ||
        leaf.endsWith(' ') ||
        RegExp(r'[<>:"/\\|?*\x00-\x1f]').hasMatch(leaf) ||
        RegExp(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)',
                caseSensitive: false)
            .hasMatch(leaf)) {
      throw const FormatException('请输入有效名称，避开路径符号、隐藏名称和系统保留名。');
    }
    final filename = folder ? leaf : '$leaf.md';
    if (filename.length > 255) throw const FormatException('名称过长，请缩短后重试。');
    final root = await Directory(rootPath).resolveSymbolicLinks();
    final dir = await Directory(parent).resolveSymbolicLinks();
    if (!p.equals(root, dir) && !p.isWithin(root, dir)) {
      throw const FormatException('请选择当前知识库内的目录。');
    }
    final path = p.join(dir, filename);
    if (await FileSystemEntity.type(path, followLinks: false) !=
        FileSystemEntityType.notFound) {
      throw const FormatException('此位置已有同名项目，请换一个名称。');
    }
    if (folder) {
      await Directory(path).create();
    } else {
      await File(path).create(exclusive: true);
    }
    return p.join(parent, filename);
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
  ///
  /// 大知识库必须有上限，否则发送消息会卡在「正在生成回复…」。
  Future<List<KbSnippet>> searchSnippets({
    required String rootPath,
    required String query,
    int topN = 3,
    int maxCharsPerSnippet = 1800,
    int maxFilesToScan = 120,
    int maxFileBytes = 512 * 1024,
    Duration timeout = const Duration(seconds: 2),
  }) async {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return const [];
    final tokens = q
        .split(RegExp(r'[\s，。、；;,.!?？！]+'))
        .where((t) => t.length >= 2)
        .toList();
    if (tokens.isEmpty) tokens.add(q);

    final sw = Stopwatch()..start();
    bool timedOut() => sw.elapsed >= timeout;

    List<KbNode> tree;
    try {
      tree = await buildTree(rootPath);
    } catch (_) {
      return const [];
    }
    if (timedOut()) return const [];

    final files = <KbNode>[];
    void walk(List<KbNode> nodes) {
      for (final n in nodes) {
        if (files.length >= maxFilesToScan || timedOut()) return;
        if (n.isDirectory) {
          walk(n.children);
        } else {
          files.add(n);
        }
      }
    }

    walk(tree);
    if (timedOut()) return const [];

    // 文件名命中优先，避免大库全文扫爆。
    files.sort((a, b) {
      final aHit = tokens.any((t) => a.name.toLowerCase().contains(t));
      final bHit = tokens.any((t) => b.name.toLowerCase().contains(t));
      if (aHit != bHit) return aHit ? -1 : 1;
      return a.name.toLowerCase().compareTo(b.name.toLowerCase());
    });

    final scored = <({KbNode file, int score, String snippet})>[];
    for (final f in files) {
      if (timedOut()) break;
      final file = File(f.path);
      int size;
      try {
        size = await file.length();
      } catch (_) {
        continue;
      }
      if (size <= 0 || size > maxFileBytes) continue;

      String body;
      try {
        body = await file.readAsString();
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

      var start = 0;
      for (final t in tokens) {
        final idx = lower.indexOf(t);
        if (idx >= 0) {
          start = (idx - 120).clamp(0, body.length);
          break;
        }
      }
      final end = (start + maxCharsPerSnippet).clamp(0, body.length);
      var snip = body.substring(start, end);
      if (start > 0) snip = '…$snip';
      if (end < body.length) snip = '$snip…';
      scored.add((file: f, score: score, snippet: snip));
      if (scored.length >= topN * 4) break;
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
