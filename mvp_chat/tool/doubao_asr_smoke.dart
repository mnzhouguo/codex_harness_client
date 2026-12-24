// 独立冒烟：豆包流式 ASR。
// 用法：
//   set DOUBAO_ASR_API_KEY=...
//   dart run tool/doubao_asr_smoke.dart [path/to/sample.wav|pcm]
//
// 未传文件时，会用 PowerShell System.Speech 合成一段中文 wav 再识别。

import 'dart:io';

import 'package:mvp_chat/services/doubao_asr_client.dart';

Future<void> main(List<String> args) async {
  final key = Platform.environment['DOUBAO_ASR_API_KEY']?.trim() ?? '';
  if (key.isEmpty) {
    stderr.writeln('缺少环境变量 DOUBAO_ASR_API_KEY');
    exitCode = 2;
    return;
  }

  File audio;
  var cleanup = false;
  if (args.isNotEmpty) {
    audio = File(args.first);
    if (!await audio.exists()) {
      stderr.writeln('文件不存在: ${audio.path}');
      exitCode = 2;
      return;
    }
  } else {
    audio = await _synthesizeSample();
    cleanup = true;
    stdout.writeln('已合成样音: ${audio.path}');
  }

  final client = DoubaoAsrClient(DoubaoAsrConfig(apiKey: key));
  stdout.writeln('连接 ${DoubaoAsrConfig.defaultEndpoint} ...');
  try {
    final result = await client.recognizeFile(audio);
    stdout.writeln('request 完成');
    stdout.writeln('text: ${result.text}');
    for (final u in result.utterances) {
      stdout.writeln(
          '  utterance definite=${u.definite} ${u.startMs}-${u.endMs}ms: ${u.text}');
    }
    if (result.text.trim().isEmpty && result.utterances.isEmpty) {
      stderr.writeln('识别结果为空（可能是静音样音或资源未开通）');
      exitCode = 1;
    } else {
      stdout.writeln('OK');
    }
  } catch (e, st) {
    stderr.writeln('FAIL: $e');
    stderr.writeln(st);
    exitCode = 1;
  } finally {
    if (cleanup) {
      try {
        await audio.delete();
      } catch (_) {}
    }
  }
}

Future<File> _synthesizeSample() async {
  final out = File(
      '${Directory.systemTemp.path}${Platform.pathSeparator}doubao_asr_smoke.wav');
  final script = File(
      '${Directory.systemTemp.path}${Platform.pathSeparator}doubao_asr_smoke.ps1');
  await script.writeAsString('''
Add-Type -AssemblyName System.Speech
\$out = '${out.path.replaceAll("'", "''")}'
\$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
\$synth.SetOutputToWaveFile(\$out)
\$synth.Rate = -1
\$synth.Speak('今天头脑风暴讨论鸿蒙项目交付，请安排联调和文档更新两件待办。')
\$synth.Dispose()
''');
  final r = await Process.run(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script.path],
  );
  if (r.exitCode != 0 || !await out.exists()) {
    throw StateError('合成样音失败 exit=${r.exitCode} stderr=${r.stderr} stdout=${r.stdout}');
  }
  return out;
}
