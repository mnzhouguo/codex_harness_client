import 'dart:async';
import 'dart:convert';
import 'package:flutter/services.dart' show rootBundle;
import 'package:path/path.dart' as p;

import '../models/message.dart';
import 'json_rpc_client.dart';
import 'selection_skill_service.dart';
import 'thread_turn_coordinator.dart';

/// High-level Codex app-server session over JSON-RPC.
class AppServerSession implements AgentThreadSession {
  AppServerSession(this._rpc);

  final JsonRpcClient _rpc;
  SelectionSkill? selectionSkill;
  ({String url, int workspaceId})? cloudMcp;
  final _threadScopes = <String, ({String url, int workspaceId})?>{};
  SearchEvidence? searchEvidence;
  bool _selectionSkillRootsSet = false;
  StreamSubscription<JsonRpcInbound>? _sub;
  var _initialized = false;

  final _toolCards = <String, TimelineItem>{};
  final _activeTools = <String, String>{};
  String? _threadId;
  List<TimelineItem>? _messages;
  TimelineItem? _assistant;
  Completer<void>? _turnDone;
  Object? _turnError;
  void Function()? _onChanged;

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
    final result = await _rpc.request('thread/start', {
      'cwd': cwd,
      'approvalPolicy': 'never',
      'sandbox': 'read-only',
      'config': _threadConfig,
      'developerInstructions': await rootBundle.loadString('assets/prompts/assistant.txt', cache: false),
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
    await _rpc.request('thread/resume', {
      'threadId': threadId,
      'sandbox': 'read-only',
      'approvalPolicy': 'never',
      'config': _threadConfig,
      'developerInstructions': await rootBundle.loadString('assets/prompts/assistant.txt', cache: false),
    });
  }

  @override
  Future<void> runTurn({
    required String threadId,
    String? model,
    required String userText,
    required List<TimelineItem> messages,
    required TimelineItem assistant,
    Map<String, Map<String, dynamic>>? additionalContext,
    void Function()? onChanged,
  }) async {
    await initialize();
    final skill = selectionSkill;
    if (skill != null) {
      await _rpc.request('skills/extraRoots/set', {
        'extraRoots': [p.dirname(p.dirname(skill.path))],
      });
      _selectionSkillRootsSet = true;
      final result = await _rpc.request('skills/list', {'forceReload': true});
      final entries = result['data'];
      final found = entries is List && entries.whereType<Map>().any((entry) {
        final skills = entry['skills'];
        return skills is List && skills.whereType<Map>().any((item) {
          final path = item['path'];
          return path is String && item['enabled'] == true && p.equals(path, skill.path);
        });
      });
      if (!found) throw StateError('Codex 未能加载已同步的 Skill，请检查 Skill 内容与配置。');
    } else if (_selectionSkillRootsSet) {
      await _rpc.request('skills/extraRoots/set', {'extraRoots': <String>[]});
      _selectionSkillRootsSet = false;
    }
    _messages = messages;
    _assistant = assistant;
    _threadId = threadId;
    _onChanged = onChanged;
    _toolCards.clear();
    _activeTools.clear();
    _progress('正在思考');
    _turnError = null;
    _turnDone = Completer<void>();

    await _rpc.request('turn/start', {
      'threadId': threadId,
      'sandboxPolicy': {'type': 'readOnly', 'networkAccess': false},
      'approvalPolicy': 'never',
      if (model != null && model.trim().isNotEmpty) 'model': model.trim(),
      'input': [
        {'type': 'text', 'text': userText},
        if (skill != null)
          {'type': 'skill', 'name': skill.name, 'path': skill.path},
      ],
      if (additionalContext != null) 'additionalContext': additionalContext,
    });

    await _turnDone!.future.timeout(
      const Duration(minutes: 3),
      onTimeout: () => throw TimeoutException(
        '等待模型回复超时（3 分钟）。请检查网络 / NAR_API_KEY / 知识库是否过大。',
      ),
    );

    assistant.running = false;
    if (_turnError != null && assistant.text.trim().isEmpty) {
      assistant.text = '错误：$_turnError';
    }
    onChanged?.call();
  }

  Future<void> close() async {
    await _sub?.cancel();
    _sub = null;
    _initialized = false;
    final done = _turnDone;
    if (done != null && !done.isCompleted) {
      done.completeError(StateError('session closed'));
    }
  }

  void _onInbound(JsonRpcInbound event) {
    if (event is JsonRpcServerRequest) {
      _handleServerRequest(event);
      return;
    }
    _handleNotification(event.method, event.params);
  }

  void _handleServerRequest(JsonRpcServerRequest req) {
    switch (req.method) {
      case 'item/commandExecution/requestApproval':
      case 'item/fileChange/requestApproval':
        unawaited(_rpc.respond(req.id, {'decision': 'decline'}));
      case 'item/permissions/requestApproval':
        unawaited(_rpc.respond(req.id, {'permissions': <String, dynamic>{}}));
      default:
        // ignore: avoid_print
        print('unsupported server request: ${req.method}');
        unawaited(
          _rpc.respondError(
            req.id,
            code: -32601,
            message: 'Method not supported by mvp_chat: ${req.method}',
          ),
        );
    }
  }

  void _handleNotification(String method, Map<String, dynamic> params) {
    if (_assistant?.running != true ||
        (params['threadId'] != null && params['threadId'] != _threadId)) {
      return;
    }
    switch (method) {
      case 'item/agentMessage/delta':
        _appendAssistant(params['delta']?.toString() ?? '');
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
        final err = _extractTurnError(params);
        if (err != null) _turnError = err;
        final turn = params['turn'];
        if (turn is Map && turn['status'] == 'completed' && err == null) {
          _assistant?.recordCompletion();
        }
        _completeTurn();
      case 'error':
        _turnError = params['message'] ?? params.toString();
      default:
        break;
    }
  }

  void _appendAssistant(String delta) {
    if (delta.isEmpty) return;
    final assistant = _assistant;
    if (assistant == null) return;
    _progress('正在撰写回复');
    assistant.text = '${assistant.text}$delta';
    _onChanged?.call();
  }

  void _appendReasoning(String itemId, String delta) {
    if (delta.isEmpty) return;
    _progress('正在思考');
    var card = _toolCards[itemId];
    if (card == null) {
      card = TimelineItem(
        id: itemId,
        kind: TimelineKind.reasoning,
        text: '',
        createdAt: DateTime.now(),
        running: true,
      );
      _toolCards[itemId] = card;
      _insertBeforeAssistant(card);
    }
    card.text = '${card.text}$delta';
    _onChanged?.call();
  }

  void _progress(String phase) {
    final current = _activeTools.isEmpty ? phase : _activeTools.values.last;
    if (_assistant?.progress == current) return;
    _assistant?.progress = current;
    _onChanged?.call();
  }

  void _onItemStarted(Map<String, dynamic> params) {
    final raw = params['item'];
    if (raw is! Map) return;
    final item = Map<String, dynamic>.from(raw);
    final type = item['type']?.toString();
    final id = item['id']?.toString();
    if (id == null || id.isEmpty) return;

    final tool = switch (type) {
      'commandExecution' => '正在调用工具 · 终端',
      'fileChange' => '正在修改文件',
      'webSearch' => '正在搜索',
      'mcpToolCall' ||
      'dynamicToolCall' =>
        '正在调用工具 · ${item['tool'] ?? '外部工具'}',
      _ => null,
    };
    if (tool != null) {
      _activeTools[id] = tool;
      _progress(tool);
    } else if (type == 'reasoning') {
      _progress('正在思考');
    }

    TimelineItem? card;
    if (type == 'commandExecution') {
      card = TimelineItem(
        id: id,
        kind: TimelineKind.command,
        title: item['command']?.toString() ?? '命令执行',
        detail: '',
        createdAt: DateTime.now(),
        running: true,
      );
    } else if (type == 'mcpToolCall') {
      card = TimelineItem(
        id: id,
        kind: TimelineKind.command,
        title: 'MCP · ${item['tool'] ?? '工具'}',
        detail: jsonEncode(item['arguments']),
        createdAt: DateTime.now(),
        running: true,
      );
    } else if (type == 'fileChange') {
      card = TimelineItem(
        id: id,
        kind: TimelineKind.fileChange,
        title: '文件变更',
        paths: _pathsFromChanges(item['changes']),
        createdAt: DateTime.now(),
        running: true,
      );
    } else if (type == 'reasoning') {
      card = TimelineItem(
        id: id,
        kind: TimelineKind.reasoning,
        text: '',
        createdAt: DateTime.now(),
        running: true,
      );
    }
    if (card == null) return;
    _toolCards[id] = card;
    _insertBeforeAssistant(card);
    _onChanged?.call();
  }

  void _onItemCompleted(Map<String, dynamic> params) {
    final raw = params['item'];
    if (raw is! Map) return;
    final item = Map<String, dynamic>.from(raw);
    final type = item['type']?.toString();
    final id = item['id']?.toString();

    if (type == 'agentMessage') {
      final text = item['text']?.toString() ?? '';
      final assistant = _assistant;
      if (assistant != null && text.isNotEmpty) {
        assistant.text = text;
        _onChanged?.call();
      }
      return;
    }
    if (type == 'mcpToolCall' && item['server'] == 'agent_cloud' &&
        item['status'] == 'completed' && item['error'] == null) {
      searchEvidence?.observe(item['tool'], item['result']);
    }
    if (id == null) return;
    if (_activeTools.remove(id) != null) _progress('正在分析工具结果');
    final card = _toolCards[id];
    if (card == null) return;
    card.running = false;
    if (type == 'commandExecution') {
      final output = item['aggregatedOutput']?.toString();
      if (output != null && output.trim().isNotEmpty) {
        card.detail = output.trim();
      }
      final command = item['command']?.toString();
      if (command != null && command.isNotEmpty) card.title = command;
    } else if (type == 'mcpToolCall') {
      card.detail = jsonEncode(item['error'] ?? item['result']);
    } else if (type == 'fileChange') {
      final paths = _pathsFromChanges(item['changes']);
      if (paths.isNotEmpty) card.paths = paths;
    } else if (type == 'reasoning') {
      final summary = item['summary'];
      if (summary is List && summary.isNotEmpty) {
        card.text = summary.map((e) => e.toString()).join('\n');
      }
    }
    _onChanged?.call();
  }

  void _onCommandOutputDelta(Map<String, dynamic> params) {
    final id = params['itemId']?.toString();
    final delta = params['delta']?.toString() ?? '';
    if (id == null || delta.isEmpty) return;
    final card = _toolCards[id];
    if (card == null) return;
    card.detail = '${card.detail ?? ''}$delta';
    _onChanged?.call();
  }

  void _insertBeforeAssistant(TimelineItem card) {
    final messages = _messages;
    final assistant = _assistant;
    if (messages == null || assistant == null) return;
    final idx = messages.indexOf(assistant);
    if (idx >= 0) {
      messages.insert(idx, card);
    } else {
      messages.add(card);
    }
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
    final done = _turnDone;
    if (done != null && !done.isCompleted) done.complete();
  }
}
