/// 云端数字员工（专家档案）摘要，供对话内选择。
class DigitalEmployee {
  const DigitalEmployee({
    required this.id,
    required this.nickname,
    required this.role,
    this.systemPrompt = '',
  });

  final String id;
  final String nickname;
  final String role;

  /// 云端档案配置的系统提示词（人设）。
  final String systemPrompt;

  bool get isChipAdapt => role == '驱动适配';

  String get label => role == nickname ? role : '$role · $nickname';

  factory DigitalEmployee.fromJson(Map<String, dynamic> json) {
    return DigitalEmployee(
      id: json['id'] as String,
      nickname: (json['nickname'] as String?)?.trim().isNotEmpty == true
          ? json['nickname'] as String
          : (json['role'] as String? ?? ''),
      role: (json['role'] as String?)?.trim() ?? '',
      systemPrompt: (json['systemPrompt'] as String?)?.trim() ?? '',
    );
  }
}
