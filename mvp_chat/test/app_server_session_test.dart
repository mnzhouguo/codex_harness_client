import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/app_server_session.dart';
import 'package:mvp_chat/services/json_rpc_client.dart';

void main() {
  test('runTurn streams assistant deltas and tool cards', () async {
    final outbound = StreamController<List<int>>();
    final writes = <Map<String, dynamic>>[];

    final client = JsonRpcClient(
      stdout: outbound.stream,
      writeLine: (line) {
        writes.add(jsonDecode(line) as Map<String, dynamic>);
        final msg = writes.last;
        final id = msg['id'];
        final method = msg['method'];
        if (method == 'initialize' && id != null) {
          outbound.add(
            utf8.encode(
              '${jsonEncode({
                'id': id,
                'result': {
                  'userAgent': 'test',
                  'codexHome': 'x',
                  'platformFamily': 'windows',
                  'platformOs': 'windows',
                },
              })}\n',
            ),
          );
        } else if (method == 'turn/start' && id != null) {
          // Simulate streaming events then response.
          void emit(Map<String, dynamic> n) {
            outbound.add(utf8.encode('${jsonEncode(n)}\n'));
          }

          emit({
            'method': 'item/started',
            'params': {
              'item': {
                'type': 'commandExecution',
                'id': 'cmd1',
                'command': 'echo hi',
                'cwd': 'D:/tmp',
                'status': 'inProgress',
                'commandActions': [],
              },
            },
          });
          emit({
            'method': 'item/agentMessage/delta',
            'params': {'itemId': 'a1', 'delta': 'Hello '},
          });
          emit({
            'method': 'item/agentMessage/delta',
            'params': {'itemId': 'a1', 'delta': 'world'},
          });
          emit({
            'method': 'item/completed',
            'params': {
              'item': {
                'type': 'commandExecution',
                'id': 'cmd1',
                'command': 'echo hi',
                'cwd': 'D:/tmp',
                'status': 'completed',
                'commandActions': [],
                'aggregatedOutput': 'hi\n',
              },
            },
          });
          emit({
            'method': 'turn/completed',
            'params': {
              'threadId': 't1',
              'turn': {'id': 'turn1', 'status': 'completed'},
            },
          });
          outbound.add(
            utf8.encode(
              '${jsonEncode({
                'id': id,
                'result': {
                  'turn': {'id': 'turn1'},
                },
              })}\n',
            ),
          );
        }
      },
    );

    final session = AppServerSession(client);
    await session.initialize();

    final messages = <TimelineItem>[];
    final assistant = TimelineItem(
      id: 'assistant',
      kind: TimelineKind.assistantText,
      text: '',
      createdAt: DateTime.now(),
      running: true,
    );
    messages.add(assistant);

    await session.runTurn(
      threadId: 't1',
      userText: 'hi',
      messages: messages,
      assistant: assistant,
    );

    expect(assistant.text, 'Hello world');
    expect(assistant.running, isFalse);
    expect(messages.any((m) => m.kind == TimelineKind.command), isTrue);
    final cmd = messages.firstWhere((m) => m.kind == TimelineKind.command);
    expect(cmd.title, 'echo hi');
    expect(cmd.detail, 'hi');

    await session.close();
    await client.close();
    await outbound.close();
  });
}
