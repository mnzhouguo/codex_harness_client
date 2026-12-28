import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../models/llm_provider.dart';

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
  // 未标注 supported_endpoint_types 的服务使用普通模型列表。
  final primary = provider.supportsCodex ? 'openai-response' : 'openai';
  return fetchModelIds(provider.baseUrl, provider.apiKey, endpointType: primary)
      .then((ids) async {
    if (ids.isNotEmpty) return ids;
    if (primary == 'openai') return ids;
    return fetchModelIds(provider.baseUrl, provider.apiKey);
  });
}
