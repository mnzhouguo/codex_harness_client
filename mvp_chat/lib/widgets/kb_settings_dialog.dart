import 'package:flutter/material.dart';

import '../screens/settings_screen.dart';
import '../services/app_store.dart';

/// 兼容旧入口：弹出设置，并定位到「知识库设置」。
Future<void> showKbSettingsDialog(BuildContext context,
    {required AppStore store}) {
  return showSettingsDialog(
    context,
    store: store,
    initialTab: SettingsTab.knowledge,
  );
}
