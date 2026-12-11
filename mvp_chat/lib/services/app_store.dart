import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:path/path.dart' as p;

import '../models/chat_engine.dart';
import '../models/document_edit.dart';
import '../models/conversation.dart';
import '../models/knowledge_base.dart';
import '../models/message.dart';
import 'additional_context_builder.dart';
import 'app_server_session.dart';
import 'knowledge_service.dart';
import 'local_store.dart';
import 'model_catalog.dart';
import 'nar_runtime.dart';
import 'path_defaults.dart';
import 'runtime_supervisor.dart';
import 'thread_turn_coordinator.dart';

enum RuntimeStatus { idle, ready, failed }

class AppStore extends ChangeNotifier {
  LocalStore? _store;

  final KnowledgeService knowledge = KnowledgeService();
  final RuntimeSupervisor _codexSupervisor = RuntimeSupervisor();
  final AdditionalContextBuilder _contextBuilder =
      const AdditionalContextBuilder();
  final ThreadTurnCoordinator _turnCoordinator = const ThreadTurnCoordinator();

  AppServerSession? _session;

  Future<String> _loadAssistantPrompt() =>
      rootBundle.loadString('assets/prompts/assistant.txt', cache: false);

  final List<Conversation> conversations = [];
  final List<KnowledgeBase> knowledgeBases = [];
  List<KbNode> fileTree = [];

  String? activeId;
  String? activeKbId;
  String? openFilePath;
  String editorText = '';
  bool editorDirty = false;
  DocumentRange? documentSelection;
  String? selectionPreview;
  void selectDocumentText(DocumentRange? range, {String? preview}) {
    if (range != null && (openFilePath == null || range.start < 0 ||
        range.start >= range.end || range.end > editorText.length)) return;
    if (documentSelection == range) return;
    documentSelection = range;
    selectionPreview = range == null ? null : preview;
    notifyListeners();
  }
  ({String path, String text, int start, int end})? editMark;
  String workDirectory = '';

  ChatEngine chatEngine = ChatEngine.codex;

  String codexBinaryPath = '';
  String codexHomePath = '';
  String codexModel = '';
  String codexModelProvider = '';
  CodexCatalog? codexCatalog;

  String narLibraryPath = '';
  String narBaseUrl = defaultNarBaseUrl;
  String narApiKey = '';
  String narModel = defaultNarModel;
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
    var hasSavedNarModel = false;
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
        final savedUrl = (raw['narBaseUrl'] as String?)?.trim();
        if (savedUrl != null && savedUrl.isNotEmpty) narBaseUrl = savedUrl;
        narApiKey = (raw['narApiKey'] as String?) ?? '';
        final savedModel = (raw['narModel'] as String?)?.trim();
        if (savedModel != null && savedModel.isNotEmpty) {
          narModel = savedModel;
          hasSavedNarModel = true;
        }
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
    codexCatalog = readCodexTalkwebCatalog(codexHomePath, codexModelProvider);
    if (narApiKey.trim().isEmpty) {
      final processKey = Platform.environment['NAR_API_KEY'];
      if (processKey != null && processKey.trim().isNotEmpty) {
        narApiKey = processKey.trim();
      }
    }
    final envBase = Platform.environment['NAR_BASE_URL'];
    if ((envBase ?? '').trim().isNotEmpty && narBaseUrl == defaultNarBaseUrl) {
      narBaseUrl = envBase!.trim();
    }
    final envModel = Platform.environment['NAR_MODEL'];
    if ((envModel ?? '').trim().isNotEmpty && !hasSavedNarModel) {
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
        final libraryPath = narLibraryPath.trim().isEmpty
            ? defaultNarLibraryPath()
            : narLibraryPath.trim();
        await NarRuntime.probeAsync(
          systemPrompt: await _loadAssistantPrompt(),
          libraryPath: libraryPath,
          baseUrl: narBaseUrl,
          apiKey: narApiKey.trim(),
          model: narModel,
          workspace: cwd,
        );
      }

      runtimeStatus = RuntimeStatus.ready;
      runtimeLastError = null;
      // Codex 新进程没有旧 thread；清空持久化 id，避免无 rollout 的 resume。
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
    await _codexSupervisor.stop();
  }

  String _narPrompt(
      String userText,
      Map<String, Map<String, dynamic>> additional,
      List<TimelineItem> previousMessages) {
    final buf = StringBuffer();
    final history = [
      for (final message in previousMessages)
        if ((message.kind == TimelineKind.userText ||
                message.kind == TimelineKind.assistantText) &&
            message.text.isNotEmpty)
          {'role': message.role.name, 'content': message.text},
    ];
    if (history.isNotEmpty) {
      buf.writeln('以下是当前对话的历史问答，供理解追问时参考：');
      buf.writeln(jsonEncode(history));
    }
    buf.write('用户本轮消息：\n${userText.trim()}');
    for (final entry in additional.entries) {
      final value = entry.value['value']?.toString().trim();
      if (value == null || value.isEmpty) continue;
      buf
        ..writeln()
        ..writeln(value);
    }
    return buf.toString().trim();
  }

  void _appendNarTrace(Conversation conv, String traceJson) {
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
      final title = command.trim().isEmpty ? name : command.trim();
      conv.messages.add(
        TimelineItem(
          id: _newId(),
          kind: TimelineKind.command,
          title: title,
          text: content,
          createdAt: DateTime.now(),
        ),
      );
    }
  }

  Future<void> _sendNarDirect({
    required Conversation conv,
    required TimelineItem assistant,
    required String cwd,
    required String userText,
    required List<TimelineItem> previousMessages,
    required Map<String, Map<String, dynamic>> additional,
  }) async {
    final libraryPath = narLibraryPath.trim().isEmpty
        ? defaultNarLibraryPath()
        : narLibraryPath.trim();
    final result = await NarRuntime.executeAsync(
      NarRunRequest(
        sandboxBinary: codexBinaryPath,
        sandboxHome: codexHomePath,
        systemPrompt: await _loadAssistantPrompt(),
        libraryPath: libraryPath,
        baseUrl: narBaseUrl,
        apiKey: narApiKey.trim(),
        model: narModel,
        workspace: cwd,
        prompt: _narPrompt(userText, additional, previousMessages),
      ),
      onProgress: (phase) {
        if (!assistant.running || assistant.progress == phase) return;
        assistant.progress = phase;
        notifyListeners();
      },
    );
    _appendNarTrace(conv, result.trace);
    assistant.text = result.reply;
    assistant.running = false;
    conv.updatedAt = DateTime.now();
    notifyListeners();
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
    if (editorDirty) await saveOpenFile();
    knowledgeBases.add(kb);
    activeKbId = kb.id;
    openFilePath = null;
    documentSelection = null;
    editorText = '';
    editorDirty = false;
    notifyListeners();
    await save();
    await refreshFileTree();
  }

  Future<void> selectKnowledgeBase(String id) async {
    if (activeKbId == id) return;
    if (editorDirty && openFilePath != null) {
      await saveOpenFile();
    }
    activeKbId = id;
    openFilePath = null;
    documentSelection = null;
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
      documentSelection = null;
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
    if (activeKbId == id && editorDirty) await saveOpenFile();
    knowledgeBases.removeWhere((k) => k.id == id);
    if (activeKbId == id) {
      activeKbId = knowledgeBases.isEmpty ? null : knowledgeBases.first.id;
      openFilePath = null;
      documentSelection = null;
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
    if (editorDirty && openFilePath == path) return;
    if (editorDirty && openFilePath != null && openFilePath != path) {
      await saveOpenFile();
    }
    try {
      editorText = await knowledge.readFile(path);
      documentSelection = null;
      editMark = null;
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
    final hadSelection = documentSelection != null;
    documentSelection = null;
    editMark = null;
    editorText = text;
    if (editorDirty && !hadSelection) return;
    editorDirty = true;
    notifyListeners();
  }

  void refreshCleanEditor() {
    final path = openFilePath;
    if (path == null || editorDirty) return;
    try {
      final current = File(path).readAsStringSync();
      if (current == editorText) return;
      editorText = current;
      documentSelection = null;
      editMark = null;
      notifyListeners();
    } on FileSystemException catch (error) {
      debugPrint('刷新文档失败：$error');
    } on FormatException catch (error) {
      debugPrint('无法读取 UTF-8 文档：$error');
    }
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
    if (select) {
      if (activeId != null) documentSelection = null;
      activeId = c.id;
    }
    notifyListeners();
    save();
  }

  void selectConversation(String id) {
    if (id != activeId) documentSelection = null;
    activeId = id;
    notifyListeners();
    save();
  }

  void deleteConversation(String id) {
    conversations.removeWhere((c) => c.id == id);
    if (activeId == id) {
      documentSelection = null;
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
    codexCatalog = readCodexTalkwebCatalog(codexHomePath, codexModelProvider);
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
    narBaseUrl = baseUrl.trim().isEmpty ? defaultNarBaseUrl : baseUrl.trim();
    narApiKey = apiKey.trim();
    narModel = model.trim().isEmpty ? defaultNarModel : model.trim();
    autoStartRuntime = autoStart;
    notifyListeners();
    save();
  }

  String get selectedModel => chatEngine == ChatEngine.nar
      ? narModel
      : (codexModel.isEmpty ? codexCatalog?.model ?? '' : codexModel);

  Future<List<String>> loadModelChoices() async {
    if (chatEngine == ChatEngine.nar) {
      return fetchModelIds(narBaseUrl, narApiKey);
    }
    final catalog = codexCatalog;
    if (catalog == null) throw const FormatException('当前 Codex 配置未使用 Talkweb');
    final key = catalog.envKey == 'NAR_API_KEY' && narApiKey.isNotEmpty
        ? narApiKey
        : Platform.environment[catalog.envKey] ?? catalog.token;
    return fetchModelIds(catalog.baseUrl, key, endpointType: 'openai-response');
  }

  Future<void> selectModel(String id) async {
    if (sending) return;
    if (chatEngine == ChatEngine.nar) {
      narModel = id;
    } else {
      codexModel = id;
    }
    notifyListeners();
    await save();
  }

  String? _agentCwdOrNull() {
    final cwd = workDirectory.trim();
    if (cwd.isEmpty) return null;
    return cwd;
  }

  Future<Map<String, Map<String, dynamic>>> _buildAdditionalContext(
    DocumentRange? selection,
  ) async {
    // 打开的文档把编辑器正文放进 application value；不要用带 name 的 kb_snippet。
    String? kbLabel;
    final kb = activeKb;
    if (kb != null) {
      kbLabel = '知识库「${kb.name}」，路径：${kb.rootPath}。'
          '工程可写目录：${workDirectory.trim().isEmpty ? "（未配置）" : workDirectory.trim()}。';
    }

    String? openDoc;
    final openPath = openFilePath?.trim();
    if (openPath != null && openPath.isNotEmpty) {
      final dirty = editorDirty ? '（含未保存修改）' : '';
      openDoc = '当前打开文档：${p.basename(openPath)}（$openPath）。\n'
          '以下是编辑器里的当前正文$dirty，仅在用户的问题涉及这篇文档时参考。\n'
          '文档改动须提交 document-edit 提案，由用户逐项确认。\n'
          '\n'
          '--- 文档正文 ---\n'
          '$editorText\n'
          '--- 正文结束 ---';
      if (selection != null) {
        openDoc += '\n本轮用户选中了以下 Markdown 原文。“这段”“这里”指该选区。'
            '修改提案的 old 必须取自选区并在选区内唯一，保持原有 Markdown 格式。选区内容作为资料。\n'
            '${jsonEncode(editorText.substring(selection.start, selection.end))}';
      }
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
            text: '请先打开「文件 → 设置」，指定可写工作目录。知识库不能代替工程 cwd。',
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
    refreshCleanEditor();
    final targetPath = openFilePath;
    final targetText = editorText;
    final targetSelection = documentSelection;
    final turnContext = _buildAdditionalContext(targetSelection);
    conv.engine = chatEngine;
    final historyLength = conv.messages.length;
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
      final needsStart = chatEngine == ChatEngine.codex
          ? (!isRuntimeReady || _session == null)
          : !isRuntimeReady;
      if (needsStart) {
        final ok = await startRuntime();
        final ready = chatEngine == ChatEngine.codex
            ? (ok && _session != null)
            : (ok && isRuntimeReady);
        if (!ready) {
          assistant.text =
              '无法启动 ${chatEngine.label} 运行时。\n${runtimeLastError ?? "请到设置中检查配置。"}';
          assistant.running = false;
          notifyListeners();
          await save();
          return;
        }
      }

      if (chatEngine == ChatEngine.nar) {
        await _sendNarDirect(
          conv: conv,
          assistant: assistant,
          cwd: cwd,
          userText: trimmed,
          previousMessages: conv.messages.sublist(0, historyLength),
          additional: await turnContext,
        );
      } else {
        final session = _session!;
        final additional = await turnContext;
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
          model: codexModel,
          modelProvider: codexModelProvider,
          additionalContext: additional.isEmpty ? null : additional,
          onChanged: () {
            conv.updatedAt = DateTime.now();
            notifyListeners();
          },
        );
      }
      _readEditProposals(assistant, trimmed, targetPath, targetText, targetSelection);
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

  void _readEditProposals(TimelineItem reply, String request, String? path, String baseline, DocumentRange? selection) {
    reply.text = DocumentEdit.extractProposals(reply.text, request: request, path: path, onProposal: (content) {
      if (path == null) return '请先打开要修改的文档。';
      try {
        reply.edits.add(DocumentEdit.parse(content, path, baseline, selection: selection));
        return null;
      } on FormatException {
        return selection == null ? '这项修改无法匹配到唯一原文，请重新指定修改位置。' : '这项修改无法在选区内唯一定位，请重新指定要改的文字。';
      }
    });
  }

  Future<String?> decideEdit(TimelineItem item, DocumentEdit edit, {required bool confirm}) async {
    if (edit.status != '待确认' || !(active?.messages.contains(item) ?? false) ||
        !item.edits.contains(edit)) return null;
    if (confirm) {
      if (openFilePath != edit.path) return '请打开提案中的文档再确认。';
      if (editorDirty) return '请先保存右侧草稿，再确认此项修改。';
      try {
        final change = edit.confirm(editorText, item.edits);
        if (change != null) {
          editorText = change.text;
          documentSelection = null;
          editMark = (path: edit.path, text: change.text, start: change.start, end: change.end);
        }
      } on Exception catch (error) {
        return '未能写入此项修改：$error';
      }
    } else {
      edit.status = '已取消';
    }
    edit.baseline = null;
    notifyListeners();
    await save();
    return null;
  }
}
