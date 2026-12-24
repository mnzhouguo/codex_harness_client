import '../models/message.dart';
import 'file_citation.dart';

/// 交付物来源。
enum DeliverySource { fileChange, citation, documentEdit, userOpen }

/// 右侧交付区中的一条文件。
class DeliveredFile {
  const DeliveredFile({
    required this.path,
    required this.source,
    this.line,
    this.purpose,
  });

  final String path;
  final DeliverySource source;
  final int? line;
  final String? purpose;

  String get basename {
    final n = path.replaceAll('\\', '/');
    final i = n.lastIndexOf('/');
    return i < 0 ? path : n.substring(i + 1);
  }
}

/// 从引擎时间线汇聚「本对话交付文件」。
class FileDelivery {
  /// [cwd] 用于把相对路径收成绝对路径；空则保留原文。
  static List<DeliveredFile> collect(
    List<TimelineItem> messages, {
    String cwd = '',
    String? userOpenedPath,
  }) {
    final resolver = FileOpenResolver(cwd: cwd);
    final byPath = <String, DeliveredFile>{};

    void put(DeliveredFile file) {
      final resolved = resolver.resolve(file.path) ?? file.path;
      final key = resolved.toLowerCase();
      final prev = byPath[key];
      if (prev == null) {
        byPath[key] = DeliveredFile(
          path: resolved,
          source: file.source,
          line: file.line,
          purpose: file.purpose,
        );
        return;
      }
      // 保留更具体的行号；来源优先级：fileChange > documentEdit > citation > userOpen
      final rank = _rank(file.source);
      final prevRank = _rank(prev.source);
      byPath[key] = DeliveredFile(
        path: prev.path,
        source: rank <= prevRank ? file.source : prev.source,
        line: file.line ?? prev.line,
        purpose: file.purpose ?? prev.purpose,
      );
    }

    for (final item in messages) {
      if (item.kind == TimelineKind.fileChange) {
        for (final path in item.paths) {
          put(DeliveredFile(path: path, source: DeliverySource.fileChange));
        }
      }
      if (item.kind == TimelineKind.assistantText) {
        for (final c in FileCitationParser.parse(item.text)) {
          put(DeliveredFile(
            path: c.path,
            source: DeliverySource.citation,
            line: c.line,
            purpose: c.purpose,
          ));
        }
        for (final edit in item.edits) {
          put(DeliveredFile(
            path: edit.path,
            source: DeliverySource.documentEdit,
            line: edit.line,
          ));
        }
      }
    }

    if (userOpenedPath != null && userOpenedPath.trim().isNotEmpty) {
      put(DeliveredFile(
        path: userOpenedPath,
        source: DeliverySource.userOpen,
      ));
    }

    final list = byPath.values.toList();
    list.sort((a, b) {
      final r = _rank(a.source).compareTo(_rank(b.source));
      if (r != 0) return r;
      return a.basename.toLowerCase().compareTo(b.basename.toLowerCase());
    });
    return list;
  }

  static int _rank(DeliverySource source) => switch (source) {
        DeliverySource.fileChange => 0,
        DeliverySource.documentEdit => 1,
        DeliverySource.citation => 2,
        DeliverySource.userOpen => 3,
      };
}
