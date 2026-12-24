import 'package:flutter/material.dart';

import 'screens/workspace_screen.dart';
import 'services/app_store.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = AppStore();
  await store.load();
  runApp(MvpChatApp(store: store));
}

class MvpChatApp extends StatefulWidget {
  const MvpChatApp({super.key, required this.store});

  final AppStore store;

  @override
  State<MvpChatApp> createState() => _MvpChatAppState();
}

class _MvpChatAppState extends State<MvpChatApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.detached) {
      widget.store.stopRuntime();
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '鸿蒙 AI 大脑',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      home: WorkspaceScreen(store: widget.store),
    );
  }
}
