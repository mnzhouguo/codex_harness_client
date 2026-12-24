import 'dart:io';

import 'package:path/path.dart' as p;

/// 轻量本地 JSON 持久化（避免 shared_preferences → jni 拖垮 Windows 构建）。
class LocalStore {
  LocalStore._(this._file);

  final File _file;

  Directory narSession(String id) {
    if (!RegExp(r'^[a-zA-Z0-9_-]+$').hasMatch(id)) {
      throw const FormatException('无效的对话标识');
    }
    return Directory(p.join(_file.parent.path, 'nar-sessions', id));
  }

  static Future<LocalStore> open(String fileName) async {
    final home = Platform.environment['LOCALAPPDATA'] ??
        Platform.environment['USERPROFILE'] ??
        Directory.systemTemp.path;
    final dir = Directory(p.join(home, '企业AI空间'));
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
    return LocalStore._(File(p.join(dir.path, fileName)));
  }

  Future<String?> read() async {
    if (!await _file.exists()) return null;
    return _file.readAsString();
  }

  Future<void> write(String contents) async {
    await _file.parent.create(recursive: true);
    await _file.writeAsString(contents);
  }
}
