// Install only on the Funban server, after portal authentication.
// No client-supplied destinations, credentials, search or write actions.
export function radarReader({origin,token,request=fetch}) {
  const base=new URL(origin)
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||
     base.search||base.hash||base.pathname!=='/'||!/^[!-~]{32,}$/.test(token||''))throw Error('RADAR_CONFIG')
  return async function read({actor,method,url}) {
    if(!actor?.id)return [401,{}]
    if(method!=='GET')return [405,{}]
    const incoming=new URL(url,'http://funban.invalid')
    const path=/^\/api\/radar\/(projects|topics|top|info)$/.exec(incoming.pathname)
    if(!path||incoming.origin!=='http://funban.invalid')return [404,{}]
    if(incoming.search.length>257)return [400,{}]
    const dest=new URL('/v1/github/'+path[1],base)
    dest.search=incoming.search
    try {
      const r=await request(dest,{headers:{authorization:'Bearer '+token},
                  redirect:'error',signal:AbortSignal.timeout(6000)})
      if(!r.ok)return [r.status===400?400:503,{}]
      const result=await r.json()
      if(!Array.isArray(result?.items))return [503,{}]
      return [200,result]
    } catch {return [503,{}]}
  }
}

// Called only after Funban authenticates the request through Team Portal.
// Keep existing explicit lists as the default. Never infer membership from local board names.
const portalId = value => typeof value === 'string' && /^portal:[A-Za-z0-9_-]{1,200}$/.test(value)
export function configureRadar(env = process.env, request = fetch) {
  const allowed = new Set((env.FUNBAN_RADAR_ACTORS || '').split(',').map(s => s.trim()).filter(Boolean))
  let read
  const audience = env.FUNBAN_RADAR_AUDIENCE || 'allowlist'
  const guest = env.FUNBAN_RADAR_GUEST_ID
  const members = audience === 'funban-members' && !allowed.size && portalId(guest)
  const explicit = audience === 'allowlist' && allowed.size > 0
  if (env.FUNBAN_RADAR_ENABLED === '1' && (members || explicit)) {
    try {
      read = radarReader({origin: env.FUNBAN_RADAR_ORIGIN, token: env.FUNBAN_RADAR_TOKEN, request})
    } catch {
      console.warn('Ideas Radar disabled. Check its server configuration.')
    }
  }
  const available = actor => Boolean(read && portalId(actor?.id) && actor.id !== guest && (members || allowed.has(actor.id)))
  return {
    available,
    async handle(input) {
      if (!available(input.actor)) return [404, {}]
      return read(input)
    },
  }
}
