import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/app_store.dart';
import '../theme.dart';
import '../widgets/chat_side_pane.dart';
import '../widgets/kb_nav_pane.dart';
import '../widgets/markdown_editor_pane.dart';
import 'settings_screen.dart';

/// 桌面工作台：知识库轨 / 标题大纲 + 文档主焦点 / 工作助理。
class WorkspaceScreen extends StatefulWidget {
  const WorkspaceScreen({super.key, required this.store});

  final AppStore store;

  @override
  State<WorkspaceScreen> createState() => _WorkspaceScreenState();
}

class _WorkspaceScreenState extends State<WorkspaceScreen> {
  void _openSettings(BuildContext context) {
    Navigator.of(context).push(
      CupertinoPageRoute<void>(
        builder: (_) => SettingsScreen(store: widget.store),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final store = widget.store;
    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.comma, control: true): () =>
            _openSettings(context),
      },
      child: ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          return Scaffold(
            backgroundColor: AppTheme.canvas,
            body: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: AppTheme.sidebarWidth,
                  child: ColoredBox(
                    key: const Key('workspace-pane-files'),
                    color: AppTheme.filesRail,
                    child: KbNavPane(store: store),
                  ),
                ),
                const VerticalDivider(
                  width: 1,
                  thickness: 1,
                  color: AppTheme.line,
                ),
                Expanded(
                  child: ColoredBox(
                    key: const Key('workspace-pane-document'),
                    color: AppTheme.paper,
                    child: MarkdownEditorPane(
                      store: store,
                      onOpenSettings: () => _openSettings(context),
                    ),
                  ),
                ),
                const VerticalDivider(
                  width: 1,
                  thickness: 1,
                  color: AppTheme.line,
                ),
                SizedBox(
                  width: AppTheme.assistantWidth,
                  child: ColoredBox(
                    key: const Key('workspace-pane-assistant'),
                    color: AppTheme.assistantRail,
                    child: ChatSidePane(
                      store: store,
                      onOpenSettings: () => _openSettings(context),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
