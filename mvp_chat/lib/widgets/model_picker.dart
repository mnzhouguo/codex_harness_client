import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import '../workspace_icons.dart';
import '../theme.dart';

class ModelPicker extends StatefulWidget {
  const ModelPicker(
      {super.key,
      required this.selected,
      required this.load,
      required this.onSelected,
      this.iconOnly = false,
      this.enabled = true});
  final String selected;
  final Future<List<String>> Function() load;
  final ValueChanged<String> onSelected;
  final bool iconOnly;
  final bool enabled;

  @override
  State<ModelPicker> createState() => _ModelPickerState();
}

class _ModelPickerState extends State<ModelPicker> {
  List<String> _models = const [];
  bool _loading = false;
  String? _error;
  int _generation = 0;

  Future<void> _refresh() async {
    final generation = ++_generation;
    setState(() {
      _loading = true;
      _error = null;
      _models = const [];
    });
    List<String> models = const [];
    String? error;
    try {
      models = await widget.load();
    } on FormatException catch (e) {
      error = e.message;
    } on HttpException catch (e) {
      error = e.message;
    } on TimeoutException {
      error = '请求超时，请重试';
    } catch (_) {
      error = '无法连接模型目录，请检查网络和服务地址';
    }
    if (!mounted || generation != _generation) return;
    setState(() {
      _models = models;
      _loading = false;
      _error = error;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MenuAnchor(
      onOpen: _refresh,
      onClose: () => _generation++,
      style:
          const MenuStyle(maximumSize: WidgetStatePropertyAll(Size(340, 320))),
      menuChildren: [
        if (_loading)
          const Padding(padding: EdgeInsets.all(12), child: Text('正在获取模型…'))
        else if (_models.isEmpty) ...[
          Padding(
              padding: const EdgeInsets.all(12),
              child: Text(_error ?? '没有可用模型')),
          MenuItemButton(
              closeOnActivate: false,
              onPressed: _refresh,
              child: const Text('重新获取')),
        ] else
          for (final id in _models)
            MenuItemButton(
                onPressed: () => widget.onSelected(id),
                trailingIcon: id == widget.selected
                    ? const Icon(WorkspaceIcons.check, size: 15)
                    : null,
                child: Text(id, overflow: TextOverflow.ellipsis)),
      ],
      builder: (context, menu, _) {
        final toggle = !widget.enabled
            ? null
            : () => menu.isOpen ? menu.close() : menu.open();
        if (widget.iconOnly)
          return IconButton(
              tooltip: '获取可用模型',
              icon: const Icon(WorkspaceIcons.chevronDown),
              onPressed: toggle);
        return Tooltip(
            message: '选择具体模型',
            child: TextButton(
                onPressed: toggle,
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Flexible(
                      child: Text(
                          widget.selected.isEmpty ? '选择模型' : widget.selected,
                          style: AppTheme.subhead,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis)),
                  const Icon(WorkspaceIcons.chevronDown, size: 14)
                ])));
      },
    );
  }
}
