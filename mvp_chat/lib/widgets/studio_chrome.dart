import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../theme.dart';

/// 商业桌面端工具栏图标按钮：精准 28×28 触控区、可选激活态与轻按缩放反馈。
class StudioIconButton extends StatefulWidget {
  const StudioIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    this.onPressed,
    this.size = 16,
    this.active = false,
    this.accent = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final double size;
  final bool active;
  final bool accent;

  @override
  State<StudioIconButton> createState() => _StudioIconButtonState();
}

class _StudioIconButtonState extends State<StudioIconButton> {
  var _hover = false;
  var _pressed = false;

  bool get _enabled => widget.onPressed != null;

  @override
  Widget build(BuildContext context) {
    final fg = !_enabled
        ? AppTheme.inkSubtle.withValues(alpha: 0.55)
        : widget.active || widget.accent
            ? AppTheme.accent
            : _hover || _pressed
                ? AppTheme.ink
                : AppTheme.inkMuted;

    final bg = !_enabled
        ? Colors.transparent
        : widget.active
            ? AppTheme.accentSoft
            : _pressed
                ? AppTheme.fillStrong
                : _hover
                    ? AppTheme.fillHover
                    : Colors.transparent;

    return Tooltip(
      message: widget.tooltip,
      waitDuration: const Duration(milliseconds: 400),
      child: MouseRegion(
        cursor: _enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hover = true),
        onExit: (_) => setState(() {
          _hover = false;
          _pressed = false;
        }),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: _enabled ? (_) => setState(() => _pressed = true) : null,
          onTapUp: _enabled
              ? (_) {
                  setState(() => _pressed = false);
                  widget.onPressed?.call();
                }
              : null,
          onTapCancel: () => setState(() => _pressed = false),
          child: AnimatedScale(
            scale: _pressed ? 0.94 : 1.0,
            duration: const Duration(milliseconds: 90),
            curve: Curves.easeOut,
            child: AnimatedContainer(
              duration: AppTheme.motionFast,
              curve: AppTheme.motionCurve,
              width: 28,
              height: 28,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(AppTheme.radiusSm),
                border: widget.active
                    ? Border.all(color: AppTheme.accentBorder)
                    : null,
              ),
              child: Icon(widget.icon, size: widget.size, color: fg),
            ),
          ),
        ),
      ),
    );
  }
}

/// 竖向 1px 工具栏分割线。
class StudioToolbarDivider extends StatelessWidget {
  const StudioToolbarDivider({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 1,
      height: 16,
      margin: const EdgeInsets.symmetric(horizontal: 6),
      color: AppTheme.line,
    );
  }
}

/// 语义状态微标签（可点击）。
class StudioStatusPill extends StatefulWidget {
  const StudioStatusPill({
    super.key,
    required this.label,
    required this.color,
    required this.background,
    required this.borderColor,
    this.dot = true,
    this.trailingIcon,
    this.onTap,
    this.tooltip,
  });

  final String label;
  final Color color;
  final Color background;
  final Color borderColor;
  final bool dot;
  final IconData? trailingIcon;
  final VoidCallback? onTap;
  final String? tooltip;

  @override
  State<StudioStatusPill> createState() => _StudioStatusPillState();
}

class _StudioStatusPillState extends State<StudioStatusPill> {
  var _hover = false;

  @override
  Widget build(BuildContext context) {
    final pill = MouseRegion(
      cursor: widget.onTap != null
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: AppTheme.motionFast,
          curve: AppTheme.motionCurve,
          height: 26,
          padding: const EdgeInsets.symmetric(horizontal: 9),
          decoration: BoxDecoration(
            color: _hover && widget.onTap != null
                ? Color.alphaBlend(AppTheme.fill, widget.background)
                : widget.background,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: widget.borderColor),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (widget.dot) ...[
                Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(
                    color: widget.color,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 6),
              ],
              Text(
                widget.label,
                style: AppTheme.footnote.copyWith(
                  color: widget.color,
                  fontWeight: FontWeight.w600,
                  fontSize: 11.5,
                ),
              ),
              if (widget.trailingIcon != null) ...[
                const SizedBox(width: 4),
                Icon(widget.trailingIcon, size: 12, color: widget.color),
              ],
            ],
          ),
        ),
      ),
    );

    if (widget.tooltip == null) return pill;
    return Tooltip(message: widget.tooltip!, child: pill);
  }
}

class WorkspaceLogo extends StatelessWidget {
  const WorkspaceLogo({super.key, required this.size});
  final double size;
  @override
  Widget build(BuildContext context) => SizedBox.square(
      dimension: size, child: CustomPaint(painter: const _LogoPainter()));
}

class _LogoPainter extends CustomPainter {
  const _LogoPainter();
  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 34);
    final paint = Paint()..color = const Color(0xff213e58);
    canvas.drawRRect(
        RRect.fromRectAndRadius(
            const Rect.fromLTWH(0, 0, 34, 34), const Radius.circular(10)),
        paint);
    canvas.drawPath(
        Path()
          ..moveTo(6, 14.6)
          ..lineTo(28, 7)
          ..lineTo(14.8, 19.4)
          ..lineTo(13.5, 24.6)
          ..lineTo(12, 18)
          ..close(),
        paint..color = const Color(0xfff4fbff));
    canvas.drawPath(
        Path()
          ..moveTo(15.2, 19.8)
          ..lineTo(28, 7)
          ..lineTo(23.2, 26.6)
          ..close(),
        paint..color = const Color(0xff86efda));
  }

  @override
  bool shouldRepaint(_LogoPainter old) => false;
}
