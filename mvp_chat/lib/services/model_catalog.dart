import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:toml/toml.dart';

const defaultNarBaseUrl = 'https://llm.talkweb.com.cn/v1';
const defaultNarModel = 'glm-5.3';

typedef CodexCatalog = ({
  String baseUrl,
  String envKey,
  String token,
  String model
});

CodexCatalog? readCodexTalkwebCatalog(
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
    if (name != 'talkweb' && Uri.tryParse(url)?.host != 'llm.talkweb.com.cn')
      return null;
    return (
      baseUrl: url,
      envKey: provider['env_key']?.toString() ?? '',
      token: provider['experimental_bearer_token']?.toString() ?? '',
      model: effective['model']?.toString() ?? ''
    );
  } on Exception {
    return null;
  }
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
