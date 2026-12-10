enum ChatEngine {
  codex,
  nar;

  String get label => switch (this) {
        ChatEngine.codex => 'Codex CLI',
        ChatEngine.nar => '自研 NAR',
      };

  static ChatEngine fromName(String? name) {
    for (final e in ChatEngine.values) {
      if (e.name == name) return e;
    }
    return ChatEngine.codex;
  }
}
