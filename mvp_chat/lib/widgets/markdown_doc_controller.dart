import 'package:flutter/foundation.dart';
import '../models/document_edit.dart';

/// 所见即所得 Markdown 编辑器与 Flutter 宿主之间的状态桥。
/// 底层仍以 Markdown 源码为唯一真相。
class MarkdownDocController extends ChangeNotifier {
  MarkdownDocController({String text = ''}) : _text = text;

  String _text;
  int _caretOffset = 0;
  bool _canUndo = false;
  bool _canRedo = false;
  bool _ready = false;
  MarkdownDocHost? _host;
  var _syncingFromHost = false;

  String get text => _text;
  int get caretOffset => _caretOffset;
  bool get canUndo => _canUndo;
  bool get canRedo => _canRedo;
  bool get ready => _ready;
  (int, int)? mark;
  DocumentRange? selection;
  void Function(DocumentRange?, {String? preview})? onSelection;
  void syncSelection(DocumentRange? value) {
    if (value == selection) return;
    selection = value;
    _host?.showSelection(value);
  }

  void attachHost(MarkdownDocHost host) {
    _host = host;
  }

  void detachHost(MarkdownDocHost host) {
    if (identical(_host, host)) _host = null;
  }

  void markReady() {
    if (_ready) return;
    _ready = true;
    notifyListeners();
  }

  void applyHostChange({
    required String text,
    required int offset,
    bool canUndo = false,
    bool canRedo = false,
  }) {
    _syncingFromHost = true;
    final changed =
        _text != text ||
        _caretOffset != offset ||
        _canUndo != canUndo ||
        _canRedo != canRedo;
    if (_text != text) mark = null;
    _text = text;
    _caretOffset = offset.clamp(0, text.length);
    _canUndo = canUndo;
    _canRedo = canRedo;
    _syncingFromHost = false;
    if (changed) notifyListeners();
  }

  void setText(String text, {(int, int)? highlight}) {
    final changed = _text != text;
    mark = highlight;
    _text = text;
    _caretOffset = highlight?.$1 ?? _caretOffset.clamp(0, text.length);
    if (changed) notifyListeners();
    if (!_syncingFromHost) _host?.setText(text);
  }

  void jumpTo(int offset) {
    final pos = offset.clamp(0, _text.length);
    _caretOffset = pos;
    notifyListeners();
    _host?.jumpTo(pos);
  }

  void focus() => _host?.focus();
  void undo() => _host?.undo();
  void redo() => _host?.redo();
  void bold() => _host?.bold();
  void italic() => _host?.italic();
  void unorderedList() => _host?.unorderedList();
  void orderedList() => _host?.orderedList();
  void link() => _host?.link();
  void image() => _host?.image();
  void table() => _host?.table();
  void horizontalRule() => _host?.horizontalRule();
  void heading(int level) => _host?.heading(level);
  void blockquote() => _host?.blockquote();
  void fencedCode() => _host?.fencedCode();
}

abstract class MarkdownDocHost {
  void showSelection(DocumentRange? value);
  void setText(String text);
  void jumpTo(int offset);
  void focus();
  void undo();
  void redo();
  void bold();
  void italic();
  void unorderedList();
  void orderedList();
  void link();
  void image();
  void table();
  void horizontalRule();
  void heading(int level);
  void blockquote();
  void fencedCode();
}
