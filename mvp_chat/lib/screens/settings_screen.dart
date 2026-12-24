import 'package:flutter/material.dart';

import '../services/app_store.dart';
import '../services/path_defaults.dart';
import '../theme.dart';
import '../widgets/kb_settings_panel.dart';
import '../widgets/llm_provider_settings.dart';
import '../widgets/path_field.dart';
import '../workspace_icons.dart';

enum SettingsTab { knowledge, models }

Future<void> showSettingsDialog(
  BuildContext context, {
  required AppStore store,
  SettingsTab initialTab = SettingsTab.models,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.28),
    builder: (_) => SettingsDialog(store: store, initialTab: initialTab),
  );
}

/// 兼容旧命名：全页已改为弹层。
typedef SettingsScreen = SettingsDialog;

class SettingsDialog extends StatefulWidget {
  const SettingsDialog({
    super.key,
    required this.store,
    this.initialTab = SettingsTab.models,
  });

  final AppStore store;
  final SettingsTab initialTab;

  @override
  State<SettingsDialog> createState() => _SettingsDialogState();
}

class _SettingsDialogState extends State<SettingsDialog> {
  late SettingsTab _tab;
  late final TextEditingController _search;
  late final TextEditingController _cwd;
  late final TextEditingController _codexBinary;
  late final TextEditingController _codexHome;
  late final TextEditingController _libraryPath;
  late final TextEditingController _doubaoAsr;
  late bool _autoStart;
  var _saving = false;

  AppStore get store => widget.store;

  static const _nav = <({SettingsTab tab, String label, IconData icon, String group})>[
    (tab: SettingsTab.knowledge, label: '知识库设置', icon: WorkspaceIcons.bookOpen, group: '功能'),
    (tab: SettingsTab.models, label: '模型配置', icon: WorkspaceIcons.bolt, group: '功能'),
  ];

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
    _search = TextEditingController();
    _cwd = TextEditingController(text: store.workDirectory);
    _codexBinary = TextEditingController(text: store.codexBinaryPath);
    _codexHome = TextEditingController(text: store.codexHomePath);
    _libraryPath = TextEditingController(text: store.narLibraryPath);
    _doubaoAsr = TextEditingController(text: store.doubaoAsrApiKey);
    _autoStart = store.autoStartRuntime;
  }

  @override
  void dispose() {
    _search.dispose();
    _cwd.dispose();
    _codexBinary.dispose();
    _codexHome.dispose();
    _libraryPath.dispose();
    _doubaoAsr.dispose();
    super.dispose();
  }

  List<({SettingsTab tab, String label, IconData icon, String group})> get _filtered {
    final q = _search.text.trim().toLowerCase();
    if (q.isEmpty) return _nav;
    return _nav.where((e) => e.label.toLowerCase().contains(q)).toList();
  }

  Future<void> _detectCodex() async {
    final path = await detectDefaultCodexBinaryPath();
    if (!mounted) return;
    if (path == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('未找到构建产物：${defaultCodexBinaryPath()}')),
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
        SnackBar(content: Text('未找到默认 DLL：${defaultNarLibraryPath()}')),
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
      model: store.codexModel,
      modelProvider: store.codexModelProvider,
      autoStart: _autoStart,
    );
    store.setNarConfig(
      libraryPath: _libraryPath.text,
      baseUrl: store.narBaseUrl,
      apiKey: store.narApiKey,
      model: store.narModel,
      autoStart: _autoStart,
    );
    store.setDoubaoAsrApiKey(_doubaoAsr.text);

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

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final width = (size.width * 0.82).clamp(760.0, 980.0);
    final height = (size.height * 0.82).clamp(520.0, 720.0);
    final items = _filtered;
    final groups = <String, List<({SettingsTab tab, String label, IconData icon, String group})>>{};
    for (final item in items) {
      groups.putIfAbsent(item.group, () => []).add(item);
    }

    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 28),
      child: Material(
        color: AppTheme.surface,
        elevation: 18,
        shadowColor: Colors.black26,
        borderRadius: BorderRadius.circular(16),
        clipBehavior: Clip.antiAlias,
        child: SizedBox(
          width: width,
          height: height,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                width: 228,
                child: ColoredBox(
                  color: const Color(0xFFF7F7F8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(14, 16, 14, 10),
                        child: TextField(
                          controller: _search,
                          onChanged: (_) => setState(() {}),
                          style: AppTheme.subhead,
                          decoration: InputDecoration(
                            hintText: '搜索设置项',
                            hintStyle: AppTheme.footnote,
                            prefixIcon: const Icon(WorkspaceIcons.search, size: 16),
                            isDense: true,
                            filled: true,
                            fillColor: Colors.white,
                            contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(999),
                              borderSide: const BorderSide(color: AppTheme.line),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(999),
                              borderSide: const BorderSide(color: AppTheme.line),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(999),
                              borderSide: const BorderSide(color: AppTheme.lineStrong),
                            ),
                          ),
                        ),
                      ),
                      Expanded(
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(10, 4, 10, 16),
                          children: [
                            for (final entry in groups.entries) ...[
                              Padding(
                                padding: const EdgeInsets.fromLTRB(10, 10, 10, 6),
                                child: Text(entry.key, style: AppTheme.caption),
                              ),
                              for (final item in entry.value)
                                _NavTile(
                                  icon: item.icon,
                                  label: item.label,
                                  active: _tab == item.tab,
                                  onTap: () => setState(() => _tab = item.tab),
                                ),
                            ],
                            if (items.isEmpty)
                              Padding(
                                padding: const EdgeInsets.all(16),
                                child: Text('没有匹配的设置项', style: AppTheme.footnote),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const VerticalDivider(width: 1, thickness: 1, color: AppTheme.line),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(
                      height: 52,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(8, 0, 8, 0),
                        child: Row(
                          children: [
                            const SizedBox(width: 12),
                            Text(
                              _tab == SettingsTab.knowledge ? '知识库设置' : '模型配置',
                              style: AppTheme.title3,
                            ),
                            const Spacer(),
                            if (_tab == SettingsTab.models) ...[
                              if (store.runtimeStatus != RuntimeStatus.idle)
                                TextButton(
                                  onPressed: _saving
                                      ? null
                                      : () async {
                                          await store.stopRuntime();
                                          if (mounted) setState(() {});
                                        },
                                  style: TextButton.styleFrom(
                                    foregroundColor: AppTheme.danger,
                                  ),
                                  child: const Text('卸载运行时'),
                                ),
                              TextButton(
                                onPressed: _saving ? null : () => _save(),
                                child: const Text('保存'),
                              ),
                              FilledButton(
                                onPressed: _saving
                                    ? null
                                    : () => _save(reloadRuntime: true),
                                child: _saving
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
                              const SizedBox(width: 4),
                            ],
                            IconButton(
                              tooltip: '关闭',
                              onPressed: () => Navigator.of(context).maybePop(),
                              icon: const Icon(WorkspaceIcons.xCrossed, size: 16),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const Divider(height: 1, thickness: 1, color: AppTheme.line),
                    Expanded(
                      child: ColoredBox(
                        color: const Color(0xFFF4F5F6),
                        child: _tab == SettingsTab.knowledge
                            ? Padding(
                                padding: const EdgeInsets.all(20),
                                child: SizedBox.expand(
                                  child: DecoratedBox(
                                    decoration: BoxDecoration(
                                      color: Colors.white,
                                      borderRadius: BorderRadius.circular(14),
                                      border: Border.all(color: AppTheme.line),
                                    ),
                                    child: Padding(
                                      padding: const EdgeInsets.fromLTRB(
                                          18, 16, 18, 18),
                                      child: KbSettingsPanel(store: store),
                                    ),
                                  ),
                                ),
                              )
                            : ListView(
                                padding: const EdgeInsets.all(20),
                                children: [
                                  _Card(
                                    title: '模型提供商',
                                    child: LlmProviderSettings(store: store),
                                  ),
                                  const SizedBox(height: 14),
                                  _Card(
                                    title: '工程与运行时路径',
                                    trailing: _StatusChip(status: store.runtimeStatus),
                                    child: _RuntimePaths(
                                      cwd: _cwd,
                                      codexBinary: _codexBinary,
                                      codexHome: _codexHome,
                                      libraryPath: _libraryPath,
                                      autoStart: _autoStart,
                                      runtimeError: store.runtimeLastError,
                                      onAutoStart: (v) =>
                                          setState(() => _autoStart = v),
                                      onDetectCodex: _detectCodex,
                                      onDetectNar: _detectNar,
                                    ),
                                  ),
                                  const SizedBox(height: 14),
                                  _Card(
                                    title: '头脑风暴 · 豆包语音识别',
                                    child: TextField(
                                      controller: _doubaoAsr,
                                      obscureText: true,
                                      decoration: const InputDecoration(
                                        labelText: '豆包 ASR API Key',
                                        hintText:
                                            '也可设环境变量 DOUBAO_ASR_API_KEY',
                                        border: OutlineInputBorder(),
                                      ),
                                    ),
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
      ),
    );
  }
}

class _NavTile extends StatefulWidget {
  const _NavTile({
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
  State<_NavTile> createState() => _NavTileState();
}

class _NavTileState extends State<_NavTile> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: MouseRegion(
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() => _hover = false),
        child: Material(
          color: widget.active
              ? const Color(0xFFE8E8EA)
              : _hover
                  ? const Color(0xFFEEEEF0)
                  : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          child: InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: widget.onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
              child: Row(
                children: [
                  Icon(widget.icon, size: 16, color: AppTheme.inkMuted),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      widget.label,
                      style: AppTheme.subhead.copyWith(
                        fontWeight:
                            widget.active ? FontWeight.w600 : FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({required this.child, this.title, this.trailing});

  final Widget child;
  final String? title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppTheme.line),
      ),
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (title != null) ...[
            Row(
              children: [
                Expanded(
                  child: Text(
                    title!,
                    style: AppTheme.caption.copyWith(
                      color: AppTheme.inkFaint,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (trailing != null) trailing!,
              ],
            ),
            const SizedBox(height: 12),
          ],
          child,
        ],
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.status});
  final RuntimeStatus status;

  @override
  Widget build(BuildContext context) {
    final (label, color, bg) = switch (status) {
      RuntimeStatus.ready => ('已就绪', AppTheme.ok, AppTheme.okSoft),
      RuntimeStatus.failed => ('失败', AppTheme.danger, AppTheme.dangerSoft),
      RuntimeStatus.idle => ('未加载', AppTheme.inkMuted, AppTheme.fillHover),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(label, style: AppTheme.footnote.copyWith(color: color)),
    );
  }
}

class _RuntimePaths extends StatelessWidget {
  const _RuntimePaths({
    required this.cwd,
    required this.codexBinary,
    required this.codexHome,
    required this.libraryPath,
    required this.autoStart,
    required this.runtimeError,
    required this.onAutoStart,
    required this.onDetectCodex,
    required this.onDetectNar,
  });

  final TextEditingController cwd;
  final TextEditingController codexBinary;
  final TextEditingController codexHome;
  final TextEditingController libraryPath;
  final bool autoStart;
  final String? runtimeError;
  final ValueChanged<bool> onAutoStart;
  final VoidCallback onDetectCodex;
  final VoidCallback onDetectNar;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (runtimeError != null) ...[
          Text(runtimeError!, style: AppTheme.footnote.copyWith(color: AppTheme.danger)),
          const SizedBox(height: 12),
        ],
        PathField(
          controller: cwd,
          mode: PathPickMode.directory,
          label: '工作目录 (cwd)',
          hint: r'D:\code\projects\app',
          dialogTitle: '选择工程工作目录',
        ),
        const SizedBox(height: 14),
        Text('Codex CLI', style: AppTheme.caption),
        const SizedBox(height: 8),
        PathField(
          controller: codexBinary,
          mode: PathPickMode.file,
          label: 'codex_harness 构建产物 (codex.exe)',
          hint: defaultCodexBinaryPath(),
          dialogTitle: '选择 codex.exe',
          fileExtensions: const ['exe'],
        ),
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: OutlinedButton.icon(
            onPressed: onDetectCodex,
            icon: const Icon(WorkspaceIcons.search, size: 14),
            label: const Text('探测构建产物'),
          ),
        ),
        const SizedBox(height: 10),
        PathField(
          controller: codexHome,
          mode: PathPickMode.directory,
          label: 'CODEX_HOME',
          hint: r'D:\code\codex_harness_client\runtime\codex-home',
          dialogTitle: '选择 CODEX_HOME',
        ),
        const SizedBox(height: 14),
        Text('自研 NAR', style: AppTheme.caption),
        const SizedBox(height: 8),
        PathField(
          controller: libraryPath,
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
            onPressed: onDetectNar,
            icon: const Icon(WorkspaceIcons.search, size: 14),
            label: const Text('自动探测 DLL'),
          ),
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: Text(
                '启动应用时自动加载运行时',
                style: AppTheme.subhead.copyWith(fontWeight: FontWeight.w600),
              ),
            ),
            Switch(value: autoStart, onChanged: onAutoStart),
          ],
        ),
      ],
    );
  }
}
