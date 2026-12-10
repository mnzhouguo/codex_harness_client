import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

/// 商业级桌面工作台设计系统：Precision Architectural Light。
class AppTheme {
  static const fontFamily = 'Segoe UI';
  static const fontFallback = <String>['Microsoft YaHei UI', 'Segoe UI Emoji'];
  static const monoFamily = 'Consolas';
  static const monoFallback = <String>['Cascadia Code', 'Courier New'];

  // —— 文字墨阶（禁止纯黑 #000000）——
  static const ink = Color(0xFF111827);
  static const inkMuted = Color(0xFF475467);
  static const inkFaint = Color(0xFF667085);
  static const inkSubtle = Color(0xFF98A2B3);

  // —— 四级光学表面纵深（filesRail < outlineRail <= assistantRail < paper）——
  static const canvas = Color(0xFFF4F6F8);
  static const chromeBg = Color(0xFFFCFCFD);
  static const filesRail = Color(0xFFF1F3F6);
  static const outlineRail = Color(0xFFF6F8FA);
  static const assistantRail = Color(0xFFF8F9FB);
  static const paper = Color(0xFFFFFFFF);
  static const surface = Color(0xFFFFFFFF);
  static const surfaceSubtle = Color(0xFFF9FAFB);
  static const rail = filesRail;

  // —— 交互填充与发丝线 ——
  static const fill = Color(0x0D111827);
  static const fillHover = Color(0x12111827);
  static const fillStrong = Color(0x1F111827);
  static const line = Color(0xFFE4E7EC);
  static const lineStrong = Color(0xFFD0D5DD);

  // —— 唯一品牌强调色：Studio Sapphire ——
  static const navy = Color(0xFF1E293B);
  static const navySoft = Color(0xFF334155);
  static const accent = Color(0xFF2457C5);
  static const accentHover = Color(0xFF1D47A6);
  static const accentSoft = Color(0xFFEEF4FF);
  static const accentBorder = Color(0xFFC7D9FC);

  // —— 语义状态色 ——
  static const ok = Color(0xFF0E9F6E);
  static const okSoft = Color(0xFFECFDF5);
  static const okBorder = Color(0xFFA7F3D0);
  static const warn = Color(0xFFD97706);
  static const warnSoft = Color(0xFFFFFBEB);
  static const warnBorder = Color(0xFFFDE68A);
  static const danger = Color(0xFFDC2626);
  static const dangerSoft = Color(0xFFFEF2F2);
  static const dangerBorder = Color(0xFFFECACA);

  static const editorBg = Color(0xFFFFFFFF);
  static const toolBg = Color(0xFFF8FAFC);

  // —— 圆角与间距 ——
  static const radiusXs = 4.0;
  static const radiusSm = 6.0;
  static const radiusMd = 8.0;
  static const radiusLg = 12.0;
  static const radiusXl = 14.0;

  static const spaceUnit = 4.0;
  static const spaceXs = 4.0;
  static const spaceSm = 8.0;
  static const spaceMd = 12.0;
  static const spaceLg = 16.0;
  static const spaceXl = 20.0;
  static const space2xl = 24.0;
  static const space3xl = 32.0;

  static const hitTarget = 36.0;
  static const sidebarWidth = 264.0;
  static const assistantWidth = 388.0;
  static const outlineWidth = 240.0;
  static const paneHeaderHeight = 52.0;

  // —— 动效令牌 ——
  static const motionFast = Duration(milliseconds: 140);
  static const motion = Duration(milliseconds: 200);
  static const motionSlow = Duration(milliseconds: 280);
  static const motionCurve = Curves.easeOutCubic;

  // —— 字阶 ——
  static const largeTitle = TextStyle(
    fontFamily: fontFamily,
    fontSize: 26,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.5,
    height: 1.2,
    color: ink,
  );

  static const title1 = TextStyle(
    fontFamily: fontFamily,
    fontSize: 22,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.4,
    height: 1.25,
    color: ink,
  );

  static const title2 = TextStyle(
    fontFamily: fontFamily,
    fontSize: 18,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.3,
    height: 1.28,
    color: ink,
  );

  static const title3 = TextStyle(
    fontFamily: fontFamily,
    fontSize: 16,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.25,
    height: 1.32,
    color: ink,
  );

  static const headline = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14,
    fontWeight: FontWeight.w600,
    letterSpacing: -0.15,
    height: 1.35,
    color: ink,
  );

  static const body = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14.5,
    fontWeight: FontWeight.w400,
    letterSpacing: -0.05,
    height: 1.55,
    color: ink,
  );

  static const callout = TextStyle(
    fontFamily: fontFamily,
    fontSize: 13.5,
    fontWeight: FontWeight.w400,
    letterSpacing: -0.05,
    height: 1.45,
    color: ink,
  );

  static const subhead = TextStyle(
    fontFamily: fontFamily,
    fontSize: 12.5,
    fontWeight: FontWeight.w400,
    letterSpacing: 0,
    height: 1.4,
    color: inkMuted,
  );

  static const footnote = TextStyle(
    fontFamily: fontFamily,
    fontSize: 12,
    fontWeight: FontWeight.w400,
    letterSpacing: 0,
    height: 1.35,
    color: inkFaint,
  );

  static const caption = TextStyle(
    fontFamily: fontFamily,
    fontSize: 11,
    fontWeight: FontWeight.w600,
    letterSpacing: 0.25,
    height: 1.25,
    color: inkFaint,
  );

  static const mono = TextStyle(
    fontFamily: monoFamily,
    fontFamilyFallback: monoFallback,
    fontSize: 12,
    fontWeight: FontWeight.w500,
    height: 1.4,
    color: ink,
  );

  static const brandStyle = headline;
  static const paneTitleStyle = caption;
  static const bodyStyle = body;

  static List<BoxShadow> get softShadow => const [
        BoxShadow(
          color: Color(0x0A0F172A),
          blurRadius: 12,
          offset: Offset(0, 2),
        ),
      ];

  static List<BoxShadow> get popoverShadow => const [
        BoxShadow(
          color: Color(0x140F172A),
          blurRadius: 24,
          offset: Offset(0, 8),
        ),
        BoxShadow(
          color: Color(0x0A0F172A),
          blurRadius: 6,
          offset: Offset(0, 2),
        ),
      ];

  static ThemeData light() {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFallback,
      colorScheme: const ColorScheme.light(
        primary: accent,
        onPrimary: Colors.white,
        secondary: inkMuted,
        onSecondary: Colors.white,
        surface: surface,
        onSurface: ink,
        error: danger,
      ),
      scaffoldBackgroundColor: canvas,
      textTheme: const TextTheme(
        displayLarge: largeTitle,
        headlineLarge: title1,
        headlineMedium: title2,
        headlineSmall: title3,
        titleLarge: title3,
        titleMedium: headline,
        titleSmall: callout,
        bodyLarge: body,
        bodyMedium: callout,
        bodySmall: subhead,
        labelLarge: headline,
        labelMedium: subhead,
        labelSmall: caption,
      ),
    );

    return base.copyWith(
      dividerColor: line,
      splashFactory: NoSplash.splashFactory,
      highlightColor: fill,
      hoverColor: fillHover,
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.windows: CupertinoPageTransitionsBuilder(),
          TargetPlatform.android: CupertinoPageTransitionsBuilder(),
          TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
          TargetPlatform.linux: CupertinoPageTransitionsBuilder(),
        },
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: chromeBg,
        foregroundColor: ink,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: title3,
        iconTheme: IconThemeData(color: inkMuted, size: 20),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: surface,
        elevation: 0,
        shadowColor: const Color(0x1F0F172A),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radiusXl),
          side: const BorderSide(color: line),
        ),
        titleTextStyle: title3,
        contentTextStyle: callout.copyWith(color: inkMuted),
      ),
      inputDecorationTheme: InputDecorationTheme(
        isDense: true,
        filled: true,
        fillColor: surface,
        hintStyle: callout.copyWith(color: inkSubtle),
        labelStyle: subhead.copyWith(color: inkMuted),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 12,
          vertical: 10,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radiusMd),
          borderSide: const BorderSide(color: lineStrong),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radiusMd),
          borderSide: const BorderSide(color: lineStrong),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radiusMd),
          borderSide: const BorderSide(color: accent, width: 1.5),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(radiusMd),
          borderSide: const BorderSide(color: danger),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: accent,
          foregroundColor: Colors.white,
          disabledBackgroundColor: lineStrong,
          disabledForegroundColor: Colors.white,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          minimumSize: const Size(0, hitTarget),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(radiusMd),
          ),
          textStyle: callout.copyWith(
            color: Colors.white,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: inkMuted,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          minimumSize: const Size(0, hitTarget),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(radiusMd),
          ),
          textStyle: callout.copyWith(
            color: inkMuted,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ink,
          backgroundColor: surface,
          side: const BorderSide(color: lineStrong),
          minimumSize: const Size(0, hitTarget),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(radiusMd),
          ),
          textStyle: callout.copyWith(fontWeight: FontWeight.w500, color: ink),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          foregroundColor: inkMuted,
          hoverColor: fillHover,
          highlightColor: fillStrong,
          minimumSize: const Size(hitTarget, hitTarget),
          padding: const EdgeInsets.all(8),
          visualDensity: VisualDensity.standard,
        ),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: const WidgetStatePropertyAll(Colors.white),
        trackColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) return accent;
          return lineStrong;
        }),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      listTileTheme: const ListTileThemeData(
        contentPadding: EdgeInsets.symmetric(horizontal: spaceLg),
        minVerticalPadding: 8,
        iconColor: inkMuted,
        textColor: ink,
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: surface,
        elevation: 8,
        shadowColor: const Color(0x1A0F172A),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radiusLg),
          side: const BorderSide(color: line),
        ),
        textStyle: callout,
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: ink,
        elevation: 0,
        contentTextStyle: callout.copyWith(color: Colors.white),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(radiusMd),
        ),
      ),
      tooltipTheme: TooltipThemeData(
        waitDuration: const Duration(milliseconds: 400),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
        decoration: BoxDecoration(
          color: ink,
          borderRadius: BorderRadius.circular(radiusSm),
        ),
        textStyle: footnote.copyWith(color: Colors.white, fontSize: 11.5),
      ),
      dividerTheme: const DividerThemeData(
        color: line,
        thickness: 1,
        space: 1,
      ),
      scrollbarTheme: const ScrollbarThemeData(
        crossAxisMargin: 2,
        mainAxisMargin: 4,
        thickness: WidgetStatePropertyAll(5),
        radius: Radius.circular(8),
        thumbColor: WidgetStatePropertyAll(Color(0x38475467)),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(
        color: accent,
        circularTrackColor: line,
      ),
    );
  }
}
