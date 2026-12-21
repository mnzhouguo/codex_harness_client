import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:path/path.dart' as p;

import '../models/brainstorm_session.dart';
import '../models/chat_engine.dart';
import '../models/digital_employee.dart';
import '../models/document_edit.dart';
import '../models/conversation.dart';
import '../models/knowledge_base.dart';
import '../models/llm_provider.dart';
import '../models/message.dart';
import '../models/turn_prompt.dart';
import 'additional_context_builder.dart';
import 'app_server_session.dart';
import 'brainstorm_codex_summarizer.dart';
import 'chip_adapt_flow.dart';
import 'chip_adapt_harness.dart';
import 'cloud_knowledge_service.dart';
import 'codex_conversation.dart';
import 'developer_instructions.dart';
import 'doubao_asr_client.dart';
import 'file_citation.dart';
import 'file_delivery.dart';
import 'knowledge_service.dart';
import 'llm_providers.dart';
import 'local_store.dart';
import 'model_catalog.dart';
import 'nar_runtime.dart';
import 'path_defaults.dart';
import 'expert_package_service.dart';
import 'selection_skill_service.dart';
import 'thread_turn_coordinator.dart';
import 'work_node.dart';

enum RuntimeStatus { idle, ready, failed }

enum WorkspacePane {
  navigation('导航栏'), chat('对话区'), document('交付区');
  const WorkspacePane(this.label);
  final String label;
}

/// 主内容区展示「我的项目 / 我的任务 / 头脑风暴」（非弹窗）。
enum WorkSurface { projects, tasks, brainstorm }

/// 主导航页签。侧栏固定展示项目/任务/资料库/头脑风暴；home 仅由「最近」会话打开。
enum AppNavTab {
  home('对话'),
  projects('项目'),
  tasks('任务'),
  library('资料库'),
  brainstorm('头脑风暴');

  const AppNavTab(this.label);
  final String label;
}

class AppStore extends ChangeNotifier {
  LocalStore? _store;
  Future<void> _saveQueue = Future<void>.value();

  final KnowledgeService knowledge = KnowledgeService();
  final CloudKnowledgeService cloudKnowledge = CloudKnowledgeService();
  final CodexConversation _codex = CodexConversation();
  final AdditionalContextBuilder _contextBuilder =
      const AdditionalContextBuilder();
  final ThreadTurnCoordinator _turnCoordinator = const ThreadTurnCoordinator();

  AppServerSession? get _session => _codex.session;

  Future<String> _loadAssistantPrompt() =>
      rootBundle.loadString('assets/prompts/assistant.txt', cache: false);

  final List<Conversation> conversations = [];
  final List<KnowledgeBase> knowledgeBases = [];
  List<KbNode> fileTree = [];
  String cloudBaseUrl = CloudKnowledgeService.defaultBaseUrl;
  int cloudWorkspaceId = 1;
  /// 云端生态集群「驱动适配」档案 id；非空时同步专家包到能力缓存。
  String chipExpertEmployeeId = '';
  String deviceCliPath = '';
  String ohRootPath = '';
  int? chipExpertPackageVersion;
  List<String> chipExpertExtraRoots = const [];
  /// 云端数字员工列表（对话内专家选择器）。
  List<DigitalEmployee> experts = const [];
  bool expertsLoading = false;
  final Map<String, ({String id, int version})> _cloudDocuments = {};
  int? _openCloudVersion;
  bool _cloudEditPending = false;
  int _openFileRequest = 0;

  String? activeId;
  String? activeKbId;
  bool recentExpanded = true;
  List<WorkspacePane> paneOrder = WorkspacePane.values;
  double? navigationWidth, documentWidth;
  bool navigationVisible = true, documentVisible = true, documentDrawerOpen = true;
  AppNavTab navTab = AppNavTab.home;
  WorkSurface? get workSurface => switch (navTab) {
        AppNavTab.projects => WorkSurface.projects,
        AppNavTab.tasks => WorkSurface.tasks,
        AppNavTab.brainstorm => WorkSurface.brainstorm,
        _ => null,
      };

  void selectNavTab(AppNavTab tab) {
    if (navTab == tab) {
      if (tab == AppNavTab.library) {
        documentVisible = documentDrawerOpen = true;
        notifyListeners();
      }
      return;
    }
    navTab = tab;
    if (tab == AppNavTab.library) {
      documentVisible = documentDrawerOpen = true;
    }
    notifyListeners();
  }

  void showWorkSurface(WorkSurface surface) {
    selectNavTab(switch (surface) {
      WorkSurface.projects => AppNavTab.projects,
      WorkSurface.tasks => AppNavTab.tasks,
      WorkSurface.brainstorm => AppNavTab.brainstorm,
    });
  }

  void clearWorkSurface() {
    if (workSurface == null) return;
    navTab = AppNavTab.home;
    notifyListeners();
  }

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

  /// 交付区聚焦行（1-based）；打开文件后由预览滚动消费并清空。
  int? deliveryFocusLine;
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

  /// 豆包 ASR（头脑风暴）；勿写入仓库，仅本地持久化。
  String doubaoAsrApiKey = '';

  final List<BrainstormSession> brainstorms = [];
  String? activeBrainstormId;
  bool brainstormSummarizing = false;
  String? brainstormError;

  BrainstormSession? get activeBrainstorm {
    final id = activeBrainstormId;
    if (id == null) return null;
    for (final s in brainstorms) {
      if (s.id == id) return s;
    }
    return null;
  }

  DoubaoAsrConfig get doubaoAsrConfig => DoubaoAsrConfig(
        apiKey: doubaoAsrApiKey.trim().isNotEmpty
            ? doubaoAsrApiKey
            : (Platform.environment['DOUBAO_ASR_API_KEY'] ?? ''),
      );

  /// 模型提供商列表；全局当前提供商（Codex / NAR 共用切换）。
  List<LlmProvider> llmProviders = defaultProviders();
  String activeProviderId = talkwebProviderId;

  bool autoStartRuntime = true;
  bool loaded = false;
  String? kbError;
  bool sending = false;
  /// Codex 回合仍在进行。输入框保持可用：有内容是插话，空内容可停止。
  bool turnRunning = false;
  /// 当前有一条助手文字正在流出。
  bool streamingReply = false;
  TurnPrompt? pendingPrompt;
  /// 不能插话时，等本轮成功结束后再发出的一句。
  String? queuedInput;
  String? _composerRestore;
  var _stopRequested = false;

  String? takeComposerRestore() {
    final text = _composerRestore;
    _composerRestore = null;
    return text;
  }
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
        chipExpertEmployeeId =
            (raw['chipExpertEmployeeId'] as String?)?.trim() ?? '';
        deviceCliPath = (raw['deviceCliPath'] as String?)?.trim() ?? '';
        ohRootPath = (raw['ohRootPath'] as String?)?.trim() ?? '';
        chatEngine = ChatEngine.fromName(raw['chatEngine'] as String?);
        codexBinaryPath = (raw['codexBinaryPath'] as String?) ?? '';
        codexHomePath = (raw['codexHomePath'] as String?) ?? '';
        codexModel = (raw['codexModel'] as String?) ?? '';
        codexModelProvider = (raw['codexModelProvider'] as String?) ?? '';
        narLibraryPath = (raw['narLibraryPath'] as String?) ?? '';
        final savedUrl = (raw['narBaseUrl'] as String?)?.trim();
        if (savedUrl != null && savedUrl.isNotEmpty) narBaseUrl = savedUrl;
        narApiKey = (raw['narApiKey'] as String?) ?? '';
        doubaoAsrApiKey = (raw['doubaoAsrApiKey'] as String?) ?? '';
        final savedModel = (raw['narModel'] as String?)?.trim();
        if (savedModel != null && savedModel.isNotEmpty) {
          narModel = savedModel;
          hasSavedNarModel = true;
        }
        final rawProviders = raw['llmProviders'];
        if (rawProviders is List && rawProviders.isNotEmpty) {
          llmProviders = mergeProviders([
            for (final e in rawProviders)
              if (e is Map<String, dynamic>) LlmProvider.fromJson(e)
              else if (e is Map) LlmProvider.fromJson(Map<String, dynamic>.from(e)),
          ]);
        } else {
          llmProviders = migrateFromLegacy(
            narBaseUrl: narBaseUrl,
            narApiKey: narApiKey,
            narModel: narModel,
            codexModel: codexModel,
          );
        }
        activeProviderId =
            (raw['activeProviderId'] as String?)?.trim().isNotEmpty == true
                ? (raw['activeProviderId'] as String).trim()
                : talkwebProviderId;
        if (findProvider(llmProviders, activeProviderId) == null) {
          activeProviderId = llmProviders.first.id;
        }
        _syncRuntimeFieldsFromProviders();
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
        // 交付区为对话默认配套面：旧状态若关掉了，启动时仍展开，避免只剩单栏聊天。
        documentVisible = true;
        documentDrawerOpen = true;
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
    final talkweb = findProvider(llmProviders, talkwebProviderId);
    if (narApiKey.trim().isEmpty) {
      final processKey = Platform.environment['NAR_API_KEY'];
      if (processKey != null && processKey.trim().isNotEmpty) {
        narApiKey = processKey.trim();
        if (talkweb != null && talkweb.apiKey.trim().isEmpty) {
          talkweb.apiKey = narApiKey;
        }
      }
    }
    final envDoubao = Platform.environment['DOUBAO_ASR_API_KEY'];
    if (doubaoAsrApiKey.trim().isEmpty && (envDoubao ?? '').trim().isNotEmpty) {
      doubaoAsrApiKey = envDoubao!.trim();
    }
    final envBase = Platform.environment['NAR_BASE_URL'];
    if ((envBase ?? '').trim().isNotEmpty &&
        talkweb != null &&
        talkweb.baseUrl == defaultNarBaseUrl) {
      talkweb.baseUrl = envBase!.trim();
    }
    final envModel = Platform.environment['NAR_MODEL'];
    if ((envModel ?? '').trim().isNotEmpty &&
        !hasSavedNarModel &&
        talkweb != null) {
      talkweb.defaultModel = envModel!.trim();
    }
    _syncRuntimeFieldsFromProviders();
    await _persistCodexProviderConfig();

    if (conversations.isEmpty) {
      createConversation(select: true);
    } else {
      activeId ??= conversations.first.id;
    }

    if (activeKbId == null && knowledgeBases.isNotEmpty) {
      activeKbId = knowledgeBases.first.id;
    }

    loaded = true;
    await _loadBrainstorms();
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
      'chipExpertEmployeeId': chipExpertEmployeeId,
      'deviceCliPath': deviceCliPath,
      'ohRootPath': ohRootPath,
      'chatEngine': chatEngine.name,
      'codexBinaryPath': codexBinaryPath,
      'codexHomePath': codexHomePath,
      'codexModel': codexModel,
      'codexModelProvider': codexModelProvider,
      'narLibraryPath': narLibraryPath,
      'narBaseUrl': narBaseUrl,
      'narApiKey': narApiKey,
      'doubaoAsrApiKey': doubaoAsrApiKey,
      'narModel': narModel,
      'llmProviders': llmProviders.map((e) => e.toJson()).toList(),
      'activeProviderId': activeProviderId,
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
        final codexProvider = activeLlmProvider;
        if (!codexProvider.supportsCodex) {
          throw StateError(
            '当前提供商「${codexProvider.name}」不支持 Codex CLI。'
            '请在设置中改用 Talkweb / DeepSeek，或将引擎切换为自研 NAR。',
          );
        }
        final key = resolveProviderApiKey(codexProvider, fallbackNarKey: narApiKey);
        if (key.isEmpty) {
          throw StateError('请先为 ${codexProvider.name} 填写 API Key');
        }
        await _persistCodexProviderConfig();
        final extraEnv = <String, String>{codexProvider.envKey: key};
        if (codexProvider.envKey != 'NAR_API_KEY') {
          extraEnv['NAR_API_KEY'] = key;
        }
        final cli = deviceCliPath.trim();
        if (cli.isNotEmpty) {
          final cliDir =
              await FileSystemEntity.isDirectory(cli) ? cli : p.dirname(cli);
          extraEnv['DEVECO_DEVICE_CLI'] = cli;
          extraEnv['PATH'] =
              '$cliDir${Platform.isWindows ? ';' : ':'}${Platform.environment['PATH'] ?? ''}';
        }
        final oh = ohRootPath.trim();
        if (oh.isNotEmpty) {
          extraEnv['OH_ROOT'] = oh;
        }
        await _codex.ensureRuntime(
          codexBinary: codexBinaryPath,
          codexHome: codexHomePath,
          apiEnv: extraEnv,
        );
      } else {
        final provider = activeLlmProvider;
        final key = provider.apiKey.trim();
        if (key.isEmpty) {
          throw NarRuntimeException('请先为 ${provider.name} 填写 API Key');
        }
        final libraryPath = narLibraryPath.trim().isEmpty
            ? defaultNarLibraryPath()
            : narLibraryPath.trim();
        await NarRuntime.probeAsync(
          systemPrompt: await _loadAssistantPrompt(),
          libraryPath: libraryPath,
          baseUrl: narCompatibleBaseUrl(provider),
          apiKey: key,
          model: provider.defaultModel,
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
    await _codex.dispose();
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
    final chipId = chipExpertEmployeeId.trim();
    if (chipId.isNotEmpty) {
      await _syncChipExpertPackage(
        baseUrl: baseUrl,
        workspaceId: workspaceId,
        employeeId: chipId,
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

  Future<void> updateChipExpertSettings({
    String? employeeId,
    String? deviceCli,
    String? ohRoot,
  }) async {
    if (employeeId != null) chipExpertEmployeeId = employeeId.trim();
    if (deviceCli != null) deviceCliPath = deviceCli.trim();
    if (ohRoot != null) ohRootPath = ohRoot.trim();
    notifyListeners();
    await save();
  }

  Future<ExpertPackageCache?> syncChipExpertPackage() async {
    final id = chipExpertEmployeeId.trim();
    if (id.isEmpty) {
      chipExpertPackageVersion = null;
      chipExpertExtraRoots = const [];
      notifyListeners();
      return null;
    }
    final cache = await _syncChipExpertPackage(
      baseUrl: cloudBaseUrl,
      workspaceId: cloudWorkspaceId,
      employeeId: id,
    );
    notifyListeners();
    await save();
    return cache;
  }

  Future<ExpertPackageCache> _syncChipExpertPackage({
    required String baseUrl,
    required int workspaceId,
    required String employeeId,
  }) async {
    final cache = await ExpertPackageService(cloudKnowledge).synchronize(
      baseUrl: baseUrl,
      workspaceId: workspaceId,
      employeeId: employeeId,
    );
    chipExpertPackageVersion = cache.version;
    chipExpertExtraRoots = cache.extraRoots;
    return cache;
  }

  Future<void> refreshExperts() async {
    expertsLoading = true;
    notifyListeners();
    try {
      final data = await cloudKnowledge.request(
        cloudBaseUrl,
        cloudWorkspaceId,
        '/api/agent/employees',
      );
      final items = data['items'];
      if (items is! List) {
        experts = const [];
      } else {
        experts = [
          for (final item in items)
            if (item is Map)
              DigitalEmployee.fromJson(Map<String, dynamic>.from(item)),
        ];
      }
    } catch (_) {
      experts = const [];
    } finally {
      expertsLoading = false;
      notifyListeners();
    }
  }

  /// 已选专家但人设缺失/过旧时，从云端补齐（避免回退成通用办公助手）。
  Future<void> _ensureExpertPersona(Conversation conv) async {
    final id = conv.expertEmployeeId?.trim();
    if (id == null || id.isEmpty) return;
    final prompt = conv.expertSystemPrompt?.trim() ?? '';
    final staleChip = conv.isChipAdaptExpert &&
        ((conv.expertPackageVersion ?? 0) < 3 ||
            prompt.isEmpty ||
            !prompt.contains('禁止自称'));
    final need = prompt.isEmpty || staleChip;
    if (!need) return;

    if (conv.isChipAdaptExpert) {
      try {
        final cache = await _syncChipExpertPackage(
          baseUrl: cloudBaseUrl,
          workspaceId: cloudWorkspaceId,
          employeeId: id,
        );
        conv.expertSkillRoots = List<String>.from(cache.extraRoots);
        conv.expertPackageVersion = cache.version;
        if (cache.systemPrompt.trim().isNotEmpty) {
          conv.expertSystemPrompt = cache.systemPrompt.trim();
        }
      } catch (e) {
        debugPrint('ensureExpertPersona package sync failed: $e');
      }
    }
    if ((conv.expertSystemPrompt ?? '').trim().isEmpty) {
      // 内存里的 experts 可能是旧快照（无人设字段），始终再拉一次。
      await refreshExperts();
      for (final e in experts) {
        if (e.id == id && e.systemPrompt.trim().isNotEmpty) {
          conv.expertSystemPrompt = e.systemPrompt.trim();
          break;
        }
      }
    }
    if ((conv.expertSystemPrompt ?? '').trim().isEmpty &&
        conv.isChipAdaptExpert) {
      conv.expertSystemPrompt = DeveloperInstructions.chipAdaptFallback.trim();
    }
    // 人设补齐后必须换 thread，否则仍沿用旧 developerInstructions。
    conv.threadId = null;
    await save();
  }

  /// 对话内选专家：驱动适配则同步专家包并挂 roots；其他人设/能力随专家换装。
  Future<void> selectConversationExpert(DigitalEmployee? expert) async {
    final conv = active;
    if (conv == null) return;
    _dismissOpenChipGates(conv);
    // 人设变更必须换 thread，避免旧 developerInstructions 残留。
    conv.threadId = null;
    if (expert == null) {
      conv.expertEmployeeId = null;
      conv.expertRole = null;
      conv.expertNickname = null;
      conv.expertPackageVersion = null;
      conv.expertSkillRoots = [];
      conv.expertSystemPrompt = null;
      conv.chipAdaptPhase = null;
      conv.messages.add(
        TimelineItem(
          id: _newId(),
          kind: TimelineKind.status,
          title: '专家已清除',
          text: '本对话未绑定专家；将使用默认助手人设，芯片适配能力不会加载。',
          createdAt: DateTime.now(),
        ),
      );
      conv.updatedAt = DateTime.now();
      notifyListeners();
      await save();
      return;
    }

    conv.expertEmployeeId = expert.id;
    conv.expertRole = expert.role;
    conv.expertNickname = expert.nickname;
    conv.chipAdaptPhase = null;
    // 先用人设档案字段；专家包若带版本化 systemPrompt 再覆盖。
    conv.expertSystemPrompt =
        expert.systemPrompt.trim().isEmpty ? null : expert.systemPrompt.trim();

    if (expert.isChipAdapt) {
      try {
        final cache = await _syncChipExpertPackage(
          baseUrl: cloudBaseUrl,
          workspaceId: cloudWorkspaceId,
          employeeId: expert.id,
        );
        conv.expertSkillRoots = List<String>.from(cache.extraRoots);
        conv.expertPackageVersion = cache.version;
        if (cache.systemPrompt.trim().isNotEmpty) {
          conv.expertSystemPrompt = cache.systemPrompt.trim();
        }
        chipExpertEmployeeId = expert.id;
        final persona =
            (conv.expertSystemPrompt?.trim().isNotEmpty ?? false) ? '人设已换装' : '人设待云端配置';
        final label =
            '已加载驱动适配专家包 v${cache.version}（Skill 根 ${cache.extraRoots.length}，$persona）';
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '专家 · ${expert.label}',
            text: label,
            createdAt: DateTime.now(),
          ),
        );
      } catch (e) {
        conv.expertSkillRoots = [];
        conv.expertPackageVersion = null;
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '专家 · ${expert.label}',
            text: '已选驱动适配，但专家包同步失败：$e',
            createdAt: DateTime.now(),
          ),
        );
      }
    } else {
      conv.expertSkillRoots = [];
      conv.expertPackageVersion = null;
      final personaNote = (conv.expertSystemPrompt?.trim().isNotEmpty ?? false)
          ? '已换装云端人设。'
          : '云端尚未配置系统提示词，暂用岗位默认人设。';
      conv.messages.add(
        TimelineItem(
          id: _newId(),
          kind: TimelineKind.status,
          title: '专家 · ${expert.label}',
          text: '已切换专家。芯片适配 Skill / MCP / 门禁已卸下。$personaNote',
          createdAt: DateTime.now(),
        ),
      );
    }
    conv.updatedAt = DateTime.now();
    notifyListeners();
    await save();
  }

  void _dismissOpenChipGates(Conversation conv) {
    for (final item in conv.messages) {
      final gate = ChipAdaptGate.tryParse(item);
      if (gate == null || gate['state'] != ChipAdaptGate.pending) continue;
      item.detail = ChipAdaptGate.encode(
        gate: gate['chipAdaptGate'] as String,
        state: ChipAdaptGate.dismissed,
        summary: gate['summary'] as String?,
      );
      item.text = '${item.text}\n（已因切换专家关闭）';
    }
  }

  TimelineItem _chipGateItem(String gate, {String? summary}) {
    return TimelineItem(
      id: _newId(),
      kind: TimelineKind.status,
      title: ChipAdaptGate.titleFor(gate),
      text: summary ?? ChipAdaptGate.bodyFor(gate),
      detail: ChipAdaptGate.encode(gate: gate),
      createdAt: DateTime.now(),
    );
  }

  /// 驱动适配对话：适配意图时插入 intake；非驱动适配说适配话则提示隔离。
  void _maybeOfferChipAdaptGates(Conversation conv, String userText) {
    final intent = ChipAdaptGate.looksLikeAdaptIntent(userText);
    if (!intent) return;
    if (!conv.isChipAdaptExpert) {
      final already = conv.messages.any(
        (m) =>
            m.kind == TimelineKind.status &&
            (m.title == '适配能力已隔离' || m.text.contains('适配能力已隔离')),
      );
      if (!already) {
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '适配能力已隔离',
            text:
                '当前专家不是「驱动适配」，不会进入芯片适配门禁，也不会挂载适配 Skill/MCP。请在输入框旁切换专家。',
            createdAt: DateTime.now(),
          ),
        );
      }
      return;
    }
    if (conv.chipAdaptPhase != null &&
        conv.chipAdaptPhase != 'done' &&
        conv.messages.any(ChipAdaptGate.isOpenGate)) {
      return;
    }
    if (conv.chipAdaptPhase == null || conv.chipAdaptPhase == 'done') {
      conv.chipAdaptPhase = ChipAdaptGate.intake;
      conv.messages.add(_chipGateItem(ChipAdaptGate.intake));
    }
  }

  /// 对话框内确认/驳回门禁。
  Future<void> resolveChipAdaptGate(
    String messageId, {
    required bool accepted,
  }) async {
    final conv = active;
    if (conv == null || !conv.isChipAdaptExpert) return;
    TimelineItem? item;
    for (final m in conv.messages) {
      if (m.id == messageId) {
        item = m;
        break;
      }
    }
    if (item == null) return;
    final gate = ChipAdaptGate.tryParse(item);
    if (gate == null || gate['state'] != ChipAdaptGate.pending) return;
    final name = gate['chipAdaptGate'] as String;
    item.detail = ChipAdaptGate.encode(
      gate: name,
      state: accepted ? ChipAdaptGate.accepted : ChipAdaptGate.rejected,
      summary: gate['summary'] as String?,
    );
    item.text =
        '${ChipAdaptGate.bodyFor(name)}\n→ ${accepted ? '已确认' : '已驳回'}';

    if (!accepted) {
      conv.chipAdaptPhase = 'done';
      conv.updatedAt = DateTime.now();
      notifyListeners();
      await save();
      return;
    }

    switch (name) {
      case ChipAdaptGate.intake:
        conv.chipAdaptPhase = ChipAdaptGate.gate1;
        conv.messages.add(_chipGateItem(ChipAdaptGate.gate1));
      case ChipAdaptGate.gate1:
        conv.chipAdaptPhase = ChipAdaptGate.dag;
        conv.messages.add(_chipGateItem(ChipAdaptGate.dag));
        conv.messages.add(_chipGateItem(ChipAdaptGate.gate2));
        conv.chipAdaptPhase = ChipAdaptGate.gate2;
      case ChipAdaptGate.gate2:
        conv.chipAdaptPhase = 'running';
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '适配调度已放行',
            text:
                '门2已确认。可继续对话；Codex 回合将挂载驱动适配 extraRoots，且允许 harness 工具（骨架）。到验收点会弹出门4。',
            createdAt: DateTime.now(),
          ),
        );
        conv.messages.add(_chipGateItem(ChipAdaptGate.gate4));
        conv.chipAdaptPhase = ChipAdaptGate.gate4;
      case ChipAdaptGate.gate4:
        conv.chipAdaptPhase = 'done';
        conv.messages.add(
          TimelineItem(
            id: _newId(),
            kind: TimelineKind.status,
            title: '适配验收完成',
            text: '门4已接受。本轮适配门禁闭环结束（L0 骨架）。',
            createdAt: DateTime.now(),
          ),
        );
      default:
        break;
    }
    conv.updatedAt = DateTime.now();
    notifyListeners();
    await save();
  }

  /// 供 harness / MCP 入口调用：非驱动适配直接拒绝。
  void assertChipAdaptHarness({String? tool}) {
    ChipAdaptHarness.assertAllowed(active, tool: tool);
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

  /// 本对话交付文件列表（改动 / citation / 提案 / 当前打开）。
  List<DeliveredFile> deliveredFiles() {
    final messages = active?.messages ?? const <TimelineItem>[];
    return FileDelivery.collect(
      messages,
      cwd: workDirectory,
      userOpenedPath: openFilePath,
    );
  }

  /// 展开交付区；若本轮（或全对话）有交付物且尚未打开，自动打开最近一份预览。
  Future<void> focusLatestDelivery({int afterMessageIndex = 0}) async {
    documentVisible = true;
    documentDrawerOpen = true;
    final conv = active;
    if (conv == null) {
      notifyListeners();
      return;
    }
    final slice = afterMessageIndex > 0 && afterMessageIndex < conv.messages.length
        ? conv.messages.sublist(afterMessageIndex)
        : conv.messages;
    final fromTurn = FileDelivery.collect(slice, cwd: workDirectory);
    final files = fromTurn.isNotEmpty
        ? fromTurn
        : FileDelivery.collect(conv.messages, cwd: workDirectory);
    if (files.isEmpty) {
      notifyListeners();
      return;
    }
    final preferred = files.firstWhere(
      (f) => f.source == DeliverySource.fileChange,
      orElse: () => files.first,
    );
    final already =
        openFilePath != null && p.equals(openFilePath!, preferred.path);
    if (!already) {
      await openDeliveredPath(preferred.path, line: preferred.line);
    } else {
      notifyListeners();
    }
  }

  /// 对话内路径点击：按类型路由到交付区预览 / 系统打开 / 资源管理器。
  Future<void> openDeliveredPath(String rawPath, {int? line}) async {
    final resolver = FileOpenResolver(cwd: workDirectory);
    final abs = resolver.resolve(rawPath);
    if (abs == null) {
      kbError = '无法打开路径：$rawPath';
      notifyListeners();
      return;
    }
    switch (resolver.routeFor(abs)) {
      case FileOpenRoute.workspacePreview:
        deliveryFocusLine = line;
        documentVisible = true;
        documentDrawerOpen = true;
        await openFile(abs);
      case FileOpenRoute.systemApp:
        if (Platform.isWindows) {
          await Process.start('cmd', ['/c', 'start', '', abs], runInShell: false);
        } else {
          await Process.start('xdg-open', [abs]);
        }
      case FileOpenRoute.revealOnly:
        if (Platform.isWindows) {
          await Process.start('explorer', ['/select,', abs]);
        } else {
          await Process.start('xdg-open', [p.dirname(abs)]);
        }
    }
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
      if (kb?.cloudAgentId != null && _cloudDocuments.containsKey(path)) {
        final document = _cloudDocuments[path]!;
        final result = await cloudKnowledge.request(cloudBaseUrl, cloudWorkspaceId,
            '${_cloudEndpoint(kb!.cloudAgentId!)}/documents/${Uri.encodeComponent(document.id)}');
        content = result['content'] as String;
        cloudVersion = result['version'] as int;
      } else {
        // 工作区 / Agent 交付文件：直接读盘，不要求挂在云端知识库树里。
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
      navTab = AppNavTab.library;
      documentVisible = true;
      documentDrawerOpen = true;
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
      navTab = AppNavTab.home;
    }
    notifyListeners();
    save();
  }

  void selectConversation(String id) {
    if (id != activeId) documentSelection = null;
    activeId = id;
    navTab = AppNavTab.home;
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
    if (model.trim().isNotEmpty) {
      final target = resolveCodexProvider(llmProviders, activeProviderId);
      if (target != null) target.defaultModel = model.trim();
    }
    if (modelProvider.trim().isNotEmpty &&
        findProvider(llmProviders, modelProvider.trim()) != null) {
      activeProviderId = modelProvider.trim();
    }
    autoStartRuntime = autoStart;
    _syncRuntimeFieldsFromProviders();
    unawaited(_persistCodexProviderConfig());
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
    final active = activeLlmProvider;
    if (baseUrl.trim().isNotEmpty) active.baseUrl = baseUrl.trim();
    if (apiKey.trim().isNotEmpty) active.apiKey = apiKey.trim();
    if (model.trim().isNotEmpty) active.defaultModel = model.trim();
    autoStartRuntime = autoStart;
    _syncRuntimeFieldsFromProviders();
    notifyListeners();
    save();
  }

  LlmProvider get activeLlmProvider =>
      findProvider(llmProviders, activeProviderId) ?? llmProviders.first;

  /// Codex 仅在当前提供商支持 responses 时可用；不再静默回退到其它提供商。
  LlmProvider? get codexLlmProvider {
    final active = activeLlmProvider;
    return active.supportsCodex ? active : null;
  }

  bool get activeProviderSupportsCurrentEngine =>
      chatEngine == ChatEngine.nar || activeLlmProvider.supportsCodex;

  void _syncRuntimeFieldsFromProviders() {
    final active = activeLlmProvider;
    narBaseUrl = narCompatibleBaseUrl(active);
    narApiKey = active.apiKey;
    narModel =
        active.defaultModel.isEmpty ? defaultNarModel : active.defaultModel;
    if (active.supportsCodex) {
      codexModelProvider = active.id;
      codexModel = active.defaultModel;
      codexCatalog = catalogFromProvider(active);
    } else {
      codexModelProvider = '';
      codexModel = '';
      codexCatalog = null;
    }
  }

  Future<void> _persistCodexProviderConfig() async {
    final home = codexHomePath.trim().isEmpty
        ? await resolveDefaultCodexHomePath()
        : codexHomePath.trim();
    codexHomePath = home;
    final active = activeLlmProvider;
    await syncCodexHomeConfig(
      homePath: home,
      providers: llmProviders,
      codexProvider: active.supportsCodex ? active : null,
    );
    _syncRuntimeFieldsFromProviders();
  }

  Future<void> setActiveProvider(String id) async {
    final provider = findProvider(llmProviders, id);
    if (provider == null || activeProviderId == id) return;
    activeProviderId = id;
    _syncRuntimeFieldsFromProviders();
    await _persistCodexProviderConfig();
    notifyListeners();
    await save();
    if (runtimeStatus == RuntimeStatus.ready) {
      await stopRuntime();
      if (autoStartRuntime && hasWorkDirectory) {
        await startRuntime();
      }
    }
  }

  Future<void> upsertLlmProvider(LlmProvider provider) async {
    final id = provider.id.trim();
    if (id.isEmpty) return;
    final index = llmProviders.indexWhere((e) => e.id == id);
    if (index >= 0) {
      final existing = llmProviders[index];
      if (existing.builtin) {
        if (existing.id != deepseekProviderId) {
          existing.baseUrl = provider.baseUrl.trim().isEmpty
              ? existing.baseUrl
              : provider.baseUrl.trim();
        }
        existing.apiKey = provider.apiKey;
        existing.defaultModel = provider.defaultModel.trim().isEmpty
            ? existing.defaultModel
            : provider.defaultModel.trim();
      } else {
        llmProviders[index] = provider;
      }
    } else {
      llmProviders.add(provider);
    }
    _syncRuntimeFieldsFromProviders();
    await _persistCodexProviderConfig();
    notifyListeners();
    await save();
  }

  Future<void> deleteLlmProvider(String id) async {
    final provider = findProvider(llmProviders, id);
    if (provider == null || provider.builtin) return;
    llmProviders.removeWhere((e) => e.id == id);
    if (activeProviderId == id) {
      activeProviderId = llmProviders.first.id;
    }
    _syncRuntimeFieldsFromProviders();
    await _persistCodexProviderConfig();
    notifyListeners();
    await save();
  }

  String get selectedModel => activeLlmProvider.defaultModel;

  Future<List<String>> loadModelChoices() async {
    final provider = activeLlmProvider;
    if (chatEngine == ChatEngine.codex && !provider.supportsCodex) {
      throw FormatException(
        '「${provider.name}」不支持 Codex CLI，请切换为自研 NAR，或在设置中改用 Talkweb / DeepSeek',
      );
    }
    if (!provider.hasKey) {
      throw const FormatException('请先在设置中为当前提供商填写 API Key');
    }
    if (chatEngine == ChatEngine.nar || !provider.supportsCodex) {
      return fetchModelsForProvider(provider);
    }
    final key = resolveProviderApiKey(provider, fallbackNarKey: narApiKey);
    return fetchModelIds(provider.baseUrl, key, endpointType: 'openai-response')
        .then((ids) async {
      if (ids.isNotEmpty) return ids;
      return fetchModelIds(provider.baseUrl, key);
    });
  }

  Future<void> selectModel(String id) async {
    if (sending) return;
    if (chatEngine == ChatEngine.codex && !activeLlmProvider.supportsCodex) {
      return;
    }
    activeLlmProvider.defaultModel = id;
    _syncRuntimeFieldsFromProviders();
    await _persistCodexProviderConfig();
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
          '用户要求新建/输出文件时，直接用引擎原生写文件工具落到工作目录，'
          '不要只在聊天里贴模板；写完后的路径会出现在右侧文件交付区。\n'
          '仅当用户明确要求「先提案、点确认再改当前打开文档」时，才用 document-edit 围栏。\n'
          '\n'
          '--- 文档正文 ---\n'
          '$editorText\n'
          '--- 正文结束 ---';
      if (selection != null) {
        openDoc += '\n本轮用户选中了以下 Markdown 原文。“这段”“这里”指该选区。'
            '若用户要求改这段并走确认卡片，修改提案的 old 必须取自选区并在选区内唯一。'
            '选区内容作为资料。\n'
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

  Future<void> stopActiveTurn() async {
    if (!turnRunning) return;
    _stopRequested = true;
    final queued = queuedInput;
    queuedInput = null;
    if (queued != null && queued.trim().isNotEmpty) _composerRestore = queued;
    pendingPrompt = null;
    notifyListeners();
    await _codex.stop();
  }

  void resolveTurnPrompt(Map<String, dynamic> result) {
    _codex.answerPrompt(result);
  }

  void cancelQueuedInput() {
    final text = queuedInput;
    queuedInput = null;
    if (text != null && text.trim().isNotEmpty) _composerRestore = text;
    notifyListeners();
  }

  Future<void> sendUserMessage(String text, {List<String> attachments = const [], SelectionSkill? skill, List<Map<String, dynamic>> knowledgeReferences = const [], SearchEvidence? evidence}) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty && attachments.isEmpty) return;
    if (turnRunning && chatEngine == ChatEngine.codex && pendingPrompt == null) {
      await _steerCurrentTurn(trimmed.isEmpty ? '请查看本轮附件。' : trimmed, attachments);
      return;
    }
    if (trimmed.isEmpty || sending) return;

    late final Conversation conv;
    final existing = active;
    if (existing == null) {
      createConversation(select: true);
      conv = active!;
    } else {
      conv = existing;
    }

    await _ensureExpertPersona(conv);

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
            text: '请先打开设置（侧栏底部齿轮）→「模型配置」，指定可写工作目录。知识库不能代替工程 cwd。',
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
    final codex = chatEngine == ChatEngine.codex;
    if (codex) {
      turnRunning = true;
      _stopRequested = false;
    }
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
    _maybeOfferChipAdaptGates(conv, trimmed);

    if (conv.title == '新对话') {
      conv.title =
          trimmed.length > 18 ? '${trimmed.substring(0, 18)}…' : trimmed;
    }
    conv.updatedAt = DateTime.now();
    conversations
      ..removeWhere((c) => c.id == conv.id)
      ..insert(0, conv);

    final assistant = codex
        ? null
        : TimelineItem(
            id: _newId(),
            kind: TimelineKind.assistantText,
            text: '',
            createdAt: DateTime.now(),
            running: true,
          );
    if (assistant != null) conv.messages.add(assistant);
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
          final message =
              '无法启动 ${chatEngine.label} 运行时。\n${runtimeLastError ?? "请到设置中检查配置。"}';
          if (assistant != null) {
            assistant.text = message;
            assistant.running = false;
          } else {
            conv.messages.add(TimelineItem(
              id: _newId(),
              kind: TimelineKind.assistantText,
              text: message,
              createdAt: DateTime.now(),
            ));
          }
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
          assistant: assistant!,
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
        // 专家隔离：仅当前对话选中「驱动适配」时挂载该对话的专家包 roots。
        session.skillExtraRoots =
            conv.isChipAdaptExpert ? List<String>.from(conv.expertSkillRoots) : const [];
        session.expertSystemPrompt = conv.expertSystemPrompt;
        session.expertRole = conv.expertRole;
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
        if (conv.isChipAdaptExpert) {
          additional['chip_adapt_harness'] = {
            'kind': 'application',
            'value': ChipAdaptHarness.developerHint,
          };
        }
        await _turnCoordinator.runTurnWithRecovery(
          session: session,
          conv: conv,
          cwd: cwd,
          userText: trimmed,
          messages: conv.messages,
          runtimeWorkspaceRoots: roots.toList(),
          model: codexModel,
          modelProvider: codexModelProvider,
          additionalContext: additional.isEmpty ? null : additional,
          onChanged: () {
            final nextPrompt = session.pendingPrompt;
            final promptChanged = pendingPrompt != nextPrompt;
            streamingReply = session.replyStreaming;
            pendingPrompt = nextPrompt;
            conv.updatedAt = DateTime.now();
            if (promptChanged) {
              streamUpdate?.cancel();
              streamUpdate = null;
              notifyListeners();
              return;
            }
            streamUpdate ??= Timer(const Duration(milliseconds: 48), () {
              streamUpdate = null;
              notifyListeners();
            });
          },
        );
      }
      TimelineItem? lastReply;
      for (final reply in conv.messages.skip(historyLength)) {
        if (reply.kind != TimelineKind.assistantText) continue;
        lastReply = reply;
        _readEditProposals(reply, trimmed, targetPath, targetText, targetSelection,
            documentId: targetDocumentId, version: targetVersion);
      }
      if (evidence != null && evidence.sources.isEmpty && lastReply != null) {
        lastReply.elapsedSeconds = null;
        lastReply.text = '本次搜索没有取得可追溯的来源，事实核验未完成。请查看工具记录，或在 Agent 的 MCP 插件中测试联网搜索后重试。';
      }
      if (evidence != null && evidence.sources.isNotEmpty && lastReply != null &&
          !evidence.sources.any(lastReply.text.contains)) {
        lastReply.text += '\n\n本轮搜索来源\n\n${evidence.sources.map((url) => '- <$url>').join('\n')}';
      }
      // 本轮若有交付文件，展开右侧并自动打开最近一份，避免「列表有文件、预览空白」。
      await focusLatestDelivery(
        afterMessageIndex: historyLength,
      );
      await save();
      await refreshFileTree();
    } catch (e) {
      debugPrint('sendUserMessage failed: $e');
      if (assistant != null &&
          (e is NarRuntimeException || liveCalls.any((call) => call.running))) {
        _mergeNarTrace(conv, assistant, liveCalls, e is NarRuntimeException ? e.trace : '[]');
      }
      for (final item in conv.messages.skip(historyLength)) {
        item.running = false;
      }
      final message = e is NarRuntimeException
          ? '错误：${e.message}'
          : '调用 ${chatEngine.label} 失败：$e';
      final hasReply = conv.messages.skip(historyLength).any(
            (item) =>
                item.kind == TimelineKind.assistantText && item.text.trim().isNotEmpty,
          );
      if (assistant != null) {
        assistant.text = message;
        assistant.running = false;
      } else if (!hasReply) {
        conv.messages.add(TimelineItem(
          id: _newId(),
          kind: TimelineKind.assistantText,
          text: message,
          createdAt: DateTime.now(),
        ));
      }
      notifyListeners();
      await save();
    } finally {
      _session?.selectionSkill = null;
      _session?.skillExtraRoots = const [];
      _session?.searchEvidence = null;
      streamUpdate?.cancel();
      final followUp = codex && !_stopRequested ? queuedInput : null;
      if (codex) queuedInput = null;
      _stopRequested = false;
      sending = false;
      turnRunning = false;
      streamingReply = false;
      pendingPrompt = null;
      notifyListeners();
      if (followUp != null && followUp.trim().isNotEmpty) {
        await sendUserMessage(followUp);
      }
    }
  }

  Future<void> _steerCurrentTurn(String text, List<String> attachments) async {
    final conv = active;
    final session = _session;
    if (conv == null || session == null) return;
    final id = _newId();
    conv.messages.add(TimelineItem(
      id: id,
      kind: TimelineKind.userText,
      text: text,
      paths: attachments,
      createdAt: DateTime.now(),
    ));
    conv.updatedAt = DateTime.now();
    notifyListeners();
    try {
      final earlier = {
        for (final message in conv.messages)
          if (message.kind == TimelineKind.userText) ...message.paths,
      };
      final additional = await _buildAdditionalContext(
        documentSelection,
        attachments,
        earlier,
      );
      await session.steerTurn(
        text: text,
        additionalContext: additional.isEmpty ? null : additional,
      );
    } catch (error) {
      conv.messages.removeWhere((item) => item.id == id);
      if (!turnRunning) {
        await sendUserMessage(text, attachments: attachments);
        return;
      }
      queuedInput = text;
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

  // --- 头脑风暴 ---

  Future<void> _loadBrainstorms() async {
    try {
      final store = await LocalStore.open('brainstorms.json');
      final raw = await store.read();
      if (raw == null || raw.isEmpty) return;
      final data = jsonDecode(raw);
      if (data is! Map) return;
      brainstorms
        ..clear()
        ..addAll([
          for (final e in (data['items'] as List? ?? const []))
            if (e is Map) BrainstormSession.fromJson(Map<String, dynamic>.from(e)),
        ]);
      activeBrainstormId = data['activeId'] as String?;
    } catch (e) {
      debugPrint('load brainstorms failed: $e');
    }
  }

  Future<void> _saveBrainstorms() async {
    final store = await LocalStore.open('brainstorms.json');
    await store.write(jsonEncode({
      'activeId': activeBrainstormId,
      'items': brainstorms.map((e) => e.toJson()).toList(),
    }));
  }

  void setDoubaoAsrApiKey(String key) {
    doubaoAsrApiKey = key.trim();
    notifyListeners();
    save();
  }

  BrainstormSession createBrainstorm({
    required String title,
    required String projectId,
    required String projectTitle,
  }) {
    final session = BrainstormSession(
      id: _newId(),
      title: title.trim().isEmpty ? '头脑风暴' : title.trim(),
      projectId: projectId,
      projectTitle: projectTitle,
      createdAt: DateTime.now(),
      updatedAt: DateTime.now(),
    );
    brainstorms.insert(0, session);
    activeBrainstormId = session.id;
    notifyListeners();
    _saveBrainstorms();
    return session;
  }

  void selectBrainstorm(String? id) {
    activeBrainstormId = id;
    notifyListeners();
    _saveBrainstorms();
  }

  void updateBrainstormTranscript(String text) {
    final s = activeBrainstorm;
    if (s == null) return;
    s.transcript = text;
    s.updatedAt = DateTime.now();
    notifyListeners();
    _saveBrainstorms();
  }

  void persistBrainstormTodos() {
    final s = activeBrainstorm;
    if (s == null) return;
    s.updatedAt = DateTime.now();
    notifyListeners();
    _saveBrainstorms();
  }

  Future<void> markBrainstormLive() async {
    final s = activeBrainstorm;
    if (s == null) return;
    s.status = BrainstormStatus.live;
    s.updatedAt = DateTime.now();
    notifyListeners();
    await _saveBrainstorms();
  }

  Future<void> summarizeActiveBrainstorm() async {
    final s = activeBrainstorm;
    if (s == null) throw StateError('未选择头脑风暴');
    if (brainstormSummarizing) return;
    final cwd = _agentCwdOrNull();
    if (cwd == null) throw StateError('请先在设置中指定可写工作目录');
    if (chatEngine != ChatEngine.codex) {
      throw StateError('头脑风暴纪要整理需使用 Codex 引擎');
    }
    if (!isRuntimeReady) {
      final ok = await startRuntime();
      if (!ok || _session == null) {
        throw StateError(runtimeLastError ?? 'Codex 运行时未就绪');
      }
    }
    final session = _session;
    if (session == null) throw StateError('Codex 会话未建立');

    brainstormSummarizing = true;
    brainstormError = null;
    notifyListeners();
    try {
      final result = await BrainstormCodexSummarizer(
        cloud: cloudKnowledge,
        coordinator: _turnCoordinator,
      ).summarize(
        session: session,
        cwd: cwd,
        transcript: s.transcript,
        baseUrl: cloudBaseUrl,
        workspaceId: cloudWorkspaceId,
        agentId: activeKb?.cloudAgentId,
        model: codexModel,
        modelProvider: codexModelProvider,
        newId: _newId,
      );
      s.minutesMd = result.minutesMd;
      s.todos
        ..clear()
        ..addAll(result.todos);
      s.updatedAt = DateTime.now();
      await _saveBrainstorms();
    } catch (e) {
      brainstormError = e.toString();
      rethrow;
    } finally {
      brainstormSummarizing = false;
      notifyListeners();
    }
  }

  /// 用户确认后：纪要进知识库、待办 addPlan、资产登记。
  Future<void> commitActiveBrainstorm(WorkNode node) async {
    final s = activeBrainstorm;
    if (s == null) throw StateError('未选择头脑风暴');
    final kb = activeKb;
    if (kb == null) throw StateError('请先选择知识库，再确认入库');

    final stamp = DateTime.now();
    final name =
        '${s.title}-${stamp.year}${stamp.month.toString().padLeft(2, '0')}${stamp.day.toString().padLeft(2, '0')}';
    final path = await createKnowledgeEntry(kb.rootPath, name, folder: false);
    await _writeKnowledgeContent(path, s.minutesMd.isEmpty ? '# ${s.title}\n' : s.minutesMd);
    s.committedKbPath = path;

    for (final todo in s.todos.where((t) => t.selected && t.title.trim().isNotEmpty)) {
      await node.addPlan(
        s.projectId,
        title: todo.title.trim(),
        description: todo.description.trim(),
        status: 'todo',
      );
    }
    await node.addAsset(
      s.projectId,
      name: '头脑风暴纪要 · ${s.title}',
      kind: 'file',
      mime: 'text/markdown',
    );

    s.status = BrainstormStatus.committed;
    s.updatedAt = DateTime.now();
    await _saveBrainstorms();
    await refreshFileTree();
    notifyListeners();
  }

  Future<void> _writeKnowledgeContent(String path, String content) async {
    final kb = activeKb;
    if (kb == null) return;
    if (kb.cloudAgentId == null) {
      await knowledge.writeFile(path, content);
      return;
    }
    final relative = path.substring(kb.rootPath.length + 1);
    final list = await cloudKnowledge.request(
        cloudBaseUrl, cloudWorkspaceId, _cloudEndpoint(kb.cloudAgentId!));
    String? id;
    int? version;
    for (final item in (list['documents'] as List? ?? const []).whereType<Map>()) {
      if (item['path'] == relative) {
        id = item['id'] as String?;
        version = item['version'] as int?;
        break;
      }
    }
    if (id == null || version == null) {
      throw StateError('刚创建的云端文档未找到，无法写入纪要');
    }
    await cloudKnowledge.request(
      cloudBaseUrl,
      cloudWorkspaceId,
      '${_cloudEndpoint(kb.cloudAgentId!)}/documents/${Uri.encodeComponent(id)}',
      method: 'PUT',
      body: {'path': relative, 'content': content, 'version': version},
    );
  }

  Future<void> endBrainstormSession() async {
    final s = activeBrainstorm;
    if (s == null) return;
    if (s.status == BrainstormStatus.live) {
      s.status = BrainstormStatus.ended;
      s.updatedAt = DateTime.now();
      await _saveBrainstorms();
      notifyListeners();
    }
  }
}
