import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import '../lib/models/llm_provider.dart';
import '../lib/services/llm_providers.dart';

void main() {
  test('fresh settings have no provider or implicit engine selection',
      () async {
    final providers = migrateFromLegacy(
      narBaseUrl: '',
      narApiKey: '',
      narModel: '',
      codexModel: '',
    );
    expect(providers, isEmpty);
    final dir = await Directory.systemTemp.createTemp('empty_models');
    addTearDown(() => dir.delete(recursive: true));
    await syncCodexHomeConfig(
        homePath: dir.path, providers: providers, codexProvider: null);
    expect(dir.listSync(), isEmpty);
  });

  test('old user endpoints and model names stay editable', () {
    final provider = migrateFromLegacy(
      narBaseUrl: 'https://gateway.example/v1',
      narApiKey: 'test',
      narModel: 'custom',
      codexModel: '',
    ).single;
    final restored =
        LlmProvider.fromJson({...provider.toJson(), 'builtin': true});
    expect(restored.baseUrl, 'https://gateway.example/v1');
    expect(restored.defaultModel, 'custom');
    expect(restored.toJson(), isNot(contains('builtin')));
    expect(resolveCodexProvider([restored], 'missing'), isNull);
  });
}
