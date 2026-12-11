import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;

import '../models/chat_engine.dart';
import '../models/conversation.dart';
import '../models/knowledge_base.dart';
import '../models/message.dart';
import 'additional_context_builder.dart';
import 'app_server_session.dart';
import 'knowledge_service.dart';
import 'local_store.dart';
import 'nar_json_rpc.dart';
import 'nar_runtime.dart';
import 'path_defaults.dart';
import 'runtime_supervisor.dart';
import 'thread_turn_coordinator.dart';

enum RuntimeStatus { idle, ready, failed }

class AppStore extends ChangeNotifier {
  LocalStore? _store;

  final KnowledgeService knowledge = KnowledgeService();
  final RuntimeSupervisor _codexSupervisor = RuntimeSupervisor();
  final AdditionalContextBuilder _contextBuilder = const AdditionalContextBuilder();
  final ThreadTurnCoordinator _turnCoordinator = const ThreadTurnCoordinator();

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
  String narModel = 'glm-5.3';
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
        // 上次异常退出可能留下 running=true，避免 UI 永久「正在生成回复…」
        for (final c in conversations) {
          for (final m in c.messages) {
            m.running = false;
          }
        }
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
    if ((envModel ?? '').trim().isNotEmpty &&
        (narModel == 'glm-5.3' || narModel == 'glm-5.3-flash')) {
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
          model: narModel.trim().isEmpty ? 'glm-5.3' : narModel.trim(),
          workspace: cwd,
        );
        final rpc = await _narServer!.start();
        _session = AppServerSession(rpc);
        await _session!.initialize();
      }

      runtimeStatus = RuntimeStatus.ready;
      runtimeLastError = null;
      // 新进程没有旧 thread；清空持久化 id，避免无 rollout 的 resume。
      _invalidateAllThreadIds();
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

  void _invalidateAllThreadIds() {
    for (final c in conversations) {
      c.threadId = null;
    }
  }

  Future<void> stopRuntime() async {
    _invalidateAllThreadIds();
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

  Future<void> updateKnowledgeBase({
    required String id,
    required String name,
    required String rootPath,
  }) async {
    KnowledgeBase? target;
    for (final k in knowledgeBases) {
      if (k.id == id) {
        target = k;
        break;
      }
    }
    if (target == null) {
      throw StateError('知识库不存在');
    }
    var path = rootPath.trim();
    while (path.length > 3 && (path.endsWith('\\') || path.endsWith('/'))) {
      path = path.substring(0, path.length - 1);
    }
    final pathChanged = target.rootPath != path;
    target.name = name.trim();
    target.rootPath = path;
    if (pathChanged && activeKbId == id) {
      if (editorDirty && openFilePath != null) {
        await saveOpenFile();
      }
      openFilePath = null;
      editorText = '';
      editorDirty = false;
    }
    notifyListeners();
    await save();
    if (activeKbId == id) {
      await refreshFileTree();
    }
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

  Future<Map<String, Map<String, dynamic>>> _buildAdditionalContext(
    String _,
  ) async {
    // 内容由 Agent 按路径自读；不再按问句塞 kb_snippet（会触发网关 input[].name 拒收）。
    String? kbLabel;
    final kb = activeKb;
    if (kb != null) {
      kbLabel =
          '知识库「${kb.name}」，路径：${kb.rootPath}。'
          '工程可写目录：${workDirectory.trim().isEmpty ? "（未配置）" : workDirectory.trim()}。'
    }

    String? openDoc;
    final openPath = openFilePath?.trim();
    if (openPath != null && openPath.isNotEmpty) {
      // 只传路径；并提醒 Windows 下 UTF-8 读取，避免 Get-Content 默认编码乱码。
      openDoc =
          '当前打开文档：${p.basename(openPath)}（$openPath）。'
          '该文件为 UTF-8；在 Windows 上请用 '
          "Get-Content -LiteralPath '$openPath' -Encoding utf8 "
          '读取，禁止使用默认编码的 Get-Content（会产生中文乱码）。';
    }

    return _contextBuilder.build(
      knowledgeBaseLabel: kbLabel,
      openDocumentText: openDoc,
    );
  }

  Future<void> sendUserMessage(String text) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty || sending) return;

    late final Conversation conv;
    final existing = active;
    if (existing == null) {
      createConversation(select: true);
      conv = active!;
    } else {
      conv = existing;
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
      ..removeWhere((c) => c.id == conv.id)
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
      final roots = <String>{cwd};
      final kb = activeKb;
      if (kb != null && kb.rootPath.trim().isNotEmpty) {
        roots.add(kb.rootPath.trim());
      }
      await _turnCoordinator.runTurnWithRecovery(
        session: session,
        conv: conv,
        cwd: cwd,
        userText: trimmed,
        messages: conv.messages,
        assistant: assistant,
        runtimeWorkspaceRoots: roots.toList(),
        model: chatEngine == ChatEngine.codex ? codexModel : null,
        modelProvider:
            chatEngine == ChatEngine.codex ? codexModelProvider : null,
        additionalContext: additional.isEmpty ? null : additional,
        onChanged: () {
          conv.updatedAt = DateTime.now();
          notifyListeners();
        },
      );
      await save();
      await refreshFileTree();
    } catch (e) {
      debugPrint('sendUserMessage failed: $e');
      assistant.text = '调用 ${chatEngine.label} 失败：$e';
      assistant.running = false;
      notifyListeners();
      await save();
    } finally {
      sending = false;
      notifyListeners();
    }
  }
}
