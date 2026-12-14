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
    final paint = Paint()..isAntiAlias = true;
    final brain = Path()
      ..moveTo(17, 7)
      ..cubicTo(13, 4, 8, 7, 8, 11)
      ..cubicTo(4, 13, 5, 18, 8, 20)
      ..cubicTo(7, 25, 11, 29, 17, 27)
      ..cubicTo(23, 29, 27, 25, 26, 20)
      ..cubicTo(29, 18, 30, 13, 26, 11)
      ..cubicTo(26, 7, 21, 4, 17, 7);
    paint
      ..color = const Color(0xff344054)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.3
      ..strokeCap = StrokeCap.round;
    canvas.drawPath(brain, paint);
    paint
      ..color = const Color(0xff168b85)
      ..strokeWidth = 1.9;
    for (final points in [
      [const Offset(17, 8), const Offset(17, 26)],
      [const Offset(10, 16), const Offset(14, 16), const Offset(17, 13)],
      [const Offset(24, 16), const Offset(20, 16), const Offset(17, 13)],
      [const Offset(11, 22), const Offset(14, 20)],
      [const Offset(23, 22), const Offset(20, 20)],
    ]) {
      final path = Path()..moveTo(points.first.dx, points.first.dy);
      for (final point in points.skip(1)) path.lineTo(point.dx, point.dy);
      canvas.drawPath(path, paint);
    }
    paint.style = PaintingStyle.fill;
    for (final point in [const Offset(10, 16), const Offset(24, 16),
      const Offset(14, 20), const Offset(20, 20)]) {
      canvas.drawCircle(point, 1.4, paint);
    }
  }

  @override
  bool shouldRepaint(_LogoPainter old) => false;
}
