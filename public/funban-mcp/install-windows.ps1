$ErrorActionPreference = 'Stop'
$codex = Get-Command codex -CommandType Application -ErrorAction Stop | Select-Object -First 1
Write-Host 'Open https://funban.future-db.ru/ and create a personal MCP token in Settings.'
$secret = Read-Host 'Personal Funban token' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    if ($value -cnotmatch '^fbm_[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$') { throw 'Invalid personal Funban token format.' }
    & $codex.Source mcp add funban --url https://funban.future-db.ru/mcp --bearer-token-env-var FUNBAN_PERSONAL_MCP_TOKEN
    if ($LASTEXITCODE -ne 0) { throw 'Codex configuration failed.' }
    [Environment]::SetEnvironmentVariable('FUNBAN_PERSONAL_MCP_TOKEN', $value, 'User')
    Write-Host 'Restart Codex from the Start menu. If needed, sign out and back in.'
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $value = $null
    $secret.Dispose()
}
