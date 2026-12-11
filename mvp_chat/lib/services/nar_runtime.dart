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

class NarRuntimeException implements Exception {
  NarRuntimeException(this.message);
  final String message;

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
    required this.prompt,
    required this.systemPrompt,
    required this.sandboxBinary,
    required this.sandboxHome,
  });

  final String libraryPath;
  final String baseUrl;
  final String apiKey;
  final String model;
  final String workspace;
  final String prompt;
  final String systemPrompt;
  final String sandboxBinary, sandboxHome;
}

class NarRunResult {
  const NarRunResult({required this.reply, required this.trace});

  final String reply;
  final String trace;
}

/// Thin FFI wrapper around native-agent-runtime shared library.
class NarRuntime {
  NarRuntime._(
    this._create,
    this._run,
    this._lastTrace,
    this._lastError,
    this._destroy,
    this._setActivity,
  );

  final _CreateDart _create;
  final _RunDart _run;
  final _ErrorDart _lastTrace;
  final _ErrorDart _lastError;
  final _DestroyDart _destroy;
  final _SetActivity? _setActivity;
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
      lib.lookupFunction<_RunNative, _RunDart>('nar_agent_run'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_trace'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_error'),
      lib.lookupFunction<_DestroyNative, _DestroyDart>('nar_agent_destroy'),
      lib.providesSymbol('nar_agent_set_tool_activity_callback')
          ? lib.lookupFunction<_SetActivityNative, _SetActivity>(
              'nar_agent_set_tool_activity_callback')
          : null,
    );
  }

  void create({
    required String baseUrl,
    required String apiKey,
    required String model,
    required String workspace,
    required String systemPrompt,
  }) {
    close();
    final basePtr = baseUrl.toNativeUtf8();
    final keyPtr = apiKey.toNativeUtf8();
    final modelPtr = model.toNativeUtf8();
    final workspacePtr = workspace.toNativeUtf8();
    final promptPtr = systemPrompt.toNativeUtf8();
    try {
      _agent = _create(basePtr, keyPtr, modelPtr, workspacePtr, promptPtr);
      if (_agent == nullptr) {
        throw NarRuntimeException('NAR 运行库未能使用当前模型配置和工作目录创建实例');
      }
    } finally {
      calloc.free(basePtr);
      calloc.free(keyPtr);
      calloc.free(modelPtr);
      calloc.free(workspacePtr);
      calloc.free(promptPtr);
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
        final err = _lastError(_agent).toDartString();
        throw NarRuntimeException(err.isEmpty ? 'nar_agent_run failed' : err);
      }
      return replyPtr.toDartString();
    } finally {
      calloc.free(inputPtr);
    }
  }

  /// JSON array of tool steps from the last run.
  String lastTrace() {
    if (_agent == nullptr) {
      return '[]';
    }
    return _lastTrace(_agent).toDartString();
  }

  void close() {
    if (_agent != nullptr) {
      _destroy(_agent);
      _agent = nullptr;
    }
  }

  /// Creates, runs, and destroys an agent on a background isolate.
  /// Native `nar_agent_run` is blocking; never call it on the UI isolate.
  static Future<NarRunResult> executeAsync(
    NarRunRequest request, {
    required void Function(String) onProgress,
  }) async {
    final events = ReceivePort();
    events.listen((event) => onProgress(event as String));
    try {
      return await _runInWorker(request, events.sendPort);
    } finally {
      events.close();
    }
  }

  static Future<NarRunResult> _runInWorker(
          NarRunRequest request, SendPort port) =>
      Isolate.run(() => execute(request, progress: port));

  static NarRunResult execute(NarRunRequest request, {SendPort? progress}) {
    _configureReadOnlyShell(request);
    final runtime = NarRuntime.open(request.libraryPath);
    NativeCallable<_ToolActivity>? callback;
    try {
      runtime.create(
        baseUrl: request.baseUrl,
        apiKey: request.apiKey,
        model: request.model,
        workspace: request.workspace,
        systemPrompt: request.systemPrompt,
      );
      if (progress != null && runtime._setActivity != null) {
        callback = NativeCallable<_ToolActivity>.isolateLocal((int active) {
          progress.send(active == 1 ? '正在调用工具 · Bash' : '正在分析工具结果');
        });
        runtime._setActivity(runtime._agent, callback.nativeFunction);
      }
      progress?.send('正在思考');
      final reply = runtime.run(request.prompt);
      return NarRunResult(reply: reply, trace: runtime.lastTrace());
    } finally {
      runtime.close();
      callback?.close();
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
