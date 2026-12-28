/// 大模型提供商配置（Codex / NAR 共用切换）。
class LlmProvider {
  LlmProvider({
    required this.id,
    required this.name,
    required this.baseUrl,
    required this.apiKey,
    required this.defaultModel,
    required this.wireApi,
    required this.envKey,
  });

  factory LlmProvider.empty() => LlmProvider(
        id: '',
        name: '',
        baseUrl: '',
        apiKey: '',
        defaultModel: '',
        wireApi: 'responses',
        envKey: '',
      );

  final String id;
  final String name;
  String baseUrl;
  String apiKey;
  String defaultModel;

  /// `responses` = Codex 可用；`chat` = 仅 NAR（Chat Completions）。
  final String wireApi;
  final String envKey;

  bool get supportsCodex => wireApi == 'responses';
  bool get hasKey => apiKey.trim().isNotEmpty;

  LlmProvider copyWith({
    String? name,
    String? baseUrl,
    String? apiKey,
    String? defaultModel,
  }) {
    return LlmProvider(
      id: id,
      name: name ?? this.name,
      baseUrl: baseUrl ?? this.baseUrl,
      apiKey: apiKey ?? this.apiKey,
      defaultModel: defaultModel ?? this.defaultModel,
      wireApi: wireApi,
      envKey: envKey,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'baseUrl': baseUrl,
        'apiKey': apiKey,
        'defaultModel': defaultModel,
        'wireApi': wireApi,
        'envKey': envKey,
      };

  factory LlmProvider.fromJson(Map<String, dynamic> json) {
    return LlmProvider(
      id: (json['id'] as String? ?? '').trim(),
      name: (json['name'] as String? ?? '').trim(),
      baseUrl: (json['baseUrl'] as String? ?? '').trim(),
      apiKey: (json['apiKey'] as String? ?? '').trim(),
      defaultModel: (json['defaultModel'] as String? ?? '').trim(),
      wireApi: (json['wireApi'] as String? ?? 'chat').trim(),
      envKey: (json['envKey'] as String? ?? '').trim(),
    );
  }
}
