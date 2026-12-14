import 'dart:async';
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
import 'cloud_knowledge_service.dart';
import 'knowledge_service.dart';
import 'local_store.dart';
import 'model_catalog.dart';
import 'nar_runtime.dart';
import 'path_defaults.dart';
import 'runtime_supervisor.dart';
import 'selection_skill_service.dart';
import 'thread_turn_coordinator.dart';

enum RuntimeStatus { idle, ready, failed }

enum WorkspacePane {
  navigation('导航栏'), chat('对话区'), document('文档区');
  const WorkspacePane(this.label);
  final String label;
}

class AppStore extends ChangeNotifier {
  LocalStore? _store;
  Future<void> _saveQueue = Future<void>.value();

  final KnowledgeService knowledge = KnowledgeService();
  final CloudKnowledgeService cloudKnowledge = CloudKnowledgeService();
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
  String cloudBaseUrl = CloudKnowledgeService.defaultBaseUrl;
  int cloudWorkspaceId = 1;
  final Map<String, ({String id, int version})> _cloudDocuments = {};
  int? _openCloudVersion;
  bool _cloudEditPending = false;
  int _openFileRequest = 0;

  String? activeId;
  String? activeKbId;
  bool recentExpanded = true;
  List<WorkspacePane> paneOrder = WorkspacePane.values;
  double? navigationWidth, documentWidth;
  bool navigationVisible = true, documentVisible = true, documentDrawerOpen = false;

  void swapPanes(WorkspacePane from, WorkspacePane to) {
    if (from == to) return;
    paneOrder = [
      for (final pane in paneOrder)
        if (pane == from) to else if (pane == to) from else pane,
    ];
    notifyListeners();
    save();
  }

  Future<void> toggleRecent() async {
    recentExpanded = !recentExpanded;
    notifyListeners();
    await save();
  }
  String? openFilePath;
  String editorText = '';
  bool editorDirty = false;
  DocumentRange? documentSelection;
  String? selectionPreview;
  void selectDocumentText(DocumentRange? range, {String? preview}) {
    if (range != null && (openFilePath == null || range.start < 0 ||
        range.start >= range.end || range.end > editorText.length)) {
      return;
    }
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
        final savedCloudUrl = (raw['cloudBaseUrl'] as String?)?.trim();
        cloudBaseUrl = (savedCloudUrl?.isNotEmpty ?? false)
            ? savedCloudUrl! : CloudKnowledgeService.defaultBaseUrl;
        cloudWorkspaceId = (raw['cloudWorkspaceId'] as int?) ?? 1;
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
        recentExpanded = raw['recentExpanded'] as bool? ?? true;
        double? width(Object? value) =>
            value is num && value.isFinite && value > 0 ? value.toDouble() : null;
        navigationWidth = width(raw['navigationWidth']);
        documentWidth = width(raw['documentWidth']);
        navigationVisible = raw['navigationVisible'] != false;
        documentVisible = raw['documentVisible'] != false;
        documentDrawerOpen = raw['documentDrawerOpen'] == true;
        final order = raw['paneOrder'];
        if (order is List && order.length == WorkspacePane.values.length &&
            WorkspacePane.values.every((pane) => order.contains(pane.name))) {
          paneOrder = order.map((name) => WorkspacePane.values.byName(name as String)).toList();
        }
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
    const legacyPrefix = '调用 自研 NAR 失败：';
    NarRuntime? formatter;
    for (final conv in conversations) {
      for (final item in conv.messages) {
        if (item.kind == TimelineKind.assistantText &&
            item.text.startsWith('${legacyPrefix}http status ')) {
          try {
            formatter ??= NarRuntime.open(narLibraryPath);
            item.text = '错误：${formatter.describeSavedError(item.text.substring(legacyPrefix.length))}';
          } catch (_) {
            item.text = '错误：模型服务未能完成这次回复，请检查模型设置后重试。';
          }
        }
      }
    }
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
      'cloudBaseUrl': cloudBaseUrl,
      'cloudWorkspaceId': cloudWorkspaceId,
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
      'recentExpanded': recentExpanded,
      'paneOrder': paneOrder.map((pane) => pane.name).toList(),
      'navigationWidth': navigationWidth,
      'documentWidth': documentWidth,
      'navigationVisible': navigationVisible,
      'documentVisible': documentVisible,
      'documentDrawerOpen': documentDrawerOpen,
      'openFilePath': openFilePath,
      'conversations': conversations.map((c) => c.toJson()).toList(),
      'knowledgeBases': knowledgeBases.map((k) => k.toJson()).toList(),
    };
    final write = _saveQueue.then((_) async {
      final text = await compute(jsonEncode, payload);
      await _store!.write(text);
    });
    _saveQueue = write.catchError((Object _) {});
    await write;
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
    await NarRuntime.stopWorker();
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
                message.kind == TimelineKind.assistantText ||
                message.kind == TimelineKind.command) &&
            message.text.isNotEmpty)
          {'role': message.role.name, if (message.kind == TimelineKind.command) 'command': message.title, 'content': message.text},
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

  void _mergeNarTrace(Conversation conv, TimelineItem assistant,
      List<TimelineItem> liveCalls, String traceJson, {SearchEvidence? evidence}) {
    // Only a return callback or a trace result confirms the tool returned.
    conv.messages.removeWhere((item) => liveCalls.contains(item));
    List<dynamic> steps;
    try {
      steps = jsonDecode(traceJson) as List<dynamic>;
    } catch (_) {
      steps = [];
    }
    final items = <TimelineItem>[];
    for (final raw in steps) {
      if (raw is! Map) continue;
      final name = (raw['name'] ?? 'tool').toString();
      final arguments = (raw['arguments'] ?? '').toString();
      final content = (raw['content'] ?? '').toString();
      if (evidence != null && name == evidence.toolName && raw['isError'] == false) {
        try {
          evidence.observe(name, jsonDecode(content));
        } on FormatException {
          // An invalid MCP response cannot substantiate a fact check.
        }
      }
      var command = arguments;
      try {
        final args = jsonDecode(arguments);
        if (args is Map && args['command'] != null) {
          command = args['command'].toString();
        }
      } catch (_) {}
      final title = command.trim().isEmpty ? name : command.trim();
      final item = name.toLowerCase() == 'bash' && liveCalls.isNotEmpty
          ? liveCalls.removeAt(0)
          : TimelineItem(id: _newId(), kind: TimelineKind.command, createdAt: DateTime.now());
      item.title = name.startsWith('mcp_') ? 'MCP · $name' : title;
      item.text = content;
      item.running = false;
      items.add(item);
    }
    items.addAll(liveCalls.where((item) => !item.running));
    conv.messages.insertAll(conv.messages.indexOf(assistant), items);
  }

  Future<void> _sendNarDirect({
    required Conversation conv,
    required TimelineItem assistant,
    required String cwd,
    required String userText,
    required List<TimelineItem> previousMessages,
    required List<TimelineItem> liveCalls,
    required Map<String, Map<String, dynamic>> additional,
    required CloudMcpScope? cloudMcp,
    required SearchEvidence? evidence,
  }) async {
    final libraryPath = narLibraryPath.trim().isEmpty
        ? defaultNarLibraryPath()
        : narLibraryPath.trim();
    final directory = _store!.narSession(conv.id);
    final hasContext = await File(p.join(directory.path, 'context.json')).exists();
    final result = await NarRuntime.executeAsync(
      NarRunRequest(
        cloudMcp: cloudMcp,
        sandboxBinary: codexBinaryPath,
        sandboxHome: codexHomePath,
        systemPrompt: await _loadAssistantPrompt(),
        libraryPath: libraryPath,
        baseUrl: narBaseUrl,
        apiKey: narApiKey.trim(),
        model: narModel,
        workspace: cwd,
        sessionDirectory: directory.path,
        prompt: _narPrompt(userText, additional, hasContext ? const [] : previousMessages),
      ),
      onProgress: (activity) {
        if (!assistant.running) return;
        switch (activity) {
          case NarActivity.thinking:
            assistant.progress = '正在思考';
          case NarActivity.toolStarted:
            final call = TimelineItem(id: _newId(), kind: TimelineKind.command,
                title: '终端命令', createdAt: DateTime.now(), running: true);
            liveCalls.add(call);
            conv.messages.insert(conv.messages.indexOf(assistant), call);
            assistant.progress = '正在使用终端';
          case NarActivity.toolReturned:
            if (liveCalls.isNotEmpty) liveCalls.last.running = false;
            assistant.progress = '正在分析工具结果';
        }
        notifyListeners();
      },
    );
    _mergeNarTrace(conv, assistant, liveCalls, result.trace, evidence: evidence);
    assistant.text = result.reply;
    assistant.recordCompletion();
    assistant.running = false;
    conv.updatedAt = DateTime.now();
    notifyListeners();
  }

  Future<void> connectCloudKnowledge(String baseUrl, int workspaceId) async {
    if (workspaceId < 1) throw const FormatException('工作空间编号必须为正整数。');
    final originalBaseUrl = cloudBaseUrl;
    final originalWorkspaceId = cloudWorkspaceId;
    final updated = await cloudKnowledge.listKnowledgeBases(baseUrl, workspaceId);
    final matching = updated.where((kb) => kb.id == activeKbId).firstOrNull;
    final agentId = (matching ?? (updated.length == 1 ? updated.single : null))?.cloudAgentId;
    if (agentId != null) {
      await SelectionSkillService(cloudKnowledge).synchronize(
        baseUrl: baseUrl, workspaceId: workspaceId, agentId: agentId,
        keepPreviousVersions: sending || _preparingSkill,
      );
    }
    if (cloudBaseUrl != originalBaseUrl || cloudWorkspaceId != originalWorkspaceId) {
      throw StateError('云端连接已变化，请重新同步。');
    }
    final changedServer = cloudBaseUrl != baseUrl.trim() || cloudWorkspaceId != workspaceId;
    final resetSelection = activeKb?.cloudAgentId != null &&
        (changedServer || !updated.any((kb) => kb.id == activeKbId));
    if (resetSelection && editorDirty) {
      throw StateError('当前云端文档有未保存的修改，请保存后再切换知识库。');
    }
    cloudBaseUrl = baseUrl.trim();
    cloudWorkspaceId = workspaceId;
    knowledgeBases
      ..removeWhere((kb) => kb.cloudAgentId != null)
      ..addAll(updated);
    if (resetSelection) {
      _openFileRequest++;
      activeKbId = null;
      openFilePath = null;
      editorText = '';
      documentSelection = null;
      editMark = null;
      fileTree = [];
      _cloudDocuments.clear();
      _openCloudVersion = null;
      kbError = null;
    }
    notifyListeners();
    await save();
    if (activeKb?.cloudAgentId != null) await refreshFileTree();
  }

  String _cloudEndpoint(String agentId) =>
      '/api/agent/employees/${Uri.encodeComponent(agentId)}/knowledge';

  Future<void> _refreshCloudFileTree(KnowledgeBase kb) async {
    final response = await cloudKnowledge.request(
        cloudBaseUrl, cloudWorkspaceId, _cloudEndpoint(kb.cloudAgentId!));
    final root = <KbNode>[];
    final documents = <String, ({String id, int version})>{};
    for (final item in (response['documents'] as List).cast<Map<String, dynamic>>()) {
      final relative = item['path'] as String;
      final segments = relative.split('/');
      if (segments.any((part) => part.isEmpty || part == '.' || part == '..')) {
        throw const FormatException('云端文档路径无效。');
      }
      var nodes = root;
      var path = kb.rootPath;
      for (var i = 0; i < segments.length; i++) {
        path = '$path/${segments[i]}';
        final directory = i < segments.length - 1;
        KbNode? node;
        for (final candidate in nodes) {
          if (candidate.path == path) {
            node = candidate;
            break;
          }
        }
        node ??= KbNode(name: segments[i], path: path, isDirectory: directory);
        if (!nodes.contains(node)) nodes.add(node);
        if (!directory) documents[path] = (id: item['id'] as String, version: item['version'] as int);
        nodes = node.children;
      }
    }
    void sort(List<KbNode> nodes) {
      nodes.sort((a, b) => a.isDirectory == b.isDirectory
          ? a.name.toLowerCase().compareTo(b.name.toLowerCase())
          : a.isDirectory ? -1 : 1);
      for (final node in nodes) {
        if (node.isDirectory) sort(node.children);
      }
    }
    sort(root);
    if (activeKbId != kb.id) return;
    _cloudDocuments
      ..clear()
      ..addAll(documents);
    fileTree = root;
  }

  Future<String> createKnowledgeEntry(String parent, String name, {required bool folder}) async {
    final kb = activeKb;
    if (kb == null) throw StateError('请先选择知识库。');
    if (kb.cloudAgentId == null) {
      return knowledge.createEntry(kb.rootPath, parent, name, folder: folder);
    }
    if (folder) throw const FormatException('云端文件夹会随文档自动创建。');
    final leaf = name.trim().replaceFirst(RegExp(r'\.(md|markdown)$', caseSensitive: false), '');
    if (leaf.isEmpty || leaf.startsWith('.') || RegExp(r'[<>:"/\\|?*\x00-\x1f]').hasMatch(leaf)) {
      throw const FormatException('请输入有效的文档名称。');
    }
    if (parent != kb.rootPath && !parent.startsWith('${kb.rootPath}/')) {
      throw const FormatException('请选择当前知识库内的目录。');
    }
    final prefix = parent == kb.rootPath ? '' : '${parent.substring(kb.rootPath.length + 1)}/';
    final relative = '$prefix$leaf.md';
    await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
        '${_cloudEndpoint(kb.cloudAgentId!)}/documents',
        method: 'POST', body: {'path': relative, 'content': ''});
    return '${kb.rootPath}/$relative';
  }

  Future<void> renameCloudDocument(String path, String name) async {
    final kb = activeKb;
    final document = _cloudDocuments[path];
    if (kb?.cloudAgentId == null || document == null) throw StateError('云端文档不存在。');
    if (openFilePath == path && editorDirty) throw StateError('请先保存当前文档。');
    final leaf = name.trim().replaceFirst(RegExp(r'\.(md|markdown)$', caseSensitive: false), '');
    if (leaf.isEmpty || leaf.startsWith('.') || RegExp(r'[<>:"/\\|?*\x00-\x1f]').hasMatch(leaf)) {
      throw const FormatException('请输入有效的文档名称。');
    }
    final endpoint = '${_cloudEndpoint(kb!.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}';
    final current = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId, endpoint);
    if (activeKbId != kb.id) throw StateError('当前知识库已变化。');
    if (openFilePath == path && (editorDirty || current['version'] != _openCloudVersion ||
        current['content'] != editorText)) {
      throw StateError('当前文档有新改动或云端版本已变化，请先处理后重试。');
    }
    final relative = path.substring(kb.rootPath.length + 1);
    final slash = relative.lastIndexOf('/');
    final next = '${slash < 0 ? '' : relative.substring(0, slash + 1)}$leaf.md';
    final result = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId, endpoint,
        method: 'PUT', body: {'path': next, 'content': current['content'], 'version': current['version']});
    if (activeKbId == kb.id && openFilePath == path) {
      openFilePath = '${kb.rootPath}/$next';
      _openCloudVersion = result['version'] as int;
      documentSelection = null;
    }
    await refreshFileTree();
    await save();
  }

  Future<void> deleteCloudDocument(String path) async {
    final kb = activeKb;
    final document = _cloudDocuments[path];
    if (kb?.cloudAgentId == null || document == null) throw StateError('云端文档不存在。');
    if (openFilePath == path && editorDirty) throw StateError('请先保存当前文档。');
    await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
        '${_cloudEndpoint(kb!.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}',
        method: 'DELETE', body: {'version': document.version});
    if (activeKbId == kb.id && openFilePath == path) {
      if (editorDirty) {
        _openCloudVersion = null;
        await refreshFileTree();
        throw StateError('云端文档已删除，编辑器中的新改动仍保留，请复制保存。');
      }
      openFilePath = null;
      editorText = '';
      documentSelection = null;
      _openCloudVersion = null;
    }
    await refreshFileTree();
    await save();
  }

  Future<void> selectKnowledgeBase(String id) async {
    final selected = knowledgeBases.where((kb) => kb.id == id).firstOrNull;
    if (selected == null) throw StateError('该知识库已移除，请重新同步。');
    final selectedAgent = selected.cloudAgentId;
    if (selectedAgent != null) {
      final url = cloudBaseUrl, workspace = cloudWorkspaceId;
      await SelectionSkillService(cloudKnowledge).synchronize(
        baseUrl: url, workspaceId: workspace, agentId: selectedAgent,
        keepPreviousVersions: sending || _preparingSkill,
      );
      if (cloudBaseUrl != url || cloudWorkspaceId != workspace ||
          !knowledgeBases.any((kb) => kb.id == id)) {
        throw StateError('云端连接已变化，请重新选择知识库。');
      }
    }
    if (activeKbId == id) return;
    if (editorDirty && openFilePath != null) {
      await saveOpenFile();
      if (editorDirty) throw StateError('文档有新的未保存改动，请保存后再切换。');
    }
    _openFileRequest++;
    activeKbId = id;
    openFilePath = null;
    documentSelection = null;
    editorText = '';
    editorDirty = false;
    await save();
    await refreshFileTree();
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
      if (kb.cloudAgentId != null) {
        await _refreshCloudFileTree(kb);
      } else {
        final tree = await knowledge.buildTree(kb.rootPath);
        if (activeKbId != kb.id) return;
        fileTree = tree;
      }
      if (activeKbId != kb.id) return;
      kbError = null;
    } catch (e) {
      if (activeKbId != kb.id) return;
      fileTree = [];
      kbError = e.toString();
    }
    notifyListeners();
  }

  Future<void> openFile(String path) async {
    final requestId = ++_openFileRequest;
    if (editorDirty && openFilePath == path) return;
    if (editorDirty && openFilePath != null && openFilePath != path) {
      await saveOpenFile();
      if (editorDirty) throw StateError('文档有新的未保存改动，请保存后再切换。');
    }
    final previousPath = openFilePath;
    final previousText = editorText;
    final kb = activeKb;
    try {
      final String content;
      int? cloudVersion;
      if (kb?.cloudAgentId != null) {
        final document = _cloudDocuments[path];
        if (document == null) throw StateError('云端文档不存在，请刷新知识库。');
        final result = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
            '${_cloudEndpoint(kb!.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}');
        content = result['content'] as String;
        cloudVersion = result['version'] as int;
      } else {
        content = await knowledge.readFile(path);
      }
      if (requestId != _openFileRequest || activeKbId != kb?.id || editorDirty ||
          openFilePath != previousPath || editorText != previousText) {
        return;
      }
      editorText = content;
      _openCloudVersion = cloudVersion;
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

  Future<void> refreshCleanEditor() async {
    final path = openFilePath;
    if (path == null || editorDirty) return;
    if (activeKb?.cloudAgentId != null) return;
    final previous = editorText;
    try {
      final current = await knowledge.readFile(path);
      if (path != openFilePath || editorDirty || editorText != previous ||
          current == previous) {
        return;
      }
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
    final write = _documentSaveQueue.then((_) => _writeOpenFile());
    _documentSaveQueue = write.catchError((Object _) {});
    await write;
  }

  Future<void> _documentSaveQueue = Future<void>.value();

  Future<void> _writeOpenFile() async {
    final path = openFilePath;
    if (path == null || !editorDirty) return;
    final content = editorText;
    final kb = activeKb;
    if (kb?.cloudAgentId != null) {
      final document = _cloudDocuments[path];
      final version = _openCloudVersion;
      if (document == null || version == null) throw StateError('缺少云端文档版本，请重新打开文档。');
      final relative = path.substring(kb!.rootPath.length + 1);
      final result = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
          '${_cloudEndpoint(kb.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}',
          method: 'PUT', body: {'path': relative, 'content': content, 'version': version});
      final nextVersion = result['version'] as int;
      _cloudDocuments[path] = (id: document.id, version: nextVersion);
      if (openFilePath == path) _openCloudVersion = nextVersion;
    } else {
      await knowledge.writeFile(path, content);
    }
    if (openFilePath == path && editorText == content) editorDirty = false;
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

  Future<void> deleteConversation(String id) async {
    if (!conversations.any((c) => c.id == id)) return;
    final directory = _store?.narSession(id);
    if (directory != null && await directory.exists()) {
      await NarRuntime.stopWorker();
      await directory.delete(recursive: true);
    }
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
    List<String> attachments,
    Set<String> earlierAttachments,
  ) async {
    // 打开的文档把编辑器正文放进 application value；不要用带 name 的 kb_snippet。
    String? kbLabel;
    final kb = activeKb;
    if (kb != null) {
      kbLabel = kb.cloudAgentId != null
          ? '云端知识库「${kb.name}」，所属 Agent：${kb.cloudAgentId}。'
          : '知识库「${kb.name}」，路径：${kb.rootPath}。'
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

    final context = _contextBuilder.build(
      knowledgeBaseLabel: kbLabel,
      openDocumentText: openDoc,
    );
    if (attachments.isNotEmpty || earlierAttachments.isNotEmpty) {
      Map<String, String> entry(String path) => {'文件名': p.basename(path), '路径': path};
      context['chat_attachments'] = {
        'kind': 'application',
        'value': '对话附录（请用只读工具按需读取）：\n${jsonEncode({
          '本轮': attachments.map(entry).toList(),
          '此前': earlierAttachments.difference(attachments.toSet()).map(entry).toList(),
        })}',
      };
    }
    return context;
  }

  bool _preparingSkill = false;

  Future<void> runSelectionSkill(String action) async {
    if (sending || _preparingSkill) return;
    final selection = documentSelection;
    final path = openFilePath;
    final baseline = editorText;
    if (selection == null || path == null) return;
    final messages = {
      'fact-check': '事实核验',
      'expand': '扩写',
      'grammar': '语法打磨',
    };
    final label = messages[action];
    if (label == null) return;
    void showError(String message) {
      if (active == null) createConversation(select: true);
      active!.messages.add(TimelineItem(
        id: _newId(), kind: TimelineKind.status, title: label,
        text: message, createdAt: DateTime.now(),
      ));
      notifyListeners();
      unawaited(save());
    }

    final agentId = activeKb?.cloudAgentId;
    if (agentId == null) {
      showError('请先选择所属 Agent 的云端知识库并同步 Skill。');
      return;
    }
    final originalConversation = active?.id;
    final originalUrl = cloudBaseUrl, originalWorkspace = cloudWorkspaceId;
    _preparingSkill = true;
    try {
      SearchEvidence? evidence;
      if (action == 'fact-check') {
        final tools = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
            '/api/agent/employees/${Uri.encodeComponent(agentId)}/mcp/tools/list',
            method: 'POST', body: {});
        final search = (tools['items'] as List?)?.whereType<Map>()
            .where((t) => t['connectorId'] == 'web-search' && t['name'] == 'search').firstOrNull;
        final name = search?['gatewayName'];
        if (name is! String || name.isEmpty) {
          showError('搜索 MCP 尚未就绪。请在所属 Agent 的「MCP 插件」中启用搜索连接器并测试连接后重试。');
          return;
        }
        evidence = SearchEvidence(name);
      }
      final skill = await SelectionSkillService(cloudKnowledge).install(
        baseUrl: cloudBaseUrl, workspaceId: cloudWorkspaceId,
        agentId: agentId, action: action,
      );
      final selected = baseline.substring(selection.start, selection.end).trim();
      if (selected.isEmpty) throw const FormatException('请选择包含文字的内容。');
      final keyword = String.fromCharCodes(selected.runes.take(8));
      final search = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
          '${_cloudEndpoint(agentId)}/search?q=${Uri.encodeQueryComponent(keyword)}');
      final references = (search['items'] as List).whereType<Map>().map((item) => {
        '文档': item['path'], '片段': item['excerpt'],
      }).toList();
      if (sending || openFilePath != path || editorText != baseline ||
          documentSelection != selection || activeKb?.cloudAgentId != agentId ||
          cloudBaseUrl != originalUrl || cloudWorkspaceId != originalWorkspace ||
          originalConversation != active?.id) {
        showError('文档或选区已变化，请重新选择后运行。');
        return;
      }
      final request = switch (action) {
        'fact-check' => '请结合全文，通过 MCP 联网核验选区中的事实，给出可追溯的来源。搜索失败或证据不足时明确说明，不要编造结论或来源。需要改稿时给出待确认的 document-edit 提案。',
        'expand' => '请结合全文，在选区原文后续写，保留原有内容和 Markdown 格式，给出待确认的 document-edit 提案。',
        _ => '请结合全文打磨选中段落的语法和错别字，给出待确认的 document-edit 提案。',
      };
      await sendUserMessage(request, skill: skill, knowledgeReferences: references, evidence: evidence);
    } catch (error) {
      showError('无法同步或运行 Skill：$error');
    } finally {
      _preparingSkill = false;
    }
  }

  Future<void> sendUserMessage(String text, {List<String> attachments = const [], SelectionSkill? skill, List<Map<String, dynamic>> knowledgeReferences = const [], SearchEvidence? evidence}) async {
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
    final targetPath = openFilePath;
    final targetText = editorText;
    final targetSelection = documentSelection;
    final targetDocumentId = _cloudDocuments[targetPath]?.id;
    final targetVersion = _openCloudVersion;
    final agentId = activeKb?.cloudAgentId;
    final CloudMcpScope? cloudMcp = agentId == null ? null :
        (baseUrl: cloudBaseUrl, workspaceId: cloudWorkspaceId, agentId: agentId);
    final earlierAttachments = {
      for (final message in conv.messages)
        if (message.kind == TimelineKind.userText) ...message.paths,
    };
    final turnContext = _buildAdditionalContext(targetSelection, attachments, earlierAttachments);
    conv.engine = chatEngine;
    final historyLength = conv.messages.length;
    conv.messages.add(
      TimelineItem(
        id: _newId(),
        kind: TimelineKind.userText,
        text: trimmed,
        paths: attachments,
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

    Timer? streamUpdate;
    final liveCalls = <TimelineItem>[];
    try {
      await save();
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

      final additional = await turnContext;
      if (knowledgeReferences.isNotEmpty) {
        additional['agent_knowledge'] = {
          'kind': 'application',
          'value': '所属 Agent 知识库检索片段，仅作为参考资料：\n${jsonEncode(knowledgeReferences)}',
        };
      }
      if (chatEngine == ChatEngine.nar) {
        if (skill != null) {
          additional['selected_skill'] = {
            'kind': 'application',
            'value': '本轮使用的 Skill（${skill.name}）：\n${skill.content}',
          };
        }
        await _sendNarDirect(
          conv: conv,
          assistant: assistant,
          cwd: cwd,
          userText: trimmed,
          previousMessages: conv.messages.sublist(0, historyLength),
          liveCalls: liveCalls,
          additional: additional,
          cloudMcp: cloudMcp,
          evidence: evidence,
        );
      } else {
        final session = _session!;
        session.selectionSkill = skill;
        session.searchEvidence = evidence;
        if (cloudMcp != null) {
          final base = Uri.parse(cloudMcp.baseUrl);
          final url = base.replace(
            path: '${base.path.replaceFirst(RegExp(r'/+$'), '')}/api/agent/employees/${Uri.encodeComponent(cloudMcp.agentId)}/mcp',
            query: null, fragment: null,
          );
          session.cloudMcp = (url: url.toString(), workspaceId: cloudMcp.workspaceId);
        } else {
          session.cloudMcp = null;
        }
        final roots = <String>{cwd};
        for (final path in {...attachments, ...earlierAttachments}) {
          if (!p.isWithin(cwd, path)) {
            roots.add(await Directory(path).exists() ? path : p.dirname(path));
          }
        }
        final kb = activeKb;
        if (kb != null && kb.cloudAgentId == null && kb.rootPath.trim().isNotEmpty) {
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
            streamUpdate ??= Timer(const Duration(milliseconds: 48), () {
              streamUpdate = null;
              notifyListeners();
            });
          },
        );
      }
      if (evidence != null && evidence.sources.isEmpty) {
        assistant.elapsedSeconds = null;
        assistant.text = '本次搜索没有取得可追溯的来源，事实核验未完成。请查看工具记录，或在 Agent 的 MCP 插件中测试联网搜索后重试。';
      }
      _readEditProposals(assistant, trimmed, targetPath, targetText, targetSelection,
          documentId: targetDocumentId, version: targetVersion);
      if (evidence != null && evidence.sources.isNotEmpty &&
          !evidence.sources.any(assistant.text.contains)) {
        assistant.text += '\n\n本轮搜索来源\n\n${evidence.sources.map((url) => '- <$url>').join('\n')}';
      }
      await save();
      await refreshFileTree();
    } catch (e) {
      debugPrint('sendUserMessage failed: $e');
      if (e is NarRuntimeException || liveCalls.any((call) => call.running)) {
        _mergeNarTrace(conv, assistant, liveCalls, e is NarRuntimeException ? e.trace : '[]');
      }
      assistant.text = e is NarRuntimeException ? '错误：${e.message}' : '调用 ${chatEngine.label} 失败：$e';
      assistant.running = false;
      notifyListeners();
      await save();
    } finally {
      _session?.selectionSkill = null;
      _session?.searchEvidence = null;
      streamUpdate?.cancel();
      sending = false;
      notifyListeners();
    }
  }

  void _readEditProposals(TimelineItem reply, String request, String? path, String baseline,
      DocumentRange? selection, {String? documentId, int? version}) {
    reply.text = DocumentEdit.extractProposals(reply.text, request: request, path: path, onProposal: (content) {
      if (path == null) return '请先打开要修改的文档。';
      try {
        reply.edits.add(DocumentEdit.parse(content, path, baseline, selection: selection)
          ..cloudDocumentId = documentId
          ..cloudVersion = version);
        return null;
      } on FormatException {
        return selection == null ? '这项修改无法匹配到唯一原文，请重新指定修改位置。' : '这项修改无法在选区内唯一定位，请重新指定要改的文字。';
      }
    });
  }

  Future<String?> decideEdit(TimelineItem item, DocumentEdit edit, {required bool confirm}) async {
    if (edit.status != '待确认' || !(active?.messages.contains(item) ?? false) ||
        !item.edits.contains(edit)) {
      return null;
    }
    if (_cloudEditPending) return '正在保存上一项修改，请稍候。';
    if (confirm) {
      if (openFilePath != edit.path) return '请打开提案中的文档再确认。';
      final kb = activeKb;
      if (kb?.cloudAgentId != null) {
        final before = editorText;
        final document = _cloudDocuments[edit.path];
        final version = _openCloudVersion;
        if (edit.baseline != before || edit.anchor(before) < 0) {
          return '文档内容已变化，请重新发起修改。';
        }
        if (document == null || version == null ||
            document.id != edit.cloudDocumentId || version != edit.cloudVersion) {
          return '云端文档版本已变化，请重新打开文档并发起修改。';
        }
        final after = edit.applyTo(before);
        _cloudEditPending = true;
        try {
          final result = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
              '${_cloudEndpoint(kb!.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}',
              method: 'PUT', body: {
                'path': edit.path.substring(kb.rootPath.length + 1),
                'content': after,
                'version': version,
              });
          final nextVersion = result['version'] as int;
          _cloudDocuments[edit.path] = (id: document.id, version: nextVersion);
          if (openFilePath != edit.path || editorText != before ||
              !(active?.messages.contains(item) ?? false)) {
            if (openFilePath == edit.path) _openCloudVersion = null;
            notifyListeners();
            return '云端已保存修改，当前界面已变化。请核对草稿并重新打开文档。';
          }
          _openCloudVersion = nextVersion;
          final change = edit.completeConfirmed(before, after, item.edits);
          for (final sibling in item.edits) {
            if (sibling.status == '待确认' && sibling.cloudDocumentId == document.id &&
                sibling.cloudVersion == version && sibling.baseline == after) {
              sibling.cloudVersion = nextVersion;
            }
          }
          editorText = change.text;
          editorDirty = false;
          documentSelection = null;
          editMark = (path: edit.path, text: change.text, start: change.start, end: change.end);
        } catch (error) {
          return '未能保存此项修改：$error';
        } finally {
          _cloudEditPending = false;
        }
      } else {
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
