import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:mvp_chat/models/message.dart';
import 'package:mvp_chat/services/app_server_session.dart';
import 'package:mvp_chat/services/json_rpc_client.dart';

void main() {
  test('runTurn keeps commentary, tools, and the final answer as separate items', () async {
    final client = _script((msg, emit, reply) {
      if (msg['method'] == 'turn/start') {
        emit({
          'method': 'item/agentMessage/delta',
          'params': {'itemId': 'c1', 'delta': '先看一下'},
        });
        emit({
          'method': 'item/started',
          'params': {
            'turnId': 'turn1',
            'item': {
              'type': 'commandExecution',
              'id': 'cmd1',
              'command': 'echo hi',
              'status': 'inProgress',
            },
          },
        });
        emit({
          'method': 'item/completed',
          'params': {
            'item': {
              'type': 'agentMessage',
              'id': 'c1',
              'text': '先看一下',
              'phase': 'commentary',
            },
          },
        });
        emit({
          'method': 'item/agentMessage/delta',
          'params': {'itemId': 'a1', 'delta': '结果是好的'},
        });
        emit({
          'method': 'item/completed',
          'params': {
            'item': {
              'type': 'agentMessage',
              'id': 'a1',
              'text': '结果是好的',
              'phase': 'final_answer',
            },
          },
        });
        emit({
          'method': 'item/completed',
          'params': {
            'item': {
              'type': 'commandExecution',
              'id': 'cmd1',
              'command': 'echo hi',
              'status': 'completed',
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
        reply(msg['id'], {'turn': {'id': 'turn1'}});
      }
    });
    final session = AppServerSession(client.rpc);
    await session.initialize();
    final messages = <TimelineItem>[];
    await session.runTurn(threadId: 't1', userText: 'hi', messages: messages);

    expect(messages.map((item) => item.kind).toList(), [
      TimelineKind.assistantText,
      TimelineKind.command,
      TimelineKind.assistantText,
    ]);
    expect(messages[0].text, '先看一下');
    expect(messages[0].phase, 'commentary');
    expect(messages[1].title, 'echo hi');
    expect(messages[1].text, 'hi');
    expect(messages[1].running, isFalse);
    expect(messages[2].text, '结果是好的');
    expect(messages[2].phase, 'final_answer');
    expect(messages[2].elapsedSeconds, isNotNull);

    await session.close();
    await client.close();
  });

  test('command approval waits for the user instead of declining', () async {
    final gate = Completer<void>();
    final client = _script((msg, emit, reply) {
      if (msg['method'] == 'turn/start') {
        emit({
          'id': 'approval-1',
          'method': 'item/commandExecution/requestApproval',
          'params': {
            'threadId': 't1',
            'turnId': 'turn1',
            'itemId': 'cmd1',
            'startedAtMs': 0,
            'command': 'rm build',
            'reason': '需要删除',
          },
        });
        unawaited(() async {
          await gate.future;
          emit({
            'method': 'turn/completed',
            'params': {
              'threadId': 't1',
              'turn': {'id': 'turn1', 'status': 'completed'},
            },
          });
          reply(msg['id'], {'turn': {'id': 'turn1'}});
        }());
      }
    });
    final session = AppServerSession(client.rpc);
    await session.initialize();
    final messages = <TimelineItem>[];
    final turn = session.runTurn(threadId: 't1', userText: 'hi', messages: messages);
    await Future<void>.delayed(Duration.zero);
    expect(session.pendingPrompt?.kind, 'command');
    expect(session.pendingPrompt?.detail, contains('rm build'));
    expect(
      client.writes.any((msg) => msg['result']?['decision'] == 'decline'),
      isFalse,
    );

    session.submitPromptAnswer({'decision': 'accept'});
    await Future<void>.delayed(Duration.zero);
    expect(
      client.writes.any((msg) => msg['result']?['decision'] == 'accept'),
      isTrue,
    );
    gate.complete();
    await turn;
    expect(session.pendingPrompt, isNull);

    await session.close();
    await client.close();
  });

  test('interrupt sends turn/interrupt and marks the turn stopped', () async {
    final client = _script((msg, emit, reply) {
      if (msg['method'] == 'turn/start') {
        emit({
          'method': 'item/started',
          'params': {
            'turnId': 'turn1',
            'item': {'type': 'reasoning', 'id': 'r1', 'summary': []},
          },
        });
        reply(msg['id'], {'turn': {'id': 'turn1'}});
      } else if (msg['method'] == 'turn/interrupt') {
        emit({
          'method': 'turn/completed',
          'params': {
            'threadId': 't1',
            'turn': {'id': 'turn1', 'status': 'interrupted'},
          },
        });
        reply(msg['id'], {});
      }
    });
    final session = AppServerSession(client.rpc);
    await session.initialize();
    final messages = <TimelineItem>[];
    final turn = session.runTurn(threadId: 't1', userText: 'hi', messages: messages);
    await Future<void>.delayed(Duration.zero);
    await session.interruptTurn();
    await turn;

    expect(
      client.writes.any((msg) =>
          msg['method'] == 'turn/interrupt' &&
          msg['params']?['turnId'] == 'turn1'),
      isTrue,
    );
    expect(messages.any((item) => item.text == '已停止'), isTrue);

    await session.close();
    await client.close();
  });
}

typedef _Emit = void Function(Map<String, dynamic> event);
typedef _Reply = void Function(Object? id, Map<String, dynamic> result);

class _Script {
  _Script(this.rpc, this.outbound, this.writes);
  final JsonRpcClient rpc;
  final StreamController<List<int>> outbound;
  final List<Map<String, dynamic>> writes;

  Future<void> close() async {
    await rpc.close();
    await outbound.close();
  }
}

_Script _script(void Function(Map<String, dynamic> msg, _Emit emit, _Reply reply) onMessage) {
  final outbound = StreamController<List<int>>();
  final writes = <Map<String, dynamic>>[];
  late void Function(Map<String, dynamic> event) emit;
  late void Function(Object? id, Map<String, dynamic> result) reply;
  void push(Map<String, dynamic> message) {
    outbound.add(utf8.encode('${jsonEncode(message)}\n'));
  }

  emit = push;
  reply = (id, result) => push({'id': id, 'result': result});
  final rpc = JsonRpcClient(
    stdout: outbound.stream,
    writeLine: (line) {
      final msg = jsonDecode(line) as Map<String, dynamic>;
      writes.add(msg);
      if (msg['method'] == 'initialize' && msg['id'] != null) {
        reply(msg['id'], {
          'userAgent': 'test',
          'codexHome': 'x',
          'platformFamily': 'windows',
          'platformOs': 'windows',
        });
        return;
      }
      if (msg['method'] != null) onMessage(msg, emit, reply);
    },
  );
  return _Script(rpc, outbound, writes);
}
