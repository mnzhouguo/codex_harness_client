import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/services/file_citation.dart';

void main() {
  test('parses codex-file-citation attributes', () {
    const text =
        '见 :codex-file-citation{path="src/main.dart" line=12 purpose="入口"} 与说明';
    final cites = FileCitationParser.parse(text);
    expect(cites, hasLength(1));
    expect(cites.single.path, 'src/main.dart');
    expect(cites.single.line, 12);
    expect(cites.single.purpose, '入口');
  });

  test('converts citations to markdown links and round-trips href', () {
    const text =
        '打开 :codex-file-citation{path="notes/a.md" line=3} 继续';
    final md = FileCitationParser.toMarkdownWithLinks(text);
    expect(md, contains('[a.md:3]('));
    expect(md, isNot(contains('codex-file-citation')));
    final hrefMatch = RegExp(r'\((codex-file:[^)]+)\)').firstMatch(md);
    expect(hrefMatch, isNotNull);
    final decoded = FileCitationParser.decodeHref(hrefMatch!.group(1)!);
    expect(decoded?.path, 'notes/a.md');
    expect(decoded?.line, 3);
  });

  test('resolver keeps workspace-relative paths and routes by extension', () {
    final resolver = FileOpenResolver(cwd: r'D:\work\demo');
    expect(
      resolver.resolve('src/a.dart'),
      r'D:\work\demo\src\a.dart',
    );
    expect(
      resolver.routeFor(r'D:\work\demo\src\a.dart'),
      FileOpenRoute.workspacePreview,
    );
    expect(
      resolver.routeFor(r'D:\work\demo\out.zip'),
      FileOpenRoute.revealOnly,
    );
    expect(
      resolver.routeFor(r'D:\work\demo\slide.pptx'),
      FileOpenRoute.systemApp,
    );
  });

  test('resolver rejects relative paths that escape cwd', () {
    final resolver = FileOpenResolver(cwd: r'D:\work\demo');
    expect(resolver.resolve(r'..\secret.txt'), isNull);
  });
}
