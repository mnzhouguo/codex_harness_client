import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:path/path.dart' as p;

import '../services/app_store.dart';
import '../services/file_delivery.dart';
import '../theme.dart';
import '../workspace_icons.dart';
import 'kb_settings_dialog.dart';

/// 右侧文件交付区：列表 + 预览/轻编辑（对话默认配套面）。
class FileDeliveryPane extends StatefulWidget {
  const FileDeliveryPane({
    super.key,
    required this.store,
    this.onOpenSettings,
  });

  final AppStore store;
  final VoidCallback? onOpenSettings;

  @override
  State<FileDeliveryPane> createState() => _FileDeliveryPaneState();
}

class _FileDeliveryPaneState extends State<FileDeliveryPane> {
  late final TextEditingController _editor;
  final _scroll = ScrollController();
  var _editing = false;
  String? _boundPath;
  var _syncing = false;
  var _autoOpening = false;

  AppStore get store => widget.store;

  @override
  void initState() {
    super.initState();
    _editor = TextEditingController(text: store.editorText);
    _boundPath = store.openFilePath;
    _editor.addListener(_onEdit);
    store.addListener(_syncFromStore);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _consumeFocusLine();
      _ensurePreview();
    });
  }

  @override
  void dispose() {
    store.removeListener(_syncFromStore);
    _editor.removeListener(_onEdit);
    _editor.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _onEdit() {
    if (_syncing || !_editing) return;
    store.updateEditorText(_editor.text);
  }

  void _syncFromStore() {
    if (!mounted) return;
    final pathChanged = _boundPath != store.openFilePath;
    if (pathChanged || (!_editing && _editor.text != store.editorText)) {
      _syncing = true;
      _boundPath = store.openFilePath;
      _editor.text = store.editorText;
      _syncing = false;
      if (pathChanged) _editing = false;
      setState(() {});
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _consumeFocusLine();
        _ensurePreview();
      });
    } else {
      setState(() {});
      WidgetsBinding.instance.addPostFrameCallback((_) => _ensurePreview());
    }
  }

  Future<void> _ensurePreview() async {
    if (!mounted || _autoOpening) return;
    if (store.openFilePath != null) return;
    final files = store.deliveredFiles();
    if (files.isEmpty) return;
    _autoOpening = true;
    try {
      await store.openDeliveredPath(files.first.path, line: files.first.line);
    } finally {
      _autoOpening = false;
    }
  }

  void _consumeFocusLine() {
    final line = store.deliveryFocusLine;
    if (line == null || line < 1 || !_scroll.hasClients) return;
    store.deliveryFocusLine = null;
    final offset =
        ((line - 1) * 22.0).clamp(0.0, _scroll.position.maxScrollExtent);
    _scroll.jumpTo(offset);
  }

  Future<void> _pickLocalFile() async {
    final cwd = store.workDirectory.trim();
    if (cwd.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('请先在设置中指定工作目录')),
      );
      return;
    }
    final controller = TextEditingController();
    final path = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('打开工作区文件'),
        content: TextField(
          controller: controller,
          decoration: InputDecoration(
            hintText: '相对路径，如 weather.md',
            helperText: cwd,
          ),
          autofocus: true,
          onSubmitted: (v) => Navigator.pop(context, v.trim()),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('取消')),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text.trim()),
            child: const Text('打开'),
          ),
        ],
      ),
    );
    if (path == null || path.isEmpty) return;
    await store.openDeliveredPath(path);
  }

  @override
  Widget build(BuildContext context) {
    final files = store.deliveredFiles();
    final open = store.openFilePath;
    final isMd = open != null &&
        (open.toLowerCase().endsWith('.md') ||
            open.toLowerCase().endsWith('.markdown'));

    return ColoredBox(
      color: const Color(0xFFF7F8FA),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _DeliveryHeader(
            store: store,
            onOpenSettings: widget.onOpenSettings,
            onPickFile: _pickLocalFile,
            editing: _editing,
            onToggleEdit: open == null
                ? null
                : () => setState(() => _editing = !_editing),
            onSave: store.editorDirty
                ? () async {
                    try {
                      await store.saveOpenFile();
                    } catch (e) {
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('保存失败：$e')),
                        );
                      }
                    }
                  }
                : null,
          ),
          Container(
            width: double.infinity,
            color: AppTheme.accentSoft,
            padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
            child: Text(
              files.isEmpty
                  ? '等待 Agent 交付文件 · 写到工作区后会出现在下方列表'
                  : '本对话交付 ${files.length} 个文件',
              style: AppTheme.caption.copyWith(
                color: AppTheme.accent,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          SizedBox(
            height: files.isEmpty
                ? 88
                : (files.length * 44.0).clamp(88.0, 200.0),
            child: files.isEmpty
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                    child: Text(
                      '对话中要求「输出 / 保存 md」时，Agent 应直接写入工作目录；完成后点列表即可预览。',
                      style: AppTheme.caption.copyWith(height: 1.5),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    itemCount: files.length,
                    itemBuilder: (context, index) {
                      final file = files[index];
                      final selected =
                          open != null && p.equals(open, file.path);
                      return Material(
                        color: selected ? Colors.white : Colors.transparent,
                        child: InkWell(
                          onTap: () => store.openDeliveredPath(
                            file.path,
                            line: file.line,
                          ),
                          child: Container(
                            padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                            decoration: BoxDecoration(
                              border: Border(
                                left: BorderSide(
                                  width: 3,
                                  color: selected
                                      ? AppTheme.accent
                                      : Colors.transparent,
                                ),
                              ),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  _sourceIcon(file.source),
                                  size: 15,
                                  color: selected
                                      ? AppTheme.accent
                                      : AppTheme.inkMuted,
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        file.basename,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: AppTheme.callout.copyWith(
                                          fontSize: 13.5,
                                          fontWeight: selected
                                              ? FontWeight.w700
                                              : FontWeight.w500,
                                        ),
                                      ),
                                      Text(
                                        _sourceLabel(file.source),
                                        style: AppTheme.caption.copyWith(
                                          fontSize: 11,
                                          color: AppTheme.inkFaint,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                if (file.line != null)
                                  Text(
                                    'L${file.line}',
                                    style: AppTheme.caption.copyWith(
                                      fontSize: 11,
                                      color: AppTheme.inkFaint,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
          const Divider(height: 1),
          if (store.kbError != null && store.kbError!.trim().isNotEmpty)
            Material(
              color: AppTheme.dangerSoft,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
                child: Text(
                  store.kbError!,
                  style: AppTheme.caption.copyWith(color: AppTheme.danger),
                ),
              ),
            ),
          Expanded(
            child: ColoredBox(
              color: Colors.white,
              child: open == null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          files.isEmpty
                              ? '交付预览区\nAgent 写入文件后将在此打开'
                              : '正在打开 ${files.first.basename}…',
                          textAlign: TextAlign.center,
                          style: AppTheme.caption.copyWith(height: 1.6),
                        ),
                      ),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Padding(
                          padding: const EdgeInsets.fromLTRB(14, 10, 8, 6),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  open,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: AppTheme.caption
                                      .copyWith(fontSize: 11.5),
                                ),
                              ),
                              if (store.editorDirty)
                                Text(
                                  '未保存',
                                  style: AppTheme.caption
                                      .copyWith(color: AppTheme.warn),
                                ),
                              IconButton(
                                tooltip: '在资源管理器中显示',
                                icon: const Icon(Icons.folder_open, size: 16),
                                onPressed: () async {
                                  if (Platform.isWindows) {
                                    await Process.start(
                                        'explorer', ['/select,', open]);
                                  }
                                },
                              ),
                              IconButton(
                                tooltip: '复制路径',
                                icon:
                                    const Icon(WorkspaceIcons.copy, size: 15),
                                onPressed: () async {
                                  await Clipboard.setData(
                                      ClipboardData(text: open));
                                },
                              ),
                            ],
                          ),
                        ),
                        Expanded(
                          child: _editing
                              ? Padding(
                                  padding:
                                      const EdgeInsets.fromLTRB(12, 0, 12, 12),
                                  child: TextField(
                                    controller: _editor,
                                    maxLines: null,
                                    expands: true,
                                    textAlignVertical: TextAlignVertical.top,
                                    style: AppTheme.mono.copyWith(
                                      fontSize: 13,
                                      height: 1.55,
                                    ),
                                    decoration: const InputDecoration(
                                      border: InputBorder.none,
                                      isCollapsed: true,
                                    ),
                                  ),
                                )
                              : Scrollbar(
                                  controller: _scroll,
                                  child: SingleChildScrollView(
                                    controller: _scroll,
                                    padding: const EdgeInsets.fromLTRB(
                                        16, 4, 16, 24),
                                    child: isMd
                                        ? MarkdownBody(
                                            data: store.editorText.isEmpty
                                                ? '_空文件_'
                                                : store.editorText,
                                            selectable: true,
                                            styleSheet: MarkdownStyleSheet(
                                              p: AppTheme.body.copyWith(
                                                fontSize: 14.5,
                                                height: 1.65,
                                              ),
                                            ),
                                          )
                                        : SelectableText(
                                            store.editorText.isEmpty
                                                ? '（空文件）'
                                                : store.editorText,
                                            style: AppTheme.mono.copyWith(
                                              fontSize: 12.5,
                                              height: 1.55,
                                            ),
                                          ),
                                  ),
                                ),
                        ),
                      ],
                    ),
            ),
          ),
        ],
      ),
    );
  }

  IconData _sourceIcon(DeliverySource source) => switch (source) {
        DeliverySource.fileChange => Icons.edit_outlined,
        DeliverySource.documentEdit => Icons.rate_review_outlined,
        DeliverySource.citation => Icons.link,
        DeliverySource.userOpen => Icons.insert_drive_file_outlined,
      };

  String _sourceLabel(DeliverySource source) => switch (source) {
        DeliverySource.fileChange => 'Agent 写入',
        DeliverySource.documentEdit => '改稿提案',
        DeliverySource.citation => '正文引用',
        DeliverySource.userOpen => '已打开',
      };
}

class _DeliveryHeader extends StatelessWidget {
  const _DeliveryHeader({
    required this.store,
    required this.onPickFile,
    this.onOpenSettings,
    this.editing = false,
    this.onToggleEdit,
    this.onSave,
  });

  final AppStore store;
  final VoidCallback onPickFile;
  final VoidCallback? onOpenSettings;
  final bool editing;
  final VoidCallback? onToggleEdit;
  final VoidCallback? onSave;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: Colors.white,
      child: SizedBox(
        height: 48,
        child: Row(
          children: [
            const SizedBox(width: 14),
            const Icon(WorkspaceIcons.fileDocument,
                size: 16, color: AppTheme.accent),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                store.openFilePath == null ? '文件交付' : store.openFileLabel,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTheme.headline.copyWith(fontSize: 15),
              ),
            ),
            IconButton(
              tooltip: '打开工作区文件',
              onPressed: onPickFile,
              icon: const Icon(Icons.file_open_outlined, size: 17),
            ),
            if (onToggleEdit != null)
              IconButton(
                tooltip: editing ? '预览' : '编辑',
                onPressed: onToggleEdit,
                icon: Icon(
                  editing ? Icons.visibility_outlined : Icons.edit_outlined,
                  size: 17,
                ),
              ),
            if (onSave != null)
              IconButton(
                tooltip: '保存',
                onPressed: onSave,
                icon: const Icon(Icons.save_outlined, size: 17),
              ),
            IconButton(
              tooltip: '知识库',
              onPressed: () => showKbSettingsDialog(context, store: store),
              icon: const Icon(Icons.menu_book_outlined, size: 17),
            ),
          ],
        ),
      ),
    );
  }
}
