import { useEffect, useRef, useState } from 'react'
import claudeLogo from './assets/mcp/claude.png'
import codexLogo from './assets/mcp/codex.png'
import geminiLogo from './assets/mcp/gemini.png'
import { attachMcpGlow } from './mcp-glow'
import { CopyTextButton } from './ui/CopyTextButton'
import { Icon } from './ui/Icon'
import { Modal } from './ui/Modal'
import './mcp-settings.css'

const clients = [
  { id: 'codex', name: 'Codex', logo: codexLogo },
  { id: 'claude', name: 'Claude Code', logo: claudeLogo },
  { id: 'gemini', name: 'Gemini CLI', logo: geminiLogo },
] as const

export function McpSettings({ url, onClose }: { url: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const glow = useRef<HTMLCanvasElement>(null)
  const [client, setClient] = useState<(typeof clients)[number]>(clients[0])
  const command = useRef<HTMLPreElement>(null)
  const shellUrl = `'${url.replaceAll("'", "'\\''")}'`
  const commands = {
    codex: `codex mcp add funban \\
  --url ${shellUrl} \\
  --bearer-token-env-var FUNBAN_MCP_TOKEN`,
    claude: `claude mcp add --transport http --scope user funban \\
  ${shellUrl} \\
  --header "Authorization: Bearer $FUNBAN_MCP_TOKEN"`,
    gemini: `gemini mcp add --transport http --scope user \\
  --header 'Authorization: Bearer $FUNBAN_MCP_TOKEN' \\
  funban ${shellUrl}`,
  }
  const text = commands[client.id]

  useEffect(() => {
    if (glow.current) return attachMcpGlow(glow.current)
  }, [])

  return (
    <Modal ref={dialog} openOnMount className="mcp-settings" aria-labelledby="mcp-settings-title"
      onClose={onClose} onBackdrop={() => dialog.current?.close()}>
      <button type="button" className="icon-button mcp-close" aria-label="Закрыть подключение MCP"
        onClick={() => dialog.current?.close()}>
        <Icon name="close" size={18} />
      </button>
      <div className="modal-body mcp-content">
        <header className="mcp-heading">
          <canvas className="mcp-glow" ref={glow} aria-hidden="true" />
          <div className="mcp-icon-fan" aria-hidden="true">
            {clients.map(option => <span className="mcp-icon-tile" data-client={option.id} key={option.id}>
              <img src={option.logo} alt="" width="52" height="52" />
            </span>)}
          </div>
          <h2 id="mcp-settings-title">Подключение MCP</h2>
        </header>
        <fieldset className="mcp-clients" aria-label="Клиент MCP">
          {clients.map(option => <label key={option.id}>
            <input className="sr-only" type="radio" name="mcp-client" checked={option.id === client.id}
              onChange={() => setClient(option)} />
            <span>{option.name}</span>
          </label>)}
        </fieldset>
        <section className="mcp-command" aria-label={client.name}>
          <div className="mcp-command-header">
            <h3>Команда</h3>
            <CopyTextButton key={client.id} className="mcp-copy-button" label={`Копировать команду ${client.name}`} text={text} source={command} />
          </div>
          <div className="mcp-command-text">
            <pre key={client.id} ref={command} tabIndex={-1}><code>{text}</code></pre>
            {clients.map(({ id }) => <pre key={id} className="mcp-command-measure" aria-hidden="true"><code>{commands[id]}</code></pre>)}
          </div>
        </section>
      </div>
    </Modal>
  )
}
