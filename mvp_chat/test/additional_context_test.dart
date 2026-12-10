import 'package:flutter_test/flutter_test.dart';

/// Mirrors AppStore additionalContext shape rules from app-server protocol.
Map<String, Map<String, dynamic>> buildSampleAdditionalContext({
  required bool includeApplication,
  required bool includeUntrusted,
  bool applicationWithIllegalName = false,
}) {
  final context = <String, Map<String, dynamic>>{};
  if (includeApplication) {
    context['open_document'] = {
      'kind': 'application',
      'value': '当前打开文档：Self-Attention.md\n# Self Attention\n...',
      if (applicationWithIllegalName) 'name': 'open_document',
    };
  }
  if (includeUntrusted) {
    context['kb_snippet_1'] = {
      'kind': 'untrusted',
      'name': 'kb_snippet_1',
      'value': '检索片段：...',
    };
  }
  return context;
}

bool applicationEntriesHaveName(Map<String, Map<String, dynamic>> context) {
  for (final entry in context.values) {
    if (entry['kind'] == 'application' && entry.containsKey('name')) {
      return true;
    }
  }
  return false;
}

void main() {
  test('application context must not include name', () {
    final ok = buildSampleAdditionalContext(
      includeApplication: true,
      includeUntrusted: true,
    );
    expect(applicationEntriesHaveName(ok), isFalse);
    expect(ok['kb_snippet_1']?['name'], 'kb_snippet_1');
  });

  test('illegal application+name shape is detectable', () {
    final bad = buildSampleAdditionalContext(
      includeApplication: true,
      includeUntrusted: false,
      applicationWithIllegalName: true,
    );
    expect(applicationEntriesHaveName(bad), isTrue);
  });
}
