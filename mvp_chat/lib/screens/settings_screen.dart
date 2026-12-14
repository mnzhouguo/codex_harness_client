import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../workspace_icons.dart';
import '../services/app_store.dart';
import '../services/model_catalog.dart';
import '../services/path_defaults.dart';
import '../theme.dart';
import '../widgets/path_field.dart';
import '../widgets/model_picker.dart';
import '../widgets/studio_chrome.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.store});

  final AppStore store;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _cwd;
  late final TextEditingController _codexBinary;
  late final TextEditingController _codexHome;
  late final TextEditingController _codexModel;
  late final TextEditingController _codexProvider;
  late final TextEditingController _libraryPath;
  late final TextEditingController _baseUrl;
  late final TextEditingController _apiKey;
  late final TextEditingController _model;
  late bool _autoStart;
  var _obscureKey = true;
  var _saving = false;
  var _activeNav = 0;

  final _scrollCtrl = ScrollController();
  final _workSectionKey = GlobalKey();
  final _runtimeSectionKey = GlobalKey();

  AppStore get store => widget.store;

  @override
  void initState() {
    super.initState();
    _cwd = TextEditingController(text: store.workDirectory);
    _codexBinary = TextEditingController(text: store.codexBinaryPath);
    _codexHome = TextEditingController(text: store.codexHomePath);
    _codexModel = TextEditingController(text: store.codexModel);
    _codexProvider = TextEditingController(text: store.codexModelProvider);
    _libraryPath = TextEditingController(text: store.narLibraryPath);
    _baseUrl = TextEditingController(text: store.narBaseUrl);
    _apiKey = TextEditingController(text: store.narApiKey);
    _model = TextEditingController(text: store.narModel);
    _autoStart = store.autoStartRuntime;
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    _cwd.dispose();
    _codexBinary.dispose();
    _codexHome.dispose();
    _codexModel.dispose();
    _codexProvider.dispose();
    _libraryPath.dispose();
    _baseUrl.dispose();
    _apiKey.dispose();
    _model.dispose();
    super.dispose();
  }

  Future<void> _detectCodex() async {
    final path = await detectDefaultCodexBinaryPath();
    if (!mounted) return;
    if (path == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            '未找到 codex_harness 构建产物，可手动选择：${defaultCodexBinaryPath()}',
          ),
        ),
      );
      return;
    }
    setState(() => _codexBinary.text = path);
  }

  Future<void> _detectNar() async {
    final path = await detectDefaultNarLibraryPath();
    if (!mounted) return;
    if (path == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('未找到默认 DLL，可手动选择：${defaultNarLibraryPath()}')),
      );
      return;
    }
    setState(() => _libraryPath.text = path);
  }

  Future<void> _save({bool reloadRuntime = false}) async {
    if (_saving) return;
    setState(() => _saving = true);
    store.setWorkDirectory(_cwd.text);
    store.setCodexConfig(
      binaryPath: _codexBinary.text,
      homePath: _codexHome.text,
      model: _codexModel.text,
      modelProvider: _codexProvider.text,
      autoStart: _autoStart,
    );
    store.setNarConfig(
      libraryPath: _libraryPath.text,
      baseUrl: _baseUrl.text,
      apiKey: _apiKey.text,
      model: _model.text,
      autoStart: _autoStart,
    );

    if (reloadRuntime) {
      final ok = await store.startRuntime();
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(ok ? '配置已保存，运行时已就绪' : '配置已保存，但运行时加载失败')),
      );
      return;
    }

    if (!mounted) return;
    setState(() => _saving = false);
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('配置已保存'), duration: Duration(seconds: 1)),
    );
  }

  void _scrollToSection(int index, GlobalKey target) {
    setState(() => _activeNav = index);
    final ctx = target.currentContext;
    if (ctx != null) {
      Scrollable.ensureVisible(
        ctx,
        duration: AppTheme.motion,
        curve: AppTheme.motionCurve,
        alignment: 0.05,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 820;

    return Scaffold(
      backgroundColor: AppTheme.canvas,
      body: Column(
        children: [
          _SettingsHeader(
            saving: _saving,
            status: store.narStatus,
            onBack: () => Navigator.of(context).maybePop(),
            onUnload: () async {
              await store.stopRuntime();
              if (!mounted) return;
              setState(() {});
            },
            onSave: () => _save(reloadRuntime: false),
            onSaveAndLoad: () => _save(reloadRuntime: true),
          ),
          const Divider(height: 1, thickness: 1, color: AppTheme.line),
          Expanded(
            child: Center(
              child: ConstrainedBox(
                key: const Key('settings-grouped'),
                constraints: const BoxConstraints(maxWidth: 960),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (wide)
                      SizedBox(
                        width: 210,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(24, 28, 16, 24),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Text('配置分类', style: AppTheme.caption),
                              const SizedBox(height: 10),
                              _SettingsNavItem(
                                icon: WorkspaceIcons.folder,
                                label: '工程目录',
                                active: _activeNav == 0,
                                onTap: () =>
                                    _scrollToSection(0, _workSectionKey),
                              ),
                              const SizedBox(height: 4),
                              _SettingsNavItem(
                                icon: WorkspaceIcons.bolt,
                                label: 'Agent 运行时',
                                active: _activeNav == 1,
                                onTap: () =>
                                    _scrollToSection(1, _runtimeSectionKey),
                              ),
                            ],
                          ),
                        ),
                      ),
                    Expanded(
                      child: ListView(
                        controller: _scrollCtrl,
                        padding: EdgeInsets.fromLTRB(
                          wide ? 12 : 24,
                          28,
                          24,
                          48,
                        ),
                        children: [
                          KeyedSubtree(
                            key: _workSectionKey,
                            child: _SectionCard(
                              key: const Key('settings-section-work'),
                              title: '工程',
                              subtitle: '定义工作助理默认读写与执行命令行工具的本地工程根路径。',
                              children: [
                                PathField(
                                  controller: _cwd,
                                  mode: PathPickMode.directory,
                                  label: '工作目录 (cwd)',
                                  hint: r'D:\code\projects\app',
                                  helper: '未配置时不会静默回退到知识库目录，发起任务前必须设置。',
                                  dialogTitle: '选择工程工作目录',
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 20),
                          KeyedSubtree(
                            key: _runtimeSectionKey,
                            child: _SectionCard(
                              key: const Key('settings-section-runtime'),
                              title: '运行时',
                              subtitle:
                                  'Codex 走 app-server stdio JSON-RPC；自研 NAR 走进程内 JSON-RPC（底层 FFI）。',
                              trailing:
                                  _StatusBadge(status: store.runtimeStatus),
                              children: [
                                if (store.runtimeLastError != null) ...[
                                  Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: AppTheme.dangerSoft,
                                      borderRadius: BorderRadius.circular(
                                        AppTheme.radiusMd,
                                      ),
                                      border: Border.all(
                                        color: AppTheme.dangerBorder,
                                      ),
                                    ),
                                    child: Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        const Padding(
                                          padding: EdgeInsets.only(top: 2),
                                          child: Icon(
                                            CupertinoIcons
                                                .exclamationmark_circle,
                                            size: 14,
                                            color: AppTheme.danger,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: SelectableText(
                                            store.runtimeLastError!,
                                            style: AppTheme.subhead.copyWith(
                                              color: AppTheme.danger,
                                              fontSize: 12.5,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(height: 16),
                                ],
                                Text('Codex CLI', style: AppTheme.caption),
                                const SizedBox(height: 10),
                                PathField(
                                  controller: _codexBinary,
                                  mode: PathPickMode.file,
                                  label: 'codex_harness 构建产物 (codex.exe)',
                                  hint: defaultCodexBinaryPath(),
                                  helper:
                                      '来自旁路仓库 cargo 编译，例如 codex-rs/target/debug/codex.exe；不是本机 PATH 安装版。',
                                  dialogTitle: '选择 codex_harness 的 codex.exe',
                                  fileExtensions: const ['exe'],
                                ),
                                const SizedBox(height: 8),
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: OutlinedButton.icon(
                                    onPressed: _detectCodex,
                                    icon: const Icon(
                                      WorkspaceIcons.search,
                                      size: 14,
                                    ),
                                    label: const Text('探测 codex_harness 构建产物'),
                                    style: OutlinedButton.styleFrom(
                                      minimumSize: const Size(0, 32),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                      ),
                                      textStyle: AppTheme.footnote.copyWith(
                                        fontWeight: FontWeight.w600,
                                        color: AppTheme.ink,
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 12),
                                PathField(
                                  controller: _codexHome,
                                  mode: PathPickMode.directory,
                                  label: 'CODEX_HOME',
                                  hint:
                                      r'D:\code\codex_harness_client\runtime\codex-home',
                                  dialogTitle: '选择 CODEX_HOME',
                                ),
                                const SizedBox(height: 12),
                                Row(
                                  children: [
                                    Expanded(
                                      child: _LabeledField(
                                        label: 'Codex 模型 (可选)',
                                        child: TextField(
                                          controller: _codexModel,
                                          style: AppTheme.mono
                                              .copyWith(fontSize: 13),
                                          decoration: const InputDecoration(
                                            hintText: '留空则用 config.toml',
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 14),
                                    Expanded(
                                      child: _LabeledField(
                                        label: 'modelProvider (可选)',
                                        child: TextField(
                                          controller: _codexProvider,
                                          style: AppTheme.mono
                                              .copyWith(fontSize: 13),
                                          decoration: const InputDecoration(
                                            hintText: '如 my-gateway',
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 18),
                                const Divider(
                                  height: 1,
                                  thickness: 1,
                                  color: AppTheme.line,
                                ),
                                const SizedBox(height: 14),
                                Text('自研 NAR', style: AppTheme.caption),
                                const SizedBox(height: 10),
                                PathField(
                                  controller: _libraryPath,
                                  mode: PathPickMode.file,
                                  label: '共享库路径 (agent_runtime.dll)',
                                  hint: defaultNarLibraryPath(),
                                  dialogTitle: '选择 agent_runtime.dll',
                                  fileExtensions: const ['dll'],
                                ),
                                const SizedBox(height: 8),
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: OutlinedButton.icon(
                                    onPressed: _detectNar,
                                    icon: const Icon(
                                      WorkspaceIcons.search,
                                      size: 14,
                                    ),
                                    label: const Text('自动探测默认 DLL'),
                                    style: OutlinedButton.styleFrom(
                                      minimumSize: const Size(0, 32),
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 12,
                                      ),
                                      textStyle: AppTheme.footnote.copyWith(
                                        fontWeight: FontWeight.w600,
                                        color: AppTheme.ink,
                                      ),
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 18),
                                _LabeledField(
                                  label: 'Base URL',
                                  child: TextField(
                                    controller: _baseUrl,
                                    style: AppTheme.mono.copyWith(fontSize: 13),
                                    decoration: const InputDecoration(
                                      hintText: 'https://llm.talkweb.com.cn/v1',
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 16),
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Expanded(
                                      flex: 3,
                                      child: _LabeledField(
                                        label: 'API Key',
                                        child: TextField(
                                          controller: _apiKey,
                                          obscureText: _obscureKey,
                                          style: AppTheme.mono
                                              .copyWith(fontSize: 13),
                                          decoration: InputDecoration(
                                            hintText: 'NAR_API_KEY',
                                            suffixIcon: IconButton(
                                              tooltip:
                                                  _obscureKey ? '显示密钥' : '隐藏密钥',
                                              icon: Icon(
                                                _obscureKey
                                                    ? WorkspaceIcons.eye
                                                    : WorkspaceIcons.eyeOff,
                                                size: 16,
                                                color: AppTheme.inkFaint,
                                              ),
                                              onPressed: () => setState(
                                                () =>
                                                    _obscureKey = !_obscureKey,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 14),
                                    Expanded(
                                      flex: 2,
                                      child: _LabeledField(
                                        label: '默认模型 (Model)',
                                        child: TextField(
                                          controller: _model,
                                          style: AppTheme.mono
                                              .copyWith(fontSize: 13),
                                          decoration: InputDecoration(
                                            hintText: 'glm-5.3',
                                            suffixIcon: ModelPicker(
                                              selected: _model.text,
                                              load: () => fetchModelIds(
                                                  _baseUrl.text.trim().isEmpty
                                                      ? defaultNarBaseUrl
                                                      : _baseUrl.text,
                                                  _apiKey.text),
                                              iconOnly: true,
                                              onSelected: (id) => setState(
                                                  () => _model.text = id),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 18),
                                const Divider(
                                  height: 1,
                                  thickness: 1,
                                  color: AppTheme.line,
                                ),
                                const SizedBox(height: 14),
                                Row(
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            '启动应用时自动加载运行时',
                                            style: AppTheme.callout.copyWith(
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            '满足路径与工作目录条件时自动初始化当前选择的引擎',
                                            style: AppTheme.footnote,
                                          ),
                                        ],
                                      ),
                                    ),
                                    Switch(
                                      value: _autoStart,
                                      onChanged: (v) =>
                                          setState(() => _autoStart = v),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SettingsHeader extends StatelessWidget {
  const _SettingsHeader({
    required this.saving,
    required this.status,
    required this.onBack,
    required this.onUnload,
    required this.onSave,
    required this.onSaveAndLoad,
  });

  final bool saving;
  final RuntimeStatus status;
  final VoidCallback onBack;
  final VoidCallback onUnload;
  final VoidCallback onSave;
  final VoidCallback onSaveAndLoad;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: AppTheme.chromeBg,
      child: SizedBox(
        height: 52,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              StudioIconButton(
                tooltip: '返回工作台',
                icon: WorkspaceIcons.chevronLeft,
                accent: true,
                onPressed: onBack,
              ),
              const SizedBox(width: 8),
              const Text('设置', style: AppTheme.title3),
              const SizedBox(width: 12),
              if (status != RuntimeStatus.idle) ...[
                TextButton(
                  onPressed: saving ? null : onUnload,
                  style: TextButton.styleFrom(
                    foregroundColor: AppTheme.danger,
                  ),
                  child: const Text('卸载运行时'),
                ),
                const SizedBox(width: 8),
              ],
              OutlinedButton(
                onPressed: saving ? null : onSave,
                child: const Text('保存'),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: saving ? null : onSaveAndLoad,
                child: saving
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Text('保存并加载'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SettingsNavItem extends StatefulWidget {
  const _SettingsNavItem({
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  State<_SettingsNavItem> createState() => _SettingsNavItemState();
}

class _SettingsNavItemState extends State<_SettingsNavItem> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          height: 34,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: widget.active
                ? AppTheme.accentSoft
                : _hover
                    ? AppTheme.fillHover
                    : Colors.transparent,
            borderRadius: BorderRadius.circular(AppTheme.radiusMd),
            border: Border.all(
              color: widget.active ? AppTheme.accentBorder : Colors.transparent,
            ),
          ),
          child: Row(
            children: [
              Icon(
                widget.icon,
                size: 15,
                color: widget.active ? AppTheme.accent : AppTheme.inkMuted,
              ),
              const SizedBox(width: 9),
              Text(
                widget.label,
                style: AppTheme.subhead.copyWith(
                  fontSize: 13,
                  fontWeight: widget.active ? FontWeight.w600 : FontWeight.w500,
                  color: widget.active ? AppTheme.accent : AppTheme.ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.trailing,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: AppTheme.surface,
        borderRadius: BorderRadius.circular(AppTheme.radiusLg),
        border: Border.all(color: AppTheme.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 14),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: AppTheme.title3),
                      const SizedBox(height: 3),
                      Text(subtitle, style: AppTheme.footnote),
                    ],
                  ),
                ),
                if (trailing != null) ...[
                  const SizedBox(width: 12),
                  trailing!,
                ],
              ],
            ),
          ),
          const Divider(height: 1, thickness: 1, color: AppTheme.line),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: children,
            ),
          ),
        ],
      ),
    );
  }
}

class _LabeledField extends StatelessWidget {
  const _LabeledField({required this.label, required this.child});

  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          label,
          style: AppTheme.subhead.copyWith(
            fontWeight: FontWeight.w600,
            color: AppTheme.ink,
          ),
        ),
        const SizedBox(height: 6),
        child,
      ],
    );
  }
}

class _StatusBadge extends StatelessWidget {
  const _StatusBadge({required this.status});
  final RuntimeStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, color, bg, border) = switch (status) {
      RuntimeStatus.ready => (
          '已就绪',
          AppTheme.ok,
          AppTheme.okSoft,
          AppTheme.okBorder,
        ),
      RuntimeStatus.failed => (
          '加载失败',
          AppTheme.danger,
          AppTheme.dangerSoft,
          AppTheme.dangerBorder,
        ),
      RuntimeStatus.idle => (
          '未加载',
          AppTheme.inkFaint,
          AppTheme.surfaceSubtle,
          AppTheme.line,
        ),
    };
    return StudioStatusPill(
      label: label,
      color: color,
      background: bg,
      borderColor: border,
    );
  }
}
