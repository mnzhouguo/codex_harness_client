import 'dart:async';
import 'dart:convert';
import 'package:path/path.dart' as p;

import '../models/message.dart';
import '../models/turn_prompt.dart';
import 'developer_instructions.dart';
import 'json_rpc_client.dart';
import 'selection_skill_service.dart';
import 'thread_turn_coordinator.dart';

/// High-level Codex app-server session over JSON-RPC.
class AppServerSession implements AgentThreadSession {
  AppServerSession(this._rpc);

  final JsonRpcClient _rpc;
  SelectionSkill? selectionSkill;
  /// 专家包等批量 Skill 的 extraRoots（与 [selectionSkill] 合并）。
  List<String> skillExtraRoots = const [];
  /// 当前对话云端专家人设；创建/恢复 thread 时写入 developerInstructions。
  String? expertSystemPrompt;
  String? expertRole;
  ({String url, int workspaceId})? cloudMcp;
  final _threadScopes = <String, ({String url, int workspaceId})?>{};
  SearchEvidence? searchEvidence;
  bool _selectionSkillRootsSet = false;
  StreamSubscription<JsonRpcInbound>? _sub;
  var _initialized = false;

  final _cards = <String, TimelineItem>{};
  final _deferred = <void Function()>[];
  String? _streamingItemId;
  var _awaitingPrompt = false;
  var _flushing = false;
  var _turnOpen = false;
  String? _threadId;
  String? _activeTurnId;
  String? _turnCwd;
  List<TimelineItem>? _messages;
  DateTime? _turnStarted;
  Completer<void>? _turnDone;
  Object? _turnError;
  void Function()? _onChanged;
  _OpenPrompt? _prompt;

  /// 当前停住回合的提问；没有则为空。
  TurnPrompt? get pendingPrompt => _prompt?.view;

  /// 有一条助手文字正在往外写。
  bool get replyStreaming => _streamingItemId != null;

  Map<String, dynamic> _sandboxPolicy(String cwd) => {
        'type': 'workspaceWrite',
        'writableRoots': [cwd],
        // 与常见 Codex workspace-write 配置一致，允许联网工具；越权仍走 on-request。
        'networkAccess': true,
      };

  Map<String, dynamic> get _threadConfig => {
    'windows.sandbox': 'unelevated',
    if (cloudMcp case final server?)
      'mcp_servers.agent_cloud': {
        'url': server.url,
        'http_headers': {'X-Workspace-Id': server.workspaceId.toString()},
        'startup_timeout_sec': 10,
      },
  };

  Future<void> initialize() async {
    if (_initialized) return;
    _sub ??= _rpc.events.listen(_onInbound);
    await _rpc.request('initialize', {
      'clientInfo': {
        'name': 'mvp_chat',
        'title': '企业 AI 空间',
        'version': '0.2.0',
      },
      'capabilities': {'experimentalApi': true},
    });
    await _rpc.notify('initialized');
    _initialized = true;
  }

  @override
  Future<String> startThread({
    required String cwd,
    List<String>? runtimeWorkspaceRoots,
    String? model,
    String? modelProvider,
  }) async {
    await initialize();
    _turnCwd = cwd;
    final developerInstructions = await DeveloperInstructions.build(
      expertSystemPrompt: expertSystemPrompt,
      expertRole: expertRole,
    );
    final result = await _rpc.request('thread/start', {
      'cwd': cwd,
      'approvalPolicy': 'on-request',
      'sandbox': 'workspace-write',
      'config': _threadConfig,
      // 无专家时不传：沿用 Codex 自带系统指令，禁止客户端自写默认人设。
      if (developerInstructions != null)
        'developerInstructions': developerInstructions,
      if (runtimeWorkspaceRoots != null && runtimeWorkspaceRoots.isNotEmpty)
        'runtimeWorkspaceRoots': runtimeWorkspaceRoots,
      if (model != null && model.trim().isNotEmpty) 'model': model.trim(),
      if (modelProvider != null && modelProvider.trim().isNotEmpty)
        'modelProvider': modelProvider.trim(),
    });
    final thread = result['thread'];
    if (thread is Map && thread['id'] != null) {
      final id = thread['id'].toString();
      _threadScopes[id] = cloudMcp;
      return id;
    }
    throw StateError('thread/start 未返回 thread.id');
  }

  @override
  Future<void> resumeThread(String threadId) async {
    await initialize();
    // A live Codex thread keeps its original MCP clients on resume.
    if (_threadScopes[threadId] != cloudMcp) {
      throw StateError('Agent 或工作空间已切换，需要新建运行时线程。');
    }
    final cwd = _turnCwd;
    final developerInstructions = await DeveloperInstructions.build(
      expertSystemPrompt: expertSystemPrompt,
      expertRole: expertRole,
    );
    await _rpc.request('thread/resume', {
      'threadId': threadId,
      'sandbox': 'workspace-write',
      'approvalPolicy': 'on-request',
      if (cwd != null && cwd.isNotEmpty) 'cwd': cwd,
      'config': _threadConfig,
      if (developerInstructions != null)
        'developerInstructions': developerInstructions,
    });
  }

  @override
  Future<void> runTurn({
    required String threadId,
    String? model,
    required String userText,
    required List<TimelineItem> messages,
    Map<String, Map<String, dynamic>>? additionalContext,
    void Function()? onChanged,
  }) async {
    await initialize();
    await _prepareSkills();
    _messages = messages;
    _threadId = threadId;
    _activeTurnId = null;
    _onChanged = onChanged;
    _cards.clear();
    _deferred.clear();
    _streamingItemId = null;
    _awaitingPrompt = false;
    _turnError = null;
    _turnStarted = DateTime.now();
    _turnOpen = true;
    _turnDone = Completer<void>();

    final cwd = _turnCwd ?? '';
    try {
      final started = await _rpc.request('turn/start', {
        'threadId': threadId,
        if (cwd.isNotEmpty) 'sandboxPolicy': _sandboxPolicy(cwd),
        'approvalPolicy': 'on-request',
        if (model != null && model.trim().isNotEmpty) 'model': model.trim(),
        'input': [
          {'type': 'text', 'text': userText},
          if (selectionSkill case final skill?)
            {'type': 'skill', 'name': skill.name, 'path': skill.path},
        ],
        if (additionalContext != null) 'additionalContext': additionalContext,
      });
      _noteTurn(started);
      await _turnDone!.future.timeout(
        const Duration(minutes: 3),
        onTimeout: () => throw TimeoutException(
          '等待模型回复超时（3 分钟）。请检查网络 / NAR_API_KEY / 知识库是否过大。',
        ),
      );
    } finally {
      _turnOpen = false;
      if (_prompt != null && !_prompt!.answer.isCompleted) {
        _answerPrompt(_cancelledBody());
      }
      onChanged?.call();
    }
  }

  /// 把一句新的用户输入插进当前回合。
  Future<void> steerTurn({
    required String text,
    Map<String, Map<String, dynamic>>? additionalContext,
  }) async {
    final threadId = _threadId;
    final turnId = _activeTurnId;
    if (threadId == null || turnId == null || turnId.isEmpty) {
      throw StateError('no active turn to steer');
    }
    await _rpc.request('turn/steer', {
      'threadId': threadId,
      'expectedTurnId': turnId,
      'input': [
        {'type': 'text', 'text': text},
      ],
      if (additionalContext != null) 'additionalContext': additionalContext,
    });
  }

  /// 停止当前回合。排队中的审批按取消回答。
  Future<void> interruptTurn() async {
    _answerPrompt(_cancelledBody());
    final threadId = _threadId;
    final turnId = _activeTurnId;
    if (threadId == null || turnId == null || turnId.isEmpty) {
      _settleOpenItems();
      _completeTurn();
      return;
    }
    try {
      await _rpc.request('turn/interrupt', {
        'threadId': threadId,
        'turnId': turnId,
      });
    } catch (error) {
      _turnError = error;
      _settleOpenItems();
      _completeTurn();
    }
  }

  /// 用户对当前提问的回答。回合从停下的地方继续。
  void submitPromptAnswer(Map<String, dynamic> result) {
    _answerPrompt(result);
  }

  Future<void> close() async {
    await _sub?.cancel();
    _sub = null;
    _initialized = false;
    _answerPrompt(_cancelledBody());
    final done = _turnDone;
    if (done != null && !done.isCompleted) {
      done.completeError(StateError('session closed'));
    }
  }

  Future<void> _prepareSkills() async {
    final skill = selectionSkill;
    final roots = <String>{
      ...skillExtraRoots.where((root) => root.trim().isNotEmpty),
      if (skill != null) p.dirname(p.dirname(skill.path)),
    };
    if (roots.isNotEmpty) {
      await _rpc.request('skills/extraRoots/set', {
        'extraRoots': roots.toList(),
      });
      _selectionSkillRootsSet = true;
      final result = await _rpc.request('skills/list', {'forceReload': true});
      final entries = result['data'];
      if (skill != null) {
        final found = entries is List && entries.whereType<Map>().any((entry) {
          final skills = entry['skills'];
          return skills is List && skills.whereType<Map>().any((item) {
            final path = item['path'];
            return path is String &&
                item['enabled'] == true &&
                p.equals(path, skill.path);
          });
        });
        if (!found) {
          throw StateError('Codex 未能加载已同步的 Skill，请检查 Skill 内容与配置。');
        }
      }
    } else if (_selectionSkillRootsSet) {
      await _rpc.request('skills/extraRoots/set', {'extraRoots': <String>[]});
      _selectionSkillRootsSet = false;
    }
  }

  void _onInbound(JsonRpcInbound event) {
    if (event is JsonRpcServerRequest) {
      _handleServerRequest(event);
      return;
    }
    _ingest(event.method, event.params);
  }

  void _ingest(String method, Map<String, dynamic> params) {
    if (!_turnOpen) return;
    _noteTurn(params);
    if (params['threadId'] != null && params['threadId'] != _threadId) return;
    if (_shouldDefer(method, params)) {
      _deferred.add(() => _dispatch(method, params));
      return;
    }
    _dispatch(method, params);
  }

  bool _shouldDefer(String method, Map<String, dynamic> params) {
    // 对齐 Codex TUI interrupt queue：一旦有排队项，后续事件继续入队，避免打乱 FIFO。
    if (_awaitingPrompt || _deferred.isNotEmpty) return true;
    final streaming = _streamingItemId;
    if (streaming == null) return false;
    if (method == 'item/agentMessage/delta') {
      return params['itemId']?.toString() != streaming;
    }
    if (method == 'item/completed') {
      final item = params['item'];
      return !(item is Map &&
          item['type'] == 'agentMessage' &&
          item['id']?.toString() == streaming);
    }
    return true;
  }

  void _flushDeferred() {
    if (_flushing) return;
    _flushing = true;
    while (_deferred.isNotEmpty &&
        _streamingItemId == null &&
        !_awaitingPrompt) {
      final action = _deferred.removeAt(0);
      action();
    }
    _flushing = false;
  }

  void _dispatch(String method, Map<String, dynamic> params) {
    switch (method) {
      case 'item/agentMessage/delta':
        _appendAssistant(
          params['itemId']?.toString() ?? '',
          params['delta']?.toString() ?? '',
        );
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        _appendReasoning(
          params['itemId']?.toString() ?? 'reasoning',
          params['delta']?.toString() ?? '',
        );
      case 'item/started':
        _onItemStarted(params);
      case 'item/completed':
        _onItemCompleted(params);
      case 'item/commandExecution/outputDelta':
        _onCommandOutputDelta(params);
      case 'turn/completed':
        _onTurnCompleted(params);
      case 'error':
        _turnError = params['message'] ?? params.toString();
        _status('错误：$_turnError');
      default:
        break;
    }
  }

  void _handleServerRequest(JsonRpcServerRequest req) {
    if (!_turnOpen || _shouldDefer(req.method, req.params)) {
      if (!_turnOpen) {
        unawaited(_rpc.respond(req.id, _declinedBody(req.method, req.params)));
        return;
      }
      _deferred.add(() => _presentRequest(req));
      return;
    }
    _presentRequest(req);
  }

  void _presentRequest(JsonRpcServerRequest req) {
    final prompt = _promptFrom(req);
    if (prompt == null) {
      unawaited(
        _rpc.respondError(
          req.id,
          code: -32601,
          message: 'Method not supported by mvp_chat: ${req.method}',
        ),
      );
      return;
    }
    _awaitingPrompt = true;
    final answer = Completer<Map<String, dynamic>>();
    _prompt = _OpenPrompt(req.id, prompt, answer);
    _onChanged?.call();
    unawaited(() async {
      final result = await answer.future;
      if (identical(_prompt?.answer, answer)) {
        _prompt = null;
        _onChanged?.call();
      }
      _awaitingPrompt = false;
      try {
        await _rpc.respond(req.id, result);
      } catch (_) {
        // 回合可能已经结束。
      }
      _flushDeferred();
    }());
  }

  TurnPrompt? _promptFrom(JsonRpcServerRequest req) {
    final params = req.params;
    switch (req.method) {
      case 'item/commandExecution/requestApproval':
        final command = params['command']?.toString() ?? '';
        final reason = params['reason']?.toString() ?? '';
        final detail = [
          if (command.isNotEmpty) command,
          if (reason.isNotEmpty) reason,
        ].join('\n');
        return TurnPrompt(
          kind: 'command',
          title: '是否执行这条命令',
          detail: detail.isEmpty ? 'Codex 请求执行一条命令' : detail,
        );
      case 'item/fileChange/requestApproval':
        final reason = params['reason']?.toString() ?? '';
        return TurnPrompt(
          kind: 'file',
          title: '是否允许修改文件',
          detail: reason.isEmpty ? 'Codex 请求写入工作区里的文件' : reason,
        );
      case 'item/permissions/requestApproval':
        final reason = params['reason']?.toString() ?? '';
        final permissions = params['permissions'];
        return TurnPrompt(
          kind: 'permissions',
          title: '是否授予额外权限',
          detail: reason.isEmpty ? 'Codex 请求超出当前沙箱的权限' : reason,
          permissions: permissions is Map
              ? Map<String, dynamic>.from(permissions)
              : const {},
        );
      case 'item/tool/requestUserInput':
        final raw = params['questions'];
        final questions = <TurnQuestion>[];
        if (raw is List) {
          for (final entry in raw.whereType<Map>()) {
            final options = <String>[];
            final rawOptions = entry['options'];
            if (rawOptions is List) {
              for (final option in rawOptions.whereType<Map>()) {
                final label = option['label']?.toString() ?? '';
                if (label.isNotEmpty) options.add(label);
              }
            }
            questions.add(TurnQuestion(
              id: entry['id']?.toString() ?? '',
              header: entry['header']?.toString() ?? '',
              question: entry['question']?.toString() ?? '',
              options: options,
            ));
          }
        }
        final first = questions.isEmpty ? '' : questions.first.question;
        return TurnPrompt(
          kind: 'questions',
          title: questions.length <= 1 ? '需要你回答' : '需要你回答 ${questions.length} 个问题',
          detail: first,
          questions: questions,
        );
      default:
        return null;
    }
  }

  void _answerPrompt(Map<String, dynamic> result) {
    final pending = _prompt;
    if (pending == null || pending.answer.isCompleted) return;
    pending.answer.complete(result);
  }

  Map<String, dynamic> _cancelledBody() {
    final kind = _prompt?.view.kind;
    if (kind == 'questions') return {'answers': <String, dynamic>{}};
    if (kind == 'permissions') return {'permissions': <String, dynamic>{}};
    return {'decision': 'cancel'};
  }

  Map<String, dynamic> _declinedBody(String method, Map<String, dynamic> params) {
    if (method == 'item/tool/requestUserInput') {
      return {'answers': <String, dynamic>{}};
    }
    if (method == 'item/permissions/requestApproval') {
      return {'permissions': <String, dynamic>{}};
    }
    return {'decision': 'decline'};
  }

  void _noteTurn(Map<String, dynamic> params) {
    final turnId = params['turnId']?.toString();
    if (turnId != null && turnId.isNotEmpty) _activeTurnId = turnId;
    final turn = params['turn'];
    if (turn is Map && turn['id'] != null) {
      final id = turn['id'].toString();
      if (id.isNotEmpty) _activeTurnId = id;
    }
  }

  void _appendAssistant(String itemId, String delta) {
    if (itemId.isEmpty || delta.isEmpty) return;
    final card = _ensureAssistant(itemId);
    card.text = '${card.text}$delta';
    card.running = true;
    _streamingItemId = itemId;
    _onChanged?.call();
  }

  void _appendReasoning(String itemId, String delta) {
    if (delta.isEmpty) return;
    var card = _cards[itemId];
    if (card == null) {
      card = TimelineItem(
        id: itemId,
        kind: TimelineKind.reasoning,
        text: '',
        createdAt: DateTime.now(),
        running: true,
      );
      _cards[itemId] = card;
      _messages?.add(card);
    }
    card.text = '${card.text}$delta';
    _onChanged?.call();
  }

  TimelineItem _ensureAssistant(String itemId) {
    final existing = _cards[itemId];
    if (existing != null) return existing;
    final card = TimelineItem(
      id: itemId,
      kind: TimelineKind.assistantText,
      text: '',
      createdAt: DateTime.now(),
      running: true,
    );
    _cards[itemId] = card;
    _messages?.add(card);
    return card;
  }

  void _onItemStarted(Map<String, dynamic> params) {
    final raw = params['item'];
    if (raw is! Map) return;
    final item = Map<String, dynamic>.from(raw);
    final type = item['type']?.toString();
    final id = item['id']?.toString();
    if (id == null || id.isEmpty) return;
    if (type == 'agentMessage') {
      final card = _ensureAssistant(id);
      final text = item['text']?.toString() ?? '';
      if (text.isNotEmpty && card.text.isEmpty) card.text = text;
      final phase = item['phase']?.toString();
      if (phase != null && phase.isNotEmpty) card.phase = phase;
      if (text.isNotEmpty && item['questions'] == null) {
        _streamingItemId = id;
      }
      _onChanged?.call();
      return;
    }
    final card = _toolCard(type, id, item, running: true);
    if (card == null) return;
    _cards[id] = card;
    _messages?.add(card);
    _onChanged?.call();
  }

  void _onItemCompleted(Map<String, dynamic> params) {
    final raw = params['item'];
    if (raw is! Map) return;
    final item = Map<String, dynamic>.from(raw);
    final type = item['type']?.toString();
    final id = item['id']?.toString();
    if (type == 'agentMessage' && id != null) {
      final card = _ensureAssistant(id);
      final text = item['text']?.toString() ?? '';
      if (text.isNotEmpty) card.text = text;
      final phase = item['phase']?.toString();
      if (phase != null && phase.isNotEmpty) card.phase = phase;
      card.running = false;
      if (_streamingItemId == id) _streamingItemId = null;
      _onChanged?.call();
      _flushDeferred();
      return;
    }
    if (type == 'mcpToolCall' &&
        item['server'] == 'agent_cloud' &&
        item['status'] == 'completed' &&
        item['error'] == null) {
      searchEvidence?.observe(item['tool'], item['result']);
    }
    if (id == null) return;
    final card = _cards[id] ?? _toolCard(type, id, item, running: false);
    if (card == null) return;
    if (!_cards.containsKey(id)) {
      _cards[id] = card;
      _messages?.add(card);
    }
    card.running = false;
    if (type == 'commandExecution') {
      final output = item['aggregatedOutput']?.toString();
      if (output != null && output.trim().isNotEmpty) card.text = output.trim();
      final command = item['command']?.toString();
      if (command != null && command.isNotEmpty) card.title = command;
    } else if (type == 'mcpToolCall' || type == 'dynamicToolCall') {
      card.text = jsonEncode(item['error'] ?? item['result'] ?? item['contentItems']);
    } else if (type == 'fileChange') {
      final paths = _pathsFromChanges(item['changes']);
      if (paths.isNotEmpty) card.paths = paths;
    } else if (type == 'reasoning') {
      final summary = item['summary'];
      if (summary is List && summary.isNotEmpty) {
        card.text = summary.map((e) => e.toString()).join('\n');
      }
    } else if (type == 'plan') {
      final text = item['text']?.toString() ?? '';
      if (text.isNotEmpty) card.text = text;
    } else if (type == 'webSearch') {
      final query = item['query']?.toString() ?? '';
      if (query.isNotEmpty) card.title = '搜索 · $query';
    }
    _onChanged?.call();
  }

  TimelineItem? _toolCard(
    String? type,
    String id,
    Map<String, dynamic> item, {
    required bool running,
  }) {
    return switch (type) {
      'commandExecution' => TimelineItem(
          id: id,
          kind: TimelineKind.command,
          title: item['command']?.toString() ?? '命令执行',
          text: '',
          createdAt: DateTime.now(),
          running: running,
        ),
      'mcpToolCall' => TimelineItem(
          id: id,
          kind: TimelineKind.command,
          title: 'MCP · ${item['tool'] ?? '工具'}',
          detail: jsonEncode(item['arguments']),
          createdAt: DateTime.now(),
          running: running,
        ),
      'dynamicToolCall' => TimelineItem(
          id: id,
          kind: TimelineKind.command,
          title: '${item['tool'] ?? '工具'}',
          detail: jsonEncode(item['arguments']),
          createdAt: DateTime.now(),
          running: running,
        ),
      'webSearch' => TimelineItem(
          id: id,
          kind: TimelineKind.command,
          title: '搜索',
          text: '',
          createdAt: DateTime.now(),
          running: running,
        ),
      'fileChange' => TimelineItem(
          id: id,
          kind: TimelineKind.fileChange,
          title: '文件变更',
          paths: _pathsFromChanges(item['changes']),
          createdAt: DateTime.now(),
          running: running,
        ),
      'reasoning' => TimelineItem(
          id: id,
          kind: TimelineKind.reasoning,
          text: '',
          createdAt: DateTime.now(),
          running: running,
        ),
      'plan' => TimelineItem(
          id: id,
          kind: TimelineKind.assistantText,
          text: item['text']?.toString() ?? '',
          createdAt: DateTime.now(),
          running: running,
        ),
      _ => null,
    };
  }

  void _onCommandOutputDelta(Map<String, dynamic> params) {
    final id = params['itemId']?.toString();
    final delta = params['delta']?.toString() ?? '';
    if (id == null || delta.isEmpty) return;
    final card = _cards[id];
    if (card == null) return;
    card.text = '${card.text}$delta';
    _onChanged?.call();
  }

  void _onTurnCompleted(Map<String, dynamic> params) {
    _noteTurn(params);
    final turn = params['turn'];
    final status = turn is Map ? turn['status']?.toString() : null;
    final err = _extractTurnError(params);
    _settleOpenItems();
    if (status == 'interrupted') {
      _status('已停止');
    } else if (err != null || status == 'failed') {
      _turnError = err ?? '回合失败';
      _status('错误：$_turnError');
    } else {
      final reply = _lastAssistant();
      final started = _turnStarted;
      if (reply != null && started != null) {
        final elapsed = DateTime.now().difference(started);
        reply.elapsedSeconds = elapsed.isNegative ? 0 : elapsed.inSeconds;
      }
    }
    _onChanged?.call();
    _completeTurn();
  }

  TimelineItem? _lastAssistant() {
    final messages = _messages;
    if (messages == null) return null;
    TimelineItem? last;
    for (final item in messages) {
      if (item.kind == TimelineKind.assistantText) last = item;
    }
    return last;
  }

  void _settleOpenItems() {
    _streamingItemId = null;
    final messages = _messages;
    if (messages == null) return;
    for (final item in messages) {
      if (item.running) item.running = false;
    }
  }

  void _status(String text) {
    _messages?.add(TimelineItem(
      id: 'status-${DateTime.now().microsecondsSinceEpoch}',
      kind: TimelineKind.status,
      text: text,
      createdAt: DateTime.now(),
    ));
    _onChanged?.call();
  }

  List<String> _pathsFromChanges(Object? changes) {
    final paths = <String>[];
    if (changes is! List) return paths;
    for (final c in changes) {
      if (c is Map && c['path'] != null) paths.add(c['path'].toString());
    }
    return paths;
  }

  Object? _extractTurnError(Map<String, dynamic> params) {
    final turn = params['turn'];
    if (turn is! Map) return null;
    final error = turn['error'];
    if (error == null) return null;
    if (error is Map) return error['message'] ?? error.toString();
    return error;
  }

  void _completeTurn() {
    _turnOpen = false;
    final done = _turnDone;
    if (done != null && !done.isCompleted) done.complete();
  }
}

class _OpenPrompt {
  _OpenPrompt(this.rpcId, this.view, this.answer);
  final Object rpcId;
  final TurnPrompt view;
  final Completer<Map<String, dynamic>> answer;
}
