// Motor do simulador de investimentos: compara cenários de tipos diferentes
// (pós/pré/IPCA+, poupança, renda variável, taxa livre) com aportes mensais,
// custos e IR. Tudo em taxas mensais equivalentes; sem dependência de React.

export type SimModel = "CDI" | "PREFIXADO" | "IPCA" | "SAVINGS" | "VARIABLE";

export type TaxRule = "REGRESSIVE" | "EXEMPT" | "FLAT";

export interface SimScenario {
  id: string;
  name: string;
  /** Código do tipo (CDB, FII, OTHER...) — só para rótulo/cor */
  typeCode: string;
  model: SimModel;
  /** CDI: % do CDI · PREFIXADO: % a.a. · IPCA: spread % a.a. */
  rate: number;
  /** VARIABLE: valorização esperada % a.a. */
  appreciation: number;
  /** VARIABLE: dividend yield % a.a. */
  dividendYield: number;
  reinvestDividends: boolean;
  dividendsExempt: boolean;
  /** Custos (taxa de administração/custódia) % a.a., descontados do rendimento */
  fee: number;
  taxRule: TaxRule;
  /** Alíquota (%) quando taxRule = FLAT; também vale para proventos não isentos */
  flatTaxRate: number;
}

export interface SimAssumptions {
  initial: number;
  monthly: number;
  months: number;
  /** CDI projetado, % a.a. */
  cdi: number;
  /** IPCA projetado, % a.a. */
  ipca: number;
}

export interface SimPoint {
  month: number;
  contributed: number;
  gross: number;
  tax: number;
  /** Valor líquido se resgatasse neste mês (inclui proventos já recebidos) */
  net: number;
  /** Proventos recebidos em dinheiro (sem reinvestir), acumulados */
  dividendsPaid: number;
}

export interface SimSummary {
  contributed: number;
  gross: number;
  tax: number;
  net: number;
  dividendsPaid: number;
  netGain: number;
  /** Ganho líquido / total aportado */
  netReturnPct: number;
  /** Valor líquido em reais de hoje (descontado o IPCA projetado) */
  realNet: number;
  /** Rentabilidade líquida anual equivalente (TIR dos fluxos) */
  annualNetPct: number | null;
  /** Rentabilidade líquida como % do CDI líquido do período */
  percentOfCdi: number | null;
}

export interface SimResult {
  points: SimPoint[];
  summary: SimSummary;
}

const toMonthly = (annualPct: number): number => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

// Poupança: Selic > 8,5% → 0,5% a.m. (+ TR, aqui ignorada); senão 70% da
// Selic. A Selic meta fica ~0,10 p.p. acima do CDI.
export function savingsMonthlyRate(cdiAnnualPct: number): number {
  const selic = cdiAnnualPct + 0.1;
  if (selic > 8.5) return 0.005;
  return toMonthly(selic * 0.7);
}

/** Taxa bruta mensal do cenário (antes de custos) */
export function scenarioMonthlyRate(s: SimScenario, a: SimAssumptions): number {
  switch (s.model) {
    case "CDI":
      return toMonthly(a.cdi) * (s.rate / 100);
    case "PREFIXADO":
      return toMonthly(s.rate);
    case "IPCA":
      return Math.pow((1 + a.ipca / 100) * (1 + s.rate / 100), 1 / 12) - 1;
    case "SAVINGS":
      return savingsMonthlyRate(a.cdi);
    case "VARIABLE":
      return toMonthly(s.appreciation);
  }
}

/** Alíquota da tabela regressiva pelo tempo aplicado (meses ≈ dias / 30) */
export function regressiveRate(ageMonths: number): number {
  if (ageMonths <= 6) return 0.225;
  if (ageMonths <= 12) return 0.2;
  if (ageMonths <= 24) return 0.175;
  return 0.15;
}

function taxOnGain(gain: number, rule: TaxRule, ageMonths: number, flatPct: number): number {
  if (gain <= 0) return 0;
  if (rule === "EXEMPT") return 0;
  if (rule === "FLAT") return gain * (flatPct / 100);
  return gain * regressiveRate(ageMonths);
}

interface Lot {
  cost: number;
  value: number;
  start: number; // mês em que entrou (1-based)
}

export function simulateScenario(s: SimScenario, a: SimAssumptions): SimResult {
  const months = Math.max(1, Math.round(a.months));
  const feeFactor = Math.pow(1 + Math.max(0, s.fee) / 100, 1 / 12);
  const growth = (1 + scenarioMonthlyRate(s, a)) / feeFactor - 1;
  const dividendMonthly = s.model === "VARIABLE" ? toMonthly(s.dividendYield) : 0;

  // Cada aporte é um lote: a tabela regressiva depende do prazo de cada um
  const lots: Lot[] = [];
  let contributed = 0;
  let dividendsPaid = 0;
  const points: SimPoint[] = [];

  for (let month = 1; month <= months; month++) {
    const deposit = (month === 1 ? a.initial : 0) + a.monthly;
    if (deposit > 0) {
      lots.push({ cost: deposit, value: deposit, start: month });
      contributed += deposit;
    }

    let reinvested = 0;
    for (const lot of lots) {
      lot.value *= 1 + growth;
      if (dividendMonthly > 0) {
        const gross = lot.value * dividendMonthly;
        const dividend = s.dividendsExempt ? gross : gross * (1 - s.flatTaxRate / 100);
        if (s.reinvestDividends) reinvested += dividend;
        else dividendsPaid += dividend;
      }
    }
    // Provento reinvestido = compra nova (entra no custo, não é ganho tributável)
    if (reinvested > 0) lots.push({ cost: reinvested, value: reinvested, start: month });

    let gross = 0;
    let tax = 0;
    for (const lot of lots) {
      gross += lot.value;
      tax += taxOnGain(lot.value - lot.cost, s.taxRule, month - lot.start + 1, s.flatTaxRate);
    }

    points.push({
      month,
      contributed,
      gross,
      tax,
      net: gross - tax + dividendsPaid,
      dividendsPaid,
    });
  }

  const last = points[points.length - 1];
  const netGain = last.net - contributed;
  const years = months / 12;
  const annualNet = irrAnnual(a, months, last.net);
  const cdiNet = cdiNetAnnual(a, months);

  return {
    points,
    summary: {
      contributed,
      gross: last.gross,
      tax: last.tax,
      net: last.net,
      dividendsPaid: last.dividendsPaid,
      netGain,
      netReturnPct: contributed > 0 ? (netGain / contributed) * 100 : 0,
      realNet: last.net / Math.pow(1 + a.ipca / 100, years),
      annualNetPct: annualNet,
      percentOfCdi:
        annualNet !== null && cdiNet !== null && cdiNet > 0 ? (annualNet / cdiNet) * 100 : null,
    },
  };
}

/**
 * TIR anual dos fluxos (aporte inicial + mensais → valor final), por
 * bisseção. Mais justo que ganho/aportado quando há aportes ao longo do tempo.
 */
export function irrAnnual(a: SimAssumptions, months: number, finalValue: number): number | null {
  const fv = (r: number): number => {
    let total = 0;
    for (let month = 1; month <= months; month++) {
      const deposit = (month === 1 ? a.initial : 0) + a.monthly;
      total += deposit * Math.pow(1 + r, months - month + 1);
    }
    return total;
  };
  if (fv(0) <= 0) return null;
  let lo = -0.99;
  let hi = 1;
  if (fv(lo) > finalValue || fv(hi) < finalValue) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (fv(mid) < finalValue) lo = mid;
    else hi = mid;
  }
  return (Math.pow(1 + (lo + hi) / 2, 12) - 1) * 100;
}

// Referência: CDB 100% do CDI na tabela regressiva com os mesmos aportes
function cdiNetAnnual(a: SimAssumptions, months: number): number | null {
  const ref = simulateScenarioNoRef(
    {
      id: "__cdi",
      name: "CDI",
      typeCode: "CDB",
      model: "CDI",
      rate: 100,
      appreciation: 0,
      dividendYield: 0,
      reinvestDividends: true,
      dividendsExempt: true,
      fee: 0,
      taxRule: "REGRESSIVE",
      flatTaxRate: 15,
    },
    a,
    months,
  );
  return irrAnnual(a, months, ref);
}

function simulateScenarioNoRef(s: SimScenario, a: SimAssumptions, months: number): number {
  const growth = scenarioMonthlyRate(s, a);
  let net = 0;
  for (let month = 1; month <= months; month++) {
    const deposit = (month === 1 ? a.initial : 0) + a.monthly;
    if (deposit <= 0) continue;
    const age = months - month + 1;
    const value = deposit * Math.pow(1 + growth, age);
    net += value - taxOnGain(value - deposit, s.taxRule, age, s.flatTaxRate);
  }
  return net;
}

/** Cenário padrão para um tipo de investimento (valores editáveis na tela) */
export function defaultScenarioFor(typeCode: string, id: string): SimScenario {
  const base: SimScenario = {
    id,
    name: "",
    typeCode,
    model: "CDI",
    rate: 100,
    appreciation: 0,
    dividendYield: 0,
    reinvestDividends: true,
    dividendsExempt: true,
    fee: 0,
    taxRule: "REGRESSIVE",
    flatTaxRate: 15,
  };
  switch (typeCode) {
    case "CDB":
      return { ...base, name: "CDB 100% CDI" };
    case "LC":
      return { ...base, name: "LC 110% CDI", rate: 110 };
    case "LCI_LCA":
      return { ...base, name: "LCI/LCA 90% CDI", rate: 90, taxRule: "EXEMPT", flatTaxRate: 5 };
    case "CRI_CRA":
      return { ...base, name: "CRI/CRA IPCA + 6%", model: "IPCA", rate: 6, taxRule: "EXEMPT", flatTaxRate: 5 };
    case "DEBENTURES":
      return { ...base, name: "Debênture IPCA + 7%", model: "IPCA", rate: 7 };
    case "TREASURY":
      return { ...base, name: "Tesouro IPCA+ 6,5%", model: "IPCA", rate: 6.5, fee: 0.2 };
    case "SAVINGS":
      return { ...base, name: "Poupança", model: "SAVINGS", rate: 0, taxRule: "EXEMPT" };
    case "STOCKS":
      return { ...base, name: "Ações", model: "VARIABLE", rate: 0, appreciation: 6, dividendYield: 6, taxRule: "FLAT", flatTaxRate: 15 };
    case "BDR":
      return { ...base, name: "BDRs", model: "VARIABLE", rate: 0, appreciation: 10, dividendYield: 1, dividendsExempt: false, taxRule: "FLAT", flatTaxRate: 15 };
    case "ETF":
      return { ...base, name: "ETF", model: "VARIABLE", rate: 0, appreciation: 10, dividendYield: 0, fee: 0.25, taxRule: "FLAT", flatTaxRate: 15 };
    case "FII":
      return { ...base, name: "FIIs", model: "VARIABLE", rate: 0, appreciation: 2, dividendYield: 10, taxRule: "FLAT", flatTaxRate: 20 };
    case "FIAGRO":
      return { ...base, name: "Fiagros", model: "VARIABLE", rate: 0, appreciation: 1, dividendYield: 12, taxRule: "FLAT", flatTaxRate: 20 };
    case "FUNDS":
      return { ...base, name: "Fundo multimercado", model: "CDI", rate: 110, fee: 1.5 };
    case "PENSION":
      return { ...base, name: "Previdência", model: "CDI", rate: 100, fee: 0.8, taxRule: "FLAT", flatTaxRate: 10 };
    case "CRYPTO":
      return { ...base, name: "Cripto", model: "VARIABLE", rate: 0, appreciation: 20, dividendYield: 0, taxRule: "FLAT", flatTaxRate: 15 };
    case "COE":
      return { ...base, name: "COE", model: "PREFIXADO", rate: 10 };
    case "INTERNATIONAL":
      return { ...base, name: "Exterior", model: "VARIABLE", rate: 0, appreciation: 10, dividendYield: 1.5, dividendsExempt: false, taxRule: "FLAT", flatTaxRate: 15 };
    case "OTHER":
    default:
      return { ...base, name: "Personalizado", model: "PREFIXADO", rate: 10 };
  }
}
