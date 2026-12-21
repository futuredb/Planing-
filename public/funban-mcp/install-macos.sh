#!/bin/bash
set -euo pipefail
set +x
codex_cli="$(command -v codex || true)"
for bin in /Applications/Codex.app/Contents/Resources/codex /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex; do
  if [[ -z "$codex_cli" && -x "$bin" ]]; then codex_cli="$bin"; fi
done
if [[ -z "$codex_cli" ]]; then echo "Сначала установите Codex CLI."; exit 1; fi
echo 'Откройте https://funban.future-db.ru/ → Настройки → Токены MCP.'
IFS= read -r -s -p 'Вставьте личный токен и нажмите Enter: ' token
echo
if [[ ! "$token" =~ ^fbm_[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$ ]]; then
  echo 'Ожидается личный токен Funban. Настройки не изменены.'
  exit 1
fi
"$codex_cli" mcp add funban --url https://funban.future-db.ru/mcp --bearer-token-env-var FUNBAN_PERSONAL_MCP_TOKEN
launchctl setenv FUNBAN_PERSONAL_MCP_TOKEN "$token"
unset token
echo 'Полностью закройте Codex и откройте из Finder. После нового входа в macOS повторите настройку.'
