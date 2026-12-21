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

  AppStore get store => widget.store;

  LlmProvider get _selected =>
      findProvider(store.llmProviders, _selectedId) ?? store.llmProviders.first;

  @override
  void initState() {
    super.initState();
    _selectedId = store.activeProviderId;
    final p = _selected;
    _name = TextEditingController(text: p.name);
    _baseUrl = TextEditingController(text: p.baseUrl);
    _apiKey = TextEditingController(text: p.apiKey);
    _model = TextEditingController(text: p.defaultModel);
    store.addListener(_onStore);
  }

  void _onStore() {
    if (!mounted) return;
    if (findProvider(store.llmProviders, _selectedId) == null) {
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
    final p = findProvider(store.llmProviders, id);
    if (p == null) return;
    setState(() {
      _selectedId = id;
      _name.text = p.name;
      _baseUrl.text = p.baseUrl;
      _apiKey.text = p.apiKey;
      _model.text = p.defaultModel;
      _probeMessage = null;
    });
  }

  Future<void> _saveSelected() async {
    final current = _selected;
    setState(() => _busy = true);
    await store.upsertLlmProvider(
      LlmProvider(
        id: current.id,
        name: current.builtin ? current.name : _name.text.trim(),
        baseUrl: _baseUrl.text.trim(),
        apiKey: _apiKey.text.trim(),
        defaultModel: _model.text.trim(),
        wireApi: current.wireApi,
        envKey: current.envKey,
        builtin: current.builtin,
      ),
    );
    if (!mounted) return;
    setState(() => _busy = false);
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('提供商已保存'), duration: Duration(seconds: 1)),
    );
  }

  Future<void> _activate() async {
    setState(() => _busy = true);
    await _saveSelected();
    await store.setActiveProvider(_selectedId);
    if (!mounted) return;
    setState(() => _busy = false);
  }

  Future<void> _probe() async {
    setState(() {
      _busy = true;
      _probeMessage = null;
    });
    try {
      await _saveSelected();
      final ids = await fetchModelsForProvider(_selected);
      if (!mounted) return;
      setState(() {
        _probeMessage = ids.isEmpty
            ? '已连通，但未返回模型列表'
            : '已连通，共 ${ids.length} 个模型（如 ${ids.take(3).join(', ')}）';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _probeMessage = '探测失败：$e');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _addCustom() async {
    final id = 'custom_${DateTime.now().millisecondsSinceEpoch}';
    await store.upsertLlmProvider(
      LlmProvider(
        id: id,
        name: '自定义提供商',
        baseUrl: 'https://api.example.com/v1',
        apiKey: '',
        defaultModel: '',
        wireApi: 'chat',
        envKey: 'CUSTOM_API_KEY_$id',
      ),
    );
    if (!mounted) return;
    _select(id);
  }

  Future<void> _delete() async {
    if (_selected.builtin) return;
    final id = _selected.id;
    await store.deleteLlmProvider(id);
    if (!mounted) return;
    _select(store.activeProviderId);
  }

  @override
  Widget build(BuildContext context) {
    final selected = _selected;
    final isActive = store.activeProviderId == selected.id;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '预置 Talkweb、DeepSeek（均支持 Codex responses 与 NAR）。点「设为当前」后全局生效。',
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
              onPressed: _busy ? null : _addCustom,
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (!selected.builtin) ...[
          _field('显示名', _name),
          const SizedBox(height: 12),
        ],
        _field(
          'Base URL',
          _baseUrl,
          mono: true,
          readOnly: selected.id == deepseekProviderId,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _apiKey,
          obscureText: _obscureKey,
          style: AppTheme.mono.copyWith(fontSize: 13),
          decoration: InputDecoration(
            labelText: 'API Key',
            hintText: selected.envKey,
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
            hintText: selected.id == deepseekProviderId
                ? 'deepseek-flash'
                : (selected.supportsCodex ? 'gpt-6.3-astra' : 'model-id'),
            suffixIcon: ModelPicker(
              selected: _model.text,
              load: () => fetchModelsForProvider(
                selected.copyWith(
                  apiKey: _apiKey.text.trim(),
                  baseUrl: _baseUrl.text.trim(),
                ),
              ),
              iconOnly: true,
              onSelected: (id) => setState(() => _model.text = id),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          selected.supportsCodex
              ? '协议：Responses · 可用于 Codex CLI 与 NAR'
              : '协议：Chat Completions · 仅 NAR（Codex 不可用）',
          style: AppTheme.footnote,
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
              onPressed: _busy || isActive ? null : _activate,
              child: Text(isActive ? '已是当前' : '设为当前'),
            ),
            OutlinedButton(
              onPressed: _busy ? null : _probe,
              child: const Text('探测模型'),
            ),
            if (!selected.builtin)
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
    bool mono = false,
    bool readOnly = false,
  }) {
    return TextField(
      controller: c,
      readOnly: readOnly,
      style: mono ? AppTheme.mono.copyWith(fontSize: 13) : AppTheme.body,
      decoration: InputDecoration(
        labelText: label,
        helperText: readOnly ? '官方地址，不可改' : null,
      ),
    );
  }
}
