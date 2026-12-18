import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Avatar } from './Avatar'
import { UnknownFace, unknownAssigneeName } from './UnknownAssignee'
import { fetchBoard } from './portal-session'
import { useStore } from './store-context'
import { CopyTextButton } from './ui/CopyTextButton'
import { Icon } from './ui/Icon'
import { Modal } from './ui/Modal'
import { Select } from './ui/Select'
import tokenPolicy from '../mcp-token-policy.json' with { type: 'json' }
import './mcp-tokens.css'

const tokensUrl = '/api/mcp/tokens'
const tokenDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
const { maxLifetimeDays, maxNameLength } = tokenPolicy
const minutesPerDay = 24 * 60

type TokenDetails = { id: string; name: string; createdAt: number; expiresAt: number; memberId?: string | null }
type IssuedToken = TokenDetails & { token: string }
type TokenList = { tokens: TokenDetails[]; memberIds: string[] }

function formatRemainingTime(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor(totalSeconds / 3600) % 24
  const minutes = Math.floor(totalSeconds / 60) % 60
  const seconds = totalSeconds % 60
  if (days) return hours ? `${days} дн. ${hours} ч` : `${days} дн.`
  if (hours) return minutes ? `${hours} ч ${minutes} мин` : `${hours} ч`
  return minutes ? `${minutes} мин ${seconds} с` : `${seconds} с`
}

async function tokenRequest(url: string, init?: RequestInit) {
  const response = await fetchBoard(url, init)
  if (response.ok && (response.status === 204 || response.headers.get('Content-Type')?.startsWith('application/json'))) {
    return response
  }
  const problem = await response.json().catch(() => null)
  throw new Error(typeof problem?.error === 'string' ? problem.error : 'Сервис токенов временно недоступен.')
}

export function McpTokens() {
  const { state: { members } } = useStore()
  const [tokens, setTokens] = useState<TokenDetails[] | null>(null)
  const [memberIds, setMemberIds] = useState<string[]>([])
  const [memberId, setMemberId] = useState('')
  const [name, setName] = useState('')
  const [duration, setDuration] = useState(String(maxLifetimeDays))
  const [now, setNow] = useState(Date.now)
  const [issued, setIssued] = useState<IssuedToken | null>(null)
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [issueError, setIssueError] = useState('')
  const [reload, setReload] = useState(0)
  const secret = useRef<HTMLPreElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const issueButton = useRef<HTMLButtonElement>(null)
  const issueDialog = useRef<HTMLDialogElement>(null)
  const dialogId = useId()
  const team = members.filter(member => memberIds.includes(member.id))
  const recipient = team.find(member => member.id === memberId)
  const durationValue = Number(duration)
  const validDuration = /^[0-9]+$/.test(duration) && durationValue >= 1 && durationValue <= maxLifetimeDays
  const canIssue = (!memberId || Boolean(recipient)) && Boolean(name.trim()) && validDuration && !pending
  const hasTokens = Boolean(tokens?.length)
  const memberOptions = [
    { value: '', label: unknownAssigneeName, visual: <UnknownFace /> },
    ...team.map(member => ({
      value: member.id,
      label: member.name.trim() || 'Без имени',
      visual: <Avatar member={member} size="sm" />,
    })),
  ]

  useEffect(() => {
    const controller = new AbortController()
    tokenRequest(tokensUrl, { signal: controller.signal }).then(response => response.json())
      .then(({ tokens, memberIds }: TokenList) => {
        if (controller.signal.aborted) return
        setNow(Date.now())
        setTokens(tokens)
        setMemberIds(memberIds)
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Не удалось загрузить токены.')
      })
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    if (!hasTokens) return
    const tick = () => {
      const time = Date.now()
      setNow(time)
      setTokens(current => current?.some(token => token.expiresAt <= time)
        ? current.filter(token => token.expiresAt > time) : current)
      setIssued(current => current && current.expiresAt <= time ? null : current)
    }
    const timer = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [hasTokens])

  useLayoutEffect(() => {
    if (issued) secret.current?.focus()
  }, [issued])

  function openIssueDialog() {
    setMemberId('')
    setName('')
    setDuration(String(maxLifetimeDays))
    setIssueError('')
    issueDialog.current?.showModal()
    nameInput.current?.focus()
  }

  async function issueToken() {
    if (!canIssue) return
    setPending(true)
    setError('')
    setIssueError('')
    setConfirmation(null)
    try {
      const response = await tokenRequest(tokensUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(), memberId: recipient?.id ?? null, lifetimeMinutes: durationValue * minutesPerDay,
        }),
      })
      const { token, ...record }: IssuedToken = await response.json()
      setNow(Date.now())
      setTokens(current => [record, ...(current ?? [])])
      setIssued({ ...record, token })
      issueDialog.current?.close()
    } catch (error) {
      setIssueError(error instanceof Error ? error.message : 'Не удалось выпустить токен.')
    } finally { setPending(false) }
  }

  async function revokeToken(id: string) {
    setPending(true)
    setError('')
    try {
      await tokenRequest(`${tokensUrl}/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setTokens(current => current?.filter(token => token.id !== id) ?? [])
      setIssued(current => current?.id === id ? null : current)
      setConfirmation(null)
      requestAnimationFrame(() => issueButton.current?.focus({ preventScroll: true }))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Не удалось отозвать токен.')
    } finally { setPending(false) }
  }

  return <div className="mcp-tokens">
    <div className="mcp-token-header">
      <h3 className="settings-page-title">Токены MCP</h3>
      <button ref={issueButton} type="button" className="secondary-button compact-button" aria-haspopup="dialog"
        disabled={tokens === null || pending || issued !== null} onClick={openIssueDialog}>
        <Icon name="plus" size={16} /> Выпустить токен
      </button>
    </div>
    <Modal ref={issueDialog} className="mcp-issue-dialog"
      aria-labelledby={`${dialogId}-title`}
      onClose={event => event.stopPropagation()}
      onCancel={event => { if (pending) event.preventDefault() }}
      onBackdrop={() => { if (!pending) issueDialog.current?.close() }}>
      <form className="modal-form" onSubmit={event => {
        event.preventDefault()
        void issueToken()
      }}>
        <header className="modal-header">
          <h2 id={`${dialogId}-title`}>Выпустить MCP-токен?</h2>
        </header>
        <div className="modal-body modal-fields">
          <div className="modal-field">
            <label htmlFor={`${dialogId}-name`}>Название токена</label>
            <input ref={nameInput} id={`${dialogId}-name`} className="modal-input" type="text"
              maxLength={maxNameLength} required disabled={pending} value={name}
              onChange={event => {
                setName(event.currentTarget.value)
                setIssueError('')
              }} />
          </div>
          <div className="mcp-issue-fields">
            <div className="modal-field">
              <label htmlFor={`${dialogId}-author`}>От чьего имени</label>
              <Select id={`${dialogId}-author`} className="mcp-member-picker" ariaLabel="От чьего имени"
                value={memberId} options={memberOptions} disabled={pending} showValueTitle
                onValueChange={value => {
                  setMemberId(value)
                  setIssueError('')
                }} />
            </div>
            <div className="modal-field">
              <label htmlFor={`${dialogId}-duration`}>Срок действия</label>
              <div className="mcp-duration-control">
                <input id={`${dialogId}-duration`} className="modal-input" type="text" inputMode="numeric"
                  aria-label="Срок действия в днях" required disabled={pending} value={duration}
                  aria-invalid={Boolean(duration) && !validDuration}
                  aria-describedby={duration && !validDuration ? `${dialogId}-duration-error` : undefined}
                  onChange={event => {
                    setDuration(event.currentTarget.value)
                    setIssueError('')
                  }} />
                <span aria-hidden="true">дн.</span>
              </div>
              {duration && !validDuration && <p className="modal-caption mcp-token-error" id={`${dialogId}-duration-error`}>
                Введите целое число от 1 до {maxLifetimeDays}.
              </p>}
            </div>
          </div>
          {issueError && <p className="mcp-token-error" role="alert">{issueError}</p>}
        </div>
        <footer className="modal-footer">
          <button type="button" className="secondary-button" disabled={pending} onClick={() => issueDialog.current?.close()}>Отмена</button>
          <button type="submit" className="primary-button" disabled={!canIssue}>
            {pending ? 'Выпускаем…' : 'Выпустить токен'}
          </button>
        </footer>
      </form>
    </Modal>
    {tokens === null && !error && <p className="mcp-token-note" role="status">Загружаем токены…</p>}
    {error && <div className="mcp-token-error">
      <p role="alert">{error}</p>
      {tokens === null && <button type="button" className="secondary-button compact-button" onClick={() => {
        setError('')
        setReload(current => current + 1)
      }}>Повторить</button>}
    </div>}
    {issued && <div className="mcp-issued-token">
      <p>Скопируйте токен сейчас. Он показывается один раз.</p>
      <pre ref={secret} tabIndex={-1} aria-label="Новый токен"><code>{issued.token}</code></pre>
      <div className="mcp-token-actions">
        <CopyTextButton key={issued.id} label="Копировать токен" text={issued.token} source={secret} />
        <button type="button" className="secondary-button compact-button" onClick={() => {
          setIssued(null)
          requestAnimationFrame(() => issueButton.current?.focus({ preventScroll: true }))
        }}>Скрыть токен</button>
      </div>
    </div>}
    {tokens && <p className="mcp-token-note">Задайте токен в переменной <code>FUNBAN_MCP_TOKEN</code> и возьмите команду подключения через кнопку «MCP» на доске.</p>}
    {!!tokens?.length && <ul className="mcp-token-list">
      {tokens.map(token => {
        const member = members.find(member => member.id === token.memberId)
        const memberName = member ? member.name.trim() || 'Без имени' : 'Участник вне команды'
        return (
          <li key={token.id}>
            <div className="mcp-token-row">
              <div className="mcp-token-details">
                <strong>{token.name} <code>{token.id.slice(0, 8)}</code></strong>
                <div className="mcp-token-meta">
                  {token.memberId !== undefined && <span>{token.memberId === null ? unknownAssigneeName : memberName}</span>}
                  <time role="timer" dateTime={new Date(token.expiresAt).toISOString()} title={tokenDate.format(token.expiresAt)}>
                    Осталось {formatRemainingTime(token.expiresAt - now)}
                  </time>
                </div>
              </div>
              <button type="button" className="secondary-button compact-button" disabled={pending}
                aria-label={`Отозвать токен «${token.name}» ${token.id.slice(0, 8)}`} aria-expanded={confirmation === token.id}
                onClick={() => setConfirmation(current => current === token.id ? null : token.id)}>Отозвать</button>
            </div>
            {confirmation === token.id && <div className="mcp-token-confirm">
              <p>Подключения с этим токеном потеряют доступ.</p>
              <button type="button" className="danger-button compact-button" disabled={pending}
                onClick={() => void revokeToken(token.id)}>Да, отозвать</button>
            </div>}
          </li>
        )
      })}
    </ul>}
  </div>
}
