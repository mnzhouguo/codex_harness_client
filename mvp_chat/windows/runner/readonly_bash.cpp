#include <windows.h>
#include <filesystem>
#include <string>

// NAR supplies one generated script path. Only the sandbox reads and executes it.
int wmain(int argc, wchar_t** argv) {
  if (argc != 2) return 2;
  const wchar_t* codex = _wgetenv(L"MVP_SANDBOX_CODEX");
  const wchar_t* home = _wgetenv(L"MVP_SANDBOX_HOME");
  const wchar_t* bash = _wgetenv(L"MVP_ORIGINAL_BASH");
  if (!bash || !*bash) bash = L"C:\\Program Files\\Git\\bin\\bash.exe";
  if (!codex || !home || !std::filesystem::path(codex).is_absolute() ||
      !std::filesystem::path(bash).is_absolute()) return 2;
  SetEnvironmentVariableW(L"CODEX_HOME", home);
  SetEnvironmentVariableW(L"CODEX_WINDOWS_REGISTERED_CORE", L"0");
  std::wstring command = L"\"" + std::wstring(codex) +
      L"\" -c sandbox_mode=read-only -c windows.sandbox=unelevated sandbox windows -- \"" +
      bash + L"\" \"" + argv[1] + L"\"";
  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  startup.dwFlags = STARTF_USESTDHANDLES;
  startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
  startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
  startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
  PROCESS_INFORMATION process{};
  if (!CreateProcessW(codex, command.data(), nullptr, nullptr, TRUE,
                      CREATE_NO_WINDOW, nullptr, nullptr, &startup, &process)) return 1;
  WaitForSingleObject(process.hProcess, INFINITE);
  DWORD status = 1;
  GetExitCodeProcess(process.hProcess, &status);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return static_cast<int>(status);
}
