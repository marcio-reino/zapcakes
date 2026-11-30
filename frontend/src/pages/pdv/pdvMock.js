// Dados de exemplo do caixa (abertura, fechamento, sangria). Viram dados reais na Fase 4 (caixa e vendas).

export const CASH_SESSION = {
  register: 'Caixa 01 · Balcão',
  operator: 'Ana',
  openedAt: '06:02',
  openingAmount: 150,
  salesCount: 87,
  byMethod: { CASH: 812.4, PIX: 964.3, DEBIT: 401.9, CREDIT: 167 },
  movements: [
    { id: 1, type: 'SANGRIA', time: '10:31', amount: 400, reason: 'Excesso de dinheiro na gaveta' },
    { id: 2, type: 'SUPRIMENTO', time: '12:05', amount: 50, reason: 'Troco em moedas' },
  ],
}
