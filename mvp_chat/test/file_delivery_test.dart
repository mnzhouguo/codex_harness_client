import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/document_edit.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/file_delivery.dart';

void main() {
  test('collects fileChange, citations and document edits', () {
    final now = DateTime.now();
    final files = FileDelivery.collect(
      [
        TimelineItem(
          id: 'f1',
          kind: TimelineKind.fileChange,
          paths: ['src/a.dart', 'readme.md'],
          createdAt: now,
        ),
        TimelineItem(
          id: 'a1',
          kind: TimelineKind.assistantText,
          text:
              '见 :codex-file-citation{path="src/a.dart" line=9} 与 `extra.txt`',
          phase: 'final_answer',
          createdAt: now,
          edits: [
            DocumentEdit(
              'notes.md',
              EditOperation.replace,
              '旧',
              '新',
              2,
              null,
              '待确认',
            ),
          ],
        ),
      ],
      cwd: r'D:\proj',
    );

    expect(files.map((f) => f.basename).toList(), containsAll([
      'a.dart',
      'readme.md',
      'extra.txt',
      'notes.md',
    ]));
    final a = files.firstWhere((f) => f.basename == 'a.dart');
    expect(a.source, DeliverySource.fileChange);
    expect(a.line, 9);
    expect(
      files.firstWhere((f) => f.basename == 'notes.md').source,
      DeliverySource.documentEdit,
    );
  });
}
