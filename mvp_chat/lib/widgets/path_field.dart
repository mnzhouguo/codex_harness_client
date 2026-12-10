import 'dart:io';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../theme.dart';

enum PathPickMode { directory, file }

String _stripTrailingSep(String path) {
  var out = path.trim();
  while (out.length > 3 && (out.endsWith('\\') || out.endsWith('/'))) {
    out = out.substring(0, out.length - 1);
  }
  return out;
}

/// 路径输入 +「浏览」选择本机目录或文件（Windows 原生对话框）。
class PathField extends StatelessWidget {
  const PathField({
    super.key,
    required this.controller,
    required this.mode,
    this.label,
    this.helper,
    this.hint,
    this.fileExtensions,
    this.dialogTitle,
  });

  final TextEditingController controller;
  final PathPickMode mode;
  final String? label;
  final String? helper;
  final String? hint;
  final List<String>? fileExtensions;
  final String? dialogTitle;

  Future<void> _browse(BuildContext context) async {
    if (!Platform.isWindows) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('当前仅支持 Windows 路径选择')),
      );
      return;
    }

    final title = (dialogTitle ??
            (mode == PathPickMode.directory ? '选择目录' : '选择文件'))
        .replaceAll("'", "''");

    late final String script;
    if (mode == PathPickMode.directory) {
      script = '''
Add-Type -AssemblyName System.Windows.Forms
\$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
\$dialog.Description = '$title'
\$dialog.ShowNewFolderButton = \$true
if (\$dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output \$dialog.SelectedPath
}
''';
    } else {
      final exts = fileExtensions ?? const <String>[];
      final filter = exts.isEmpty
          ? 'All files (*.*)|*.*'
          : '${exts.map((e) => '*.$e').join(';')}|${exts.map((e) => '*.$e').join(';')}|All files (*.*)|*.*';
      script = '''
Add-Type -AssemblyName System.Windows.Forms
\$dialog = New-Object System.Windows.Forms.OpenFileDialog
\$dialog.Title = '$title'
\$dialog.Filter = '$filter'
if (\$dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output \$dialog.FileName
}
''';
    }

    final result = await Process.run(
      'powershell',
      ['-NoProfile', '-STA', '-Command', script],
      runInShell: false,
    );
    final path = (result.stdout as String).trim();
    if (path.isEmpty) return;
    controller.text =
        mode == PathPickMode.directory ? _stripTrailingSep(path) : path;
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (label != null) ...[
          Text(
            label!,
            style: AppTheme.subhead.copyWith(
              fontWeight: FontWeight.w600,
              color: AppTheme.ink,
            ),
          ),
          const SizedBox(height: 6),
        ],
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              child: TextField(
                controller: controller,
                style: AppTheme.mono.copyWith(fontSize: 12.5),
                decoration: InputDecoration(
                  hintText: hint,
                  hintStyle: AppTheme.mono.copyWith(
                    fontSize: 12.5,
                    color: AppTheme.inkSubtle,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            SizedBox(
              height: 38,
              child: OutlinedButton.icon(
                onPressed: () => _browse(context),
                icon: const Icon(CupertinoIcons.folder, size: 14),
                label: const Text('浏览'),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size(0, 38),
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                ),
              ),
            ),
          ],
        ),
        if (helper != null) ...[
          const SizedBox(height: 5),
          Text(helper!, style: AppTheme.footnote),
        ],
      ],
    );
  }
}
