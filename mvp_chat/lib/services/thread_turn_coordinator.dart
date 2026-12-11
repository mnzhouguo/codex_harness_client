import '../models/conversation.dart';
import '../models/message.dart';

/// Minimal session surface used by [ThreadTurnCoordinator] (testable).
abstract class AgentThreadSession {
  Future<String> startThread({
    required String cwd,
    List<String>? runtimeWorkspaceRoots,
    String? model,
    String? modelProvider,
  });

  Future<void> resumeThread(String threadId);

  Future<void> runTurn({
    required String threadId,
    String? model,
    required String userText,
    required List<TimelineItem> messages,
    required TimelineItem assistant,
    Map<String, Map<String, dynamic>>? additionalContext,
    void Function()? onChanged,
  });
}

bool isMissingThreadError(Object error) {
  final msg = error.toString().toLowerCase();
  return msg.contains('thread not found') ||
      msg.contains('no rollout found for thread');
}

/// Ensures a live thread then runs a turn, recovering from stale thread ids.
class ThreadTurnCoordinator {
  const ThreadTurnCoordinator();

  Future<String> ensureThreadId({
    required AgentThreadSession session,
    required Conversation conv,
    required String cwd,
    List<String> runtimeWorkspaceRoots = const [],
    String? model,
    String? modelProvider,
    bool forceNew = false,
  }) async {
    if (!forceNew) {
      final existing = conv.threadId?.trim();
      if (existing != null && existing.isNotEmpty) {
        try {
          await session.resumeThread(existing);
          return existing;
        } catch (_) {
          conv.threadId = null;
        }
      }
    } else {
      conv.threadId = null;
    }

    final threadId = await session.startThread(
      cwd: cwd,
      runtimeWorkspaceRoots:
          runtimeWorkspaceRoots.isEmpty ? null : runtimeWorkspaceRoots,
      model: model,
      modelProvider: modelProvider,
    );
    conv.threadId = threadId;
    return threadId;
  }

  Future<void> runTurnWithRecovery({
    required AgentThreadSession session,
    required Conversation conv,
    required String cwd,
    required String userText,
    required List<TimelineItem> messages,
    required TimelineItem assistant,
    List<String> runtimeWorkspaceRoots = const [],
    String? model,
    String? modelProvider,
    Map<String, Map<String, dynamic>>? additionalContext,
    void Function()? onChanged,
  }) async {
    var threadId = await ensureThreadId(
      session: session,
      conv: conv,
      cwd: cwd,
      runtimeWorkspaceRoots: runtimeWorkspaceRoots,
      model: model,
      modelProvider: modelProvider,
    );

    Future<void> once(String id) {
      return session.runTurn(
        threadId: id,
        model: model,
        userText: userText,
        messages: messages,
        assistant: assistant,
        additionalContext: additionalContext,
        onChanged: onChanged,
      );
    }

    try {
      await once(threadId);
    } catch (e) {
      if (!isMissingThreadError(e)) rethrow;
      threadId = await ensureThreadId(
        session: session,
        conv: conv,
        cwd: cwd,
        runtimeWorkspaceRoots: runtimeWorkspaceRoots,
        model: model,
        modelProvider: modelProvider,
        forceNew: true,
      );
      assistant.text = '';
      assistant.running = true;
      onChanged?.call();
      await once(threadId);
    }
  }
}
