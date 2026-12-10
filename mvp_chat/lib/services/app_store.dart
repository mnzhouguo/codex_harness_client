import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;

import '../models/chat_engine.dart';
import '../models/conversation.dart';
import '../models/knowledge_base.dart';
import '../models/message.dart';
import 'app_server_session.dart';
import 'knowledge_service.dart';
import 'local_store.dart';
import 'nar_json_rpc.dart';
import 'nar_runtime.dart';
import 'path_defaults.dart';
import 'runtime_supervisor.dart';

enum RuntimeStatus { idle, ready, failed }

class AppStore extends ChangeNotifier {
  LocalStore? _store;

  final KnowledgeService knowledge = KnowledgeService();
  final RuntimeSupervisor _codexSupervisor = RuntimeSupervisor();

  AppServerSession? _session;
  NarJsonRpcServer? _narServer;

  final List<Conversation> conversations = [];
  final List<KnowledgeBase> knowledgeBases = [];
  List<KbNode> fileTree = [];

  String? activeId;
  String? activeKbId;
  String? openFilePath;
  String editorText = '';
  bool editorDirty = false;
  String workDirectory = '';

  ChatEngine chatEngine = ChatEngine.codex;

  String codexBinaryPath = '';
  String codexHomePath = '';
  String codexModel = '';
  String codexModelProvider = '';

  String narLibraryPath = '';
  String narBaseUrl = 'https://llm.talkweb.com.cn/v1';
  String narApiKey = '';
  String narModel = 'glm-5.3-flash';
  bool autoStartRuntime = true;
  bool loaded = false;
  String? kbError;
  bool sending = false;
  RuntimeStatus runtimeStatus = RuntimeStatus.idle;
  String? runtimeLastError;

  bool get hasWorkDirectory => workDirectory.trim().isNotEmpty;
  bool get isRuntimeReady => runtimeStatus == RuntimeStatus.ready;

  /// Compatibility aliases used by older settings widgets/tests.
  RuntimeStatus get narStatus => runtimeStatus;
  String? get narLastError => runtimeLastError;

  String get openFileLabel {
    final path = openFilePath;
    if (path == null || path.isEmpty) return '未打开文档';
    return p.basename(path);
  }

  Conversation? get active {
    if (activeId == null) return null;
    for (final c in conversations) {
      if (c.id == activeId) return c;
    }
    return null;
  }

  KnowledgeBase? get activeKb {
    if (activeKbId == null) return null;
    for (final k in knowledgeBases) {
      if (k.id == activeKbId) return k;
    }
    return null;
  }

  String _newId() =>
      '${DateTime.now().millisecondsSinceEpoch}_${Random().nextInt(1 << 32)}';

  Future<void> load() async {
    try {
      _store ??= await LocalStore.open('mvp_chat_state_v2.json');
      final rawText = await _store!.read();
      if (rawText != null && rawText.isNotEmpty) {
        final raw = jsonDecode(rawText) as Map<String, dynamic>;
        workDirectory = (raw['workDirectory'] as String?) ?? '';
        chatEngine = ChatEngine.fromName(raw['chatEngine'] as String?);
        codexBinaryPath = (raw['codexBinaryPath'] as String?) ?? '';
        codexHomePath = (raw['codexHomePath'] as String?) ?? '';
        codexModel = (raw['codexModel'] as String?) ?? '';
        codexModelProvider = (raw['codexModelProvider'] as String?) ?? '';
        narLibraryPath = (raw['narLibraryPath'] as String?) ?? '';
        narBaseUrl = (raw['narBaseUrl'] as String?) ?? narBaseUrl;
        narApiKey = (raw['narApiKey'] as String?) ?? '';
        narModel = (raw['narModel'] as String?) ?? narModel;
        autoStartRuntime =
            (raw['autoStartRuntime'] as bool?) ?? autoStartRuntime;
        activeId = raw['activeId'] as String?;
        activeKbId = raw['activeKbId'] as String?;
        openFilePath = raw['openFilePath'] as String?;
        conversations
          ..clear()
          ..addAll(
            (raw['conversations'] as List<dynamic>? ?? []).map(
              (e) => Conversation.fromJson(e as Map<String, dynamic>),
            ),
          );
        knowledgeBases
          ..clear()
          ..addAll(
            (raw['knowledgeBases'] as List<dynamic>? ?? []).map(
              (e) => KnowledgeBase.fromJson(e as Map<String, dynamic>),
            ),
          );
      }
    } catch (e) {
      debugPrint('load failed: $e');
    }

    if (codexBinaryPath.trim().isEmpty) {
      codexBinaryPath =
          await detectDefaultCodexBinaryPath() ?? defaultCodexBinaryPath();
    }
    if (codexHomePath.trim().isEmpty) {
      codexHomePath = await resolveDefaultCodexHomePath();
    }
    if (narLibraryPath.trim().isEmpty) {
      final detected = await detectDefaultNarLibraryPath();
      narLibraryPath = detected ?? defaultNarLibraryPath();
    }
    if (narApiKey.trim().isEmpty) {
      final processKey = Platform.environment['NAR_API_KEY'];
      if (processKey != null && processKey.trim().isNotEmpty) {
        narApiKey = processKey.trim();
      }
    }
    final envBase = Platform.environment['NAR_BASE_URL'];
    if ((envBase ?? '').trim().isNotEmpty &&
        (narBaseUrl == 'https://llm.talkweb.com.cn/v1' || narBaseUrl.isEmpty)) {
      narBaseUrl = envBase!.trim();
    }
    final envModel = Platform.environment['NAR_MODEL'];
    if ((envModel ?? '').trim().isNotEmpty && narModel == 'glm-5.3-flash') {
      narModel = envModel!.trim();
    }

    if (conversations.isEmpty) {
      createConversation(select: true);
    } else {
      activeId ??= conversations.first.id;
    }

    if (activeKbId == null && knowledgeBases.isNotEmpty) {
      activeKbId = knowledgeBases.first.id;
    }

    loaded = true;
    notifyListeners();

    if (activeKb != null) {
      await refreshFileTree();
      if (openFilePath != null) {
        await openFile(openFilePath!);
      }
    }

    if (autoStartRuntime && hasWorkDirectory) {
      await startRuntime();
    } else {
      notifyListeners();
    }
  }

  Future<void> save() async {
    _store ??= await LocalStore.open('mvp_chat_state_v2.json');
    final payload = {
      'workDirectory': workDirectory,
      'chatEngine': chatEngine.name,
      'codexBinaryPath': codexBinaryPath,
      'codexHomePath': codexHomePath,
      'codexModel': codexModel,
      'codexModelProvider': codexModelProvider,
      'narLibraryPath': narLibraryPath,
      'narBaseUrl': narBaseUrl,
      'narApiKey': narApiKey,
      'narModel': narModel,
      'autoStartRuntime': autoStartRuntime,
      'activeId': activeId,
      'activeKbId': activeKbId,
      'openFilePath': openFilePath,
      'conversations': conversations.map((c) => c.toJson()).toList(),
      'knowledgeBases': knowledgeBases.map((k) => k.toJson()).toList(),
    };
    await _store!.write(jsonEncode(payload));
  }

  Future<void> setChatEngine(ChatEngine engine) async {
    if (chatEngine == engine) return;
    chatEngine = engine;
    await stopRuntime();
    final conv = active;
    if (conv != null) {
      conv.engine = engine;
      conv.threadId = null;
    }
    notifyListeners();
    await save();
    if (autoStartRuntime && hasWorkDirectory) {
      await startRuntime();
    }
  }

  Future<bool> startRuntime() async {
    try {
      final cwd = workDirectory.trim();
      if (cwd.isEmpty) {
        throw StateError('工程工作目录未配置');
      }
      await _disposeSession();

      if (chatEngine == ChatEngine.codex) {
        final extraEnv = <String, String>{};
        if (narApiKey.trim().isNotEmpty) {
          // config.toml talkweb provider uses env_key = "NAR_API_KEY".
          extraEnv['NAR_API_KEY'] = narApiKey.trim();
        }
        final rpc = await _codexSupervisor.start(
          codexBinary: codexBinaryPath,
          codexHome: codexHomePath,
          extraEnv: extraEnv.isEmpty ? null : extraEnv,
        );
        _session = AppServerSession(rpc);
        await _session!.initialize();
      } else {
        if (narApiKey.trim().isEmpty) {
          throw NarRuntimeException('NAR API Key 未配置');
        }
        _narServer = NarJsonRpcServer(
          libraryPath: narLibraryPath,
          baseUrl: narBaseUrl.trim().isEmpty
              ? 'https://llm.talkweb.com.cn/v1'
              : narBaseUrl.trim(),
          apiKey: narApiKey.trim(),
          model: narModel.trim().isEmpty ? 'glm-5.3-flash' : narModel.trim(),
          workspace: cwd,
        );
        final rpc = await _narServer!.start();
        _session = AppServerSession(rpc);
        await _session!.initialize();
      }

      runtimeStatus = RuntimeStatus.ready;
      runtimeLastError = null;
      // 新 app-server 进程不继承内存中的 thread；发送时会 resume/重建。
      notifyListeners();
      await save();
      return true;
    } catch (e) {
      runtimeStatus = RuntimeStatus.failed;
      runtimeLastError = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<void> stopRuntime() async {
    await _disposeSession();
    runtimeStatus = RuntimeStatus.idle;
    runtimeLastError = null;
    notifyListeners();
  }

  Future<void> _disposeSession() async {
    await _session?.close();
    _session = null;
    await _narServer?.close();
    _narServer = null;
    await _codexSupervisor.stop();
  }

  Future<void> createKnowledgeBase({
    required String name,
    required String rootPath,
  }) async {
    var path = rootPath.trim();
    while (path.length > 3 && (path.endsWith('\\') || path.endsWith('/'))) {
      path = path.substring(0, path.length - 1);
    }
    final kb = KnowledgeBase(
      id: _newId(),
      name: name.trim(),
      rootPath: path,
    );
    knowledgeBases.add(kb);
    activeKbId = kb.id;
    openFilePath = null;
    editorText = '';
    editorDirty = false;
    notifyListeners();
    await save();
    await refreshFileTree();
  }

  Future<void> selectKnowledgeBase(String id) async {
    if (editorDirty && openFilePath != null) {
      await saveOpenFile();
    }
    activeKbId = id;
    openFilePath = null;
    editorText = '';
    editorDirty = false;
    await save();
    await refreshFileTree();
  }

  Future<void> removeKnowledgeBase(String id) async {
    knowledgeBases.removeWhere((k) => k.id == id);
    if (activeKbId == id) {
      activeKbId = knowledgeBases.isEmpty ? null : knowledgeBases.first.id;
      openFilePath = null;
      editorText = '';
      editorDirty = false;
      fileTree = [];
    }
    await save();
    if (activeKb != null) await refreshFileTree();
    notifyListeners();
  }

  Future<void> refreshFileTree() async {
    final kb = activeKb;
    if (kb == null) {
      fileTree = [];
      kbError = null;
      notifyListeners();
      return;
    }
    try {
      fileTree = await knowledge.buildTree(kb.rootPath);
      kbError = null;
    } catch (e) {
      fileTree = [];
      kbError = e.toString();
    }
    notifyListeners();
  }

  Future<void> openFile(String path) async {
    if (editorDirty && openFilePath != null && openFilePath != path) {
      await saveOpenFile();
    }
    try {
      editorText = await knowledge.readFile(path);
      openFilePath = path;
      editorDirty = false;
      kbError = null;
    } catch (e) {
      kbError = e.toString();
    }
    await save();
    notifyListeners();
  }

  void updateEditorText(String text) {
    if (editorText == text) return;
    editorText = text;
    if (editorDirty) return;
    editorDirty = true;
    notifyListeners();
  }

  Future<void> saveOpenFile() async {
    if (openFilePath == null) return;
    await knowledge.writeFile(openFilePath!, editorText);
    editorDirty = false;
    notifyListeners();
    await save();
  }

  void createConversation({bool select = true}) {
    final c = Conversation(
      id: _newId(),
      title: '新对话',
      updatedAt: DateTime.now(),
      engine: chatEngine,
    );
    conversations.insert(0, c);
    if (select) activeId = c.id;
    notifyListeners();
    save();
  }

  void selectConversation(String id) {
    activeId = id;
    notifyListeners();
    save();
  }

  void deleteConversation(String id) {
    conversations.removeWhere((c) => c.id == id);
    if (activeId == id) {
      activeId = conversations.isEmpty ? null : conversations.first.id;
    }
    if (conversations.isEmpty) {
      createConversation(select: true);
      return;
    }
    notifyListeners();
    save();
  }

  void setWorkDirectory(String path) {
    workDirectory = path.trim();
    if (runtimeStatus == RuntimeStatus.ready) {
      runtimeStatus = RuntimeStatus.idle;
    }
    notifyListeners();
    save();
  }

  void setCodexConfig({
    required String binaryPath,
    required String homePath,
    required String model,
    required String modelProvider,
    required bool autoStart,
  }) {
    codexBinaryPath = binaryPath.trim();
    codexHomePath = homePath.trim();
    codexModel = model.trim();
    codexModelProvider = modelProvider.trim();
    autoStartRuntime = autoStart;
    notifyListeners();
    save();
  }

  void setNarConfig({
    required String libraryPath,
    required String baseUrl,
    required String apiKey,
    required String model,
    required bool autoStart,
  }) {
    narLibraryPath = libraryPath.trim();
    narBaseUrl = baseUrl.trim();
    narApiKey = apiKey.trim();
    narModel = model.trim();
    autoStartRuntime = autoStart;
    notifyListeners();
    save();
  }

  String? _agentCwdOrNull() {
    final cwd = workDirectory.trim();
    if (cwd.isEmpty) return null;
    return cwd;
  }

  static const int _maxContextChars = 10000;

  String _clip(String s, [int max = _maxContextChars]) {
    if (s.length <= max) return s;
    return '${s.substring(0, max)}\n…(已截断)';
  }

  Future<Map<String, Map<String, dynamic>>> _buildAdditionalContext(
    String userQuery,
  ) async {
    final context = <String, Map<String, dynamic>>{};
    final kb = activeKb;
    if (kb != null) {
      // application 上下文禁止带 name（协议：name 仅 untrusted 可用）
      context['knowledge_base'] = {
        'kind': 'application',
        'value':
            '知识库「${kb.name}」为只读参考资料，路径：${kb.rootPath}。'
            '工程可写目录：${workDirectory.trim().isEmpty ? "（未配置）" : workDirectory.trim()}。',
      };
    }
    if (openFilePath != null) {
      final body = editorText.trim();
      final fileLabel = p.basename(openFilePath!);
      context['open_document'] = {
        'kind': 'application',
        'value': body.isEmpty
            ? '当前打开文档：$fileLabel（$openFilePath，内容为空）'
            : '当前打开文档：$fileLabel（$openFilePath）\n${_clip(body)}',
      };
    }
    if (kb != null && userQuery.trim().isNotEmpty) {
      try {
        final snippets = await knowledge.searchSnippets(
          rootPath: kb.rootPath,
          query: userQuery,
          topN: 3,
          maxCharsPerSnippet: 1600,
        );
        var i = 0;
        for (final sn in snippets) {
          if (openFilePath != null &&
              p.equals(p.normalize(sn.path), p.normalize(openFilePath!))) {
            continue;
          }
          i += 1;
          context['kb_snippet_$i'] = {
            'kind': 'untrusted',
            'name': 'kb_snippet_$i',
            'value': '检索片段（${sn.path}）：\n${sn.text}',
          };
        }
      } catch (e) {
        debugPrint('kb search failed: $e');
      }
    }
    return context;
  }

  Future<void> sendUserMessage(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty || sending) return;

    var conv = active;
    if (conv == null) {
      createConversation(select: true);
      conv = active!;
    }

    final cwd = _agentCwdOrNull();
    if (cwd == null) {
      final alreadyWarned = conv.messages.any(
        (m) =>
            m.kind == TimelineKind.status &&
            (m.title == '需要工程目录' || m.text.contains('工程工作目录')),
      );
      if (!alreadyWarned) {
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '需要工程目录',
            text: '请先点击顶栏「工程」进入设置，指定可写工作目录。知识库不能代替工程 cwd。',
            createdAt: DateTime.now(),
          ),
        );
        conv.updatedAt = DateTime.now();
        notifyListeners();
        await save();
      }
      return;
    }

    sending = true;
    conv.engine = chatEngine;
    conv.messages.add(
      TimelineItem(
        id: _newId(),
        kind: TimelineKind.userText,
        text: trimmed,
        createdAt: DateTime.now(),
      ),
    );

    if (conv.title == '新对话') {
      conv.title =
          trimmed.length > 18 ? '${trimmed.substring(0, 18)}…' : trimmed;
    }
    conv.updatedAt = DateTime.now();
    conversations
      ..removeWhere((c) => c.id == conv!.id)
      ..insert(0, conv);

    final assistant = TimelineItem(
      id: _newId(),
      kind: TimelineKind.assistantText,
      text: '',
      createdAt: DateTime.now(),
      running: true,
    );
    conv.messages.add(assistant);
    notifyListeners();
    await save();

    try {
      if (!isRuntimeReady || _session == null) {
        final ok = await startRuntime();
        if (!ok || _session == null) {
          assistant.text =
              '无法启动 ${chatEngine.label} 运行时。\n${runtimeLastError ?? "请到设置中检查配置。"}';
          assistant.running = false;
          notifyListeners();
          await save();
          return;
        }
      }

      final session = _session!;
      final additional = await _buildAdditionalContext(trimmed);
      await _runTurnWithThreadRecovery(
        session: session,
        conv: conv,
        cwd: cwd,
        userText: trimmed,
        assistant: assistant,
        additionalContext: additional.isEmpty ? null : additional,
      );
      conv.updatedAt = DateTime.now();
      notifyListeners();
      await save();
      await refreshFileTree();
    } catch (e) {
      assistant.text = '调用 ${chatEngine.label} 失败：$e';
      assistant.running = false;
      notifyListeners();
      await save();
    } finally {
      sending = false;
      notifyListeners();
    }
  }

  /// app-server 重启后内存里没有旧 thread；先 resume，失败则新建。
  Future<String> _ensureThreadId({
    required AppServerSession session,
    required Conversation conv,
    required String cwd,
    bool forceNew = false,
  }) async {
    if (!forceNew) {
      final existing = conv.threadId?.trim();
      if (existing != null && existing.isNotEmpty) {
        try {
          await session.resumeThread(existing);
          return existing;
        } catch (e) {
          debugPrint('thread/resume failed for $existing: $e');
          conv.threadId = null;
        }
      }
    } else {
      conv.threadId = null;
    }

    final roots = <String>{cwd};
    final kb = activeKb;
    if (kb != null && kb.rootPath.trim().isNotEmpty) {
      roots.add(kb.rootPath.trim());
    }
    final threadId = await session.startThread(
      cwd: cwd,
      runtimeWorkspaceRoots: roots.toList(),
      model: chatEngine == ChatEngine.codex ? codexModel : null,
      modelProvider: chatEngine == ChatEngine.codex ? codexModelProvider : null,
    );
    conv.threadId = threadId;
    await save();
    return threadId;
  }

  Future<void> _runTurnWithThreadRecovery({
    required AppServerSession session,
    required Conversation conv,
    required String cwd,
    required String userText,
    required TimelineItem assistant,
    Map<String, Map<String, dynamic>>? additionalContext,
  }) async {
    var threadId = await _ensureThreadId(
      session: session,
      conv: conv,
      cwd: cwd,
    );
    try {
      await session.runTurn(
        threadId: threadId,
        userText: userText,
        messages: conv.messages,
        assistant: assistant,
        additionalContext: additionalContext,
        onChanged: () {
          conv.updatedAt = DateTime.now();
          notifyListeners();
        },
      );
    } catch (e) {
      final msg = e.toString();
      final missingThread = msg.contains('thread not found') ||
          msg.contains('Thread not found');
      if (!missingThread) rethrow;

      // 子进程已换新、旧 id 失效：强制新建 thread 再发一次。
      threadId = await _ensureThreadId(
        session: session,
        conv: conv,
        cwd: cwd,
        forceNew: true,
      );
      assistant.text = '';
      assistant.running = true;
      notifyListeners();
      await session.runTurn(
        threadId: threadId,
        userText: userText,
        messages: conv.messages,
        assistant: assistant,
        additionalContext: additionalContext,
        onChanged: () {
          conv.updatedAt = DateTime.now();
          notifyListeners();
        },
      );
    }
  }
}
