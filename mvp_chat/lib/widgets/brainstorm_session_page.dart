import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../models/brainstorm_session.dart';
import '../services/app_store.dart';
import '../services/brainstorm_capture.dart';
import '../services/doubao_asr_client.dart';
import '../theme.dart';
import 'work_hub.dart';

/// 左侧实时转写 · 右侧 Codex Skill 纪要/待办。
class BrainstormSessionPage extends StatefulWidget {
  const BrainstormSessionPage({
    super.key,
    required this.store,
    required this.session,
  });

  final AppStore store;
  final BrainstormSession session;

  @override
  State<BrainstormSessionPage> createState() => _BrainstormSessionPageState();
}

class _BrainstormSessionPageState extends State<BrainstormSessionPage> {
  BrainstormCapture? _capture;
  Timer? _summarizeDebounce;
  String? _partial;
  bool _starting = false;
  String? _localError;

  AppStore get store => widget.store;
  BrainstormSession get session => widget.session;
  bool get committed => session.status == BrainstormStatus.committed;

  @override
  void initState() {
    super.initState();
    if (session.status == BrainstormStatus.live) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _ensureCapture());
    }
  }

  @override
  void dispose() {
    _summarizeDebounce?.cancel();
    _capture?.dispose();
    super.dispose();
  }

  Future<void> _ensureCapture() async {
    if (_capture?.running == true || committed || _starting) return;
    final cfg = store.doubaoAsrConfig;
    if (!cfg.hasKey) {
      setState(() => _localError = '请先配置豆包 ASR API Key（设置或环境变量 DOUBAO_ASR_API_KEY）');
      return;
    }
    setState(() {
      _starting = true;
      _localError = null;
    });
    try {
      _capture ??= BrainstormCapture(DoubaoAsrClient(cfg));
      await _capture!.start(
        onSnapshot: (snap) {
          if (!mounted) return;
          // 全量 text 落盘，避免只保留 definite 导致漏字。
          // 未定稿尾句用浅色叠在同一段末尾，不再拆成第二行「像丢了字」。
          final committed = snap.utterances
              .where((u) => u.definite)
              .map((u) => u.text.trim())
              .where((t) => t.isNotEmpty)
              .join('');
          final live = snap.utterances
              .where((u) => !u.definite)
              .map((u) => u.text.trim())
              .where((t) => t.isNotEmpty)
              .join('');
          final full = snap.text.trim().isNotEmpty
              ? snap.text.trim()
              : '$committed$live'.trim();
          setState(() {
            _partial = live.isEmpty ? null : live;
          });
          if (full.isNotEmpty) {
            store.updateBrainstormTranscript(full);
            _scheduleSummarize();
          }
        },
        onError: (e) {
          if (mounted) setState(() => _localError = e.toString());
        },
      );
      await store.markBrainstormLive();
    } catch (e) {
      if (mounted) setState(() => _localError = e.toString());
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  void _scheduleSummarize() {
    _summarizeDebounce?.cancel();
    _summarizeDebounce = Timer(const Duration(seconds: 12), () async {
      if (!mounted || store.brainstormSummarizing) return;
      try {
        await store.summarizeActiveBrainstorm();
      } catch (e) {
        if (mounted) setState(() => _localError = e.toString());
      }
    });
  }

  Future<void> _stopAndConfirm() async {
    await _capture?.stop();
    await store.endBrainstormSession();
    if (!mounted) return;
    try {
      if (session.transcript.trim().isNotEmpty) {
        await store.summarizeActiveBrainstorm();
      }
    } catch (_) {}
    if (!mounted) return;
    await _showConfirmSheet();
  }

  Future<void> _showConfirmSheet() async {
    final host = WorkScope.maybeOf(context);
    if (host == null) return;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setLocal) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 16,
                bottom: MediaQuery.paddingOf(ctx).bottom + 16,
              ),
              child: SizedBox(
                height: MediaQuery.sizeOf(ctx).height * 0.75,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('确认入库', style: AppTheme.headline),
                    const SizedBox(height: 4),
                    const Text(
                      '确认后：会议纪要写入知识库，勾选的待办写入项目计划，并登记项目资产。',
                      style: TextStyle(color: AppTheme.inkMuted, fontSize: 13),
                    ),
                    const SizedBox(height: 12),
                    Expanded(
                      child: Row(
                        children: [
                          Expanded(
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                border: Border.all(color: AppTheme.line),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Markdown(
                                data: session.minutesMd.isEmpty
                                    ? '_暂无纪要_'
                                    : session.minutesMd,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: ListView(
                              children: [
                                for (final t in session.todos)
                                  CheckboxListTile(
                                    value: t.selected,
                                    onChanged: committed
                                        ? null
                                        : (v) => setLocal(() {
                                              t.selected = v ?? false;
                                            }),
                                    title: Text(t.title),
                                    subtitle: t.description.isEmpty
                                        ? null
                                        : Text(t.description),
                                  ),
                                if (session.todos.isEmpty)
                                  const ListTile(
                                      title: Text('没有待办（可仅入库纪要）')),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        TextButton(
                          onPressed: () => Navigator.pop(ctx, false),
                          child: const Text('稍后'),
                        ),
                        const Spacer(),
                        FilledButton(
                          onPressed: () => Navigator.pop(ctx, true),
                          child: const Text('确认添加'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
    if (ok == true && mounted) {
      try {
        await store.commitActiveBrainstorm(host.node);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('已写入知识库与项目计划')),
          );
          store.selectBrainstorm(null);
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text('入库失败：$e')));
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final err = _localError ?? store.brainstormError;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 8, 12, 8),
          child: Row(
            children: [
              IconButton(
                tooltip: '返回列表',
                onPressed: () async {
                  await _capture?.stop();
                  store.selectBrainstorm(null);
                },
                icon: const Icon(Icons.arrow_back),
              ),
              Expanded(
                child: Text(
                  session.title,
                  style: AppTheme.headline,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text(
                session.projectTitle,
                style: const TextStyle(color: AppTheme.inkMuted, fontSize: 13),
              ),
              const SizedBox(width: 12),
              if (!committed && session.status == BrainstormStatus.live)
                TextButton.icon(
                  onPressed: _starting ? null : _ensureCapture,
                  icon: Icon(
                    _capture?.running == true ? Icons.mic : Icons.mic_none,
                    size: 18,
                    color: _capture?.running == true ? Colors.red : null,
                  ),
                  label: Text(_capture?.running == true ? '录音中' : '开始录音'),
                ),
              TextButton(
                onPressed: store.brainstormSummarizing
                    ? null
                    : () async {
                        try {
                          await store.summarizeActiveBrainstorm();
                        } catch (e) {
                          setState(() => _localError = e.toString());
                        }
                      },
                child: Text(store.brainstormSummarizing ? '整理中…' : '立即整理'),
              ),
              if (!committed)
                FilledButton(
                  onPressed: _stopAndConfirm,
                  child: const Text('结束并确认'),
                ),
            ],
          ),
        ),
        if (err != null)
          Material(
            color: const Color(0xFFFFF3F0),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Text(err, style: const TextStyle(color: Colors.redAccent)),
            ),
          ),
        const Divider(height: 1),
        Expanded(
          child: Row(
            children: [
              Expanded(child: _leftPane()),
              const VerticalDivider(width: 1),
              Expanded(child: _rightPane()),
            ],
          ),
        ),
      ],
    );
  }

  Widget _leftPane() {
    final full = session.transcript.trim();
    final live = _partial?.trim();
    var stable = full;
    if (live != null && live.isNotEmpty && full.endsWith(live)) {
      stable = full.substring(0, full.length - live.length).trimRight();
    } else if (live != null && live.isNotEmpty) {
      // snap.text 与分句不完全对齐时，整段用正文色，避免再叠一行重复。
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 8),
            child:
                Text('实时语音记录', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: full.isEmpty
                  ? const Text('开启录音后，转写内容将显示在这里。',
                      style: TextStyle(color: AppTheme.inkMuted))
                  : Text(full, style: const TextStyle(height: 1.5, fontSize: 15)),
            ),
          ),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(16, 12, 16, 8),
          child:
              Text('实时语音记录', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: (stable.isEmpty && (live == null || live.isEmpty))
                ? const Text(
                    '开启录音后，转写内容将显示在这里。',
                    style: TextStyle(color: AppTheme.inkMuted),
                  )
                : Text.rich(
                    TextSpan(
                      style: const TextStyle(
                          height: 1.5, fontSize: 15, color: AppTheme.ink),
                      children: [
                        if (stable.isNotEmpty) TextSpan(text: stable),
                        if (live != null && live.isNotEmpty)
                          TextSpan(
                            text: live,
                            style: const TextStyle(
                              color: AppTheme.inkMuted,
                              fontStyle: FontStyle.italic,
                            ),
                          ),
                      ],
                    ),
                  ),
          ),
        ),
      ],
    );
  }

  Widget _rightPane() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Row(
            children: [
              const Text('会议纪要与待办',
                  style: TextStyle(fontWeight: FontWeight.w600)),
              const Spacer(),
              Text(
                'Skill: brainstorm-minutes · Codex',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
              ),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  border: Border.all(color: AppTheme.line),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: MarkdownBody(
                    data: session.minutesMd.isEmpty
                        ? '_等待 Codex 按云端 Skill 整理…_'
                        : session.minutesMd,
                  ),
                ),
              ),
              const SizedBox(height: 16),
              const Text('待办（确认前可勾选）',
                  style: TextStyle(fontWeight: FontWeight.w600)),
              const SizedBox(height: 8),
              if (session.todos.isEmpty)
                const Text('暂无待办',
                    style: TextStyle(color: AppTheme.inkMuted))
              else
                for (final t in session.todos)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: t.selected,
                    onChanged: committed
                        ? null
                        : (v) {
                            setState(() => t.selected = v ?? false);
                            store.persistBrainstormTodos();
                          },
                    title: Text(t.title),
                    subtitle: t.description.isEmpty ? null : Text(t.description),
                  ),
            ],
          ),
        ),
      ],
    );
  }
}
