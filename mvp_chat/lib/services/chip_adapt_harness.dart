import '../models/conversation.dart';

/// 芯片适配 harness 工具面（OpenCode 工具 → Codex MCP 的端侧闸门）。
/// 真 MCP server 可后续挂上；此处保证 **非驱动适配专家不得调用**。
class ChipAdaptHarness {
  ChipAdaptHarness._();

  static const tools = <String>[
    'conductor_plan',
    'conductor_dispatch',
    'oh_compile',
    'validate_compile',
    'device_probe',
  ];

  static const developerHint =
      '当前对话专家为「驱动适配」。芯片适配 harness 工具（conductor_*/oh_compile/validate_compile 等）'
      '仅在本对话可用；门禁未确认前不得 generate/dispatch/自评完成。'
      '切换到其他专家后不得再调用上述工具。';

  /// 调用前校验；非驱动适配则抛错（供 MCP 入口或本地编排复用）。
  static void assertAllowed(Conversation? conversation, {String? tool}) {
    if (conversation == null || !conversation.isChipAdaptExpert) {
      final name = tool == null ? '适配工具' : tool;
      throw StateError(
        '「$name」仅「驱动适配」专家可用。请在对话框切换专家后再试。',
      );
    }
  }

  static bool isHarnessTool(String name) {
    final n = name.trim();
    return tools.contains(n) ||
        n.startsWith('conductor_') ||
        n.startsWith('oh_');
  }
}
