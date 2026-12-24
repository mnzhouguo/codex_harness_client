/// 引擎停住回合、等用户回答的一条请求。
class TurnPrompt {
  const TurnPrompt({
    required this.kind,
    required this.title,
    required this.detail,
    this.questions = const [],
    this.permissions = const {},
  });

  /// `command` / `file` / `permissions` / `questions`
  final String kind;
  final String title;
  final String detail;
  final List<TurnQuestion> questions;
  final Map<String, dynamic> permissions;
}

class TurnQuestion {
  const TurnQuestion({
    required this.id,
    required this.header,
    required this.question,
    this.options = const [],
  });

  final String id;
  final String header;
  final String question;
  final List<String> options;
}
