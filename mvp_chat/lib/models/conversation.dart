import 'chat_engine.dart';
import 'message.dart';

class Conversation {
  Conversation({
    required this.id,
    required this.title,
    required this.updatedAt,
    List<ChatMessage>? messages,
    this.threadId,
    this.engine = ChatEngine.codex,
    this.expertEmployeeId,
    this.expertRole,
    this.expertNickname,
    this.expertPackageVersion,
    List<String>? expertSkillRoots,
    this.expertSystemPrompt,
    this.chipAdaptPhase,
  })  : messages = messages ?? <ChatMessage>[],
        expertSkillRoots = expertSkillRoots ?? <String>[];

  final String id;
  String title;
  DateTime updatedAt;
  final List<ChatMessage> messages;

  /// app-server / NAR JSON-RPC thread id.
  String? threadId;

  /// 该会话绑定的对话引擎；切换引擎需新建会话或清空 threadId。
  ChatEngine engine;

  /// 当前对话选中的云端专家（数字员工）id；能力随专家隔离。
  String? expertEmployeeId;
  String? expertRole;
  String? expertNickname;
  int? expertPackageVersion;
  List<String> expertSkillRoots;

  /// 云端档案/专家包同步下来的人设，供 developerInstructions。
  String? expertSystemPrompt;

  /// 芯片适配门禁阶段（仅专家为「驱动适配」时有意义）：null / intake / gate1 / gate2 / running / gate4 / done
  String? chipAdaptPhase;

  bool get isChipAdaptExpert => expertRole == '驱动适配';

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'updatedAt': updatedAt.toIso8601String(),
        'threadId': threadId,
        'engine': engine.name,
        if (expertEmployeeId != null) 'expertEmployeeId': expertEmployeeId,
        if (expertRole != null) 'expertRole': expertRole,
        if (expertNickname != null) 'expertNickname': expertNickname,
        if (expertPackageVersion != null)
          'expertPackageVersion': expertPackageVersion,
        if (expertSkillRoots.isNotEmpty) 'expertSkillRoots': expertSkillRoots,
        if (expertSystemPrompt != null && expertSystemPrompt!.isNotEmpty)
          'expertSystemPrompt': expertSystemPrompt,
        if (chipAdaptPhase != null) 'chipAdaptPhase': chipAdaptPhase,
        'messages': messages.map((m) => m.toJson()).toList(),
      };

  factory Conversation.fromJson(Map<String, dynamic> json) {
    return Conversation(
      id: json['id'] as String,
      title: json['title'] as String,
      updatedAt: DateTime.parse(json['updatedAt'] as String),
      threadId: json['threadId'] as String?,
      engine: ChatEngine.fromName(json['engine'] as String?),
      expertEmployeeId: json['expertEmployeeId'] as String?,
      expertRole: json['expertRole'] as String?,
      expertNickname: json['expertNickname'] as String?,
      expertPackageVersion: json['expertPackageVersion'] as int?,
      expertSkillRoots: (json['expertSkillRoots'] as List?)
              ?.map((e) => e.toString())
              .toList() ??
          const [],
      expertSystemPrompt: json['expertSystemPrompt'] as String?,
      chipAdaptPhase: json['chipAdaptPhase'] as String?,
      messages: (json['messages'] as List<dynamic>? ?? [])
          .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}
