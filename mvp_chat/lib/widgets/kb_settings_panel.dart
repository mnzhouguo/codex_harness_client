import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../services/app_store.dart';
import '../services/cloud_knowledge_service.dart';
import '../theme.dart';

/// 设置页「知识库」页签内容（非弹窗）。
class KbSettingsPanel extends StatefulWidget {
  const KbSettingsPanel({super.key, required this.store});

  final AppStore store;

  @override
  State<KbSettingsPanel> createState() => _KbSettingsPanelState();
}

class _KbSettingsPanelState extends State<KbSettingsPanel> {
  late final TextEditingController _url;
  late final TextEditingController _workspace;
  late final TextEditingController _chipExpert;
  late final TextEditingController _deviceCli;
  late final TextEditingController _ohRoot;
  String? _error;
  String? _chipStatus;
  bool _busy = false;
  bool _synced = false;
  bool _chipBusy = false;

  @override
  void initState() {
    super.initState();
    final url = widget.store.cloudBaseUrl.trim();
    _url = TextEditingController(
        text: url.isEmpty ? CloudKnowledgeService.defaultBaseUrl : url);
    _workspace =
        TextEditingController(text: widget.store.cloudWorkspaceId.toString());
    _chipExpert =
        TextEditingController(text: widget.store.chipExpertEmployeeId);
    _deviceCli = TextEditingController(text: widget.store.deviceCliPath);
    _ohRoot = TextEditingController(text: widget.store.ohRootPath);
    widget.store.addListener(_onStore);
    _connect();
  }

  @override
  void dispose() {
    widget.store.removeListener(_onStore);
    _url.dispose();
    _workspace.dispose();
    _chipExpert.dispose();
    _deviceCli.dispose();
    _ohRoot.dispose();
    super.dispose();
  }

  void _onStore() {
    if (mounted) setState(() {});
  }

  void _onAddressChanged(String _) {
    setState(() {
      _error = null;
      _synced = false;
    });
  }

  String _message(Object error) => switch (error) {
        FormatException e => e.message,
        HttpException e => e.message,
        SocketException _ => '无法连接云端服务，请检查服务是否已启动、地址或网络是否正确。',
        TimeoutException _ => '云端响应超时，请重试。',
        StateError e => e.message,
        _ => '未能加载团队知识库，请重试。',
      };

  Future<void> _connect() async {
    final workspace = int.tryParse(_workspace.text.trim());
    if (workspace == null || workspace < 1) {
      setState(() => _error = '请输入有效的工作空间编号。');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _synced = false;
    });
    try {
      await widget.store.connectCloudKnowledge(_url.text, workspace);
      _synced = true;
    } catch (error) {
      _error = _message(error);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _syncChipPackage() async {
    setState(() {
      _chipBusy = true;
      _chipStatus = null;
      _error = null;
    });
    try {
      await widget.store.updateChipExpertSettings(
        employeeId: _chipExpert.text,
        deviceCli: _deviceCli.text,
        ohRoot: _ohRoot.text,
      );
      final cache = await widget.store.syncChipExpertPackage();
      if (!mounted) return;
      setState(() {
        _chipStatus = cache == null
            ? '已清空专家包设置。'
            : '专家包 v${cache.version} 已下载（${cache.skills.length} 个 Skill）。';
      });
    } catch (error) {
      if (mounted) {
        setState(() => _error = _message(error));
      }
    } finally {
      if (mounted) setState(() => _chipBusy = false);
    }
  }

  Future<void> _select(String id) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final store = widget.store;
    try {
      await store.selectKnowledgeBase(id);
      if (store.kbError != null) {
        throw StateError('云端文档目录加载失败，请重新同步。');
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = _message(error));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final teamLibraries =
        store.knowledgeBases.where((kb) => kb.cloudAgentId != null).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _url,
          enabled: !_busy,
          onChanged: _onAddressChanged,
          decoration: const InputDecoration(
            labelText: '云端服务地址',
            hintText: CloudKnowledgeService.defaultBaseUrl,
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _workspace,
                enabled: !_busy,
                onChanged: _onAddressChanged,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: '工作空间编号'),
              ),
            ),
            const SizedBox(width: 12),
            FilledButton(
              onPressed: _busy ? null : _connect,
              child: Text(_busy && !_synced ? '正在连接…' : '连接并同步'),
            ),
          ],
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              _error!,
              style: AppTheme.footnote.copyWith(color: AppTheme.danger),
            ),
          ),
        const SizedBox(height: 20),
        Text('驱动适配专家包',
            style: AppTheme.callout.copyWith(fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        TextField(
          controller: _chipExpert,
          enabled: !_busy && !_chipBusy,
          decoration: const InputDecoration(
            labelText: '专家档案 ID（驱动适配）',
            hintText: '76ddd743-ac4d-4ae5-95bc-acba8dbf41e2',
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _deviceCli,
          enabled: !_busy && !_chipBusy,
          decoration: const InputDecoration(
            labelText: '本机 device-cli 路径',
            hintText: '可执行文件或所在目录',
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _ohRoot,
          enabled: !_busy && !_chipBusy,
          decoration: const InputDecoration(
            labelText: '本机 OH 源码根',
            hintText: 'OpenHarmony 工程根目录',
          ),
        ),
        const SizedBox(height: 12),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton.tonal(
            onPressed: (_busy || _chipBusy) ? null : _syncChipPackage,
            child: Text(_chipBusy ? '正在同步专家包…' : '保存并同步专家包'),
          ),
        ),
        if (_chipStatus != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(_chipStatus!, style: AppTheme.footnote),
          ),
        if (widget.store.chipExpertPackageVersion != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              '已缓存专家包 v${widget.store.chipExpertPackageVersion}'
              '（Skill 根 ${widget.store.chipExpertExtraRoots.length}）',
              style: AppTheme.footnote,
            ),
          ),
        const SizedBox(height: 20),
        Text('选择知识库', style: AppTheme.callout.copyWith(fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        Expanded(
          child: DecoratedBox(
            decoration: BoxDecoration(
              border: Border.all(color: AppTheme.line),
              borderRadius: BorderRadius.circular(AppTheme.radiusMd),
            ),
            child: Material(
              color: Colors.transparent,
              child: !_synced || teamLibraries.isEmpty
                  ? Center(
                      child: _busy
                          ? const CircularProgressIndicator()
                          : _error != null
                              ? const SizedBox.shrink()
                              : Text(
                                  _synced
                                      ? '该工作空间还没有团队知识库。'
                                      : '连接云端后选择团队知识库。',
                                  style: AppTheme.footnote,
                                ),
                    )
                  : ListView.builder(
                      itemCount: teamLibraries.length,
                      itemBuilder: (context, index) {
                        final kb = teamLibraries[index];
                        final active = kb.id == store.activeKbId;
                        return ListTile(
                          dense: true,
                          title: Text(kb.name),
                          trailing: active
                              ? const Icon(Icons.check, size: 18)
                              : null,
                          selected: active,
                          onTap: _busy ? null : () => _select(kb.id),
                        );
                      },
                    ),
            ),
          ),
        ),
      ],
    );
  }
}
