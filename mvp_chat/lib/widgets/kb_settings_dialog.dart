import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../services/app_store.dart';
import '../services/cloud_knowledge_service.dart';

Future<void> showKbSettingsDialog(BuildContext context,
    {required AppStore store}) {
  return showDialog<void>(
    context: context,
    builder: (_) => _KbSettingsDialog(store: store),
  );
}

class _KbSettingsDialog extends StatefulWidget {
  const _KbSettingsDialog({required this.store});
  final AppStore store;

  @override
  State<_KbSettingsDialog> createState() => _KbSettingsDialogState();
}

class _KbSettingsDialogState extends State<_KbSettingsDialog> {
  late final TextEditingController _url;
  late final TextEditingController _workspace;
  String? _error;
  bool _busy = false;
  bool _synced = false;

  @override
  void initState() {
    super.initState();
    final url = widget.store.cloudBaseUrl.trim();
    _url = TextEditingController(
        text: url.isEmpty ? CloudKnowledgeService.defaultBaseUrl : url);
    _workspace =
        TextEditingController(text: widget.store.cloudWorkspaceId.toString());
    widget.store.addListener(_onStore);
    _connect();
  }

  @override
  void dispose() {
    widget.store.removeListener(_onStore);
    _url.dispose();
    _workspace.dispose();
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
      if (mounted && ModalRoute.of(context)?.isCurrent == true) {
        Navigator.pop(context);
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = _message(error);
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    final teamLibraries =
        store.knowledgeBases.where((kb) => kb.cloudAgentId != null).toList();
    return AlertDialog(
      key: const Key('studio-dialog-kb-settings'),
      title: const Text('团队知识库'),
      content: SizedBox(
        width: 540,
        height: 420,
        child:
            Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(
              controller: _url,
              enabled: !_busy,
              onChanged: _onAddressChanged,
              decoration: const InputDecoration(
                  labelText: '云端服务地址',
                  hintText: CloudKnowledgeService.defaultBaseUrl)),
          const SizedBox(height: 12),
          Row(children: [
            Expanded(
                child: TextField(
                    controller: _workspace,
                    enabled: !_busy,
                    onChanged: _onAddressChanged,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: '工作空间编号'))),
            const SizedBox(width: 12),
            FilledButton(
                onPressed: _busy ? null : _connect,
                child: Text(_busy && !_synced ? '正在连接…' : '连接并同步')),
          ]),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(_error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
          const SizedBox(height: 16),
          Text('选择知识库', style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 4),
          Expanded(
              child: !_synced || teamLibraries.isEmpty
                  ? Center(
                      child: _busy
                          ? const CircularProgressIndicator()
                          : _error != null
                              ? const SizedBox.shrink()
                              : Text(
                                  _synced ? '该工作空间还没有团队知识库。' : '连接云端后选择团队知识库。'))
                  : ListView.builder(
                      itemCount: teamLibraries.length,
                      itemBuilder: (context, index) {
                        final kb = teamLibraries[index];
                        return ListTile(
                          dense: true,
                          title: Text(kb.name),
                          trailing: kb.id == store.activeKbId
                              ? const Icon(Icons.check)
                              : null,
                          onTap: _busy ? null : () => _select(kb.id),
                        );
                      },
                    )),
        ]),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.pop(context), child: const Text('关闭'))
      ],
    );
  }
}
