import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:toml/toml.dart';

import '../models/llm_provider.dart';

const defaultNarBaseUrl = 'https://llm.talkweb.com.cn/v1';
const defaultNarModel = 'glm-5.3';

typedef CodexCatalog = ({
  String baseUrl,
  String envKey,
  String token,
  String model,
  String providerId,
});

CodexCatalog? readCodexResponsesCatalog(
    String homePath, String providerOverride) {
  final file = File(p.join(homePath, 'config.toml'));
  try {
    final config = TomlDocument.parse(file.readAsStringSync()).toMap();
    final profiles = config['profiles'];
    final profile = profiles is Map ? profiles[config['profile']] : null;
    final effective = {...config, if (profile is Map) ...profile};
    final name = providerOverride.isNotEmpty
        ? providerOverride
        : effective['model_provider'];
    final providers = effective['model_providers'];
    final provider = providers is Map ? providers[name] : null;
    if (provider is! Map ||
        (provider['wire_api'] ?? 'responses') != 'responses') return null;
    final url = provider['base_url']?.toString() ?? '';
    if (url.trim().isEmpty) return null;
    return (
      baseUrl: url,
      envKey: provider['env_key']?.toString() ?? '',
      token: provider['experimental_bearer_token']?.toString() ?? '',
      model: effective['model']?.toString() ?? '',
      providerId: name?.toString() ?? '',
    );
  } on Exception {
    return null;
  }
}

/// 兼容旧调用名。
CodexCatalog? readCodexTalkwebCatalog(
        String homePath, String providerOverride) =>
    readCodexResponsesCatalog(homePath, providerOverride);

CodexCatalog? catalogFromProvider(LlmProvider? provider) {
  if (provider == null || !provider.supportsCodex) return null;
  return (
    baseUrl: provider.baseUrl,
    envKey: provider.envKey,
    token: '',
    model: provider.defaultModel,
    providerId: provider.id,
  );
}

String resolveProviderApiKey(LlmProvider provider, {String? fallbackNarKey}) {
  if (provider.apiKey.trim().isNotEmpty) return provider.apiKey.trim();
  if (provider.envKey == 'NAR_API_KEY' &&
      (fallbackNarKey?.trim().isNotEmpty ?? false)) {
    return fallbackNarKey!.trim();
  }
  return Platform.environment[provider.envKey] ?? '';
}

/// Loads the OpenAI-compatible model directory exposed by the configured gateway.
Future<List<String>> fetchModelIds(String baseUrl, String apiKey,
    {String endpointType = 'openai'}) async {
  final base = Uri.tryParse(baseUrl.trim());
  if (base == null ||
      !base.hasAuthority ||
      !{'http', 'https'}.contains(base.scheme) ||
      base.userInfo.isNotEmpty) {
    throw const FormatException('请检查设置中的 Base URL');
  }
  final key = apiKey.trim();
  if (key.isEmpty) throw const FormatException('请先配置 API Key');
  final uri = base.replace(
      path: '${base.path.replaceFirst(RegExp(r'/+$'), '')}/models');
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);
  try {
    final request = await client.getUrl(uri);
    request.followRedirects = false;
    request.headers.set(HttpHeaders.authorizationHeader, 'Bearer $key');
    final response = await request.close().timeout(const Duration(seconds: 12));
    if (response.statusCode != 200) {
      throw HttpException('获取模型失败（HTTP ${response.statusCode}）');
    }
    final text = await response
        .transform(utf8.decoder)
        .join()
        .timeout(const Duration(seconds: 12));
    final dynamic body;
    try {
      body = jsonDecode(text);
    } on FormatException {
      throw const FormatException('服务返回的模型列表格式有误');
    }
    if (body is! Map || body['data'] is! List) {
      throw const FormatException('服务返回的模型列表格式有误');
    }
    final ids = <String>{};
    for (final item in body['data']) {
      if (item is! Map || item['id'] is! String) continue;
      final endpoints = item['supported_endpoint_types'];
      if (endpoints is List
          ? !endpoints.contains(endpointType)
          : endpointType == 'openai-response') continue;
      final id = (item['id'] as String).trim();
      if (id.isNotEmpty) ids.add(id);
    }
    return ids.toList();
  } finally {
    client.close(force: true);
  }
}

Future<List<String>> fetchModelsForProvider(LlmProvider provider) {
  // Talkweb 等可能带 supported_endpoint_types=openai-response；
  // DeepSeek /models 通常无该字段，需回退普通 openai 列表。
  final primary =
      provider.supportsCodex ? 'openai-response' : 'openai';
  return fetchModelIds(provider.baseUrl, provider.apiKey, endpointType: primary)
      .then((ids) async {
    if (ids.isNotEmpty) return ids;
    if (primary == 'openai') return ids;
    return fetchModelIds(provider.baseUrl, provider.apiKey);
  });
}
