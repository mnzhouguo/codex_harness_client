import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'json_rpc_client.dart';
import 'nar_runtime.dart';

/// In-process JSON-RPC façade over NAR FFI, so both engines share one wire style.
class NarJsonRpcServer {
  NarJsonRpcServer({
    required this.libraryPath,
    required this.baseUrl,
    required this.apiKey,
    required this.model,
    required this.workspace,
  });

  final String libraryPath;
  final String baseUrl;
  final String apiKey;
  final String model;
  final String workspace;

  StreamController<List<int>>? _outbound;
  JsonRpcClient? _client;
  var _nextNotif = 1;
  String? _threadId;

  JsonRpcClient get client {
    final c = _client;
    if (c == null) throw StateError('NAR JSON-RPC not started');
    return c;
  }

  Future<JsonRpcClient> start() async {
    await close();
    final outbound = StreamController<List<int>>();
    _outbound = outbound;
    _client = JsonRpcClient(
      stdout: outbound.stream,
      writeLine: _onClientWrite,
    );
    return _client!;
  }

  Future<void> close() async {
    await _client?.close();
    _client = null;
    final outbound = _outbound;
    _outbound = null;
    if (outbound != null && !outbound.isClosed) {
      await outbound.close();
    }
  }

  void _onClientWrite(String line) {
    unawaited(_handleLine(line));
  }

  Future<void> _handleLine(String line) async {
    Map<String, dynamic> msg;
    try {
      final decoded = jsonDecode(line);
      if (decoded is! Map) return;
      msg = Map<String, dynamic>.from(decoded);
    } catch (_) {
      return;
    }

    final method = msg['method']?.toString();
    final id = msg['id'];
    if (method == null || id == null) return;

    try {
      final params = msg['params'];
      final paramsMap = params is Map
          ? Map<String, dynamic>.from(params)
          : <String, dynamic>{};
      final result = await _handle(method, paramsMap);
      _write({'id': id, 'result': result});
    } catch (e) {
      _write({
        'id': id,
        'error': {'code': -32000, 'message': e.toString()},
      });
    }
  }

  Future<Map<String, dynamic>> _handle(
    String method,
    Map<String, dynamic> params,
  ) async {
    switch (method) {
      case 'initialize':
        await NarRuntime.probeAsync(
          libraryPath: libraryPath,
          baseUrl: baseUrl,
          apiKey: apiKey,
          model: model,
          workspace: workspace,
        );
        return {
          'userAgent': 'mvp_chat-nar/0.2.0',
          'codexHome': workspace,
          'platformFamily': 'windows',
          'platformOs': 'windows',
        };
      case 'thread/start':
        _threadId = 'nar_${DateTime.now().millisecondsSinceEpoch}';
        return {
          'thread': {'id': _threadId},
          'model': model,
          'modelProvider': 'nar',
          'cwd': workspace,
        };
      case 'thread/resume':
        _threadId = params['threadId']?.toString() ?? _threadId;
        return {
          'thread': {'id': _threadId},
        };
      case 'turn/start':
        return _runTurn(params);
      default:
        throw UnsupportedError('NAR JSON-RPC 不支持: $method');
    }
  }

  Future<Map<String, dynamic>> _runTurn(Map<String, dynamic> params) async {
    final threadId = params['threadId']?.toString() ?? _threadId ?? 'nar';
    final turnId = 'turn_${_nextNotif++}';
    final input = params['input'];
    final buf = StringBuffer();
    if (input is List) {
      for (final part in input) {
        if (part is Map && part['type'] == 'text') {
          buf.writeln(part['text'] ?? '');
        }
      }
    }
    final additional = params['additionalContext'];
    if (additional is Map) {
      for (final entry in additional.entries) {
        final value = entry.value;
        if (value is Map && value['value'] != null) {
          buf.writeln(value['value']);
        }
      }
    }
    final prompt = buf.toString().trim();

    _notify('turn/started', {
      'threadId': threadId,
      'turn': {'id': turnId, 'status': 'inProgress'},
    });

    final result = await NarRuntime.executeAsync(
      NarRunRequest(
        libraryPath: libraryPath,
        baseUrl: baseUrl,
        apiKey: apiKey,
        model: model,
        workspace: workspace,
        prompt: prompt,
      ),
    );

    _emitTrace(threadId, turnId, result.trace);

    final msgId = 'msg_${_nextNotif++}';
    _notify('item/started', {
      'threadId': threadId,
      'turnId': turnId,
      'item': {'type': 'agentMessage', 'id': msgId, 'text': ''},
      'startedAtMs': DateTime.now().millisecondsSinceEpoch,
    });
    const chunk = 48;
    for (var i = 0; i < result.reply.length; i += chunk) {
      final end = min(i + chunk, result.reply.length);
      _notify('item/agentMessage/delta', {
        'threadId': threadId,
        'turnId': turnId,
        'itemId': msgId,
        'delta': result.reply.substring(i, end),
      });
      await Future<void>.delayed(const Duration(milliseconds: 8));
    }
    _notify('item/completed', {
      'threadId': threadId,
      'turnId': turnId,
      'item': {
        'type': 'agentMessage',
        'id': msgId,
        'text': result.reply,
      },
      'completedAtMs': DateTime.now().millisecondsSinceEpoch,
    });
    _notify('turn/completed', {
      'threadId': threadId,
      'turn': {'id': turnId, 'status': 'completed'},
    });
    return {
      'turn': {'id': turnId, 'status': 'completed'},
    };
  }

  void _emitTrace(String threadId, String turnId, String traceJson) {
    List<dynamic> steps;
    try {
      steps = jsonDecode(traceJson) as List<dynamic>;
    } catch (_) {
      return;
    }
    for (final raw in steps) {
      if (raw is! Map) continue;
      final name = (raw['name'] ?? 'tool').toString();
      final arguments = (raw['arguments'] ?? '').toString();
      final content = (raw['content'] ?? '').toString();
      var command = arguments;
      try {
        final args = jsonDecode(arguments);
        if (args is Map && args['command'] != null) {
          command = args['command'].toString();
        }
      } catch (_) {}
      final id = 'tool_${_nextNotif++}';
      final title = command.trim().isEmpty ? name : command.trim();
      _notify('item/started', {
        'threadId': threadId,
        'turnId': turnId,
        'item': {
          'type': 'commandExecution',
          'id': id,
          'command': title,
          'cwd': workspace,
          'status': 'inProgress',
          'commandActions': [],
        },
        'startedAtMs': DateTime.now().millisecondsSinceEpoch,
      });
      _notify('item/completed', {
        'threadId': threadId,
        'turnId': turnId,
        'item': {
          'type': 'commandExecution',
          'id': id,
          'command': title,
          'cwd': workspace,
          'status': 'completed',
          'commandActions': [],
          'aggregatedOutput': content,
        },
        'completedAtMs': DateTime.now().millisecondsSinceEpoch,
      });
    }
  }

  void _notify(String method, Map<String, dynamic> params) {
    _write({
      'method': method,
      'params': params,
      'emittedAtMs': DateTime.now().millisecondsSinceEpoch,
    });
  }

  void _write(Map<String, dynamic> message) {
    final outbound = _outbound;
    if (outbound == null || outbound.isClosed) return;
    outbound.add(utf8.encode('${jsonEncode(message)}\n'));
  }
}
