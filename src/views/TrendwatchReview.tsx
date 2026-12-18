import { Notification } from '../ui/Notifications'
import { useNotify } from '../ui/notification-context'
import { ReviewCriteria } from './ReviewCriteria'
import { DisclosureSummary } from '../ui/DisclosureSummary'
import { Zap } from 'lucide-react'
import { ScoreValue } from '../ui/ScoreValue'
import { Modal } from '../ui/Modal'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store-context'
import { reviewDate } from '../../priority-score.mjs'
import { defaultMatrixStages, unplacedStage } from '../matrix-stages'
import { itemScore } from '../storage'
import { researchRequest, type ResearchJob, type ResearchState } from '../trendwatch'
import type { Item } from '../types'
import { Icon } from '../ui/Icon'

const headers={'Content-Type':'application/json'}
const sourceIssues:Record<string,string>={not_in_search_results:'Ссылка не найдена в результатах поиска или цитатах провайдера',duplicate_source:'Повторяется ссылка на тот же источник'}
const regionalIssues:Record<string,string>={source_not_listed:'Ссылка в выводе о РФ отсутствует среди источников ответа',supported_without_source:'Применимость к РФ объявлена подтверждённой, но источник не указан'}
const routingIssues:Record<string,string>={search_performed:'Провайдер сообщил об обращениях к поисковым инструментам для внутренней задачи',outcome_requires_search:'Модель указала результат поиска вместо «Поиск не нужен»',sources_supplied:'Модель приложила внешние источники к внутренней оценке'}
const assessmentKinds:Record<string,string>={bug:'Исправление ошибки',internal_improvement:'Внутреннее улучшение',market_idea:'Рыночная идея',approach_research:'Исследование нового подхода'}
const searchOutcomes:Record<string,string>={not_needed:'Поиск не нужен',insufficient:'Недостаточно оснований',found:'Найдены основания'}
const failurePhases:Record<string,string>={prepare:'Подготовка анализа',budget:'Проверка бюджета ключа',routing:'Выбор режима анализа',search:'Сбор материалов',generation:'Запрос к модели',response:'Проверка завершения ответа',parse:'Чтение JSON',schema:'Проверка формата оценки',validation:'Проверка источников и согласованности'}
const parseIssues:Record<string,string>={no_final_message:'Нет итогового сообщения модели',empty_text:'Итоговое сообщение пустое',invalid_content:'Неожиданный формат содержимого сообщения',refusal:'Модель отказалась отвечать',unfinished_message:'Итоговое сообщение не завершено',markdown:'JSON обёрнут в Markdown',non_json:'Итоговый текст не читается как JSON',invalid_json:'Ошибка синтаксиса JSON',invalid_function_call:'Некорректная или неоднозначная передача итоговой оценки'}
const schemaIssues:Record<string,string>={invalid_type:'Неверный тип или отсутствует обязательное поле',too_big:'Превышен допустимый размер или значение',too_small:'Недостаточный размер или значение',invalid_format:'Неверный формат',invalid_value:'Значение не входит в допустимый список',unrecognized_keys:'Лишние поля',invalid_union:'Не соответствует допустимым вариантам',custom:'Не пройдена проверка поля'}
const verdicts={recommend:'Рекомендую',clarify:'Стоит уточнить',defer:'Пока отложить'}
const plainSummary=(text:string)=>text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1').replace(/\s*\[\d+(?:[,–-]\s*\d+)*\]/g,'').replace(/https?:\/\/\S+/g,'').trim()

type CachedScore = {
  score: number
  stale: boolean
  reviewAt: number | null
  preliminary: boolean
  coverage: string | null
}

function readCachedScore(key: string): CachedScore | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (Number.isFinite(value?.score) && value.score >= 0 && value.score <= 10 &&
        typeof value.stale === 'boolean' && (value.reviewAt === null || Number.isFinite(value.reviewAt)) &&
        typeof value.preliminary === 'boolean' && (value.coverage === null || typeof value.coverage === 'string')) return value
  } catch {
    // The score can still be fetched if browser storage is unavailable.
  }
  return null
}

function saveCachedScore(key: string, value: CachedScore | null) {
  try {
    const previous = sessionStorage.getItem(key)
    if (value === null) {
      if (previous !== null) sessionStorage.removeItem(key)
    } else {
      const next = JSON.stringify(value)
      if (previous !== next) sessionStorage.setItem(key, next)
    }
  } catch {
    // Keeping a score for the next visit is optional.
  }
}

export function TrendwatchReview({item,onOpen,preview=false,refreshKey='',loadOnOpen=false}:{item:Item;onOpen:(id:string)=>void;preview?:boolean;refreshKey?:string;loadOnOpen?:boolean}) {
  const {state,syncStatus}=useStore()
  const notify=useNotify()
  const stages = state.matrixStages ?? defaultMatrixStages
  const unassignedTitle = unplacedStage(stages).title
  const uid=useId()
  const [opened,setOpened]=useState(false)
  const [now,setNow]=useState(()=>Date.now())
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer)},[])
  const dialogRef=useRef<HTMLDialogElement>(null)
  const [connection,setConnection]=useState<ResearchState|null>(null)
  const [job,setJob]=useState<ResearchJob|null>(null)
  const cacheKey = `funban-ai-score:${JSON.stringify([state.currentMemberId, item.id, item.createdAt])}`
  const [cachedScore] = useState(() => readCachedScore(cacheKey))
  const [score,setScore]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [loadError,setLoadError]=useState('')
  const [retry,setRetry]=useState(0)
  const initialized=useRef(''),startId=useRef<string|null>(null),confirmId=useRef<string|null>(null),operation=useRef(0)
  const running=job?.status==='waiting'||job?.status==='running'||job?.status==='queued'
  const recommendation=job?.recommendation
  const quick=recommendation&&'score' in recommendation?recommendation:null
  const reviewAt=reviewDate(job)
  const pendingReview=Boolean(connection?.review?.needsDecision)
  const reviewDue=reviewAt!==null&&now>=reviewAt
  const internalAssessment=quick?.assessmentKind==='bug'||quick?.assessmentKind==='internal_improvement'
  const conceptBased=job?.priorityPolicy==='concept-mvp-v1'
  const criteriaBased=job?.priorityPolicy==='criteria-v1'||job?.priorityPolicy==='criteria-v2'
  const knownCount=quick?.scores?.filter(s=>s.value!==null).length??0
  const stale=Boolean(job&&(job.stale||job.snapshot.title!==item.title||job.snapshot.body!==item.body))
  const aiScore = quick?.score ?? null
  const preliminary = Boolean(quick?.preliminary)
  const coverage = preliminary && quick?.scores && aiScore !== null ? `${knownCount}/${job?.snapshot.criteria.length}` : null

  useEffect(() => {
    if (!job && !connection) return
    saveCachedScore(cacheKey, aiScore === null || running ? null : { score: aiScore, stale, reviewAt, preliminary, coverage })
  }, [cacheKey, job, connection, aiScore, running, stale, reviewAt, preliminary, coverage])

  useEffect(()=>{
    // New inbox rows render before the server assigns their permanent number.
    if(item.number===undefined||syncStatus!=='saved'||(loadOnOpen&&!opened&&!running&&!cachedScore))return
    let alive=true,timer:ReturnType<typeof setTimeout>|undefined
    async function poll(){
      const version=operation.current
      try{
        const result=await researchRequest<ResearchState>(item.id)
        if(!alive||operation.current!==version)return
        setLoadError('');setConnection(result);setJob(result.job)
        if(result.job?.status==='ready'&&result.job.recommendation&&initialized.current!==result.job.id){
          initialized.current=result.job.id;confirmId.current=null
          const rec=result.job.recommendation
          // Archived recommendations keep their original meaning; never invent missing scores.
          const proposed='score' in rec?rec.score:itemScore(item,state.criteria)
          const accepted=result.job.decision?.jobId===result.job.id?itemScore(item,state.criteria):undefined
          setScore(accepted!=null?String(accepted):proposed===null?'':String(proposed))
        }
        if(result.job?.status==='waiting'||result.job?.status==='queued'||result.job?.status==='running')timer=setTimeout(()=>void poll(),1500)
      } catch (cause) {
        if (!alive || operation.current !== version) return
        setLoadError(cause instanceof Error ? cause.message : 'Не удалось загрузить оценку.')
        if (opened || running) timer = setTimeout(() => void poll(), 5000)
      }
    }
    void poll()
    return()=>{alive=false;clearTimeout(timer)}
  },[item,state.criteria,state.items,state.comments,syncStatus,retry,opened,refreshKey,running,loadOnOpen,cachedScore])

  useEffect(()=>{
    if(!opened)return
    const dialog=dialogRef.current
    if(!dialog)return
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    dialog.showModal()
    return()=>{dialog.close();document.body.style.overflow=overflow}
  },[opened])

  function openTask(id:string){
    dialogRef.current?.close()
    setOpened(false)
    onOpen(id)
  }

  async function action(fn:()=>Promise<void>){
    if(busy)return
    operation.current++;setBusy(true);setError('')
    try{await fn()}catch(e){setError(e instanceof Error?e.message:'Не удалось выполнить действие')}
    finally{setBusy(false);setRetry(n=>n+1);window.dispatchEvent(new Event('funban-research-refresh'))}
  }
  async function start(){
    startId.current??=crypto.randomUUID()
    await action(async()=>{
      setJob(await researchRequest<ResearchJob>(item.id,'',{method:'POST',headers,body:JSON.stringify({requestId:startId.current,title:item.title,body:item.body})}))
      startId.current=null
    })
  }
  const complete=score.trim()!==''&&Number.isFinite(Number(score))&&Number(score)>=0&&Number(score)<=10
  const contextReady=item.title.trim().length>=3&&(item.lane==='backlog'||item.body.trim().length>=20)
  const unsupportedMode=item.lane==='backlog'&&connection!==null&&!['codex','openrouter'].includes(connection.mode)
  const startDisabled=connection?.offline||unsupportedMode||busy||running||syncStatus!=='saved'||Boolean(loadError)||!connection?.available||!contextReady
  async function confirm(){
    confirmId.current??=crypto.randomUUID()
    await action(async()=>{
      await researchRequest(item.id,'/confirm',{method:'POST',headers,body:JSON.stringify({requestId:confirmId.current,jobId:job?.id,score:Number(score)})})
      window.dispatchEvent(new Event('funban-refresh'))
      notify('Оценка сохранена. Задача остаётся в разделе «Задачи».', 'success')
      dialogRef.current?.close()
    })
  }

  async function decideReview(decision:'keep'|'reject'){
    await action(async()=>{
      await researchRequest(item.id,'/decision',{method:'POST',headers,body:JSON.stringify({action:decision,requestId:crypto.randomUUID(),expectedUpdatedAt:state.updatedAt})})
      window.dispatchEvent(new Event('funban-refresh'))
    })
  }
  const accepted=job?.decision?.jobId===job?.id&&job?.decision?.score!==undefined
  const confirmed=item.lane!=='inbox'&&accepted&&!stale&&!reviewDue&&complete&&Number(score)===job?.decision?.score
  const rememberedScore = !job && !connection ? cachedScore : null
  const badgeScore = rememberedScore?.score ?? aiScore
  const badgeStale = rememberedScore ? rememberedScore.stale || (rememberedScore.reviewAt !== null && now >= rememberedScore.reviewAt) : stale || reviewDue
  const badgePreliminary = rememberedScore?.preliminary ?? preliminary
  const badgeCoverage = rememberedScore?.coverage ?? coverage
  const inbox = item.lane === 'inbox'
  const showStart = !inbox || (!loadError && connection?.available && !connection.offline)
  const reviewPeriod = conceptBased && !internalAssessment ? 'Приоритет MVP · ближайший месяц' : 'Приоритет · ближайший месяц'
  const badgeValue = running ? '…' : badgeScore?.toLocaleString('ru-RU') ?? '—'
  const badgeKind = badgePreliminary ? 'Частичный балл ИИ' : preview ? 'Предложение ИИ' : 'Оценка ИИ'
  const badgeLabel = running ? 'ИИ готовит оценку'
    : badgeStale ? `Оценка ИИ устарела: ${badgeValue} из 10`
    : badgeScore === null ? 'Оценка ИИ ещё не получена'
    : `${badgeKind}: ${badgeValue} из 10${badgeCoverage ? `, учтено критериев: ${badgeCoverage}` : ''}`

  const [showNotes,setShowNotes]=useState(false)
  const notes=[
    job?.researchUnavailable?'Оценка по описанию и комментариям; рыночные данные не подтверждены.':quick?.evidenceStrength==='limited'?'Данных для проверки пользы пока мало.':null,
  ].filter(Boolean)
  const reviewWarning = connection?.review?.reason === 'overdue'
    ? `Задача возвращена в «${unassignedTitle}»: срок пересмотра просрочен на 14 дней.${connection.review.previousBucket ? ` Прежняя стопка: ${stages.find(stage => stage.id === connection.review?.previousBucket)?.title ?? 'неизвестно'}.` : ''}`
    : reviewDue ? 'Пора пересмотреть: оценке больше 30 дней. Сохранённый балл не изменён.'
    : pendingReview ? 'Нужен пересмотр. Сохранённые балл и стопка остаются решением лида.'
    : stale ? 'Описание или комментарии задачи изменились. Перед подтверждением нужен новый анализ.' : ''
  const summary=plainSummary(recommendation?.summary??'')

  return <>
    <button type="button" className={`ai-score-button${running?' is-running':''}`} aria-label={badgeLabel} title={`${badgeLabel}. Открыть рекомендацию`} aria-haspopup="dialog" aria-expanded={opened} aria-controls={opened?`${uid}-dialog`:undefined} onClick={()=>setOpened(true)}>
      <Zap size={13} fill="currentColor" stroke="none" aria-hidden="true" />
      <ScoreValue text={badgeValue} />
    </button>
    {opened?createPortal(<Modal ref={dialogRef} id={`${uid}-dialog`} className={`ai-review-dialog${inbox ? ' inbox-review-dialog' : ''}`} aria-labelledby={`${uid}-heading`} onKeyDown={event=>{
      if(event.key!=='Tab')return
      const controls=[...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], summary, [tabindex]:not([tabindex="-1"])')].filter(el=>el.tabIndex>=0&&el.getClientRects().length>0)
      const first=controls[0],last=controls.at(-1)
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
    }} onClose={()=>{setOpened(false);setError('')}} onBackdrop={()=>dialogRef.current?.close()}>
    <header className="modal-header ai-review-heading">
      <div className="ai-review-context">
        <span id={`${uid}-heading`}>Рекомендация ИИ</span>
        {connection?.previewOnly && <span className="ai-review-example">Пример</span>}
        {notes.length > 0 && <button type="button" className="research-note-toggle" aria-label="О достоверности рекомендации" aria-expanded={showNotes} aria-controls={`${uid}-notes`} onClick={()=>setShowNotes(!showNotes)}>*</button>}
      </div>
      <button type="button" className="icon-button" aria-label="Закрыть рекомендацию" onClick={()=>dialogRef.current?.close()}><Icon name="close"/></button>
    </header>
    <div className="modal-body">
      {notes.length&&showNotes?<p id={`${uid}-notes`} className="research-muted" role="note">{notes.join(" ")}</p>:null}
      <div className="ai-review-overview">
        <h2 className="ai-review-task">{item.title}</h2>
        {quick?.score != null && <span className="ai-review-result" title={conceptBased || criteriaBased ? reviewPeriod : undefined}><span className="sr-only">Оценка ИИ </span><strong>{quick.score.toLocaleString('ru-RU')}</strong> из 10</span>}
      </div>
      {error && <Notification tone="error" message={error} onDismiss={()=>setError('')} />}
      {loadError && !error && <Notification tone="error" message={loadError}
        action={{ label: 'Повторить загрузку', run: ()=>setRetry(n=>n+1) }} />}
      {!connection&&!error&&!loadError && <Notification tone="info"
        message={syncStatus==='saved'?'Загружаем рекомендацию…':'Сохраняем задачу…'} />}
      {!loadError && connection && !connection.previewOnly && (!connection.available || connection.offline) &&
        <Notification message={connection.configurationMessage || 'ИИ-оценка сейчас недоступна.'} />}
      {connection?.available && unsupportedMode && <Notification message="Оценка задач недоступна в текущем режиме сервера." />}
      {running && <Notification tone="info" message={job?.status==='waiting'
        ? 'Ожидает завершения предыдущего разбора…'
        : job?.webSearch ? 'Оцениваем задачу и проверяем рынок…' : 'Оцениваем задачу и готовим короткий вывод…'} />}
      {job && !running && job.status !== 'ready' && <Notification tone={job.status === 'failed' ? 'error' : 'warning'}
        message={job.message || 'Рекомендация не готова. Можно повторить запуск или оценить вручную.'}
        detailsLabel="Детали ошибки" details={job.status === 'failed' && job.failure &&
        <p>Код: {job.failure.code}<br/>Этап: {failurePhases[job.failure.phase??'']??'Не сохранён'}
          {job.failure.elapsedMs!==undefined?<><br/>Длительность: {Math.ceil(job.failure.elapsedMs/1000)} сек.</>:null}
          {job.failure.httpStatus!==undefined?<><br/>HTTP: {job.failure.httpStatus}</>:null}
          {job.failure.networkCode?<><br/>Сеть: {job.failure.networkCode}</>:null}
          {job.failure.responseStatus?<><br/>Статус ответа: {job.failure.responseStatus}</>:null}
          {job.failure.incompleteReason?<><br/>Причина: {job.failure.incompleteReason==='max_output_tokens'?'Достигнут лимит выходных токенов':'Ответ остановлен фильтром содержимого'}</>:null}
          {job.failure.validationCode?<><br/>Проверка: {job.failure.validationCode}</>:null}
          {job.failure.selectedKind?<><br/>Выбранный режим: {assessmentKinds[job.failure.selectedKind]??'Неизвестен'}</>:null}
          {job.failure.assessmentKind?<><br/>Тип задачи по ответу модели: {assessmentKinds[job.failure.assessmentKind]??'Неизвестен'}</>:null}
          {job.failure.searchOutcome?<><br/>Результат поиска по ответу модели: {searchOutcomes[job.failure.searchOutcome]??'Неизвестен'}</>:null}
          {job.failure.webQueries!==undefined?<><br/>Поисковых запросов по данным провайдера: {job.failure.webQueries}</>:null}
          {job.failure.webCalls!==undefined?<><br/>Вызовов серверных инструментов: {job.failure.webCalls}</>:null}
          {job.failure.sourceCount!==undefined?<><br/>Источников в ответе: {job.failure.sourceCount}</>:null}
          {job.failure.searchResultUrlCount!==undefined?<><br/>Адресов в результатах поиска: {job.failure.searchResultUrlCount}</>:null}
          {job.failure.citationUrlCount!==undefined?<><br/>Адресов в цитатах провайдера: {job.failure.citationUrlCount}</>:null}
          {job.failure.verifiedUrlCount!==undefined?<><br/>Всего уникальных адресов для проверки: {job.failure.verifiedUrlCount}</>:null}
          {job.failure.sourceIssues?.map((issue,index)=>sourceIssues[issue.reason]?<span key={index}><br/>Источник №{issue.index}: {sourceIssues[issue.reason]}</span>:null)}
          {job.failure.routingIssues?.map(issue=>routingIssues[issue]?<span key={issue}><br/>Причина: {routingIssues[issue]}</span>:null)}
          {job.failure.regionalIssues?.map(issue=>regionalIssues[issue]?<span key={issue}><br/>Причина: {regionalIssues[issue]}</span>:null)}
          {job.failure.repairAttempts?<><br/>Попыток исправления ответа: {job.failure.repairAttempts}</>:null}
          {job.failure.outputTokens!==undefined?<><br/>Выходных токенов: {job.failure.outputTokens}</>:null}
          {job.failure.stageTokenLimit!==undefined?<><br/>Лимит этапа: {job.failure.stageTokenLimit}</>:null}
          {job.failure.requestTokenLimit!==undefined?<><br/>Лимит одного ответа модели: {job.failure.requestTokenLimit}</>:null}
          {job.failure.answerFormat?<><br/>Формат итога: {job.failure.answerFormat==='function_call'?'Структурированный результат':'Текст JSON'}</>:null}
          {job.failure.parseIssue?<><br/>Разбор: {parseIssues[job.failure.parseIssue]??'Неизвестная причина'}</>:null}
          {job.failure.reasoningTokens!==undefined?<><br/>Токенов рассуждения: {job.failure.reasoningTokens}</>:null}
          {job.failure.outputItems!==undefined?<><br/>Элементов ответа: {job.failure.outputItems}</>:null}
          {job.failure.assistantMessages!==undefined?<><br/>Сообщений модели: {job.failure.assistantMessages}</>:null}
          {job.failure.textParts!==undefined?<><br/>Текстовых частей: {job.failure.textParts}</>:null}
          {job.failure.answerBytes!==undefined?<><br/>Размер итогового текста: {job.failure.answerBytes} байт</>:null}
          {job.failure.schemaIssueCount!==undefined?<><br/>Нарушений формата: {job.failure.schemaIssueCount}</>:null}
          {job.failure.schemaIssues?.map((issue,index)=><span key={index} style={{overflowWrap:'anywhere'}}><br/>{issue.field}: {schemaIssues[issue.code]??issue.code} ({issue.code})</span>)}
          <br/>Запуск: <span style={{overflowWrap:'anywhere'}}>{job.id}</span>
        </p>} />}
      {reviewWarning && <Notification message={reviewWarning} />}
      {recommendation?<>
        {summary && <p className="research-quick-summary">{summary}</p>}
        {criteriaBased && quick?.scores && <ReviewCriteria criteria={job.snapshot.criteria} scores={quick.scores} />}
        {(conceptBased||job?.webSearch&&job.evidence.length)&&job?<details className="research-web-sources">
          <DisclosureSummary>{conceptBased?'Обоснование':`Источники · ${job.evidence.length}`}</DisclosureSummary>
          <div className="research-explanation">
            {conceptBased?<>
              {(quick?.rationale || quick?.decisionValue) && <section>
                {quick.rationale && <p>{quick.rationale}</p>}
                {quick.decisionValue && <p>{quick.decisionValue}</p>}
              </section>}
              {!internalAssessment&&!job.researchUnavailable&&quick?.regionalApplicability&&quick.regionalApplicability.status!=='unknown'&&quick.regionalApplicability.sourceUrls.length>0?<section className="research-regional"><h3>Применимость к РФ</h3>
                <p>{quick?.regionalApplicability?.summary??'В этой рекомендации применимость к РФ отдельно не проверялась. Повторите анализ для региональной проверки.'}</p>
                {quick?.regionalApplicability?<p className="research-muted">{quick.regionalApplicability.status==='supported'?'Есть местные основания':quick.regionalApplicability.status==='conditional'?'Перенос опыта — гипотеза':'Недостаточно местных оснований'}</p>:null}
              </section>:null}
            </>:null}
            {job.evidence.length?<section><h3>Примеры · {job.evidence.length}</h3><ol>{job.evidence.map(source=><li key={source.id}>
              <div className="research-source-heading"><a href={source.url} title={source.title} target="_blank" rel="noopener noreferrer">{source.origin||source.title}</a><span className="research-muted">{source.publishedAt||'Без даты'}</span></div>
              <p>{source.observation}</p>
              {source.applicability?<p>{source.applicability}</p>:null}
              {source.relevance||source.limitation?<p className="research-muted">{source.relevance==='direct'?'Прямое основание':source.relevance==='analogy'?'Аналогия':''}{source.limitation?` · ${source.limitation}`:''}</p>:null}
            </li>)}</ol></section>:null}
          </div>
        </details>:null}
        {!connection?.previewOnly && <div className="research-score-control"><div className="research-score-entry"><strong>{quick?.score===null?'Ваша оценка':conceptBased?(confirmed||score!==String(quick?.score)?'Ваша оценка':'Балл ИИ'):quick?.preliminary?(confirmed||score!==String(quick.score)?'Ваша оценка':'Балл ИИ'):quick?(quick.verdict==='clarify'&&(job?.priorityPolicy==='business-v2'||job?.priorityPolicy==='business-v3'||criteriaBased)?'Проверить гипотезу':verdicts[quick.verdict]):'Оцените задачу'}</strong>
          <label className="research-quick-score" htmlFor={`${uid}-score`}><span className="sr-only">Оценка приоритета</span><input id={`${uid}-score`} type="number" min={0} max={10} step="any" value={score} placeholder="—" aria-invalid={!complete} aria-describedby={`${uid}-score-hint`} disabled={busy||running} onChange={e=>{setScore(e.target.value);confirmId.current=null}}/><span>/ 10</span></label>
          </div><span id={`${uid}-score-hint`} className="sr-only">Введите оценку от 0 до 10</span></div>}
        {!complete && score !== '' && <Notification tone="error" message="Введите оценку от 0 до 10." />}
        {criteriaBased&&quick&&complete&&score!==String(quick.score)?<p className="research-muted">Ваша оценка заменит расчётный итог. Неизвестные критерии останутся без оценки.</p>:null}
      </> : null}
      {connection?.available && !connection.offline && !loadError && !contextReady?<p className="research-muted">Добавьте описание задачи, чтобы ИИ мог её оценить. <button type="button" className="text-button" onClick={()=>openTask(item.id)}>Дополнить</button></p>:null}
    </div>
    {!connection?.previewOnly && <footer className="modal-footer review-footer research-decision">
      {connection?.available?<div className="research-review-actions">
        {item.lane==='backlog'&&pendingReview?<button type="button" className="secondary-button compact-button" disabled={busy||syncStatus!=='saved'} onClick={()=>void decideReview('keep')} title="Начать новый отсчёт 30 дней, сохранив текущие балл и стопку">Сбросить счётчик</button>:null}
        <button type="button" className="secondary-button compact-button" disabled={busy||syncStatus!=='saved'} title="Не согласиться с рекомендацией и отправить задачу на разбор, сохранив старый балл" onClick={()=>void decideReview('reject')}>В «{unassignedTitle}»</button>
      </div>:null}
      {running && <button type="button" className="secondary-button" disabled={busy} onClick={()=>void action(async()=>{setJob(await researchRequest<ResearchJob>(item.id,'',{method:'DELETE',headers,body:JSON.stringify({jobId:job!.id})}))})}>Отменить</button>}
      {recommendation ? <>
        {!running && <button type="button" className="secondary-button compact-button ai-pearl-button" disabled={Boolean(startDisabled)} title="Новый разбор по актуальным данным. Использует лимиты аккаунта; подтверждённая оценка сохранится до вашего решения." onClick={()=>void start()}><span>Повторить анализ</span></button>}
        <button type="button" className="primary-button compact-button" title={item.lane==='inbox'?'Сохранить вашу оценку и перенести задачу из входящих':undefined} disabled={connection?.previewOnly||busy||running||stale||reviewDue||!complete||confirmed||syncStatus!=='saved'} onClick={()=>void confirm()}>{confirmed?'Подтверждено':'Подтвердить'}<Icon name="check" size={16}/></button>
      </> : !running && <>
        <button type="button" className="secondary-button" onClick={()=>openTask(item.id)}>Оценить вручную</button>
        {showStart && <button type="button" className="primary-button" disabled={Boolean(startDisabled)} onClick={()=>void start()}><Icon name="agent" size={16}/>Получить ИИ-рекомендацию</button>}
      </>}
    </footer>}
    </Modal>,document.body):null}
  </>
}
