import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/services/developer_instructions.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('no expert → null (Codex native, no client persona)', () async {
    final text = await DeveloperInstructions.build();
    expect(text, isNull);
  });

  test('expert persona is injected with thin protocol only', () async {
    final text = await DeveloperInstructions.build(
      expertSystemPrompt: '你是测试专家。',
    );
    expect(text, isNotNull);
    expect(text!, contains('你是测试专家。'));
    expect(text, contains('document-edit'));
    expect(text, isNot(contains('不得使用工具写入')));
    expect(text, isNot(contains('企业轻办公中的通用助手')));
  });
}
