import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/widgets/markdown_outline.dart';

void main() {
  test('parseMarkdownHeadings reads atx and setext titles', () {
    const src = '''
---
title: x
---

# LLM编程可靠性边界

正文

## Lean 语言

### 细节
''';
    final hs = parseMarkdownHeadings(src);
    expect(hs.map((h) => h.title).toList(), [
      'LLM编程可靠性边界',
      'Lean 语言',
      '细节',
    ]);
    expect(hs.map((h) => h.level).toList(), [1, 2, 3]);
  });

  test('parseMarkdownHeadings handles windows CRLF frontmatter docs', () {
    const src =
        '---\r\ntype: question\r\n---\r\n\r\n# LLM编程可靠性边界\r\n\r\n## 核心问题\r\n';
    final hs = parseMarkdownHeadings(src);
    expect(hs.map((h) => h.title).toList(), ['LLM编程可靠性边界', '核心问题']);
    expect(hs.map((h) => h.level).toList(), [1, 2]);
  });
}
