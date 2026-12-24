import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/services/json_rpc_client.dart';

void main() {
  test('request resolves on matching result line', () async {
    final outbound = StreamController<List<int>>();
    final writes = <String>[];
    final client = JsonRpcClient(
      stdout: outbound.stream,
      writeLine: writes.add,
    );

    final future = client.request('initialize', {
      'clientInfo': {'name': 't', 'version': '1'},
    });
    expect(writes.length, 1);
    final sent = jsonDecode(writes.single) as Map<String, dynamic>;
    expect(sent['method'], 'initialize');
    expect(sent['id'], 1);

    outbound.add(
      utf8.encode(
        '${jsonEncode({
          'id': 1,
          'result': {'ok': true},
        })}\n',
      ),
    );

    final result = await future;
    expect(result['ok'], true);
    await client.close();
    await outbound.close();
  });

  test('error:null with result is success (Codex style)', () async {
    final outbound = StreamController<List<int>>();
    final client = JsonRpcClient(
      stdout: outbound.stream,
      writeLine: (_) {},
    );

    final future = client.request('thread/start', {'cwd': '.'});
    outbound.add(
      utf8.encode(
        '${jsonEncode({
          'id': 1,
          'result': {
            'thread': {'id': 't1'},
          },
          'error': null,
        })}\n',
      ),
    );

    final result = await future;
    expect(result['thread'], isA<Map>());
    await client.close();
    await outbound.close();
  });

  test('notification and server request are emitted', () async {
    final outbound = StreamController<List<int>>();
    final client = JsonRpcClient(
      stdout: outbound.stream,
      writeLine: (_) {},
    );

    final events = <JsonRpcInbound>[];
    final sub = client.events.listen(events.add);

    outbound.add(
      utf8.encode(
        '${jsonEncode({
          'method': 'item/agentMessage/delta',
          'params': {'delta': 'hi'},
        })}\n',
      ),
    );
    outbound.add(
      utf8.encode(
        '${jsonEncode({
          'id': 9,
          'method': 'item/commandExecution/requestApproval',
          'params': {'command': 'ls'},
        })}\n',
      ),
    );

    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(events.length, 2);
    expect(events[0], isA<JsonRpcNotification>());
    expect(events[1], isA<JsonRpcServerRequest>());
    await sub.cancel();
    await client.close();
    await outbound.close();
  });
}
