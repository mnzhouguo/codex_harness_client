import 'dart:async';
import 'dart:convert';
import 'dart:io';

typedef JsonRpcWriteLine = void Function(String line);
typedef JsonRpcFlush = Future<void> Function();

/// Line-delimited JSON-RPC client (Codex app-server style; no `jsonrpc: 2.0` field).
class JsonRpcClient {
  JsonRpcClient({
    required Stream<List<int>> stdout,
    required JsonRpcWriteLine writeLine,
    JsonRpcFlush? flush,
  })  : _writeLine = writeLine,
        _flush = flush {
    _stdoutSub = utf8.decoder
        .bind(stdout)
        .transform(const LineSplitter())
        .listen(_onLine, onDone: _onDone, onError: _onError);
  }

  /// Convenience constructor for a child process stdio pair.
  factory JsonRpcClient.fromProcess(Process process) {
    return JsonRpcClient(
      stdout: process.stdout,
      writeLine: (line) => process.stdin.writeln(line),
      flush: () => process.stdin.flush(),
    );
  }

  final JsonRpcWriteLine _writeLine;
  final JsonRpcFlush? _flush;
  StreamSubscription<String>? _stdoutSub;
  final _pending = <Object, Completer<Map<String, dynamic>>>{};
  final _events = StreamController<JsonRpcInbound>.broadcast();
  var _nextId = 1;
  var _closed = false;

  Stream<JsonRpcInbound> get events => _events.stream;

  Future<Map<String, dynamic>> request(
    String method, [
    Map<String, dynamic>? params,
  ]) async {
    if (_closed) {
      return Future.error(StateError('JSON-RPC client is closed'));
    }
    final id = _nextId++;
    final completer = Completer<Map<String, dynamic>>();
    _pending[id] = completer;
    await _write({
      'id': id,
      'method': method,
      if (params != null) 'params': params,
    });
    return completer.future;
  }

  Future<void> notify(String method, [Map<String, dynamic>? params]) async {
    if (_closed) return;
    await _write({
      'method': method,
      if (params != null) 'params': params,
    });
  }

  Future<void> respond(Object id, Map<String, dynamic> result) async {
    if (_closed) return;
    await _write({'id': id, 'result': result});
  }

  Future<void> respondError(
    Object id, {
    required int code,
    required String message,
  }) async {
    if (_closed) return;
    await _write({
      'id': id,
      'error': {'code': code, 'message': message},
    });
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await _stdoutSub?.cancel();
    _stdoutSub = null;
    for (final c in _pending.values) {
      if (!c.isCompleted) {
        c.completeError(StateError('JSON-RPC client closed'));
      }
    }
    _pending.clear();
    await _events.close();
  }

  Future<void> _write(Map<String, dynamic> message) async {
    _writeLine(jsonEncode(message));
    final flush = _flush;
    if (flush != null) {
      await flush();
    }
  }

  void _onLine(String line) {
    final trimmed = line.trim();
    if (trimmed.isEmpty) return;
    Map<String, dynamic> msg;
    try {
      final decoded = jsonDecode(trimmed);
      if (decoded is! Map) return;
      msg = Map<String, dynamic>.from(decoded);
    } catch (_) {
      return;
    }

    final id = msg['id'];
    // Codex may emit `"error": null` alongside result — null is not a failure.
    final err = msg['error'];
    if (id != null && err != null) {
      final pending = _pending.remove(id);
      final message = err is Map
          ? (err['message']?.toString() ?? 'JSON-RPC error')
          : 'JSON-RPC error';
      pending?.completeError(JsonRpcException(message, raw: msg));
      return;
    }
    if (id != null && msg.containsKey('result')) {
      final pending = _pending.remove(id);
      final result = msg['result'];
      pending?.complete(
        result is Map
            ? Map<String, dynamic>.from(result)
            : <String, dynamic>{'value': result},
      );
      return;
    }

    final method = msg['method']?.toString();
    if (method == null || method.isEmpty) return;

    final params = msg['params'];
    final paramsMap = params is Map
        ? Map<String, dynamic>.from(params)
        : <String, dynamic>{};

    if (id != null) {
      _events.add(
        JsonRpcServerRequest(id: id, method: method, params: paramsMap),
      );
    } else {
      _events.add(
        JsonRpcNotification(method: method, params: paramsMap),
      );
    }
  }

  void _onDone() {
    for (final c in _pending.values) {
      if (!c.isCompleted) {
        c.completeError(StateError('JSON-RPC stdout closed'));
      }
    }
    _pending.clear();
  }

  void _onError(Object error, StackTrace st) {
    if (!_events.isClosed) {
      _events.addError(error, st);
    }
  }
}

class JsonRpcException implements Exception {
  JsonRpcException(this.message, {this.raw});
  final String message;
  final Map<String, dynamic>? raw;

  @override
  String toString() => message;
}

sealed class JsonRpcInbound {
  const JsonRpcInbound({required this.method, required this.params});
  final String method;
  final Map<String, dynamic> params;
}

class JsonRpcNotification extends JsonRpcInbound {
  const JsonRpcNotification({required super.method, required super.params});
}

class JsonRpcServerRequest extends JsonRpcInbound {
  const JsonRpcServerRequest({
    required this.id,
    required super.method,
    required super.params,
  });
  final Object id;
}
