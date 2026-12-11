import 'dart:io';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;

import '../models/knowledge_base.dart';
import '../services/app_store.dart';
import '../theme.dart';
import 'path_field.dart';
import 'studio_chrome.dart';

/// 知识库设置：左列表 / 右详情就地编辑，不再套第二层弹窗。
Future<void> showKbSettingsDialog(
  BuildContext context, {
  required AppStore store,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: const Color(0x520F172A),
    builder: (ctx) => _KbSettingsDialog(store: store),
  );
}

String _normalizeFsPath(String raw) {
  var path = raw.trim();
  if (path.isEmpty) return path;
  while (path.length > 3 && (path.endsWith('\\') || path.endsWith('/'))) {
    path = path.substring(0, path.length - 1);
  }
  return path;
}

class _KbSettingsDialog extends StatefulWidget {
  const _KbSettingsDialog({required this.store});

  final AppStore store;

  @override
  State<_KbSettingsDialog> createState() => _KbSettingsDialogState();
}

class _KbSettingsDialogState extends State<_KbSettingsDialog> {
  final _nameCtrl = TextEditingController();
  final _pathCtrl = TextEditingController();

  /// null = 新增模式；非空 = 编辑该 id。
  String? _editingId;
  String? _error;
  var _saving = false;
  var _autoNameFromPath = true;

  AppStore get store => widget.store;

  @override
  void initState() {
    super.initState();
    store.addListener(_onStore);
    _pathCtrl.addListener(_onPathChanged);
    final active = store.activeKb;
    if (active != null) {
      _loadKb(active);
    } else {
      _enterCreateMode(clear: false);
    }
  }

  @override
  void dispose() {
    store.removeListener(_onStore);
    _pathCtrl.removeListener(_onPathChanged);
    _nameCtrl.dispose();
    _pathCtrl.dispose();
    super.dispose();
  }

  void _onStore() {
    if (!mounted) return;
    if (_editingId != null &&
        !store.knowledgeBases.any((k) => k.id == _editingId)) {
      final next = store.activeKb;
      if (next != null) {
        _loadKb(next);
      } else {
        _enterCreateMode();
      }
      return;
    }
    setState(() {});
  }

  void _onPathChanged() {
    if (!_autoNameFromPath) return;
    final base = p.basename(_normalizeFsPath(_pathCtrl.text));
    if (base.isEmpty) return;
    _nameCtrl.text = base;
  }

  void _loadKb(KnowledgeBase kb) {
    _editingId = kb.id;
    _autoNameFromPath = false;
    _nameCtrl.text = kb.name;
    _pathCtrl.text = kb.rootPath;
    _error = null;
    setState(() {});
  }

  void _enterCreateMode({bool clear = true}) {
    _editingId = null;
    _autoNameFromPath = true;
    if (clear) {
      _nameCtrl.clear();
      _pathCtrl.clear();
    }
    _error = null;
    setState(() {});
  }

  Future<void> _save() async {
    if (_saving) return;
    final name = _nameCtrl.text.trim();
    final path = _normalizeFsPath(_pathCtrl.text);

    if (name.isEmpty) {
      setState(() => _error = '请填写知识库名称');
      return;
    }
    if (path.isEmpty) {
      setState(() => _error = '请选择或填写本地目录路径');
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });

    try {
      if (!await Directory(path).exists()) {
        setState(() {
          _error = '目录不存在：$path';
          _saving = false;
        });
        return;
      }

      if (_editingId == null) {
        await store.createKnowledgeBase(name: name, rootPath: path);
        final created = store.activeKb;
        if (created != null) _loadKb(created);
      } else {
        await store.updateKnowledgeBase(
          id: _editingId!,
          name: name,
          rootPath: path,
        );
        KnowledgeBase? updated;
        for (final k in store.knowledgeBases) {
          if (k.id == _editingId) {
            updated = k;
            break;
          }
        }
        if (updated != null) _loadKb(updated);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = '保存失败：$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _remove() async {
    final id = _editingId;
    if (id == null || _saving) return;
    final name = _nameCtrl.text.trim();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('移除知识库'),
        content: Text('确定从列表中移除「${name.isEmpty ? id : name}」？不会删除本地目录。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('移除'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await store.removeKnowledgeBase(id);
  }

  @override
  Widget build(BuildContext context) {
    final kbs = store.knowledgeBases;
    final creating = _editingId == null;

    return Dialog(
      key: const Key('studio-dialog-kb-settings'),
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: Container(
        constraints: const BoxConstraints(maxWidth: 720, maxHeight: 430),
        decoration: BoxDecoration(
          color: AppTheme.surface,
          borderRadius: BorderRadius.circular(AppTheme.radiusXl),
          boxShadow: AppTheme.popoverShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 14, 14),
              child: Row(
                children: [
                  const Expanded(child: Text('知识库管理', style: AppTheme.title3)),
                  StudioIconButton(
                    tooltip: '关闭',
                    icon: CupertinoIcons.xmark,
                    size: 14,
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
            ),
            const Divider(height: 1, thickness: 1, color: AppTheme.line),
            Expanded(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(
                    width: (MediaQuery.sizeOf(context).width * .28)
                        .clamp(104.0, 210.0),
                    child: ColoredBox(
                      color: AppTheme.filesRail,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Expanded(
                            child: kbs.isEmpty
                                ? Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Text(
                                      '尚未添加知识库',
                                      style: AppTheme.footnote.copyWith(
                                        color: AppTheme.inkMuted,
                                        height: 1.45,
                                      ),
                                    ),
                                  )
                                : ListView.builder(
                                    padding: const EdgeInsets.fromLTRB(
                                      8,
                                      10,
                                      8,
                                      8,
                                    ),
                                    itemCount: kbs.length,
                                    itemBuilder: (context, index) {
                                      final kb = kbs[index];
                                      final selected = kb.id == _editingId;
                                      final active = kb.id == store.activeKbId;
                                      return Padding(
                                        padding:
                                            const EdgeInsets.only(bottom: 4),
                                        child: Material(
                                          color: selected
                                              ? AppTheme.accentSoft
                                              : Colors.transparent,
                                          borderRadius: BorderRadius.circular(
                                            AppTheme.radiusSm,
                                          ),
                                          child: InkWell(
                                            borderRadius: BorderRadius.circular(
                                              AppTheme.radiusSm,
                                            ),
                                            onTap: () => _loadKb(kb),
                                            child: Padding(
                                              padding:
                                                  const EdgeInsets.fromLTRB(
                                                10,
                                                9,
                                                10,
                                                9,
                                              ),
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Row(
                                                    children: [
                                                      Expanded(
                                                        child: Text(
                                                          kbDisplayName(
                                                            kb.name,
                                                          ),
                                                          maxLines: 1,
                                                          overflow: TextOverflow
                                                              .ellipsis,
                                                          style: AppTheme
                                                              .subhead
                                                              .copyWith(
                                                            fontWeight: selected
                                                                ? FontWeight
                                                                    .w600
                                                                : FontWeight
                                                                    .w500,
                                                            color: selected
                                                                ? AppTheme
                                                                    .accent
                                                                : AppTheme.ink,
                                                          ),
                                                        ),
                                                      ),
                                                      if (active)
                                                        Text(
                                                          '当前',
                                                          style: AppTheme
                                                              .caption
                                                              .copyWith(
                                                            color:
                                                                AppTheme.accent,
                                                            fontWeight:
                                                                FontWeight.w600,
                                                          ),
                                                        ),
                                                    ],
                                                  ),
                                                  const SizedBox(height: 2),
                                                  Text(
                                                    kb.rootPath,
                                                    maxLines: 1,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: const TextStyle(
                                                      fontSize: 10.5,
                                                      color: AppTheme.inkFaint,
                                                      fontFamily:
                                                          AppTheme.monoFamily,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ),
                                        ),
                                      );
                                    },
                                  ),
                          ),
                          const Divider(
                            height: 1,
                            thickness: 1,
                            color: AppTheme.line,
                          ),
                          Padding(
                            padding: const EdgeInsets.all(10),
                            child: OutlinedButton.icon(
                              onPressed:
                                  _saving ? null : () => _enterCreateMode(),
                              icon: const Icon(CupertinoIcons.plus, size: 14),
                              label: const Text('新增知识库'),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const VerticalDivider(
                    width: 1,
                    thickness: 1,
                    color: AppTheme.line,
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            creating ? '新增知识库' : '知识库详情',
                            style: AppTheme.headline,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            creating
                                ? '填写名称并选择本机 Markdown 目录'
                                : '直接修改下方字段后保存即可',
                            style: AppTheme.footnote.copyWith(
                              color: AppTheme.inkMuted,
                            ),
                          ),
                          const SizedBox(height: 18),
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
                            style: AppTheme.callout,
                            decoration: const InputDecoration(
                              hintText: '例如：产品研发规范',
                            ),
                            onChanged: (_) {
                              _autoNameFromPath = false;
                              if (_error != null) {
                                setState(() => _error = null);
                              }
                            },
                            onSubmitted: (_) => _save(),
                          ),
                          const SizedBox(height: 16),
                          PathField(
                            controller: _pathCtrl,
                            mode: PathPickMode.directory,
                            label: '本地目录路径',
                            hint: r'D:\ai-space\knowledge\corp-kb',
                            helper: '关联本机 Markdown 目录，供工作台浏览与引用。',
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
                                borderRadius: BorderRadius.circular(
                                  AppTheme.radiusMd,
                                ),
                                border:
                                    Border.all(color: AppTheme.dangerBorder),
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
                          const Spacer(),
                          Row(
                            children: [
                              if (!creating)
                                TextButton(
                                  onPressed: _saving ? null : _remove,
                                  child: Text(
                                    '移除',
                                    style: AppTheme.subhead.copyWith(
                                      color: AppTheme.danger,
                                    ),
                                  ),
                                ),
                              const Spacer(),
                              OutlinedButton(
                                onPressed: _saving
                                    ? null
                                    : () => Navigator.pop(context),
                                child: const Text('关闭'),
                              ),
                              const SizedBox(width: 10),
                              FilledButton(
                                onPressed: _saving ? null : _save,
                                child: _saving
                                    ? const SizedBox(
                                        width: 15,
                                        height: 15,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                          color: Colors.white,
                                        ),
                                      )
                                    : Text(creating ? '创建' : '保存'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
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
