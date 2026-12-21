import 'package:path/path.dart' as p;

/// Codex 正文里的文件引用，或可点路径。
class FileCitation {
  const FileCitation({
    required this.path,
    this.line,
    this.purpose,
    this.start = 0,
    this.end = 0,
  });

  final String path;
  final int? line;
  final String? purpose;
  final int start;
  final int end;

  String get basename => p.basename(path.replaceAll('\\', '/'));
}

/// 打开路由：对齐 Codex「按类型分流」。
enum FileOpenRoute { workspacePreview, systemApp, revealOnly }

/// 解析正文中的 `:codex-file-citation{…}` 与常见路径提及。
class FileCitationParser {
  static final _citation = RegExp(
    r''':codex-file-citation\{([^}]*)\}''',
    caseSensitive: false,
  );
  static final _attr = RegExp(
    r'''(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))''',
  );
  static final _backtickPath = RegExp(
    r'''`((?:[A-Za-z]:)?[^`\n*?"<>|]+\.[A-Za-z0-9]{1,12}(?::\d+)?)`''',
  );
  static final _barePath = RegExp(
    r'''(?<![`\w])((?:[A-Za-z]:)?(?:[\w.-]+[/\\])+[\w.-]+\.[A-Za-z0-9]{1,12})(?::(\d+))?''',
  );

  /// 抽出全部引用（citation 优先，再 backtick / bare path）。
  static List<FileCitation> parse(String text) {
    final out = <FileCitation>[];
    final covered = <(int, int)>[];

    bool overlaps(int start, int end) =>
        covered.any((r) => start < r.$2 && end > r.$1);

    for (final match in _citation.allMatches(text)) {
      final attrs = <String, String>{};
      for (final a in _attr.allMatches(match.group(1) ?? '')) {
        attrs[a.group(1)!] = a.group(2) ?? a.group(3) ?? a.group(4) ?? '';
      }
      final path = (attrs['path'] ?? '').trim();
      if (path.isEmpty) continue;
      final lineRaw = attrs['line'];
      out.add(FileCitation(
        path: path,
        line: lineRaw == null ? null : int.tryParse(lineRaw),
        purpose: attrs['purpose'],
        start: match.start,
        end: match.end,
      ));
      covered.add((match.start, match.end));
    }

    for (final match in _backtickPath.allMatches(text)) {
      if (overlaps(match.start, match.end)) continue;
      final raw = match.group(1)!;
      final split = _splitLine(raw);
      out.add(FileCitation(
        path: split.$1,
        line: split.$2,
        start: match.start,
        end: match.end,
      ));
      covered.add((match.start, match.end));
    }

    for (final match in _barePath.allMatches(text)) {
      if (overlaps(match.start, match.end)) continue;
      final path = match.group(1)!;
      // 跳过 URL / 纯版本号噪声
      if (path.contains('://')) continue;
      out.add(FileCitation(
        path: path,
        line: int.tryParse(match.group(2) ?? ''),
        start: match.start,
        end: match.end,
      ));
      covered.add((match.start, match.end));
    }

    out.sort((a, b) => a.start.compareTo(b.start));
    return out;
  }

  /// 把 citation 指令换成可点 Markdown 链接，便于 MarkdownBody 渲染。
  /// 链接形如 `[name](codex-file:path?line=12)`。
  static String toMarkdownWithLinks(String text) {
    final cites = parse(text);
    if (cites.isEmpty) return text;
    final buf = StringBuffer();
    var cursor = 0;
    for (final c in cites) {
      if (c.start < cursor) continue;
      buf.write(text.substring(cursor, c.start));
      final label = c.line == null ? c.basename : '${c.basename}:${c.line}';
      final href = encodeHref(c.path, line: c.line);
      // citation 指令整段替换；backtick/bare 保留可读文本为链接标签
      final wasCitation = text
          .substring(c.start, c.end)
          .contains('codex-file-citation');
      if (wasCitation) {
        buf.write('[$label]($href)');
      } else {
        buf.write('[$label]($href)');
      }
      cursor = c.end;
    }
    buf.write(text.substring(cursor));
    return buf.toString();
  }

  static String encodeHref(String path, {int? line}) {
    final encoded = Uri.encodeComponent(path);
    return line == null
        ? 'codex-file:$encoded'
        : 'codex-file:$encoded?line=$line';
  }

  static FileCitation? decodeHref(String href) {
    if (!href.startsWith('codex-file:')) return null;
    final raw = href.substring('codex-file:'.length);
    final q = raw.indexOf('?');
    final pathPart = q < 0 ? raw : raw.substring(0, q);
    final query = q < 0 ? '' : raw.substring(q + 1);
    final decoded = Uri.decodeComponent(pathPart);
    int? line;
    for (final part in query.split('&')) {
      final kv = part.split('=');
      if (kv.length == 2 && kv[0] == 'line') line = int.tryParse(kv[1]);
    }
    if (decoded.isEmpty) return null;
    return FileCitation(path: decoded, line: line);
  }

  static (String, int?) _splitLine(String raw) {
    final m = RegExp(r'^(.*):(\d+)$').firstMatch(raw);
    if (m == null) return (raw, null);
    return (m.group(1)!, int.tryParse(m.group(2)!));
  }
}

/// 相对 cwd 解析路径，并给出打开路由。
class FileOpenResolver {
  FileOpenResolver({required this.cwd});

  final String cwd;

  static const _previewExt = {
    '.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.xml', '.csv',
    '.dart', '.rs', '.py', '.ts', '.tsx', '.js', '.jsx', '.go', '.java',
    '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.swift', '.sh', '.ps1',
    '.bat', '.cmd', '.css', '.scss', '.html', '.htm', '.vue', '.sql',
    '.gradle', '.properties', '.ini', '.cfg', '.log', '.gitignore',
  };

  static const _systemExt = {
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg',
    '.mp4', '.mp3', '.wav', '.mov',
  };

  static const _revealExt = {
    '.zip', '.7z', '.rar', '.tar', '.gz', '.msi', '.exe', '.dmg', '.apk',
  };

  /// 解析为绝对路径；失败返回 null（不可打开）。
  String? resolve(String rawPath) {
    final trimmed = rawPath.trim().replaceAll('/', r'\');
    if (trimmed.isEmpty) return null;
    final abs = p.isAbsolute(trimmed)
        ? p.normalize(trimmed)
        : p.normalize(p.join(cwd, trimmed));
    if (cwd.trim().isEmpty) return abs;
    final root = p.normalize(cwd);
    final rootPrefix = root.endsWith(r'\') ? root : '$root\\';
    final lowerAbs = abs.toLowerCase();
    final lowerRoot = root.toLowerCase();
    final lowerPrefix = rootPrefix.toLowerCase();
    if (lowerAbs == lowerRoot || lowerAbs.startsWith(lowerPrefix)) return abs;
    // 绝对路径在 cwd 外：仍允许预览（用户显式绝对路径），但不做 symlink 跟随
    if (p.isAbsolute(trimmed)) return abs;
    return null;
  }

  FileOpenRoute routeFor(String absolutePath) {
    final ext = p.extension(absolutePath).toLowerCase();
    if (_revealExt.contains(ext)) return FileOpenRoute.revealOnly;
    if (_systemExt.contains(ext)) return FileOpenRoute.systemApp;
    if (_previewExt.contains(ext) || ext.isEmpty) {
      return FileOpenRoute.workspacePreview;
    }
    // 未知扩展：工作区内走预览，否则系统打开
    final root = p.normalize(cwd).toLowerCase();
    if (cwd.trim().isNotEmpty &&
        absolutePath.toLowerCase().startsWith(root)) {
      return FileOpenRoute.workspacePreview;
    }
    return FileOpenRoute.systemApp;
  }
}
