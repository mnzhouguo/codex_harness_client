import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

/// 豆包（火山）大模型流式 ASR 配置。Key 勿写入仓库源码。
class DoubaoAsrConfig {
  const DoubaoAsrConfig({
    required this.apiKey,
    this.resourceId = defaultResourceId,
    this.endpoint = defaultEndpoint,
  });

  static const defaultEndpoint =
      'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async';
  static const defaultResourceId = 'volc.seedasr.sauc.duration';

  final String apiKey;
  final String resourceId;
  final String endpoint;

  bool get hasKey => apiKey.trim().isNotEmpty;
}

class DoubaoAsrUtterance {
  const DoubaoAsrUtterance({
    required this.text,
    required this.definite,
    this.startMs,
    this.endMs,
  });

  final String text;
  final bool definite;
  final int? startMs;
  final int? endMs;
}

class DoubaoAsrSnapshot {
  const DoubaoAsrSnapshot({
    required this.text,
    required this.utterances,
    this.logId,
  });

  final String text;
  final List<DoubaoAsrUtterance> utterances;
  final String? logId;
}

/// 豆包流式语音识别客户端（独立封装，业务侧只拿文本）。
class DoubaoAsrClient {
  DoubaoAsrClient(this.config);

  final DoubaoAsrConfig config;

  static const typeFullClient = 0x1;
  static const typeAudio = 0x2;
  static const typeServer = 0x9;
  static const typeError = 0xF;
  static const flagLast = 0x2;
  static const flagSeq = 0x1;
  static const flagLastSeq = 0x3;
  static const serJson = 0x1;
  static const packetBytes = 16000 * 2 ~/ 5; // 200ms @ 16kHz s16le mono

  /// 整文件识别（冒烟 / 离线片段）。支持 raw pcm 或 wav(pcm_s16le)。
  Future<DoubaoAsrSnapshot> recognizeFile(
    File file, {
    String format = 'pcm',
    Duration timeout = const Duration(seconds: 60),
  }) async {
    final bytes = await file.readAsBytes();
    var pcm = bytes;
    var audioFormat = format;
    if (looksLikeWav(bytes)) {
      pcm = pcmFromWav(bytes);
      audioFormat = 'pcm';
    }
    final stream = await openStream(format: audioFormat);
    try {
      for (var i = 0; i < pcm.length; i += packetBytes) {
        final end = (i + packetBytes).clamp(0, pcm.length);
        await stream.write(Uint8List.sublistView(pcm, i, end));
      }
      return await stream.finish().timeout(timeout);
    } finally {
      await stream.close();
    }
  }

  Future<DoubaoAsrStream> openStream({
    String format = 'pcm',
    String? uid,
  }) async {
    if (!config.hasKey) {
      throw StateError('未配置豆包 ASR API Key（DOUBAO_ASR_API_KEY / 设置）。');
    }
    final requestId = uuid();
    final connectId = uuid();
    final channel = IOWebSocketChannel.connect(
      Uri.parse(config.endpoint),
      headers: <String, dynamic>{
        'X-Api-Key': config.apiKey.trim(),
        'X-Api-Resource-Id': config.resourceId,
        'X-Api-Request-Id': requestId,
        'X-Api-Connect-Id': connectId,
        'X-Api-Sequence': '-1',
      },
    );
    await channel.ready;

    final stream = DoubaoAsrStream._(
      channel: channel,
      requestId: requestId,
      connectId: connectId,
    );
    final start = jsonEncode({
      'user': {'uid': uid ?? 'mvp-chat'},
      'audio': {
        'format': format,
        'codec': 'raw',
        'rate': 16000,
        'bits': 16,
        'channel': 1,
      },
      'request': {
        'model_name': 'bigmodel',
        'result_type': 'full',
        'show_utterances': true,
        'enable_itn': true,
        'enable_punc': true,
      },
    });
    channel.sink.add(frame(typeFullClient, 0, serJson, utf8.encode(start)));
    return stream;
  }

  static Uint8List frame(int typ, int flags, int ser, List<int> payload) {
    final out = BytesBuilder(copy: false);
    out.addByte(0x11);
    out.addByte((typ << 4) | (flags & 0x0F));
    out.addByte((ser << 4));
    out.addByte(0);
    final size = ByteData(4)..setUint32(0, payload.length);
    out.add(size.buffer.asUint8List());
    out.add(payload);
    return out.toBytes();
  }

  static bool looksLikeWav(Uint8List b) =>
      b.length >= 12 &&
      b[0] == 0x52 &&
      b[1] == 0x49 &&
      b[2] == 0x46 &&
      b[3] == 0x46 &&
      b[8] == 0x57 &&
      b[9] == 0x41 &&
      b[10] == 0x56 &&
      b[11] == 0x45;

  static Uint8List pcmFromWav(Uint8List wav) {
    var offset = 12;
    while (offset + 8 <= wav.length) {
      final id = String.fromCharCodes(wav.sublist(offset, offset + 4));
      final size = ByteData.sublistView(wav, offset + 4, offset + 8)
          .getUint32(0, Endian.little);
      offset += 8;
      if (id == 'data') {
        final end = (offset + size).clamp(0, wav.length);
        return Uint8List.sublistView(wav, offset, end);
      }
      offset += size + (size.isOdd ? 1 : 0);
    }
    throw const FormatException('WAV 中未找到 data 块');
  }

  static String uuid() {
    final r = Random.secure();
    final b = List<int>.generate(16, (_) => r.nextInt(256));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    String h(int i) => b[i].toRadixString(16).padLeft(2, '0');
    return '${h(0)}${h(1)}${h(2)}${h(3)}-'
        '${h(4)}${h(5)}-${h(6)}${h(7)}-${h(8)}${h(9)}-'
        '${h(10)}${h(11)}${h(12)}${h(13)}${h(14)}${h(15)}';
  }
}

class DoubaoAsrStream {
  DoubaoAsrStream._({
    required WebSocketChannel channel,
    required this.requestId,
    required this.connectId,
  }) : _channel = channel {
    _sub = _channel.stream.listen(
      _onMessage,
      onError: (Object e, StackTrace st) {
        if (!(_done?.isCompleted ?? true)) {
          _done!.completeError(e, st);
        }
        if (!_controller.isClosed) _controller.addError(e, st);
      },
      onDone: () {
        if (!(_done?.isCompleted ?? true) && !_finishing) {
          _done!.completeError(
              StateError('ASR 连接已关闭（requestId=$requestId）'));
        }
      },
      cancelOnError: false,
    );
  }

  final WebSocketChannel _channel;
  final String requestId;
  final String connectId;
  final _controller = StreamController<DoubaoAsrSnapshot>.broadcast();
  StreamSubscription? _sub;
  Completer<DoubaoAsrSnapshot>? _done;
  DoubaoAsrSnapshot _last =
      const DoubaoAsrSnapshot(text: '', utterances: []);
  final List<int> _pending = [];
  bool _finishing = false;
  bool _closed = false;
  DateTime _nextSend = DateTime.fromMillisecondsSinceEpoch(0);

  Stream<DoubaoAsrSnapshot> get snapshots => _controller.stream;
  DoubaoAsrSnapshot get last => _last;

  Future<void> write(Uint8List pcm) async {
    if (_closed) throw StateError('ASR 流已关闭');
    _pending.addAll(pcm);
    while (_pending.length >= DoubaoAsrClient.packetBytes) {
      final chunk =
          Uint8List.fromList(_pending.sublist(0, DoubaoAsrClient.packetBytes));
      _pending.removeRange(0, DoubaoAsrClient.packetBytes);
      await _sendAudio(chunk, last: false, pace: true);
    }
  }

  Future<DoubaoAsrSnapshot> finish() async {
    if (_closed) return _last;
    _finishing = true;
    _done = Completer<DoubaoAsrSnapshot>();
    final rem = Uint8List.fromList(_pending);
    _pending.clear();
    await _sendAudio(rem, last: true, pace: false);
    return _done!.future;
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await _sub?.cancel();
    await _channel.sink.close();
    await _controller.close();
  }

  Future<void> _sendAudio(
    Uint8List pcm, {
    required bool last,
    required bool pace,
  }) async {
    if (pace) {
      final wait = _nextSend.difference(DateTime.now());
      if (wait > Duration.zero) await Future<void>.delayed(wait);
    }
    final durMs = pcm.isEmpty ? 0 : (pcm.length * 1000) ~/ (16000 * 2);
    _nextSend = DateTime.now().add(Duration(milliseconds: durMs));
    final flags = last ? DoubaoAsrClient.flagLast : 0;
    _channel.sink
        .add(DoubaoAsrClient.frame(DoubaoAsrClient.typeAudio, flags, 0, pcm));
  }

  void _onMessage(dynamic raw) {
    if (raw is! List<int>) return;
    final bytes = Uint8List.fromList(raw);
    try {
      final frame = _parseServer(bytes);
      if (frame.typ == DoubaoAsrClient.typeError) {
        final msg = utf8.decode(frame.payload, allowMalformed: true);
        final err =
            StateError('ASR 错误 ${frame.code}: $msg (requestId=$requestId)');
        if (!(_done?.isCompleted ?? true)) _done!.completeError(err);
        if (!_controller.isClosed) _controller.addError(err);
        return;
      }
      final snap = _decode(frame.payload);
      if (snap != null) {
        _last = snap;
        if (!_controller.isClosed) _controller.add(snap);
      }
      if (frame.last && !(_done?.isCompleted ?? true)) {
        _done!.complete(_last);
      }
    } catch (e, st) {
      if (!(_done?.isCompleted ?? true)) _done!.completeError(e, st);
      if (!_controller.isClosed) _controller.addError(e, st);
    }
  }

  static ({int typ, int flags, int code, Uint8List payload, bool last})
      _parseServer(Uint8List b) {
    if (b.length < 4 || (b[0] >> 4) != 1) {
      throw const FormatException('ASR 帧头无效');
    }
    var p = (b[0] & 0x0F) * 4;
    if (p < 4 || b.length < p) {
      throw const FormatException('ASR 帧头长度无效');
    }
    final typ = b[1] >> 4;
    final flags = b[1] & 0x0F;
    var code = 0;
    int u32() {
      if (b.length < p + 4) throw const FormatException('ASR 帧截断');
      final v = ByteData.sublistView(b, p, p + 4).getUint32(0);
      p += 4;
      return v;
    }

    if (typ == DoubaoAsrClient.typeServer) {
      if (flags == DoubaoAsrClient.flagSeq ||
          flags == DoubaoAsrClient.flagLastSeq) {
        u32();
      }
    } else if (typ == DoubaoAsrClient.typeError) {
      code = u32();
    } else {
      throw FormatException('意外 ASR 消息类型 $typ');
    }
    final n = u32();
    if (p + n > b.length) throw const FormatException('ASR payload 越界');
    final payload = Uint8List.sublistView(b, p, p + n);
    final last = flags == DoubaoAsrClient.flagLast ||
        flags == DoubaoAsrClient.flagLastSeq;
    return (typ: typ, flags: flags, code: code, payload: payload, last: last);
  }

  static DoubaoAsrSnapshot? _decode(Uint8List payload) {
    if (payload.isEmpty) return null;
    final raw = jsonDecode(utf8.decode(payload));
    if (raw is! Map) return null;
    final code = raw['code'] ?? raw['status_code'];
    if (code is int && code != 0 && code != 1000 && code != 20000000) {
      throw StateError('ASR 业务错误 $code: ${raw['message']}');
    }
    final result = raw['result'];
    if (result is! Map) return null;
    final text = '${result['text'] ?? ''}';
    final utterances = <DoubaoAsrUtterance>[];
    final list = result['utterances'];
    if (list is List) {
      for (final u in list.whereType<Map>()) {
        final t = '${u['text'] ?? ''}'.trim();
        if (t.isEmpty) continue;
        utterances.add(DoubaoAsrUtterance(
          text: t,
          definite: u['definite'] == true,
          startMs: u['start_time'] is int ? u['start_time'] as int : null,
          endMs: u['end_time'] is int ? u['end_time'] as int : null,
        ));
      }
    }
    return DoubaoAsrSnapshot(text: text, utterances: utterances);
  }
}
