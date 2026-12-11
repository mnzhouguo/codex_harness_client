#include "flutter_window.h"

#include <optional>
#include <dwmapi.h>
#include <uxtheme.h>
#include <vssym32.h>

namespace {
constexpr COLORREF kCaptionColor = RGB(238, 239, 242);
int Scaled(int value, HWND window) {
  return MulDiv(value, GetDpiForWindow(window), 96);
}
}  // namespace

#include "flutter/generated_plugin_registrant.h"

FlutterWindow::FlutterWindow(const flutter::DartProject& project)
    : project_(project) {}

FlutterWindow::~FlutterWindow() {}

bool FlutterWindow::OnCreate() {
  if (!Win32Window::OnCreate()) {
    return false;
  }

  WTA_OPTIONS decoration{WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON,
                         WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON};
  SetWindowThemeAttribute(GetHandle(), WTA_NONCLIENT, &decoration, sizeof(decoration));
  DwmSetWindowAttribute(GetHandle(), 35 /* DWMWA_CAPTION_COLOR */,
                        &kCaptionColor, sizeof(kCaptionColor));
  DwmSetWindowAttribute(GetHandle(), 36 /* DWMWA_TEXT_COLOR */,
                        &kCaptionColor, sizeof(kCaptionColor));

  RECT frame = GetClientArea();

  // The size here must match the window dimensions to avoid unnecessary surface
  // creation / destruction in the startup path.
  flutter_controller_ = std::make_unique<flutter::FlutterViewController>(
      frame.right - frame.left, frame.bottom - frame.top, project_);
  // Ensure that basic setup of the controller was successful.
  if (!flutter_controller_->engine() || !flutter_controller_->view()) {
    return false;
  }
  RegisterPlugins(flutter_controller_->engine());
  SetChildContent(flutter_controller_->view()->GetNativeWindow());

  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      flutter_controller_->engine()->messenger(), "workspace/caption",
      &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler([this](const auto& call, auto result) {
    if (call.method_name() == "update") {
      UpdateCaption(std::get<flutter::EncodableList>(*call.arguments()));
    } else if (call.method_name() == "hide") {
      caption_visible_ = false;
      PositionCaption();
    } else {
      result->NotImplemented();
      return;
    }
    result->Success();
  });

  flutter_controller_->engine()->SetNextFrameCallback([&]() {
    this->Show();
  });

  // Flutter can complete the first frame before the "show window" callback is
  // registered. The following call ensures a frame is pending to ensure the
  // window is shown. It is a no-op if the first frame hasn't completed yet.
  flutter_controller_->ForceRedraw();

  return true;
}

void FlutterWindow::OnDestroy() {
  if (caption_) {
    DestroyWindow(caption_);
    caption_ = nullptr;
  }
  if (items_) DestroyMenu(items_);
  items_ = nullptr;
  channel_.reset();
  if (flutter_controller_) {
    flutter_controller_ = nullptr;
  }

  Win32Window::OnDestroy();
}

LRESULT
FlutterWindow::MessageHandler(HWND hwnd, UINT const message,
                              WPARAM const wparam,
                              LPARAM const lparam) noexcept {
  // Give Flutter, including plugins, an opportunity to handle window messages.
  if (flutter_controller_) {
    std::optional<LRESULT> result =
        flutter_controller_->HandleTopLevelWindowProc(hwnd, message, wparam,
                                                      lparam);
    if (result) {
      return *result;
    }
  }

  switch (message) {
    case WM_WINDOWPOSCHANGED:
      PositionCaption();
      break;
    case WM_FONTCHANGE:
      flutter_controller_->engine()->ReloadSystemFonts();
      break;
  }

  return Win32Window::MessageHandler(hwnd, message, wparam, lparam);
}

namespace {
std::wstring Wide(const std::string& text) {
  const int size = MultiByteToWideChar(CP_UTF8, 0, text.data(),
      static_cast<int>(text.size()), nullptr, 0);
  std::wstring label(size, L' ');
  MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()),
                      label.data(), size);
  return label;
}
}  // namespace

LRESULT CALLBACK FlutterWindow::CaptionProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  auto* self = reinterpret_cast<FlutterWindow*>(GetWindowLongPtr(hwnd, GWLP_USERDATA));
  if (msg == WM_DRAWITEM && self) {
    auto& item = *reinterpret_cast<DRAWITEMSTRUCT*>(lp);
    RECT bounds = item.rcItem;
    const bool pressed = (item.itemState & ODS_SELECTED) != 0;
    SetDCBrushColor(item.hDC, pressed ? RGB(218, 222, 228) : kCaptionColor);
    FillRect(item.hDC, &bounds, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
    const auto color = IsWindowEnabled(item.hwndItem) ? RGB(37, 46, 57) : RGB(154, 159, 166);
    if (item.CtlID <= 3) {
      const int x = bounds.right / 2, y = bounds.bottom / 2;
      HPEN pen = CreatePen(PS_SOLID, Scaled(item.CtlID == 1 ? 1 : 2, hwnd), color);
      auto old = SelectObject(item.hDC, pen);
      const int r = Scaled(4, hwnd);
      if (item.CtlID == 1) {
        const int disc = Scaled(13, hwnd);
        SelectObject(item.hDC, GetStockObject(NULL_PEN));
        auto brush = SelectObject(item.hDC, GetStockObject(DC_BRUSH));
        SetDCBrushColor(item.hDC, pressed ? RGB(209, 219, 222) : RGB(230, 236, 237));
        Ellipse(item.hDC, x - disc, y - disc, x + disc + 1, y + disc + 1);
        SelectObject(item.hDC, pen);
        const int halfWidth = Scaled(7, hwnd), halfHeight = Scaled(5, hwnd);
        RoundRect(item.hDC, x - halfWidth, y - halfHeight, x + halfWidth + 1,
                  y + halfHeight + 1, r, r);
        MoveToEx(item.hDC, x - Scaled(2, hwnd), y - halfHeight, nullptr);
        LineTo(item.hDC, x - Scaled(2, hwnd), y + halfHeight);
        SelectObject(item.hDC, brush);
      } else {
        const int dir = item.CtlID == 2 ? -1 : 1;
        MoveToEx(item.hDC, x - dir * r / 2, y - r, nullptr);
        LineTo(item.hDC, x + dir * r / 2, y);
        LineTo(item.hDC, x - dir * r / 2, y + r);
      }
      SelectObject(item.hDC, old);
      DeleteObject(pen);
    } else {
      wchar_t label[32]{};
      GetWindowTextW(item.hwndItem, label, 32);
      HFONT font = CreateFontW(-Scaled(14, hwnd), 0, 0, 0, FW_NORMAL, FALSE, FALSE,
          FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
          CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Microsoft YaHei UI");
      auto old = SelectObject(item.hDC, font);
      SetBkMode(item.hDC, TRANSPARENT);
      SetTextColor(item.hDC, color);
      DrawTextW(item.hDC, label, -1, &bounds, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
      SelectObject(item.hDC, old);
      DeleteObject(font);
    }
    return TRUE;
  }
  if (msg == WM_COMMAND && self && lp) {
    const int button = LOWORD(wp);
    size_t id = button;
    HMENU sub = self->compact_ ? self->items_ : GetSubMenu(self->items_, button - 1);
    if (sub) {
      RECT rect{};
      GetWindowRect(reinterpret_cast<HWND>(lp), &rect);
      SetForegroundWindow(self->GetHandle());
      id = TrackPopupMenu(sub, TPM_RETURNCMD | TPM_LEFTALIGN | TPM_TOPALIGN,
                          rect.left, rect.bottom, 0, hwnd, nullptr);
    }
    if (id > 0 && id <= self->actions_.size()) {
      SetForegroundWindow(self->GetHandle());
      self->channel_->InvokeMethod("select", std::make_unique<flutter::EncodableValue>(
          self->actions_[id - 1]));
    }
    return 0;
  }
  return DefWindowProc(hwnd, msg, wp, lp);
}

void FlutterWindow::UpdateCaption(const flutter::EncodableList& config) {
  caption_visible_ = std::get<bool>(config[0]);
  if (!caption_visible_) {
    PositionCaption();
    return;
  }
  if (!caption_) {
    WNDCLASSW wc{};
    wc.lpfnWndProc = CaptionProc;
    wc.hInstance = GetModuleHandle(nullptr);
    wc.lpszClassName = L"WorkspaceCaptionMenu";
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    RegisterClassW(&wc);
    caption_ = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        wc.lpszClassName, L"", WS_POPUP, 0, 0, 400, 24,
        GetHandle(), nullptr, wc.hInstance, nullptr);
    SetWindowLongPtr(caption_, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(this));
  }

  HMENU menu = CreateMenu();
  actions_ = {"side", "back", "forward"};
  AppendMenuW(menu, MF_STRING, 1, L"\u5207\u6362\u4fa7\u680f");
  AppendMenuW(menu, std::get<bool>(config[1]) ? MF_STRING : MF_GRAYED, 2, L"\u2039");
  AppendMenuW(menu, std::get<bool>(config[2]) ? MF_STRING : MF_GRAYED, 3, L"\u203a");
  for (size_t i = 4; i < config.size(); ++i) {
    const auto& entries = std::get<flutter::EncodableList>(config[i]);
    HMENU sub = CreatePopupMenu();
    for (size_t j = 1; j < entries.size(); ++j) {
      actions_.push_back(std::get<std::string>(entries[j]));
      AppendMenuW(sub, MF_STRING, actions_.size(), Wide(actions_.back()).c_str());
    }
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(sub),
                Wide(std::get<std::string>(entries[0])).c_str());
  }
  if (items_) DestroyMenu(items_);
  items_ = menu;
  compact_ = std::get<bool>(config[3]);
  while (HWND child = GetWindow(caption_, GW_CHILD)) DestroyWindow(child);
  const int count = compact_ ? 1 : GetMenuItemCount(menu);
  for (int i = 0; i < count; ++i) {
    wchar_t label[32]{};
    GetMenuStringW(menu, i, label, 32, MF_BYPOSITION);
    HWND button = CreateWindowW(L"BUTTON", label, WS_CHILD | WS_VISIBLE | BS_OWNERDRAW,
        0, 0, 1, 1, caption_, reinterpret_cast<HMENU>(static_cast<INT_PTR>(i + 1)),
        GetModuleHandle(nullptr), nullptr);
    EnableWindow(button, !(GetMenuState(menu, i, MF_BYPOSITION) & MF_GRAYED));
  }
  PositionCaption();
}

void FlutterWindow::PositionCaption() {
  if (!caption_) return;
  HWND owner = GetHandle();
  if (!caption_visible_ || !IsWindowVisible(owner) || IsIconic(owner)) {
    ShowWindow(caption_, SW_HIDE);
    return;
  }
  const UINT dpi = GetDpiForWindow(owner);
  POINT origin{};
  ClientToScreen(owner, &origin);
  RECT window{};
  GetWindowRect(owner, &window);
  MONITORINFO monitor{sizeof(MONITORINFO), {}, {}, 0};
  GetMonitorInfo(MonitorFromWindow(owner, MONITOR_DEFAULTTONEAREST), &monitor);
  const int top = IsZoomed(owner) ? monitor.rcWork.top : window.top + Scaled(5, owner);
  const int height = origin.y + Scaled(4, owner) - top;
  int width = 0;
  for (int id = 1; HWND button = GetDlgItem(caption_, id); ++id) {
    const int w = MulDiv(id <= 3 ? 38 : 46, dpi, 96);
    MoveWindow(button, width, 0, w, height, TRUE);
    width += w;
  }
  SetWindowPos(caption_, nullptr, origin.x + Scaled(4, owner), top, width, height,
      SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW);
}
