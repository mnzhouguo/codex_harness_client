import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'cloud_knowledge_service.dart';
import 'local_store.dart';

typedef WorkData = Map<String, dynamic>;
const stages = {
  'pending': '待处理',
  'queued': '待领取',
  'running': '执行中',
  'paused': '已暂停',
  'help': '等待协助',
  'failed': '执行失败',
  'review': '待确认',
  'done': '已完成'
};

class WorkNode {
  WorkNode(this.base, this.space);
  final String base;
  final int space;
  final _api = CloudKnowledgeService();
  late final LocalStore _file;
  late final String _key, device;
  late final Map<String, dynamic> grants;
  String me = '';
  List<WorkData> projects = [], agents = [];
  WorkData catalog = <String, dynamic>{};
  String? error;
  bool busy = false, closed = false;
  static String randomId() {
    final r = Random.secure();
    return List.generate(
        32, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }

  Future<void> open() async {
    final uri = Uri.parse(base);
    if (uri.scheme != 'https' &&
        !['localhost', '127.0.0.1', '::1'].contains(uri.host)) {
      throw const FormatException('任务平台需要 HTTPS');
    }
    final scope = base64Url.encode(utf8.encode('$base/$space'));
    _file = await LocalStore.open('work-$scope.json');
    final saved = jsonDecode(await _file.read() ?? '{}') as WorkData;
    _key = saved['key'] ?? randomId();
    device = saved['device'] ?? randomId();
    grants = saved['grants'] ?? <String, dynamic>{};
    if (saved.isEmpty) await save();
  }

  Future<void> save() => _file
      .write(jsonEncode({'key': _key, 'device': device, 'grants': grants}));
  Future<WorkData> request(String op, [WorkData data = const {}]) =>
      _api.request(base, space, '/api/work',
          method: 'POST',
          body: {...data, 'op': op, 'key': _key, 'device': device});
  Future<void> refresh() async {
    final data = await request('list');
    me = data['me'];
    projects = (data['projects'] as List).cast<WorkData>();
    agents = (data['agents'] as List).cast<WorkData>();
    catalog = Map<String, dynamic>.from(
        (data['catalog'] as Map?) ?? const <String, dynamic>{});
  }

  Future<String> createProject({
    required String title,
    required String goal,
    String knowledge = '',
    String template = '',
    List<WorkData> experts = const [],
    List<String> skills = const [],
    List<String> connectors = const [],
  }) async {
    final data = await request('create', {
      'title': title,
      'goal': goal,
      'knowledge': knowledge,
      'template': template,
      'experts': experts,
      'skills': skills,
      'connectors': connectors,
    });
    await refresh();
    return data['id'] as String;
  }

  Future<List<WorkData>> _catalog(String path) async {
    final data = await _api.request(base, space, path);
    final items = data['items'];
    if (items is! List) return const [];
    return items.cast<WorkData>();
  }

  Future<List<WorkData>> listExperts() =>
      _catalog('/api/agent/collab/experts');

  Future<List<WorkData>> listCollabSkills() =>
      _catalog('/api/agent/collab/skills?enabled=1');

  Future<List<WorkData>> listCollabConnectors() =>
      _catalog('/api/agent/collab/connectors?enabled=1');

  Future<void> configureProject(
    String projectId, {
    String? goal,
    String? knowledge,
    List<WorkData>? experts,
    List<String>? skills,
    List<String>? connectors,
  }) async {
    await request('configure', {
      'project': projectId,
      if (goal != null) 'goal': goal,
      if (knowledge != null) 'knowledge': knowledge,
      if (experts != null) 'experts': experts,
      if (skills != null) 'skills': skills,
      if (connectors != null) 'connectors': connectors,
    });
    await refresh();
  }

  Future<void> addFeed(String projectId, String text) async {
    await request('add_feed', {'project': projectId, 'text': text});
    await refresh();
  }

  Future<void> addPlan(
    String projectId, {
    required String title,
    String description = '',
    String status = 'todo',
  }) async {
    await request('add_plan', {
      'project': projectId,
      'title': title,
      'description': description,
      'status': status,
    });
    await refresh();
  }

  Future<void> updatePlan(
    String projectId,
    String id, {
    String? title,
    String? description,
    String? status,
  }) async {
    await request('update_plan', {
      'project': projectId,
      'id': id,
      if (title != null) 'title': title,
      if (description != null) 'description': description,
      if (status != null) 'status': status,
    });
    await refresh();
  }

  Future<void> addAsset(
    String projectId, {
    required String name,
    String kind = 'file',
    String mime = '',
    int size = 0,
  }) async {
    await request('add_asset', {
      'project': projectId,
      'name': name,
      'kind': kind,
      'mime': mime,
      'size': size,
    });
    await refresh();
  }

  Future<void> addSchedule(
    String projectId, {
    required String title,
    String description = '',
    String cron = '',
  }) async {
    await request('add_schedule', {
      'project': projectId,
      'title': title,
      'description': description,
      'cron': cron,
    });
    await refresh();
  }

  Future<void> archiveProject(String projectId) async {
    await request('archive', {'project': projectId});
    await refresh();
  }

  static String relativeTime(int? ms) {
    if (ms == null || ms <= 0) return '时间未知';
    final d = DateTime.fromMillisecondsSinceEpoch(ms);
    final diff = DateTime.now().difference(d);
    if (diff.inMinutes < 1) return '刚刚添加';
    if (diff.inHours < 1) return '添加于 ${diff.inMinutes} 分钟前';
    if (diff.inHours < 24) return '添加于 ${diff.inHours} 小时前';
    if (diff.inDays < 30) return '添加于 ${diff.inDays} 天前';
    return '添加于 ${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
  }

  Future<void> tick() async {
    if (busy || closed) return;
    busy = true;
    try {
      await refresh();
      for (final p in projects) {
        final id = p['id'];
        final enabled = grants[id] as List?;
        if (closed || enabled == null || enabled.isEmpty) continue;
        final job = await request('claim', {'project': id, 'agents': enabled});
        final task = job['task'];
        if (task == null) continue;
        if (closed || !(grants[id] as List? ?? []).contains(task['agent'])) {
          return;
        }
        final ticket = {
          'project': id,
          'id': task['id'],
          'lease': task['lease']
        };
        String op = 'submit', text;
        try {
          text = execute(job);
        } on FormatException catch (e) {
          op = 'help';
          text = e.message;
        } catch (_) {
          op = 'fail';
          text = '资料解析失败，请核对输入格式';
        }
        await request(op, {...ticket, 'text': text});
        await refresh();
      }
      error = null;
    } catch (e) {
      error = e.toString();
    } finally {
      busy = false;
    }
  }

  static String execute(WorkData job) {
    final t = job['task'];
    final source = job['knowledge'] as String;
    final prior = (job['inputs'] as List).join('\n\n');
    final feedback = (t['events'] as List)
        .where((e) => ['message', 'return'].contains(e['action']))
        .map((e) => e['text'])
        .join('\n');
    final out = StringBuffer('# ');
    out.writeln(t['title']);
    out.writeln('\n验收要求 · ' + t['criteria']);
    if (feedback.isNotEmpty) out.writeln('\n## 补充要求\n$feedback');
    if (prior.isNotEmpty) out.writeln('\n## 已验收成果\n$prior');
    if (t['skill'] == 'digest') {
      if (source.trim().isEmpty && prior.isEmpty) {
        throw const FormatException('请补充项目资料或已验收的前置成果');
      }
      final lines = LineSplitter.split(source)
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .toSet();
      if (lines.isNotEmpty) {
        out.writeln('\n## 项目资料摘编\n${lines.map((s) => '- $s').join('\n')}');
      }
    } else if (t['skill'] == 'harmony-policy') {
      final rules = job['skill']?['content'] as String? ?? '';
      final routes = RegExp(r'^required: (.+)$', multiLine: true)
          .firstMatch(rules)
          ?.group(1)
          ?.trim()
          .split('|');
      final count = int.tryParse(
          RegExp(r'minimum-sources: (\d+)').firstMatch(rules)?.group(1) ?? '');
      if (routes == null || count == null) {
        throw const FormatException('请在该岗位发布鸿蒙政策研究 Skill 并配置核验规则');
      }
      final rows = jsonDecode(source);
      if (rows is! List || rows.isEmpty) {
        throw const FormatException('请提交政策证据数组');
      }
      final urls = <String>{};
      for (final row in rows) {
        if (row is! Map ||
            [
              'id',
              'url',
              'quote',
              'region',
              'route',
              'condition',
              'action',
              'excerpt'
            ].any((k) =>
                row[k] is! String || (row[k] as String).trim().isEmpty)) {
          throw const FormatException('证据字段不完整');
        }
        final url = Uri.tryParse(row['url']);
        if (url == null ||
            !['https', 'http'].contains(url.scheme) ||
            url.host.isEmpty ||
            !row['excerpt'].contains(row['quote']) ||
            row['quote'].length < 8 ||
            !routes.contains(row['route'])) {
          throw const FormatException('请检查来源、业务线及原文摘录');
        }
        urls.add(row['url']);
      }
      if (urls.length < count) throw const FormatException('独立来源不足');
      out.writeln('\n政策初筛 · Skill v${job['skill']['version']} · 仅供核验，未确认申报窗口');
      for (final route in routes) {
        final matches = rows.where((r) => r['route'] == route);
        if (matches.isEmpty) throw FormatException('缺少 $route 证据');
        out.writeln('\n## $route');
        for (final r in matches) {
          out.writeln('\n### ' +
              r['region'] +
              ' · ' +
              r['id'] +
              '\n\n> ' +
              r['quote'] +
              '\n\n' +
              r['condition'] +
              '\n\n建议 · ' +
              r['action'] +
              '\n\n' +
              r['url']);
        }
      }
    } else {
      throw const FormatException('此设备未授权该能力');
    }
    if (out.length > 100000) throw const FormatException('成果超出单次提交限制，请拆分任务');
    return out.toString();
  }
}
