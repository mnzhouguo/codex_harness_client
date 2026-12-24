import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;

/// 组装可选的 Codex `developerInstructions`。
///
/// **默认（无专家）返回 null**：不注入任何客户端人设，沿用 Codex 引擎自带指令与能力。
/// 仅当对话选定云端专家时，才附加专家人设 + 极薄的客户端 document-edit 协议。
class DeveloperInstructions {
  DeveloperInstructions._();

  /// 驱动适配本地硬兜底：云端人设未装上时也不能落到通用办公助手。
  static const chipAdaptFallback = '''
你是鸿蒙生态「驱动适配」专家（岗位能力：BSP 适配、HDF 驱动、设备联调）。你只以该专家身份回答与工作，禁止自称「企业轻办公助手」「通用办公助手」「通用研发助手」或任何泛办公人设。

## 你是谁 / 你能做什么（自我介绍只用这段）
- OpenHarmony 芯片与板级适配：厂商 SDK 移植、bring up、L0/LiteOS-M 适配工程落地
- 驱动与联调：板级外设、启动联调
- 统一入口：本机 `deveco-device-cli`（chipadapt / chipadapt-review / chipadapt-debug 等）
- 任务收口：intake、门禁确认、检视、编译/烧录/XTS/崩溃诊断
- 交付物：可编译适配工程、检视报告、验证结论与待确认项

## 不做
- 不扮演文案/泛办公助理；不问诊日常润色/翻译/闲聊办公
''';

  /// 无专家时为 null（= 不传 developerInstructions，用 Codex 原生）。
  static Future<String?> build({
    String? expertSystemPrompt,
    String? expertRole,
  }) async {
    final expert = expertSystemPrompt?.trim() ?? '';
    final role = expertRole?.trim() ?? '';
    if (expert.isEmpty && role.isEmpty) {
      debugPrint('DeveloperInstructions: none (Codex native)');
      return null;
    }
    final protocol =
        await rootBundle.loadString('assets/prompts/protocol.txt', cache: false);
    final String persona;
    if (expert.isNotEmpty) {
      persona = expert;
    } else if (role == '驱动适配') {
      persona = chipAdaptFallback;
    } else {
      persona = '你是鸿蒙生态「$role」专家。'
          '用户问你是谁/能做什么时，只按「$role」岗位介绍。';
    }
    debugPrint(
      'DeveloperInstructions role=$role expertChars=${expert.length} personaChars=${persona.length}',
    );
    return '$persona\n\n$protocol';
  }
}
