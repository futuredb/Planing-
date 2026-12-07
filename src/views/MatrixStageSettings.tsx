import { useLayoutEffect, useRef, useState } from 'react'
import { stageColors, stageIcons, type MatrixStage } from '../matrix-stages'
import { useStore } from '../store-context'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import './matrix-stage-settings.css'

export function MatrixStageIcon({ stage, size = 16 }: { stage: MatrixStage; size?: number }) {
  const icon = Object.hasOwn(stageIcons, stage.icon) ? stage.icon : 'tag'
  const color = Object.hasOwn(stageColors, stage.color) ? stageColors[stage.color] : stageColors.neutral
  return <span className="matrix-stage-icon" style={{ color: color.css }} aria-hidden="true">
    <Icon name={icon} size={size} />
  </span>
}

const plural = new Intl.PluralRules('ru')

function removalMessage(title: string, count: number, destination: string) {
  if (!count) return `В колонке «${title}» нет карточек.`
  const form = plural.select(count)
  const noun = form === 'one' ? 'карточку' : form === 'few' ? 'карточки' : 'карточек'
  return `Перенесём ${count} ${noun} из «${title}» в «${destination}».`
}

export function MatrixStageSettings({ stage, action, cardCount, destination, onClose }: {
  stage: MatrixStage
  action: 'create' | 'edit' | 'delete'
  cardCount: number
  destination: string
  onClose: (createdLane?: MatrixStage['id']) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const { addMatrixStage, editMatrixStage, removeMatrixStage } = useStore()
  const [original] = useState(stage)
  const [draft, setDraft] = useState(stage)
  const removing = action === 'delete'
  const creating = action === 'create'
  const title = draft.title.trim()
  useLayoutEffect(() => { titleField.current?.focus({ preventScroll: true }) }, [action])
  function close() { dialog.current?.close() }
  return <Modal ref={dialog} openOnMount className="stage-settings" aria-labelledby="stage-settings-title"
    aria-describedby={removing ? 'stage-removal-message' : undefined} onBackdrop={close}
    onClose={event => onClose(event.currentTarget.returnValue === 'created' ? stage.id : undefined)}>
    <header className="modal-header">
      <h2 id="stage-settings-title">{removing ? 'Удалить колонку?' : creating ? 'Новая колонка' : 'Редактировать колонку'}</h2>
      <button type="button" className="icon-button" aria-label="Закрыть" onClick={close}><Icon name="close" /></button>
    </header>
    <form className="modal-form" onSubmit={event => {
      event.preventDefault()
      if (!dialog.current?.open) return
      if (removing) {
        close()
        onClose()
        removeMatrixStage(stage.id)
        return
      }
      if (!title) return
      if (creating) {
        addMatrixStage({ ...draft, title })
        dialog.current.close('created')
        return
      }
      editMatrixStage(stage.id, {
        ...(title !== original.title && { title }),
        ...(draft.icon !== original.icon && { icon: draft.icon }),
        ...(draft.color !== original.color && { color: draft.color }),
      })
      close()
    }}>
      {removing ? <div className="modal-body"><p className="modal-copy" id="stage-removal-message">
        {removalMessage(stage.title, cardCount, destination)}
      </p></div> : <div className="modal-body modal-fields">
        <div className="modal-field">
          <label htmlFor="matrix-stage-title">Название</label>
          <input ref={titleField} id="matrix-stage-title" className="modal-input" required maxLength={80}
            value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
        </div>
        <div className="stage-appearance">
          <fieldset>
            <legend>Иконка</legend>
            <div className="modal-icon-grid">
              {(Object.keys(stageIcons) as MatrixStage['icon'][]).map(icon =>
                <label key={icon} title={stageIcons[icon]}>
                  <input type="radio" name="stage-icon" aria-label={stageIcons[icon]} checked={draft.icon === icon}
                    onChange={() => setDraft({ ...draft, icon })} />
                  <MatrixStageIcon stage={{ ...draft, icon }} size={18} />
                </label>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>Цвет иконки</legend>
            <div className="stage-swatches">
              {(Object.keys(stageColors) as MatrixStage['color'][]).map(color =>
                <label key={color} title={stageColors[color].label}>
                  <input type="radio" name="stage-color" aria-label={stageColors[color].label} checked={draft.color === color}
                    onChange={() => setDraft({ ...draft, color })} />
                  <span style={{ backgroundColor: stageColors[color].css }} />
                </label>)}
            </div>
          </fieldset>
        </div>
      </div>}
      <footer className="modal-footer">
        <button type="button" className="secondary-button" onClick={close}>Отмена</button>
        <button type="submit" className={removing ? 'danger-button' : 'primary-button'} disabled={!removing && !title}>
          {removing ? 'Удалить' : creating ? 'Создать' : 'Сохранить'}
        </button>
      </footer>
    </form>
  </Modal>
}
