/// 从 Markdown 源码提取标题大纲（仅 UI 导航用）。
class MarkdownHeading {
  const MarkdownHeading({
    required this.level,
    required this.title,
    required this.offset,
  });

  final int level;
  final String title;
  final int offset;
}

/// 允许行首至多 3 空格；兼容行尾 `\r`（Windows CRLF）。
final _atx = RegExp(r'^[ \t]{0,3}(#{1,6})[ \t]+(.+?)\s*$');
final _setext = RegExp(r'^[ \t]{0,3}(=+)\s*$');

List<MarkdownHeading> parseMarkdownHeadings(String source) {
  final out = <MarkdownHeading>[];
  // 保留原始分段以便 offset 对齐源码；匹配前去掉行尾 \r
  final lines = source.split('\n');
  var offset = 0;
  var index = 0;
  var inFence = false;

  String visible(String raw) =>
      raw.endsWith('\r') ? raw.substring(0, raw.length - 1) : raw;

  // 跳过开头 YAML frontmatter
  if (lines.isNotEmpty && visible(lines.first).trim() == '---') {
    offset += lines.first.length + 1;
    index = 1;
    while (index < lines.length && visible(lines[index]).trim() != '---') {
      offset += lines[index].length + 1;
      index++;
    }
    if (index < lines.length) {
      offset += lines[index].length + (index == lines.length - 1 ? 0 : 1);
      index++;
    }
  }

  for (var i = index; i < lines.length; i++) {
    final raw = lines[i];
    final line = visible(raw);
    final trimmed = line.trimLeft();

    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      offset += raw.length + (i == lines.length - 1 ? 0 : 1);
      continue;
    }
    if (inFence) {
      offset += raw.length + (i == lines.length - 1 ? 0 : 1);
      continue;
    }

    final atx = _atx.firstMatch(line);
    if (atx != null) {
      final title = atx.group(2)!.trim().replaceAll(RegExp(r'[ \t]+#*$'), '');
      if (title.isNotEmpty) {
        out.add(
          MarkdownHeading(
            level: atx.group(1)!.length,
            title: title,
            offset: offset,
          ),
        );
      }
      offset += raw.length + (i == lines.length - 1 ? 0 : 1);
      continue;
    }

    // 仅识别 === 下划线为 H1，避免把 --- 分割线 / frontmatter 当成标题
    if (i + 1 < lines.length) {
      final underline = _setext.firstMatch(visible(lines[i + 1]));
      if (underline != null && line.trim().isNotEmpty) {
        out.add(
          MarkdownHeading(
            level: 1,
            title: line.trim(),
            offset: offset,
          ),
        );
      }
    }

    offset += raw.length + (i == lines.length - 1 ? 0 : 1);
  }
  return out;
}

/// 下一个标题层级更深时，当前标题可折叠。
bool markdownHeadingHasChildren(List<MarkdownHeading> headings, int index) {
  if (index < 0 || index + 1 >= headings.length) return false;
  return headings[index + 1].level > headings[index].level;
}

/// 折叠后隐藏子孙标题，直到同级或更浅的标题。
List<MarkdownHeading> visibleMarkdownHeadings(
  List<MarkdownHeading> headings,
  Set<int> collapsedOffsets,
) {
  if (collapsedOffsets.isEmpty) return List.unmodifiable(headings);
  final out = <MarkdownHeading>[];
  int? hideBelow;
  for (final h in headings) {
    if (hideBelow != null) {
      if (h.level > hideBelow) continue;
      hideBelow = null;
    }
    out.add(h);
    if (collapsedOffsets.contains(h.offset)) {
      hideBelow = h.level;
    }
  }
  return out;
}
