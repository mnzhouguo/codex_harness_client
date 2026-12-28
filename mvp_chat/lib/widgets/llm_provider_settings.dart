import 'package:flutter/material.dart';

import '../models/llm_provider.dart';
import '../services/app_store.dart';
import '../services/llm_providers.dart';
import '../services/model_catalog.dart';
import '../theme.dart';
import '../workspace_icons.dart';
import 'model_picker.dart';

/// 设置页：模型提供商列表、Key、设为当前、探测模型。
class LlmProviderSettings extends StatefulWidget {
  const LlmProviderSettings({super.key, required this.store});

  final AppStore store;

  @override
  State<LlmProviderSettings> createState() => _LlmProviderSettingsState();
}

class _LlmProviderSettingsState extends State<LlmProviderSettings> {
  late String _selectedId;
  late final TextEditingController _name;
  late final TextEditingController _baseUrl;
  late final TextEditingController _apiKey;
  late final TextEditingController _model;
  var _obscureKey = true;
  var _busy = false;
  String? _probeMessage;
  String _wire = 'responses';

  AppStore get store => widget.store;

  LlmProvider get _selected =>
      findProvider(store.llmProviders, _selectedId) ?? LlmProvider.empty();

  @override
  void initState() {
    super.initState();
    _selectedId = store.activeProviderId;
    final p = _selected;
    _wire = p.wireApi;
    _name = TextEditingController(text: p.name);
    _baseUrl = TextEditingController(text: p.baseUrl);
    _apiKey = TextEditingController(text: p.apiKey);
    _model = TextEditingController(text: p.defaultModel);
    store.addListener(_onStore);
  }

  void _onStore() {
    if (!mounted) return;
    if (_selectedId.isNotEmpty &&
        findProvider(store.llmProviders, _selectedId) == null) {
      _select(store.activeProviderId);
      return;
    }
    setState(() {});
  }

  @override
  void dispose() {
    store.removeListener(_onStore);
    _name.dispose();
    _baseUrl.dispose();
    _apiKey.dispose();
    _model.dispose();
    super.dispose();
  }

  void _select(String id) {
    final p = findProvider(store.llmProviders, id) ?? LlmProvider.empty();
    setState(() {
      _selectedId = p.id;
      _wire = p.wireApi;
      _name.text = p.name;
      _baseUrl.text = p.baseUrl;
      _apiKey.text = p.apiKey;
      _model.text = p.defaultModel;
      _probeMessage = null;
    });
  }

  LlmProvider _draft(String id) => LlmProvider(
        id: id,
        name: _name.text.trim(),
        baseUrl: _baseUrl.text.trim(),
        apiKey: _apiKey.text.trim(),
        defaultModel: _model.text.trim(),
        wireApi: _wire,
        envKey: _selected.envKey.isNotEmpty
            ? _selected.envKey
            : '${id.toUpperCase()}_API_KEY',
      );

  Future<void> _saveSelected({bool activate = false}) async {
    final id = _selectedId.isEmpty
        ? 'custom_${DateTime.now().microsecondsSinceEpoch}'
        : _selectedId;
    final draft = _draft(id);
    if (draft.name.isEmpty ||
        draft.baseUrl.isEmpty ||
        draft.defaultModel.isEmpty ||
        !draft.hasKey) {
      setState(() => _probeMessage = '请填写名称、服务地址、密钥和默认模型');
      return;
    }
    setState(() => _busy = true);
    try {
      await store.upsertLlmProvider(draft);
      if (activate) await store.setActiveProvider(id);
      if (!mounted) return;
      _select(id);
      _probeMessage = '提供商已保存';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _probe() async {
    setState(() => _busy = true);
    try {
      final ids = await fetchModelsForProvider(_draft(_selectedId));
      if (!mounted) return;
      if (ids.isNotEmpty && _model.text.isEmpty) _model.text = ids.first;
      _probeMessage = ids.isEmpty ? '已连通，但未返回模型列表' : '已连通，共 ${ids.length} 个模型';
    } catch (e) {
      if (mounted) _probeMessage = '探测失败：$e';
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    await store.deleteLlmProvider(_selectedId);
    if (mounted) _select(store.activeProviderId);
  }

  @override
  Widget build(BuildContext context) {
    final selected = _selected;
    final isActive =
        selected.id.isNotEmpty && store.activeProviderId == selected.id;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          '第一个提供商保存后自动启用。更改服务地址后请重新填写密钥。',
          style: AppTheme.footnote,
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final p in store.llmProviders)
              ChoiceChip(
                label: Text(
                  p.id == store.activeProviderId ? '${p.name} · 当前' : p.name,
                ),
                selected: p.id == _selectedId,
                onSelected: _busy ? null : (_) => _select(p.id),
              ),
            ActionChip(
              avatar: const Icon(WorkspaceIcons.plus, size: 14),
              label: const Text('新增'),
              onPressed: _busy ? null : () => _select(''),
            ),
          ],
        ),
        const SizedBox(height: 16),
        _field('显示名', _name),
        const SizedBox(height: 12),
        _field('Base URL', _baseUrl, onChanged: (value) {
          if (selected.hasKey && selected.baseUrl != value.trim()) {
            _apiKey.clear();
          }
        }),
        const SizedBox(height: 12),
        TextField(
          controller: _apiKey,
          obscureText: _obscureKey,
          style: AppTheme.mono.copyWith(fontSize: 13),
          decoration: InputDecoration(
            labelText: 'API Key',
            hintText: '输入 API Key',
            suffixIcon: IconButton(
              tooltip: _obscureKey ? '显示密钥' : '隐藏密钥',
              icon: Icon(
                _obscureKey ? WorkspaceIcons.eye : WorkspaceIcons.eyeOff,
                size: 16,
                color: AppTheme.inkFaint,
              ),
              onPressed: () => setState(() => _obscureKey = !_obscureKey),
            ),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _model,
          style: AppTheme.mono.copyWith(fontSize: 13),
          decoration: InputDecoration(
            labelText: '默认模型',
            hintText: '输入模型 ID',
            suffixIcon: ModelPicker(
              selected: _model.text,
              load: () => fetchModelsForProvider(
                _draft(_selectedId),
              ),
              iconOnly: true,
              onSelected: (id) => setState(() => _model.text = id),
            ),
          ),
        ),
        const SizedBox(height: 8),
        DropdownButton<String>(
          value: _wire,
          items: const [
            DropdownMenuItem(
                value: 'responses', child: Text('Responses · Codex CLI 与 NAR')),
            DropdownMenuItem(
                value: 'chat', child: Text('Chat Completions · 仅 NAR')),
          ],
          onChanged: _busy ? null : (v) => setState(() => _wire = v!),
        ),
        if (_probeMessage != null) ...[
          const SizedBox(height: 8),
          Text(_probeMessage!, style: AppTheme.footnote),
        ],
        const SizedBox(height: 14),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton(
              onPressed: _busy ? null : _saveSelected,
              child: const Text('保存此提供商'),
            ),
            OutlinedButton(
              onPressed: _busy || isActive
                  ? null
                  : () => _saveSelected(activate: true),
              child: Text(isActive ? '已是当前' : '设为当前'),
            ),
            OutlinedButton(
              onPressed: _busy ? null : _probe,
              child: const Text('探测模型'),
            ),
            if (selected.id.isNotEmpty)
              TextButton(
                onPressed: _busy ? null : _delete,
                child: const Text('删除'),
              ),
          ],
        ),
      ],
    );
  }

  Widget _field(
    String label,
    TextEditingController c, {
    ValueChanged<String>? onChanged,
  }) {
    return TextField(
      controller: c,
      onChanged: onChanged,
      style: AppTheme.body,
      decoration: InputDecoration(
        labelText: label,
      ),
    );
  }
}
