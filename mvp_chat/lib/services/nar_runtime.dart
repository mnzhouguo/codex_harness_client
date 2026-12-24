import 'dart:ffi';
import 'dart:io';
import 'dart:isolate';

import 'package:ffi/ffi.dart';
import 'package:path/path.dart' as p;

typedef _CreateNative = Pointer<Void> Function(
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
);
typedef _CreateDart = Pointer<Void> Function(
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
  Pointer<Utf8>,
);

typedef _RunNative = Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>);
typedef _OpenNative = Pointer<Void> Function(Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>,
    Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>);
typedef _OpenDart = Pointer<Void> Function(Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>,
    Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>);
typedef _RunDart = Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>);
typedef _ToolActivity = Void Function(Int32);
typedef _SetActivityNative = Void Function(
    Pointer<Void>, Pointer<NativeFunction<_ToolActivity>>);
typedef _SetActivity = void Function(
    Pointer<Void>, Pointer<NativeFunction<_ToolActivity>>);

typedef _ErrorNative = Pointer<Utf8> Function(Pointer<Void>);
typedef _ErrorDart = Pointer<Utf8> Function(Pointer<Void>);

typedef _DestroyNative = Void Function(Pointer<Void>);
typedef _DestroyDart = void Function(Pointer<Void>);
typedef _ConfigureMcpNative = Int32 Function(
    Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>);
typedef _ConfigureMcp = int Function(
    Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>, Pointer<Utf8>);
typedef CloudMcpScope = ({String baseUrl, int workspaceId, String agentId});

class NarRuntimeException implements Exception {
  NarRuntimeException(this.message, {this.trace = '[]'});
  final String message;
  final String trace;

  @override
  String toString() => message;
}

class NarRunRequest {
  const NarRunRequest({
    required this.libraryPath,
    required this.baseUrl,
    required this.apiKey,
    required this.model,
    required this.workspace,
    required this.sessionDirectory,
    required this.prompt,
    required this.systemPrompt,
    required this.sandboxBinary,
    required this.sandboxHome,
    this.cloudMcp,
  });

  final String libraryPath;
  final String baseUrl;
  final String apiKey;
  final String model;
  final String workspace;
  final String sessionDirectory;
  final CloudMcpScope? cloudMcp;
  Object get configuration => (sessionDirectory, libraryPath, baseUrl, apiKey,
      model, workspace, systemPrompt, sandboxBinary, sandboxHome, cloudMcp);
  final String prompt;
  final String systemPrompt;
  final String sandboxBinary, sandboxHome;
}

enum NarActivity { thinking, toolStarted, toolReturned }

class NarRunResult {
  const NarRunResult({required this.reply, required this.trace});

  final String reply;
  final String trace;
}

/// Thin FFI wrapper around native-agent-runtime shared library.
class NarRuntime {
  NarRuntime._(
    this._create,
    this._openSession,
    this._run,
    this._lastTrace,
    this._lastError,
    this._userError,
    this._destroy,
    this._setActivity,
    this._configureMcp,
  );

  final _CreateDart _create;
  final _OpenDart _openSession;
  final _RunDart _run;
  final _ErrorDart _lastTrace;
  final _ErrorDart _lastError;
  final Pointer<Utf8> Function(Pointer<Utf8>) _userError;
  final _DestroyDart _destroy;
  final _SetActivity? _setActivity;
  final _ConfigureMcp? _configureMcp;
  Pointer<Void> _agent = nullptr;

  bool get isReady => _agent != nullptr;

  static NarRuntime open(String libraryPath) {
    final path = libraryPath.trim();
    if (path.isEmpty) {
      throw NarRuntimeException('NAR library path is empty');
    }
    if (!File(path).existsSync()) {
      throw NarRuntimeException('NAR library not found: $path');
    }

    final lib = DynamicLibrary.open(path);
    return NarRuntime._(
      lib.lookupFunction<_CreateNative, _CreateDart>(
        'nar_agent_create_with_prompt',
      ),
      lib.lookupFunction<_OpenNative, _OpenDart>('nar_agent_open_session'),
      lib.lookupFunction<_RunNative, _RunDart>('nar_agent_run'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_trace'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_error'),
      lib.lookupFunction<Pointer<Utf8> Function(Pointer<Utf8>),
          Pointer<Utf8> Function(Pointer<Utf8>)>('nar_user_error_message'),
      lib.lookupFunction<_DestroyNative, _DestroyDart>('nar_agent_destroy'),
      lib.providesSymbol('nar_agent_set_tool_activity_callback')
          ? lib.lookupFunction<_SetActivityNative, _SetActivity>(
              'nar_agent_set_tool_activity_callback')
          : null,
      lib.providesSymbol('nar_agent_configure_mcp')
          ? lib.lookupFunction<_ConfigureMcpNative, _ConfigureMcp>('nar_agent_configure_mcp')
          : null,
    );
  }

  void create({
    required String baseUrl,
    required String apiKey,
    required String model,
    required String workspace,
    required String systemPrompt,
    String? sessionDirectory,
  }) {
    close();
    final basePtr = baseUrl.toNativeUtf8();
    final keyPtr = apiKey.toNativeUtf8();
    final modelPtr = model.toNativeUtf8();
    final workspacePtr = workspace.toNativeUtf8();
    final promptPtr = systemPrompt.toNativeUtf8();
    final directoryPtr = sessionDirectory?.toNativeUtf8();
    try {
      _agent = directoryPtr == null
          ? _create(basePtr, keyPtr, modelPtr, workspacePtr, promptPtr)
          : _openSession(basePtr, keyPtr, modelPtr, workspacePtr, promptPtr, directoryPtr);
      if (_agent == nullptr) {
        throw NarRuntimeException('NAR 运行库未能使用当前模型配置和工作目录创建实例');
      }
    } finally {
      calloc.free(basePtr);
      calloc.free(keyPtr);
      calloc.free(modelPtr);
      calloc.free(workspacePtr);
      calloc.free(promptPtr);
      if (directoryPtr != null) calloc.free(directoryPtr);
    }
  }

  String run(String userInput) {
    if (_agent == nullptr) {
      throw NarRuntimeException('agent is not created');
    }
    final inputPtr = userInput.toNativeUtf8();
    try {
      final replyPtr = _run(_agent, inputPtr);
      if (replyPtr == nullptr) {
        throw NarRuntimeException(
          _userError(_lastError(_agent)).toDartString(),
          trace: lastTrace(),
        );
      }
      return replyPtr.toDartString();
    } finally {
      calloc.free(inputPtr);
    }
  }

  void _loadCloudTools(CloudMcpScope scope) {
    final configure = _configureMcp;
    if (configure == null) {
      throw NarRuntimeException('当前 NAR 运行库不支持云端 MCP，请在设置中选择新版运行库。');
    }
    using((arena) {
      final ok = configure(_agent, scope.baseUrl.toNativeUtf8(allocator: arena),
          scope.workspaceId.toString().toNativeUtf8(allocator: arena),
          scope.agentId.toNativeUtf8(allocator: arena));
      if (ok != 1) throw NarRuntimeException(_lastError(_agent).toDartString());
    });
  }

  /// JSON array of tool steps from the last run.
  String lastTrace() {
    if (_agent == nullptr) {
      return '[]';
    }
    return _lastTrace(_agent).toDartString();
  }

  String describeSavedError(String diagnostic) {
    final raw = diagnostic.toNativeUtf8();
    try {
      return _userError(raw).toDartString();
    } finally {
      calloc.free(raw);
    }
  }

  void close() {
    if (_agent != nullptr) {
      _destroy(_agent);
      _agent = nullptr;
    }
  }

  static Future<SendPort>? _worker;

  static Future<SendPort> _startWorker() async {
    final ready = ReceivePort();
    try {
      await Isolate.spawn(_serve, ready.sendPort);
      return await ready.first as SendPort;
    } finally {
      ready.close();
    }
  }

  static void _serve(SendPort ready) {
    final inbox = ReceivePort();
    ready.send(inbox.sendPort);
    NarRuntime? runtime;
    Object? configuration;
    RandomAccessFile? lock;
    void release() {
      runtime?.close();
      runtime = null;
      lock?.closeSync();
      lock = null;
      configuration = null;
    }

    inbox.listen((message) {
      final (request, port) = message as (NarRunRequest?, SendPort);
      if (request == null) {
        release();
        inbox.close();
        port.send(true);
        return;
      }
      NativeCallable<_ToolActivity>? callback;
      try {
        if (configuration != request.configuration) {
          release();
          final directory = Directory(request.sessionDirectory)..createSync(recursive: true);
          lock = File(p.join(directory.path, 'session.lock')).openSync(mode: FileMode.append);
          lock!.lockSync(FileLock.exclusive);
          if (!const bool.fromEnvironment('NAR_USE_SYSTEM_BASH')) {
            _configureReadOnlyShell(request);
          }
          runtime = NarRuntime.open(request.libraryPath);
          runtime!.create(baseUrl: request.baseUrl, apiKey: request.apiKey,
              model: request.model, workspace: request.workspace, systemPrompt: request.systemPrompt,
              sessionDirectory: directory.path);
          configuration = request.configuration;
        }
        final agent = runtime!;
        if (request.cloudMcp case final scope?) agent._loadCloudTools(scope);
        if (agent._setActivity != null) {
          callback = NativeCallable<_ToolActivity>.isolateLocal((int active) {
            port.send(active == 1 ? NarActivity.toolStarted : NarActivity.toolReturned);
          });
          agent._setActivity(agent._agent, callback.nativeFunction);
        }
        port.send(NarActivity.thinking);
        final reply = agent.run(request.prompt);
        port.send(NarRunResult(reply: reply, trace: agent.lastTrace()));
      } catch (error) {
        if (configuration == null) release();
        if (error is! NarRuntimeException) {
          stderr.writeln('NAR session error: $error');
        }
        port.send(error is NarRuntimeException ? error : NarRuntimeException(
            '无法运行当前对话。请检查运行库和会话目录后重试。'));
      } finally {
        if (callback != null) {
          runtime!._setActivity!(runtime!._agent, nullptr);
          callback.close();
        }
      }
    });
  }

  static Future<NarRunResult> executeAsync(NarRunRequest request, {
    required void Function(NarActivity) onProgress,
  }) async {
    final worker = await (_worker ??= _startWorker());
    final events = ReceivePort();
    try {
      worker.send((request, events.sendPort));
      await for (final event in events) {
        if (event is NarRunResult) return event;
        if (event is NarRuntimeException) throw event;
        onProgress(event as NarActivity);
      }
      throw NarRuntimeException('NAR 会话已结束');
    } finally {
      events.close();
    }
  }

  static Future<void> stopWorker() async {
    final pending = _worker;
    _worker = null;
    if (pending == null) return;
    final stopped = ReceivePort();
    try {
      (await pending).send((null, stopped.sendPort));
      await stopped.first;
    } finally {
      stopped.close();
    }
  }

  static void _configureReadOnlyShell(NarRunRequest request) {
    final launcher = p.join(p.dirname(Platform.resolvedExecutable), 'readonly_bash.exe');
    if (!Platform.isWindows || !File(launcher).existsSync()) {
      throw NarRuntimeException('只读命令运行器不可用');
    }
    // NAR resolves Bash with the Windows CRT getenv API at agent creation.
    final crt = DynamicLibrary.open('ucrtbase.dll');
    final put = crt.lookupFunction<Int32 Function(Pointer<Utf16>, Pointer<Utf16>),
        int Function(Pointer<Utf16>, Pointer<Utf16>)>('_wputenv_s');
    final env = {
      'MVP_SANDBOX_CODEX': request.sandboxBinary,
      'MVP_SANDBOX_HOME': request.sandboxHome,
      'NAR_BASH': launcher,
    };
    final original = Platform.environment['NAR_BASH'];
    if (original != null && original != launcher) env['MVP_ORIGINAL_BASH'] = original;
    for (final entry in env.entries) {
      final key = entry.key.toNativeUtf16(), value = entry.value.toNativeUtf16();
      try {
        if (put(key, value) != 0) throw NarRuntimeException('无法设置只读命令运行器');
      } finally {
        calloc.free(key);
        calloc.free(value);
      }
    }
  }

  /// Opens the library and creates an agent once to validate config.
  static Future<void> probeAsync({
    required String libraryPath,
    required String baseUrl,
    required String apiKey,
    required String model,
    required String workspace,
    required String systemPrompt,
  }) {
    return Isolate.run(() {
      final runtime = NarRuntime.open(libraryPath);
      try {
        runtime.create(
          baseUrl: baseUrl,
          apiKey: apiKey,
          model: model,
          workspace: workspace,
          systemPrompt: systemPrompt,
        );
      } finally {
        runtime.close();
      }
    });
  }
}

String defaultNarLibraryPath() {
  if (Platform.isWindows) {
    return r'D:\code\native-agent-runtime\build\tdd\src\Release\agent_runtime.dll';
  }
  return 'libagent_runtime.so';
}
