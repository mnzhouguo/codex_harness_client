import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:webview_windows/webview_windows.dart';

import '../theme.dart';
import '../models/document_edit.dart';
import 'markdown_doc_controller.dart';

/// 所见即所得 Markdown 编辑器（Windows WebView2 + Vditor）。
class MarkdownWysiwygEditor extends StatefulWidget {
  const MarkdownWysiwygEditor({
    super.key,
    required this.controller,
    required this.onSelectionAction,
    this.usePlainFallback = false,
  });

  final MarkdownDocController controller;
  final ValueChanged<String> onSelectionAction;

  /// Widget 测试无法跑 WebView2 时使用 TextField 回退。
  final bool usePlainFallback;

  @override
  State<MarkdownWysiwygEditor> createState() => _MarkdownWysiwygEditorState();
}

class _MarkdownWysiwygEditorState extends State<MarkdownWysiwygEditor> {
  @override
  Widget build(BuildContext context) {
    if (widget.usePlainFallback || kIsWeb || !Platform.isWindows) {
      return _PlainMarkdownFallback(
        key: const Key('markdown-wysiwyg-fallback'),
        controller: widget.controller,
        onSelectionAction: widget.onSelectionAction,
      );
    }
    return _WebMarkdownWysiwyg(
      key: ValueKey((
        'document-edits-v1', View.of(context).display.size,
        MediaQuery.devicePixelRatioOf(context)
      )),
      controller: widget.controller,
      onSelectionAction: widget.onSelectionAction,
    );
  }
}

class _WebMarkdownWysiwyg extends StatefulWidget {
  const _WebMarkdownWysiwyg({super.key, required this.controller, required this.onSelectionAction});

  final MarkdownDocController controller;
  final ValueChanged<String> onSelectionAction;

  @override
  State<_WebMarkdownWysiwyg> createState() => _WebMarkdownWysiwygState();
}

class _WebMarkdownWysiwygState extends State<_WebMarkdownWysiwyg>
    implements MarkdownDocHost {
  final WebviewController _web = WebviewController();
  static const _pageUrl = 'https://md.local/index.html?version=document-selection-actions-1';
  var _ready = false;
  int _documentVersion = 0;
  var _initialized = false;
  Size? _pageSize;

  void _fitPage() {
    final size = _pageSize;
    if (size == null) return;
    _run(
        "void Object.assign(document.body.style, {width: '${size.width}px', height: '${size.height}px'})");
  }

  @override
  void initState() {
    super.initState();
    widget.controller.attachHost(this);
    _init();
  }

  Future<void> _init() async {
    try {
      await _web.initialize();
      await _web.setBackgroundColor(AppTheme.paper);
      _web.webMessage.listen(_onBridgeMessage);

      final assetsDir = p.join(
        p.dirname(Platform.resolvedExecutable),
        'data',
        'flutter_assets',
        'assets',
        'md_wysiwyg',
      );
      await _web.addVirtualHostNameMapping(
        'md.local',
        assetsDir,
        WebviewHostResourceAccessKind.allow,
      );
      await _web.loadUrl(_pageUrl);
      if (!mounted) return;
      setState(() => _initialized = true);
    } catch (error) {
      debugPrint('Markdown WYSIWYG WebView init failed: $error');
    }
  }

  @override
  void reassemble() {
    super.reassemble();
    _run('if (location.href !== ${_jsString(_pageUrl)}) location.replace(${_jsString(_pageUrl)})');
  }

  @override
  void didUpdateWidget(covariant _WebMarkdownWysiwyg oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.detachHost(this);
      widget.controller.attachHost(this);
      if (_ready) setText(widget.controller.text);
    }
  }

  @override
  void dispose() {
    widget.controller.detachHost(this);
    _web.dispose();
    super.dispose();
  }

  void _onBridgeMessage(dynamic raw) {
    if (!mounted) return;
    final text = raw is String ? raw : raw?.toString() ?? '';
    Map<String, dynamic>? data;
    try {
      data = jsonDecode(text) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    final type = data['type'] as String?;
    if (type == 'ready') {
      _ready = true;
      _fitPage();
      widget.controller.markReady();
      setText(widget.controller.text);
      return;
    }
    if (type == 'selection' && data['version'] == _documentVersion) {
      final start = data['start'], end = data['end'];
      if (start == null) {
        widget.controller.onSelection?.call(null);
      } else if (start is int && end is int && start >= 0 && end <= widget.controller.text.length &&
          start < end && widget.controller.text.substring(start, end) == data['excerpt']) {
        widget.controller.onSelection?.call((start: start, end: end), preview: data['preview'] as String?);
      }
    }
    if (type == 'selectionAction' && data['version'] == _documentVersion) {
      final start = data['start'], end = data['end'], action = data['action'];
      final selection = widget.controller.selection;
      if (start is int && end is int && action is String &&
          const {'fact-check', 'expand', 'grammar'}.contains(action) &&
          selection?.start == start && selection?.end == end &&
          start >= 0 && end <= widget.controller.text.length && start < end &&
          widget.controller.text.substring(start, end) == data['excerpt']) {
        widget.onSelectionAction(action);
      }
    }
    if (type == 'change' && data['version'] == _documentVersion) {
      widget.controller.applyHostChange(
        text: data['text'] as String? ?? '',
        offset: (data['offset'] as num?)?.toInt() ?? 0,
        canUndo: data['canUndo'] as bool? ?? false,
        canRedo: data['canRedo'] as bool? ?? false,
      );
    }
  }

  Future<void> _run(String js) async {
    if (!_ready) return;
    try {
      await _web.executeScript(js);
    } catch (_) {}
  }

  String _jsString(String value) => jsonEncode(value);

  @override
  void setText(String text) {
    final mark = widget.controller.mark;
    final selection = widget.controller.selection;
    _run('window.mdEditor?.setText(${_jsString(text)}, ${mark?.$1}, ${mark?.$2}, ${++_documentVersion});'
        'window.mdEditor?.showSelection?.(${selection?.start}, ${selection?.end});');
  }

  @override
  void showSelection(DocumentRange? value) =>
      _run('window.mdEditor?.showSelection?.(${value?.start}, ${value?.end});');

  @override
  void jumpTo(int offset) =>
      _run('window.mdEditor && window.mdEditor.jumpTo($offset);');

  @override
  void focus() => _run('window.mdEditor && window.mdEditor.focus();');

  @override
  void undo() => _run('window.mdEditor && window.mdEditor.undo();');

  @override
  void redo() => _run('window.mdEditor && window.mdEditor.redo();');

  @override
  void bold() => _run('window.mdEditor && window.mdEditor.bold();');

  @override
  void italic() => _run('window.mdEditor && window.mdEditor.italic();');

  @override
  void unorderedList() =>
      _run('window.mdEditor && window.mdEditor.unorderedList();');

  @override
  void orderedList() =>
      _run('window.mdEditor && window.mdEditor.orderedList();');

  @override
  void link() => _run('window.mdEditor && window.mdEditor.link();');

  @override
  void image() => _run('window.mdEditor && window.mdEditor.image();');

  @override
  void table() => _run('window.mdEditor && window.mdEditor.table();');

  @override
  void horizontalRule() =>
      _run('window.mdEditor && window.mdEditor.horizontalRule();');

  @override
  void heading(int level) =>
      _run('window.mdEditor && window.mdEditor.heading($level);');

  @override
  void blockquote() =>
      _run('window.mdEditor && window.mdEditor.blockquote();');

  @override
  void fencedCode() =>
      _run('window.mdEditor && window.mdEditor.fencedCode();');

  @override
  Widget build(BuildContext context) {
    if (!_initialized) {
      return const ColoredBox(
        color: AppTheme.paper,
        child: Center(
          child: SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }
    final scale = MediaQuery.devicePixelRatioOf(context);
    return LayoutBuilder(builder: (context, bounds) {
      if (_pageSize != bounds.biggest) {
        _pageSize = bounds.biggest;
        _fitPage();
      }
      // Keep the native texture at a stable pixel density while the document reflows.
      final surface = View.of(context).display.size / scale;
      return ClipRect(
          child: OverflowBox(
        alignment: Alignment.topLeft,
        minWidth: surface.width,
        maxWidth: surface.width,
        minHeight: surface.height,
        maxHeight: surface.height,
        child: Webview(_web,
            width: surface.width, height: surface.height, scaleFactor: scale),
      ));
    });
  }
}

class _PlainMarkdownFallback extends StatefulWidget {
  const _PlainMarkdownFallback({super.key, required this.controller, required this.onSelectionAction});

  final MarkdownDocController controller;
  final ValueChanged<String> onSelectionAction;

  @override
  State<_PlainMarkdownFallback> createState() => _PlainMarkdownFallbackState();
}

class _PlainMarkdownFallbackState extends State<_PlainMarkdownFallback>
    implements MarkdownDocHost {
  late final TextEditingController _text;
  late final FocusNode _focus;
  final List<String> _undo = [];
  final List<String> _redo = [];
  var _syncing = false;

  @override
  void initState() {
    super.initState();
    _text = TextEditingController(text: widget.controller.text);
    _focus = FocusNode();
    widget.controller.attachHost(this);
    _text.addListener(_onText);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      setText(widget.controller.text);
      widget.controller.markReady();
      widget.controller.applyHostChange(
        text: _text.text,
        offset: _text.selection.extentOffset.clamp(0, _text.text.length),
      );
    });
  }

  @override
  void dispose() {
    widget.controller.detachHost(this);
    _text.removeListener(_onText);
    _text.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _onText() {
    if (_syncing) return;
    widget.controller.applyHostChange(
      text: _text.text,
      offset: _text.selection.isValid
          ? _text.selection.extentOffset.clamp(0, _text.text.length)
          : _text.text.length,
      canUndo: _undo.isNotEmpty,
      canRedo: _redo.isNotEmpty,
    );
    final range = _text.selection;
    if (_focus.hasFocus) widget.controller.onSelection?.call(
      range.isValid && !range.isCollapsed ? (start: range.start, end: range.end) : null);
  }

  @override
  void showSelection(DocumentRange? value) {
    _syncing = true;
    if (value != null) {
      _text.selection = TextSelection(baseOffset: value.start, extentOffset: value.end);
    } else if (!_text.selection.isCollapsed) {
      _text.selection = TextSelection.collapsed(offset: _text.selection.end);
    }
    _syncing = false;
  }

  void _pushUndo() {
    _undo.add(_text.text);
    if (_undo.length > 100) _undo.removeAt(0);
    _redo.clear();
  }

  void _replace(String next, {int? offset}) {
    _pushUndo();
    _syncing = true;
    _text.value = TextEditingValue(
      text: next,
      selection: TextSelection.collapsed(
        offset: (offset ?? next.length).clamp(0, next.length),
      ),
    );
    _syncing = false;
    _onText();
  }

  void _wrap(String left, String right) {
    final sel = _text.selection;
    final start = sel.start.clamp(0, _text.text.length);
    final end = sel.end.clamp(0, _text.text.length);
    final selected = _text.text.substring(start, end);
    final insert =
        selected.isEmpty ? '$left$right' : '$left$selected$right';
    final next = _text.text.replaceRange(start, end, insert);
    _replace(
      next,
      offset: selected.isEmpty ? start + left.length : start + insert.length,
    );
  }

  @override
  void setText(String text) {
    final mark = widget.controller.mark;
    if (_text.text == text && mark == null) return;
    _syncing = true;
    _text.value = TextEditingValue(
      text: text,
      selection: mark != null ? TextSelection(baseOffset: mark.$1, extentOffset: mark.$2) : TextSelection.collapsed(
        offset: _text.selection.extentOffset.clamp(0, text.length),
      ),
    );
    _syncing = false;
    if (mark != null) _focus.requestFocus();
  }

  @override
  void jumpTo(int offset) {
    final pos = offset.clamp(0, _text.text.length);
    _text.selection = TextSelection.collapsed(offset: pos);
    _focus.requestFocus();
    _onText();
  }

  @override
  void focus() => _focus.requestFocus();

  @override
  void undo() {
    if (_undo.isEmpty) return;
    _redo.add(_text.text);
    final prev = _undo.removeLast();
    _syncing = true;
    _text.value = TextEditingValue(
      text: prev,
      selection: TextSelection.collapsed(offset: prev.length),
    );
    _syncing = false;
    _onText();
  }

  @override
  void redo() {
    if (_redo.isEmpty) return;
    _undo.add(_text.text);
    final next = _redo.removeLast();
    _syncing = true;
    _text.value = TextEditingValue(
      text: next,
      selection: TextSelection.collapsed(offset: next.length),
    );
    _syncing = false;
    _onText();
  }

  @override
  void bold() => _wrap('**', '**');

  @override
  void italic() => _wrap('*', '*');

  @override
  void unorderedList() {
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, '\n- '), offset: o + 3);
  }

  @override
  void orderedList() {
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, '\n1. '), offset: o + 4);
  }

  @override
  void link() => _wrap('[', '](url)');

  @override
  void image() {
    final sel = _text.selection;
    final start = sel.start.clamp(0, _text.text.length);
    final end = sel.end.clamp(0, _text.text.length);
    final selected = _text.text.substring(start, end);
    final snippet = selected.isEmpty ? '![说明](path)' : '![$selected](path)';
    _replace(
      _text.text.replaceRange(start, end, snippet),
      offset: start + snippet.length,
    );
  }

  @override
  void table() {
    const table = '\n| 列1 | 列2 |\n| --- | --- |\n|  |  |\n';
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, table), offset: o + 1);
  }

  @override
  void horizontalRule() {
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, '\n\n---\n\n'), offset: o + 6);
  }

  @override
  void heading(int level) {
    final n = level.clamp(1, 6);
    final prefix = '${'#' * n} ';
    final text = _text.text;
    final caret = _text.selection.extentOffset.clamp(0, text.length);
    final lineStart = text.lastIndexOf('\n', caret == 0 ? 0 : caret - 1) + 1;
    final lineEnd = text.indexOf('\n', caret);
    final end = lineEnd < 0 ? text.length : lineEnd;
    final line =
        text.substring(lineStart, end).replaceFirst(RegExp(r'^#{1,6}\s+'), '');
    _replace(
      text.replaceRange(lineStart, end, '$prefix$line'),
      offset: lineStart + prefix.length + line.length,
    );
  }

  @override
  void blockquote() {
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, '\n> '), offset: o + 3);
  }

  @override
  void fencedCode() {
    final o = _text.selection.extentOffset.clamp(0, _text.text.length);
    _replace(_text.text.replaceRange(o, o, '\n```\n\n```\n'), offset: o + 5);
  }

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: _text,
      focusNode: _focus,
      contextMenuBuilder: (context, editable) {
        final range = _text.selection;
        final baseline = _text.text;
        final actions = <ContextMenuButtonItem>[];
        if (range.isValid && !range.isCollapsed) {
          for (final entry in const [
            ('事实核验', 'fact-check'),
            ('扩写', 'expand'),
            ('语法打磨', 'grammar'),
          ]) {
            actions.add(ContextMenuButtonItem(
              label: entry.$1,
              onPressed: () {
                ContextMenuController.removeAny();
                final selection = widget.controller.selection;
                if (_text.text == baseline && selection?.start == range.start &&
                    selection?.end == range.end) {
                  widget.onSelectionAction(entry.$2);
                }
              },
            ));
          }
        }
        return AdaptiveTextSelectionToolbar.buttonItems(
          anchors: editable.contextMenuAnchors,
          buttonItems: [...actions, ...editable.contextMenuButtonItems],
        );
      },
      maxLines: null,
      expands: true,
      keyboardType: TextInputType.multiline,
      textAlignVertical: TextAlignVertical.top,
      cursorColor: AppTheme.accent,
      style: AppTheme.body.copyWith(fontSize: 16, height: 1.7),
      decoration: const InputDecoration(
        border: InputBorder.none,
        contentPadding: EdgeInsets.fromLTRB(36, 28, 36, 72),
      ),
    );
  }
}
