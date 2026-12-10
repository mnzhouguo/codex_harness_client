import 'dart:io';
void main() {
  for (final path in [
    r'D:\obsidian\02_知识库\60_问题库\LLM编程可靠性边界.md',
    r'D:\obsidian\02_知识库\00_系统索引\知识地图.md',
  ]) {
    final text = File(path).readAsStringSync();
    print('FILE: $path len=${text.length} firstBytes=${text.codeUnits.take(20).toList()}');
    print('startsWith hash: ${text.trimLeft().startsWith('#')}');
    print('line0: ${text.split('\n').first}');
  }
}
