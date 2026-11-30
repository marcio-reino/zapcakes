// Contas a pagar (parcelas das notas de entrada): classificação do vencimento no fuso de Brasília

export const SOON_DAYS = 3 // "vence em breve" = até 3 dias

// Data de hoje (AAAA-MM-DD) em São Paulo
export function spTodayYmd(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// dueDate é uma coluna DATE: o Prisma devolve meia-noite UTC daquele dia
export const ymdOf = (date) => new Date(date).toISOString().slice(0, 10)

// Data "AAAA-MM-DD" para gravar numa coluna DATE
export const dateFromYmd = (ymd) => new Date(`${ymd}T00:00:00.000Z`)

export function classifyDue(dueYmd, todayYmd, soonDays = SOON_DAYS) {
  if (dueYmd < todayYmd) return 'OVERDUE'
  if (dueYmd === todayYmd) return 'TODAY'
  if (dueYmd <= addDaysYmd(todayYmd, soonDays)) return 'SOON'
  return 'LATER'
}

const daysBetween = (fromYmd, toYmd) => Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86400000)

// Resumo para o aviso do PDV
export function summarize(openInstallments, todayYmd, soonDays = SOON_DAYS) {
  const groups = { OVERDUE: [], TODAY: [], SOON: [], LATER: [] }
  for (const p of openInstallments) {
    const dueYmd = ymdOf(p.dueDate)
    groups[classifyDue(dueYmd, todayYmd, soonDays)].push(p)
  }
  const sum = (list) => Math.round(list.reduce((s, p) => s + Number(p.amount), 0) * 100) / 100
  const pack = (list) => ({ count: list.length, amount: sum(list) })
  return {
    today: todayYmd,
    soonDays,
    overdue: pack(groups.OVERDUE),
    dueToday: pack(groups.TODAY),
    dueSoon: pack(groups.SOON),
    later: pack(groups.LATER),
    // Os que pedem atenção agora (vencidos, hoje e próximos dias), do mais antigo para o mais novo
    attention: [...groups.OVERDUE, ...groups.TODAY, ...groups.SOON].map((p) => ({ id: p.id, dueDate: ymdOf(p.dueDate), amount: Number(p.amount) })),
  }
}

export function describeDue(dueYmd, todayYmd) {
  const diff = daysBetween(todayYmd, dueYmd)
  if (diff < 0) return diff === -1 ? 'venceu ontem' : `venceu há ${-diff} dias`
  if (diff === 0) return 'vence hoje'
  if (diff === 1) return 'vence amanhã'
  return `vence em ${diff} dias`
}
