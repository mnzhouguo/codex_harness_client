import 'dart:ffi';
import 'dart:io';
import 'dart:isolate';

import 'package:ffi/ffi.dart';

typedef _CreateNative = Pointer<Void> Function(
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
);

typedef _RunNative = Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>);
typedef _RunDart = Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>);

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
  });

  final String libraryPath;
  final String baseUrl;
  final String apiKey;
  final String model;
  final String workspace;
  final String prompt;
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
  );

  final _CreateDart _create;
  final _RunDart _run;
  final _ErrorDart _lastTrace;
  final _ErrorDart _lastError;
  final _DestroyDart _destroy;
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
      lib.lookupFunction<_CreateNative, _CreateDart>('nar_agent_create'),
      lib.lookupFunction<_RunNative, _RunDart>('nar_agent_run'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_trace'),
      lib.lookupFunction<_ErrorNative, _ErrorDart>('nar_agent_last_error'),
      lib.lookupFunction<_DestroyNative, _DestroyDart>('nar_agent_destroy'),
    );
  }

  void create({
    required String baseUrl,
    required String apiKey,
    required String model,
    required String workspace,
  }) {
    close();
    final basePtr = baseUrl.toNativeUtf8();
    final keyPtr = apiKey.toNativeUtf8();
    final modelPtr = model.toNativeUtf8();
    final workspacePtr = workspace.toNativeUtf8();
    try {
      _agent = _create(basePtr, keyPtr, modelPtr, workspacePtr);
      if (_agent == nullptr) {
        throw NarRuntimeException('nar_agent_create failed');
      }
    } finally {
      calloc.free(basePtr);
      calloc.free(keyPtr);
      calloc.free(modelPtr);
      calloc.free(workspacePtr);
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
  static Future<NarRunResult> executeAsync(NarRunRequest request) {
    return Isolate.run(() => execute(request));
  }

  static NarRunResult execute(NarRunRequest request) {
    final runtime = NarRuntime.open(request.libraryPath);
    try {
      runtime.create(
        baseUrl: request.baseUrl,
        apiKey: request.apiKey,
        model: request.model,
        workspace: request.workspace,
      );
      final reply = runtime.run(request.prompt);
      return NarRunResult(reply: reply, trace: runtime.lastTrace());
    } finally {
      runtime.close();
    }
  }

  /// Opens the library and creates an agent once to validate config.
  static Future<void> probeAsync({
    required String libraryPath,
    required String baseUrl,
    required String apiKey,
    required String model,
    required String workspace,
  }) {
    return Isolate.run(() {
      final runtime = NarRuntime.open(libraryPath);
      try {
        runtime.create(
          baseUrl: baseUrl,
          apiKey: apiKey,
          model: model,
          workspace: workspace,
        );
      } finally {
        runtime.close();
      }
    });
  }
}

String defaultNarLibraryPath() {
  if (Platform.isWindows) {
    return r'D:\code\native-agent-runtime\build-core\src\Debug\agent_runtime.dll';
  }
  return 'libagent_runtime.so';
}
