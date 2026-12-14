import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;

import '../workspace_icons.dart';
import '../models/knowledge_base.dart';
import '../theme.dart';

enum KbEntryKind {
  document('知识文档', WorkspaceIcons.document),
  folder('文件夹', WorkspaceIcons.folderPlus);

  const KbEntryKind(this.label, this.icon);
  final String label;
  final IconData icon;
}

class KbCreateMenu extends StatelessWidget {
  const KbCreateMenu(
      {super.key, required this.location, required this.onCreate, this.allowFolders = true});
  final String location;
  final ValueChanged<KbEntryKind> onCreate;
  final bool allowFolders;

  @override
  Widget build(BuildContext context) => PopupMenuButton<KbEntryKind>(
        tooltip: '在$location中新建',
        position: PopupMenuPosition.under,
        padding: EdgeInsets.zero,
        child: const SizedBox.square(
            dimension: 28,
            child: Icon(WorkspaceIcons.plus, size: 17, color: AppTheme.inkMuted)),
        onSelected: onCreate,
        itemBuilder: (_) => [
          for (final kind in KbEntryKind.values.where((kind) => allowFolders || kind != KbEntryKind.folder))
            PopupMenuItem(
                value: kind,
                height: 38,
                child: Row(children: [
                  Icon(kind.icon, size: 17, color: AppTheme.inkMuted),
                  const SizedBox(width: 10),
                  Text('新建${kind.label}', style: AppTheme.subhead),
                ])),
        ],
      );
}

class KbCreateDialog extends StatefulWidget {
  const KbCreateDialog(
      {super.key,
      required this.kb,
      required this.parent,
      required this.kind,
      required this.onCreate});
  final KnowledgeBase kb;
  final String parent;
  final KbEntryKind kind;
  final Future<String> Function(String name) onCreate;

  @override
  State<KbCreateDialog> createState() => _KbCreateDialogState();
}

class _KbCreateDialogState extends State<KbCreateDialog> {
  String _name = '';
  String? _error;
  bool _busy = false;

  Future<void> _submit() async {
    if (_busy || _name.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final path = await widget.onCreate(_name);
      if (mounted) Navigator.pop(context, path);
    } on FormatException catch (e) {
      if (mounted)
        setState(() {
          _busy = false;
          _error = e.message;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          _busy = false;
          _error = '创建失败：$e';
        });
    }
  }

  @override
  Widget build(BuildContext context) {
    final kind = widget.kind;
    final relative = widget.kb.cloudAgentId == null
        ? p.relative(widget.parent, from: widget.kb.rootPath)
        : p.posix.relative(widget.parent, from: widget.kb.rootPath);
    final location = [
      kbDisplayName(widget.kb.name),
      if (relative != '.') ...p.posix.split(relative.replaceAll('\\', '/'))
    ].join(' / ');
    return PopScope(
        canPop: !_busy,
        child: AlertDialog(
          title: Text('新建${kind.label}', style: AppTheme.title1),
          content: SizedBox(
              width: 340,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    const Icon(WorkspaceIcons.folder,
                        size: 15, color: AppTheme.inkFaint),
                    const SizedBox(width: 6),
                    Expanded(
                        child: Tooltip(
                            message: widget.parent,
                            child: Text(location,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: AppTheme.caption))),
                  ]),
                  const SizedBox(height: 18),
                  TextField(
                      autofocus: true,
                      readOnly: _busy,
                      maxLines: 1,
                      decoration: InputDecoration(
                          labelText: '${kind.label}名称',
                          suffixText:
                              kind == KbEntryKind.document ? '.md' : null,
                          errorText: _error,
                          errorMaxLines: 3,
                          border: const OutlineInputBorder()),
                      onChanged: (s) => setState(() {
                            _name = s;
                            _error = null;
                          }),
                      onSubmitted: (_) => _submit()),
                ],
              )),
          actions: [
            TextButton(
                onPressed: _busy ? null : () => Navigator.pop(context),
                child: const Text('取消')),
            FilledButton(
                onPressed: _busy || _name.trim().isEmpty ? null : _submit,
                child: const Text('创建')),
          ],
        ));
  }
}
