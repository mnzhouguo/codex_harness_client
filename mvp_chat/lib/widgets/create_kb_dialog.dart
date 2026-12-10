import 'dart:io';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;

import '../theme.dart';
import 'path_field.dart';
import 'studio_chrome.dart';

class CreateKbResult {
  const CreateKbResult({required this.name, required this.path});
  final String name;
  final String path;
}

Future<CreateKbResult?> showCreateKbDialog(BuildContext context) {
  return showDialog<CreateKbResult>(
    context: context,
    barrierColor: const Color(0x520F172A),
    builder: (ctx) => const _CreateKbDialog(),
  );
}

String normalizeFsPath(String raw) {
  var path = raw.trim();
  if (path.isEmpty) return path;
  while (path.length > 3 && (path.endsWith('\\') || path.endsWith('/'))) {
    path = path.substring(0, path.length - 1);
  }
  return path;
}

class _CreateKbDialog extends StatefulWidget {
  const _CreateKbDialog();

  @override
  State<_CreateKbDialog> createState() => _CreateKbDialogState();
}

class _CreateKbDialogState extends State<_CreateKbDialog> {
  final _nameCtrl = TextEditingController();
  final _pathCtrl = TextEditingController();
  String? _error;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _pathCtrl.addListener(_onPathChanged);
  }

  void _onPathChanged() {
    if (_nameCtrl.text.trim().isEmpty && _pathCtrl.text.trim().isNotEmpty) {
      final base = p.basename(normalizeFsPath(_pathCtrl.text));
      if (base.isNotEmpty) {
        setState(() => _nameCtrl.text = base);
      }
    }
  }

  Future<void> _submit() async {
    if (_submitting) return;
    final name = _nameCtrl.text.trim();
    final path = normalizeFsPath(_pathCtrl.text);

    if (name.isEmpty) {
      setState(() => _error = '请填写知识库名称');
      return;
    }
    if (path.isEmpty) {
      setState(() => _error = '请选择或填写本地目录路径');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final dir = Directory(path);
      if (!await dir.exists()) {
        setState(() {
          _error = '目录不存在：$path';
          _submitting = false;
        });
        return;
      }
      if (!mounted) return;
      Navigator.of(context).pop(CreateKbResult(name: name, path: path));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '无法访问目录：$e';
        _submitting = false;
      });
    }
  }

  @override
  void dispose() {
    _pathCtrl.removeListener(_onPathChanged);
    _nameCtrl.dispose();
    _pathCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      key: const Key('studio-dialog-create-kb'),
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: Container(
        constraints: const BoxConstraints(maxWidth: 480),
        decoration: BoxDecoration(
          color: AppTheme.surface,
          borderRadius: BorderRadius.circular(AppTheme.radiusXl),
          boxShadow: AppTheme.popoverShadow,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 14, 14),
              child: Row(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: AppTheme.accentSoft,
                      borderRadius: BorderRadius.circular(AppTheme.radiusSm),
                      border: Border.all(color: AppTheme.accentBorder),
                    ),
                    alignment: Alignment.center,
                    child: const Icon(
                      CupertinoIcons.collections,
                      size: 15,
                      color: AppTheme.accent,
                    ),
                  ),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('创建知识库', style: AppTheme.title3),
                        SizedBox(height: 1),
                        Text(
                          '关联本机 Markdown 目录，可创建多个知识库随时切换',
                          style: AppTheme.footnote,
                        ),
                      ],
                    ),
                  ),
                  StudioIconButton(
                    tooltip: '关闭',
                    icon: CupertinoIcons.xmark,
                    size: 14,
                    onPressed: _submitting ? null : () => Navigator.pop(context),
                  ),
                ],
              ),
            ),
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '知识库名称',
                    style: AppTheme.subhead.copyWith(
                      fontWeight: FontWeight.w600,
                      color: AppTheme.ink,
                    ),
                  ),
                  const SizedBox(height: 6),
                  TextField(
                    controller: _nameCtrl,
                    autofocus: true,
                    style: AppTheme.callout,
                    decoration: const InputDecoration(
                      hintText: '例如：产品研发规范',
                    ),
                    onSubmitted: (_) => _submit(),
                  ),
                  const SizedBox(height: 16),
                  PathField(
                    controller: _pathCtrl,
                    mode: PathPickMode.directory,
                    label: '本地目录路径',
                    hint: r'D:\ai-space\knowledge\corp-kb',
                    helper: '仅作只读引用，不会修改知识库外的文件权限。',
                    dialogTitle: '选择知识库目录',
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                      decoration: BoxDecoration(
                        color: AppTheme.dangerSoft,
                        borderRadius: BorderRadius.circular(AppTheme.radiusMd),
                        border: Border.all(color: AppTheme.dangerBorder),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            CupertinoIcons.exclamationmark_circle,
                            size: 14,
                            color: AppTheme.danger,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              _error!,
                              style: AppTheme.footnote.copyWith(
                                color: AppTheme.danger,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 14),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  OutlinedButton(
                    onPressed:
                        _submitting ? null : () => Navigator.pop(context),
                    child: const Text('取消'),
                  ),
                  const SizedBox(width: 10),
                  FilledButton(
                    onPressed: _submitting ? null : _submit,
                    child: _submitting
                        ? const SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text('创建'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
