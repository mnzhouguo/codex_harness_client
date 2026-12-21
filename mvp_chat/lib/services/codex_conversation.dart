import 'dart:async';

import '../models/message.dart';
import '../models/turn_prompt.dart';
import 'app_server_session.dart';
import 'json_rpc_client.dart';
import 'path_defaults.dart';
import 'runtime_supervisor.dart';

/// 对话深模块：真实 Codex `app-server` → 时间线投影。
///
/// UI / [AppStore] 只应消费 [session] 暴露的时间线能力与提问状态，
/// 不直接拼 JSON-RPC。单测用 [start]/[send] 走完整业务流。
class CodexConversation {
  CodexConversation({
    String? codexBinary,
    String? codexHome,
    RuntimeSupervisor? supervisor,
  })  : _codexBinary = codexBinary,
        _codexHome = codexHome,
        _supervisor = supervisor ?? RuntimeSupervisor();

  final String? _codexBinary;
  final String? _codexHome;
  final RuntimeSupervisor _supervisor;

  AppServerSession? _session;
  StreamSubscription<JsonRpcInbound>? _wireSub;
  String? _threadId;
  String? _model;
  var _turnRunning = false;

  /// 单测用内部时间线；页面路径写 [Conversation.messages]，不用这里。
  final List<TimelineItem> messages = [];

  /// 本轮原始 Codex 通知/请求（单测对照真源；页面不消费）。
  final List<Map<String, dynamic>> wireEvents = [];

  TurnPrompt? get pendingPrompt => _session?.pendingPrompt;
  bool get replyStreaming => _session?.replyStreaming ?? false;
  bool get turnRunning => _turnRunning;
  bool get isReady => _session != null;
  String? get threadId => _threadId;
  AppServerSession? get session => _session;

  void Function()? onChanged;

  /// 页面用：只拉起真实 Codex 进程并 initialize，不创建 thread。
  Future<void> ensureRuntime({
    required String codexBinary,
    required String codexHome,
    required Map<String, String> apiEnv,
  }) async {
    await dispose();
    wireEvents.clear();

    final binary = codexBinary.trim();
    if (binary.isEmpty) {
      throw StateError('Codex 可执行文件路径为空');
    }
    final home = codexHome.trim();
    if (home.isEmpty) {
      throw StateError('CODEX_HOME 为空');
    }

    final rpc = await _supervisor.start(
      codexBinary: binary,
      codexHome: home,
      extraEnv: apiEnv,
    );
    _wireSub = rpc.events.listen(_recordWire);
    final session = AppServerSession(rpc);
    await session.initialize();
    _session = session;
    onChanged?.call();
  }

  /// 单测用：ensureRuntime + 新建 thread，内部时间线清空。
  Future<void> start({
    required String cwd,
    required Map<String, String> apiEnv,
    String? model,
    String? modelProvider,
    String? expertSystemPrompt,
    String? expertRole,
    List<String>? runtimeWorkspaceRoots,
  }) async {
    final binary = (_codexBinary ?? await detectDefaultCodexBinaryPath() ?? '')
        .trim();
    if (binary.isEmpty) {
      throw StateError('找不到 codex_harness 自编译的 codex.exe');
    }
    final home = (_codexHome ?? await resolveDefaultCodexHomePath()).trim();
    await ensureRuntime(
      codexBinary: binary,
      codexHome: home,
      apiEnv: apiEnv,
    );

    _model = model;
    messages.clear();
    final session = _session!;
    session.expertSystemPrompt = expertSystemPrompt;
    session.expertRole = expertRole;
    _threadId = await session.startThread(
      cwd: cwd,
      runtimeWorkspaceRoots: runtimeWorkspaceRoots,
      model: model,
      modelProvider: modelProvider,
    );
    onChanged?.call();
  }

  /// 单测用：发送一轮并等真实 Codex 回合结束。
  Future<List<TimelineItem>> send(
    String text, {
    Map<String, Map<String, dynamic>>? additionalContext,
  }) async {
    final session = _session;
    final threadId = _threadId;
    if (session == null || threadId == null) {
      throw StateError('CodexConversation 尚未 start');
    }

    final before = messages.length;
    messages.add(TimelineItem(
      id: 'user-${DateTime.now().microsecondsSinceEpoch}',
      kind: TimelineKind.userText,
      text: text,
      createdAt: DateTime.now(),
    ));
    onChanged?.call();

    _turnRunning = true;
    onChanged?.call();
    try {
      await session.runTurn(
        threadId: threadId,
        userText: text,
        messages: messages,
        model: _model,
        additionalContext: additionalContext,
        onChanged: () => onChanged?.call(),
      );
    } finally {
      _turnRunning = false;
      onChanged?.call();
    }
    return messages.sublist(before);
  }

  Future<void> steer(
    String text, {
    Map<String, Map<String, dynamic>>? additionalContext,
  }) async {
    final session = _session;
    if (session == null) {
      throw StateError('没有进行中的回合可插话');
    }
    await session.steerTurn(
      text: text,
      additionalContext: additionalContext,
    );
  }

  Future<void> stop() async {
    await _session?.interruptTurn();
  }

  void answerPrompt(Map<String, dynamic> result) {
    _session?.submitPromptAnswer(result);
  }

  Future<void> dispose() async {
    await _wireSub?.cancel();
    _wireSub = null;
    await _session?.close();
    _session = null;
    await _supervisor.stop();
    _threadId = null;
    _turnRunning = false;
  }

  void _recordWire(JsonRpcInbound event) {
    if (event is JsonRpcServerRequest) {
      wireEvents.add({
        'id': event.id,
        'method': event.method,
        'params': event.params,
      });
      return;
    }
    wireEvents.add({
      'method': event.method,
      'params': event.params,
    });
  }
}
