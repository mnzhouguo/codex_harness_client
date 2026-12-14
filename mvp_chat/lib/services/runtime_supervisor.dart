import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'json_rpc_client.dart';

class RuntimeSupervisorException implements Exception {
  RuntimeSupervisorException(this.message);
  final String message;

  @override
  String toString() => message;
}

/// Spawns `codex app-server --stdio` and owns its process lifetime.
class RuntimeSupervisor {
  Process? _process;
  JsonRpcClient? _rpc;
  StreamSubscription<String>? _stderrSub;
  final _stderrLines = <String>[];

  bool get isRunning => _process != null;
  JsonRpcClient? get rpc => _rpc;
  List<String> get recentStderr => List.unmodifiable(_stderrLines);

  Future<JsonRpcClient> start({
    required String codexBinary,
    required String codexHome,
    Map<String, String>? extraEnv,
  }) async {
    await stop();

    final binary = codexBinary.trim();
    if (binary.isEmpty) {
      throw RuntimeSupervisorException('Codex 可执行文件路径为空');
    }
    if (!await File(binary).exists()) {
      throw RuntimeSupervisorException('Codex 可执行文件不存在: $binary');
    }

    final home = codexHome.trim();
    if (home.isEmpty) {
      throw RuntimeSupervisorException('CODEX_HOME 为空');
    }
    await Directory(home).create(recursive: true);

    final env = <String, String>{
      ...Platform.environment,
      'CODEX_HOME': home,
      'CODEX_INTERNAL_APP_SERVER_REMOTE_CONTROL_DISABLED': '1',
      if (extraEnv != null) ...extraEnv,
      if (Platform.isWindows) 'CODEX_WINDOWS_REGISTERED_CORE': '0',
    };

    final process = await Process.start(
      binary,
      const ['app-server', '--stdio'],
      environment: env,
      workingDirectory: home,
      mode: ProcessStartMode.normal,
    );
    _process = process;
    _stderrLines.clear();
    _stderrSub = utf8.decoder
        .bind(process.stderr)
        .transform(const LineSplitter())
        .listen((line) {
      _stderrLines.add(line);
      if (_stderrLines.length > 200) {
        _stderrLines.removeRange(0, _stderrLines.length - 200);
      }
      // ignore: avoid_print
      print('[codex stderr] $line');
    });

    final rpc = JsonRpcClient.fromProcess(process);
    _rpc = rpc;

    unawaited(
      process.exitCode.then((code) async {
        if (identical(_process, process)) {
          await _teardown(exitCode: code);
        }
      }),
    );

    return rpc;
  }

  Future<void> stop() async {
    final process = _process;
    _process = null;
    final rpc = _rpc;
    _rpc = null;
    await rpc?.close();
    await _stderrSub?.cancel();
    _stderrSub = null;
    if (process != null) {
      process.kill(ProcessSignal.sigkill);
      try {
        await process.exitCode.timeout(const Duration(seconds: 2));
      } catch (_) {}
    }
  }

  Future<void> _teardown({int? exitCode}) async {
    final rpc = _rpc;
    _rpc = null;
    _process = null;
    await rpc?.close();
    await _stderrSub?.cancel();
    _stderrSub = null;
  }
}
