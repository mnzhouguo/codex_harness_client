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
  }) : messages = messages ?? <ChatMessage>[];

  final String id;
  String title;
  DateTime updatedAt;
  final List<ChatMessage> messages;

  /// app-server / NAR JSON-RPC thread id.
  String? threadId;

  /// 该会话绑定的对话引擎；切换引擎需新建会话或清空 threadId。
  ChatEngine engine;

  Map<String, dynamic> toJson() => {
        'id': id,
        'title': title,
        'updatedAt': updatedAt.toIso8601String(),
        'threadId': threadId,
        'engine': engine.name,
        'messages': messages.map((m) => m.toJson()).toList(),
      };

  factory Conversation.fromJson(Map<String, dynamic> json) {
    return Conversation(
      id: json['id'] as String,
      title: json['title'] as String,
      updatedAt: DateTime.parse(json['updatedAt'] as String),
      threadId: json['threadId'] as String?,
      engine: ChatEngine.fromName(json['engine'] as String?),
      messages: (json['messages'] as List<dynamic>? ?? [])
          .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}
