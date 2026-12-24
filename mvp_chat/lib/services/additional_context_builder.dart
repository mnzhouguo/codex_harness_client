/// Builds `turn/start.additionalContext` per app-server protocol rules.
///
/// - `application` entries must NOT include `name`
/// - `untrusted` entries may include `name` matching `[a-z][a-z0-9_]{0,63}`
class AdditionalContextBuilder {
  const AdditionalContextBuilder();

  static final RegExp untrustedNamePattern = RegExp(r'^[a-z][a-z0-9_]{0,63}$');

  Map<String, Map<String, dynamic>> build({
    String? knowledgeBaseLabel,
    String? openDocumentText,
    List<({String key, String value})> untrustedSnippets = const [],
  }) {
    final context = <String, Map<String, dynamic>>{};

    final kb = knowledgeBaseLabel?.trim();
    if (kb != null && kb.isNotEmpty) {
      context['knowledge_base'] = {
        'kind': 'application',
        'value': kb,
      };
    }

    final doc = openDocumentText?.trim();
    if (doc != null && doc.isNotEmpty) {
      context['open_document'] = {
        'kind': 'application',
        'value': doc,
      };
    }

    for (final sn in untrustedSnippets) {
      final key = sn.key.trim();
      if (key.isEmpty) continue;
      if (!untrustedNamePattern.hasMatch(key)) {
        throw ArgumentError(
          'untrusted additional context name must match '
          '[a-z][a-z0-9_]{0,63}, got: $key',
        );
      }
      context[key] = {
        'kind': 'untrusted',
        'name': key,
        'value': sn.value,
      };
    }

    validate(context);
    return context;
  }

  /// Throws [StateError] if protocol constraints are violated.
  void validate(Map<String, Map<String, dynamic>> context) {
    for (final entry in context.entries) {
      final kind = entry.value['kind']?.toString();
      final hasName = entry.value.containsKey('name') &&
          entry.value['name'] != null &&
          entry.value['name'].toString().isNotEmpty;
      if (kind == 'application' && hasName) {
        throw StateError(
          'additional context name is only supported for untrusted context '
          '(key=${entry.key})',
        );
      }
      if (kind == 'untrusted' && hasName) {
        final name = entry.value['name'].toString();
        if (!untrustedNamePattern.hasMatch(name)) {
          throw StateError(
            'additional context name must match [a-z][a-z0-9_]{0,63} '
            '(key=${entry.key}, name=$name)',
          );
        }
      }
    }
  }
}
