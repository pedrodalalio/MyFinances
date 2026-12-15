// Importa direto o lib interno para evitar o código de debug do index.js do
// pdf-parse, que tenta ler um PDF de teste quando rodando como módulo ESM.
import pdf from "pdf-parse/lib/pdf-parse.js"
import { ParsedTransaction } from "./parse-csv"
import { dateOnlyUTC } from "@/utils/date"

export async function parsePDF(buffer: Buffer): Promise<ParsedTransaction[]> {
  const data = await pdf(buffer)
  // Cada banco tem um layout; tenta os conhecidos até um reconhecer
  const pagBank = parsePagBankStatement(data.text)
  if (pagBank.length > 0) return pagBank
  return parseItauStatement(data.text)
}

/**
 * Converte um valor no formato brasileiro ("1.234,56") em número.
 */
function parseBrazilianAmount(raw: string): number {
  const cleaned = raw.replace(/\./g, "").replace(",", ".")
  const n = parseFloat(cleaned)
  return isNaN(n) ? 0 : n
}

/**
 * Parser do extrato do PagBank (PDF). O texto extraído pelo pdf-parse cola a
 * data na descrição e o valor logo em seguida, por linha:
 *   "01/06/2026Pix enviado - Yoli Donizetti Da Silva-R$ 15,00"
 *   "05/06/2026Pix recebido - Yoli Donizetti Da SilvaR$ 78,00"
 * As linhas de saldo vêm com outro layout ("Saldo do dia{data}R$ ...") e por
 * não começarem com a data são naturalmente descartadas.
 * Tratamos o sinal: "-R$" = saída (débito), "R$" = entrada (crédito).
 *
 * Exportado separadamente do parsePDF para permitir testar sem precisar de PDF.
 */
export function parsePagBankStatement(text: string): ParsedTransaction[] {
  const transactions: ParsedTransaction[] = []

  // Valor no fim da linha, com sinal opcional ( - / − ) antes do "R$".
  const valueAtEnd = /([-−])?\s*R\$\s*([\d.]+,\d{2})\s*$/
  // Data no início (colada na descrição, sem espaço obrigatório).
  const lineStart = /^(\d{2})\/(\d{2})\/(\d{4})(.+)$/

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

  for (const line of lines) {
    const head = line.match(lineStart)
    if (!head) continue

    const [, dd, mm, yyyy, rest] = head
    const value = rest.match(valueAtEnd)
    if (!value) continue

    const description = rest.slice(0, value.index).trim()
    if (!description) continue
    // "Saldo do dia" é só o saldo corrente, não um lançamento.
    if (/^saldo do dia$/i.test(description)) continue

    const day = parseInt(dd)
    const month = parseInt(mm)
    const year = parseInt(yyyy)
    const amount = parseBrazilianAmount(value[2])
    if (amount === 0) continue

    const isCredit = !value[1] // sem sinal de menos = entrada

    transactions.push({
      date: dateOnlyUTC(year, month, day),
      description,
      amount,
      isCredit,
    })
  }

  return transactions
}

// Tipos de lançamento do Itaú. No texto extraído o tipo vem colado no nome
// ("PIX ENVIADOFULANO"); a lista permite separar em "PIX ENVIADO - FULANO".
// Os mais longos primeiro, para "PAGAMENTO DE PIX QR CODE" ganhar de "PIX".
const ITAU_ENTRY_TYPES = [
  "PAGAMENTO DE PIX QR CODE",
  "PAGAMENTO DE BOLETO",
  "PAGAMENTO DE CONTA",
  "PIX ENVIADO",
  "PIX RECEBIDO",
  "PIX DEVOLVIDO",
  "PIX AGENDADO",
  "TED ENVIADA",
  "TED RECEBIDA",
  "TRANSFERENCIA",
  "TRANSFERÊNCIA",
  "RENDIMENTOS",
  "ENTRADA",
  "SAÍDA",
  "SAIDA",
  "SALÁRIO",
  "SALARIO",
].sort((a, b) => b.length - a.length)

const ITAU_DATE_LINE = /^(\d{2})\/(\d{2})\/(\d{4})$/
const ITAU_AMOUNT_LINE = /^(-)?([\d.]+,\d{2})$/

/**
 * Parser do extrato de conta corrente do Itaú (PDF do app/site). O pdf-parse
 * quebra cada lançamento em linhas soltas:
 *   "14/12/2026"                 ← data
 *   "PAGAMENTO DE PIX QR"        ← tipo + descrição (uma ou mais linhas)
 *   "CODE"
 *   "MC DONALD'S"
 *   "-87,60"                     ← valor (negativo = saída)
 * A linha de saldo do dia é só data + valor, sem descrição, e é descartada.
 * O cabeçalho da tabela se repete em cada página e é ignorado; a leitura para
 * em "Posição consolidada", onde acabam os lançamentos.
 */
export function parseItauStatement(text: string): ParsedTransaction[] {
  const transactions: ParsedTransaction[] = []
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

  const start = lines.findIndex((l) => /^Data\s*Lan[cç]amentos/i.test(l))
  if (start === -1) return transactions

  let current: { date: Date; parts: string[] } | null = null

  for (const line of lines.slice(start + 1)) {
    if (/^Posi[cç][aã]o consolidada/i.test(line)) break
    if (/^Data\s*Lan[cç]amentos/i.test(line)) continue // cabeçalho repetido na página

    const date = line.match(ITAU_DATE_LINE)
    if (date) {
      const [, dd, mm, yyyy] = date
      current = { date: dateOnlyUTC(parseInt(yyyy), parseInt(mm), parseInt(dd)), parts: [] }
      continue
    }
    if (!current) continue

    const amount = line.match(ITAU_AMOUNT_LINE)
    if (amount) {
      // Sem descrição = saldo do dia
      if (current.parts.length > 0) {
        const value = parseBrazilianAmount(amount[2])
        if (value !== 0) {
          transactions.push({
            date: current.date,
            description: formatItauDescription(current.parts.join(" ")),
            amount: value,
            isCredit: !amount[1],
          })
        }
      }
      current = null
      continue
    }

    current.parts.push(line)
  }

  return transactions
}

function formatItauDescription(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim()
  const upper = text.toUpperCase()
  for (const type of ITAU_ENTRY_TYPES) {
    if (upper.startsWith(type)) {
      const rest = text.slice(type.length).trim()
      return rest ? `${type} - ${rest}` : type
    }
  }
  return text
}
