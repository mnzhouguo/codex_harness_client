import 'dart:ffi';
import 'dart:io';

import 'package:ffi/ffi.dart';
import 'package:path/path.dart' as p;
import 'package:win32/win32.dart';

/// Returns null for plain text so the editor can handle the paste itself.
List<String>? clipboardFilePaths() {
  if (!Platform.isWindows || !IsClipboardFormatAvailable(CF_HDROP).value) {
    return null;
  }
  if (!OpenClipboard(null).value) {
    throw const FileSystemException('剪贴板正忙，请重新粘贴。');
  }
  try {
    final handle = GetClipboardData(CF_HDROP).value;
    if (handle == nullptr) throw const FileSystemException('无法读取剪贴板文件列表。');
    final drop = HDROP(handle);
    final count = DragQueryFile(drop, 0xffffffff, null, 0);
    return using((arena) {
      final result = <String>[];
      for (var i = 0; i < count; i++) {
        final size = DragQueryFile(drop, i, null, 0) + 1;
        final buffer = PWSTR(arena<Uint16>(size).cast());
        if (DragQueryFile(drop, i, buffer, size) > 0) {
          result.add(buffer.toDartString());
        }
      }
      return result;
    });
  } finally {
    CloseClipboard();
  }
}

/// Each send owns a fresh directory. A failed batch removes only its copies.
Future<({List<String> paths, Directory? batch})> archiveChatFiles(
    String workspace, String chatId, List<String> sources) async {
  if (chatId.isEmpty ||
      chatId == '.' ||
      chatId == '..' ||
      p.basename(chatId) != chatId) {
    throw const FormatException('对话标识无效。');
  }
  final root =
      Directory(p.join(p.absolute(workspace), '.chat-attachments', chatId));
  Directory? batch;
  final paths = <String>[];
  try {
    for (final source in sources) {
      if (await Directory(source).exists()) {
        paths.add(p.absolute(source));
        continue;
      }
      if (batch == null) {
        await root.create(recursive: true);
        batch = await root.createTemp('turn-');
      }
      final name = p.basename(source);
      var dest = File(p.join(batch.path, name));
      if (await dest.exists()) {
        final subdir = await batch.createTemp('file-');
        dest = File(p.join(subdir.path, name));
      }
      await File(source).copy(dest.path);
      paths.add(dest.path);
    }
    return (paths: paths, batch: batch);
  } catch (_) {
    await batch?.delete(recursive: true);
    rethrow;
  }
}
