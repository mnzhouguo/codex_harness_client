import 'dart:async';
import 'dart:typed_data';

import 'package:record/record.dart';

import 'doubao_asr_client.dart';

/// 麦克风 → PCM16 → 豆包流式 ASR。
class BrainstormCapture {
  BrainstormCapture(this.client);

  final DoubaoAsrClient client;
  final _recorder = AudioRecorder();
  DoubaoAsrStream? _stream;
  StreamSubscription<Uint8List>? _micSub;
  StreamSubscription<DoubaoAsrSnapshot>? _asrSub;
  Future<void> _writeChain = Future<void>.value();
  bool _running = false;

  bool get running => _running;

  Future<bool> hasPermission() => _recorder.hasPermission();

  Future<void> start({
    required void Function(DoubaoAsrSnapshot snap) onSnapshot,
    void Function(Object error)? onError,
  }) async {
    if (_running) return;
    final ok = await hasPermission();
    if (!ok) throw StateError('未获得麦克风权限');

    _stream = await client.openStream(format: 'pcm');
    _asrSub = _stream!.snapshots.listen(onSnapshot, onError: onError);
    _running = true;
    _writeChain = Future<void>.value();

    final mic = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
      ),
    );
    // 串行写入，避免 listen 回调并发 await 导致丢包/乱序。
    _micSub = mic.listen(
      (chunk) {
        _writeChain = _writeChain.then((_) async {
          if (!_running) return;
          try {
            await _stream?.write(chunk);
          } catch (e) {
            onError?.call(e);
          }
        });
      },
      onError: onError,
    );
  }

  Future<DoubaoAsrSnapshot?> stop() async {
    if (!_running) return null;
    _running = false;
    await _micSub?.cancel();
    _micSub = null;
    try {
      await _writeChain;
    } catch (_) {}
    try {
      await _recorder.stop();
    } catch (_) {}
    DoubaoAsrSnapshot? last;
    try {
      last = await _stream?.finish();
    } catch (_) {
      last = _stream?.last;
    }
    await _asrSub?.cancel();
    _asrSub = null;
    await _stream?.close();
    _stream = null;
    return last;
  }

  Future<void> dispose() async {
    await stop();
    await _recorder.dispose();
  }
}
