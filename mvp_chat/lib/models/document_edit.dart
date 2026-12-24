import 'dart:convert';
import 'dart:io';

enum EditOperation { replace, delete, insertBefore, insertAfter }

typedef DocumentRange = ({int start, int end});

class DocumentEdit {
  DocumentEdit(this.path, this.op, this.original, this.replacement, this.line,
      this.baseline, this.status);

  final String path, original, replacement;
  final EditOperation op;
  int line;
  String? baseline;
  int? selectedOffset;
  String? cloudDocumentId;
  int? cloudVersion;
  String status;
  String get label => switch (op) {
        EditOperation.replace => '替换',
        EditOperation.delete => '删除',
        EditOperation.insertBefore => '在原文前新增',
        EditOperation.insertAfter => '在原文后新增',
      };

  static final _fence = RegExp(
      r'^[ ]{0,3}(`{3,}|~{3,})([^\r\n]*)\r?\n([\s\S]*?)^[ ]{0,3}\1[ \t]*\r?$',
      multiLine: true);

  // The model signals intent with document-edit. Only infer it locally when
  // recovering an edit object returned as ordinary JSON.
  static final _adviceOnly = RegExp(
      r'只(?:想|要|需)?(?:咨询|讨论|给建议|提建议|看示例)|(?:先别|先不|暂不|不要)(?:直接)?(?:改(?:原文|文档)?|写入|动原文)(?=$|[，。！？、,!?\s])|(?:给|举).{0,8}(?:JSON|协议|代码).{0,4}(?:示例|例子)',
      caseSensitive: false);
  static final _editRequest = RegExp(
      r'(?:^|把.{0,28}|将.{0,28}|帮我|请|请你|直接|这段|选区)(?:压缩|缩短|精简|改写|重写|润色|扩写|删除|删掉|去掉|替换|改成|改为|改一下|修改|改并|新增|插入|补充|翻译成)|^(?:please\s+)?(?:shorten|rewrite|replace|delete|insert|remove|edit)\b',
      caseSensitive: false);

  static String extractProposals(String reply,
      {required String request,
      required String? path,
      required String? Function(String) onProposal}) {
    final instruction = request.split('\n\n附件：').first.trim();
    if (_adviceOnly.hasMatch(instruction)) return reply;
    final clauses = instruction.split(RegExp(r'[，。！？,!?\n]'));
    final allowJson = path != null &&
        clauses.any((clause) =>
            _editRequest.hasMatch(clause.trim()) &&
            !RegExp(r'怎么|如何|是否应该|有什么建议|为什么要').hasMatch(clause));
    bool isEditObject(String content) {
      if (!content.trimLeft().startsWith('{')) return false;
      try {
        final value = jsonDecode(content);
        return value is Map &&
            value['op'] is String &&
            value['old'] is String &&
            value['new'] is String;
      } on FormatException {
        return false;
      }
    }

    if (allowJson && isEditObject(reply)) return onProposal(reply) ?? '';
    return reply.replaceAllMapped(_fence, (match) {
      final tag = match[2]!.trim().toLowerCase();
      final content = match[3]!;
      if (tag == 'document-edit' ||
          (allowJson &&
              (tag.isEmpty || tag == 'json') &&
              isEditObject(content))) {
        return onProposal(content) ?? '';
      }
      return match[0]!;
    }).trim();
  }

  static DocumentEdit parse(String json, String path, String baseline,
      {DocumentRange? selection}) {
    final data = jsonDecode(json);
    if (data is! Map || data['old'] is! String || data['new'] is! String) {
      throw const FormatException('修改内容格式不完整');
    }
    final op =
        EditOperation.values.where((o) => o.name == data['op']).firstOrNull;
    if (op == null) throw const FormatException('未知修改类型');
    String endings(String s) => s
        .replaceAll('\r\n', '\n')
        .replaceAll('\n', baseline.contains('\r\n') ? '\r\n' : '\n');
    final edit = DocumentEdit(path, op, endings(data['old']),
        endings(data['new']), 1, baseline, '待确认');
    if (selection != null) {
      final within = baseline.substring(selection.start, selection.end);
      final relative = edit.anchor(within);
      if (relative < 0) throw const FormatException('原文不在选区内或定位不唯一');
      edit.selectedOffset = selection.start + relative;
    }
    final start = edit.anchor(baseline);
    if (start < 0 ||
        (op == EditOperation.delete
            ? edit.replacement.isNotEmpty
            : edit.replacement.isEmpty) ||
        (op == EditOperation.replace && edit.original == edit.replacement)) {
      throw const FormatException('无法唯一定位有效改动');
    }
    edit.line = edit.lineIn(baseline);
    return edit;
  }

  int anchor(String text) {
    final pinned = selectedOffset;
    if (pinned != null) {
      return pinned >= 0 &&
              pinned <= text.length &&
              text.startsWith(original, pinned)
          ? pinned
          : -1;
    }
    if (original.isEmpty) {
      return text.isEmpty &&
              (op == EditOperation.insertAfter ||
                  op == EditOperation.insertBefore)
          ? 0
          : -1;
    }
    final at = text.indexOf(original);
    return at >= 0 && text.indexOf(original, at + 1) < 0 ? at : -1;
  }

  int lineIn(String text) =>
      '\n'.allMatches(text.substring(0, startIn(text))).length + 1;
  int startIn(String text) =>
      anchor(text) + (op == EditOperation.insertAfter ? original.length : 0);
  String applyTo(String text) {
    final start = startIn(text);
    final remove = op == EditOperation.replace || op == EditOperation.delete;
    return text.replaceRange(
        start, start + (remove ? original.length : 0), replacement);
  }

  ({String text, int start, int end})? confirm(
      String editorText, List<DocumentEdit> siblings) {
    if (status != '待确认') return null;
    final file = File(File(path).resolveSymbolicLinksSync());
    final bytes = file.readAsBytesSync();
    final before = utf8.decode(bytes);
    if (before != baseline || editorText != before || anchor(before) < 0) {
      _expire();
      return null;
    }
    final after = applyTo(before);
    final bom = bytes.length >= 3 &&
        bytes[0] == 239 &&
        bytes[1] == 187 &&
        bytes[2] == 191;
    final temp = file.parent.createTempSync('.document-edit-');
    final staged = File.fromUri(temp.uri.resolve('content'));
    try {
      staged.writeAsBytesSync([
        if (bom) ...[239, 187, 191],
        ...utf8.encode(after)
      ], flush: true);
      if (file.readAsStringSync() != before) {
        _expire();
        return null;
      }
      staged.renameSync(file.path);
    } finally {
      if (staged.existsSync()) staged.deleteSync();
      temp.deleteSync();
    }
    return completeConfirmed(before, after, siblings);
  }

  ({String text, int start, int end}) completeConfirmed(
      String before, String after, List<DocumentEdit> siblings) {
    final start = startIn(before);
    status = '已应用';
    baseline = null;
    final end = op == EditOperation.delete || op == EditOperation.replace
        ? start + original.length
        : start;
    for (final other in siblings) {
      if (other.status != '待确认' || other.baseline != before) continue;
      final at = other.anchor(before);
      final expected = at >= end ? at + after.length - before.length : at;
      if (other.selectedOffset != null) {
        if (at < end && at + other.original.length > start) {
          other._expire();
          continue;
        }
        other.selectedOffset = expected;
      }
      if (expected >= 0 && other.anchor(after) == expected) {
        other.baseline = after;
        other.line = other.lineIn(after);
      } else {
        other._expire();
      }
    }
    return (text: after, start: start, end: start + replacement.length);
  }

  void _expire() {
    status = '原文已变化，请重新发起修改';
    baseline = null;
  }

  Map<String, dynamic> toJson() => {
        'path': path,
        'op': op.name,
        'old': original,
        'new': replacement,
        'line': line,
        if (selectedOffset != null) 'selectedOffset': selectedOffset,
        if (cloudDocumentId != null) 'cloudDocumentId': cloudDocumentId,
        if (cloudVersion != null) 'cloudVersion': cloudVersion,
        'status': status
      };

  factory DocumentEdit.fromJson(Map<String, dynamic> data, String? baseline) =>
      DocumentEdit(
          data['path'],
          EditOperation.values.byName(data['op']),
          data['old'],
          data['new'],
          data['line'],
          data['status'] == '待确认' ? baseline : null,
          data['status'] == '待确认' && baseline == null
              ? '已过期，请重新发起修改'
              : data['status'])
        ..selectedOffset = data['selectedOffset'] as int?
        ..cloudDocumentId = data['cloudDocumentId'] as String?
        ..cloudVersion = data['cloudVersion'] as int?;
}
