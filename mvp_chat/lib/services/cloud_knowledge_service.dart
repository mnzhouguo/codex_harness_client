import 'dart:convert';
import 'dart:io';

import '../models/knowledge_base.dart';

class CloudKnowledgeService {
  static const defaultBaseUrl = 'http://127.0.0.1:3780';

  Future<List<KnowledgeBase>> listKnowledgeBases(
      String baseUrl, int workspaceId) async {
    final result =
        await request(baseUrl, workspaceId, '/api/agent/knowledge-bases');
    final items = result['items'];
    if (items is! List) throw const FormatException('云端未返回知识库列表，请检查服务地址。');
    return items.map((item) {
      if (item
          case {
            'agentId': String agent,
            'id': String id,
            'name': String name
          }) {
        return KnowledgeBase(
            id: 'cloud:$id',
            name: name,
            rootPath: 'cloud://$agent',
            cloudAgentId: agent);
      }
      throw const FormatException('云端知识库信息不完整。');
    }).toList();
  }

  Future<Map<String, dynamic>> request(
    String baseUrl,
    int workspaceId,
    String path, {
    String method = 'GET',
    Map<String, dynamic>? body,
  }) async {
    final base = Uri.tryParse(baseUrl.trim());
    if (base == null ||
        base.host.isEmpty ||
        !['http', 'https'].contains(base.scheme) ||
        base.hasQuery ||
        base.hasFragment) {
      throw const FormatException('请输入以 http:// 或 https:// 开头的云端服务地址。');
    }
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
    const responseTimeout = Duration(seconds: 30);
    try {
      final relative = Uri.parse(path);
      if (relative.hasScheme ||
          relative.hasAuthority ||
          !relative.path.startsWith('/')) {
        throw const FormatException('无效的云端接口路径。');
      }
      final url = base.replace(
        path: '${base.path.replaceFirst(RegExp(r'/+$'), '')}${relative.path}',
        query: relative.hasQuery ? relative.query : null,
        fragment: null,
      );
      final request = await client.openUrl(method, url);
      request.headers.set('X-Workspace-Id', workspaceId.toString());
      if (body != null) {
        request.headers.contentType = ContentType.json;
        request.write(jsonEncode(body));
      }
      final response = await request.close().timeout(responseTimeout);
      final text =
          await utf8.decoder.bind(response.timeout(responseTimeout)).join();
      if (response.statusCode == 409 && path != '/api/work') {
        throw StateError('云端文档已更新，请先核对并处理版本冲突。');
      }
      Object? json;
      try {
        json = jsonDecode(text);
      } on FormatException {
        // A Web frontend or reverse proxy may return HTML instead of JSON.
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        final message = json is Map && json['error'] is String
            ? json['error'] as String
            : null;
        throw HttpException(message ?? '云端请求失败（HTTP ${response.statusCode}）。',
            uri: url);
      }
      if (text.trim().isEmpty) return {};
      if (json is Map<String, dynamic>) return json;
      throw const FormatException('云端返回了无效的数据，请检查 API 服务地址。');
    } finally {
      client.close(force: true);
    }
  }
}

