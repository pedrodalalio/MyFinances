import { z } from "zod";

import {
  getInvestmentTypeLabel,
  INVESTMENT_TYPE_CODES,
  isUnitPricedType,
} from "@/lib/investment-types";

export { getInvestmentTypeLabel, isUnitPricedType };

// Schema do formulário de criação/edição de investimentos
export const investmentFormSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório"),
  description: z.string().optional(),
  amount: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
    message: "Valor mensal deve ser um número positivo",
  }),
  initial_investment: z
    .string()
    .optional()
    .refine((val) => val === "" || (!isNaN(Number(val)) && Number(val) > 0), {
      message: "Valor investido deve ser um número positivo",
    }),
  net_value: z
    .string()
    .optional()
    .refine((val) => !val || (!isNaN(Number(val)) && Number(val) >= 0), {
      message: "Valor líquido deve ser um número positivo",
    }),
  gross_yield: z
    .string()
    .optional()
    .refine((val) => val === "" || (!isNaN(Number(val)) && Number(val) > 0), {
      message: "Valor atual deve ser um número positivo",
    }),
  investment_type: z.enum(INVESTMENT_TYPE_CODES, {
    message: "Tipo de investimento é obrigatório",
  }),
  category: z.string().optional(),
  date: z.string().optional(),
  purchase_date: z.string().optional(),
  maturity_date: z.string().optional(),
  interest_rate: z.string().optional(),
  quantity: z.string().optional(),
  broker: z.string().optional(),
  ticker: z.string().optional(),
  dividend_yield: z.string().optional(),
  is_reserve: z.boolean().optional(),
  notes: z.string().optional(),
}).superRefine((values, ctx) => {
  // Tipo personalizado: o nome do tipo fica em `category`
  if (values.investment_type === "OTHER" && !values.category?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["category"],
      message: "Dê um nome ao tipo (ex: Consórcio, Ouro)",
    });
  }
  // Cotados: sem quantidade o valor investido vira só o preço de uma cota
  if (isUnitPricedType(values.investment_type)) {
    const qty = Number(values.quantity);
    if (!values.quantity || isNaN(qty) || qty <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message: "Informe a quantidade",
      });
    }
  }
});

export type InvestmentFormValues = z.infer<typeof investmentFormSchema>;

export const INVESTMENT_FORM_DEFAULTS: InvestmentFormValues = {
  name: "",
  description: "",
  amount: "",
  initial_investment: "",
  net_value: "",
  gross_yield: "",
  investment_type: "CDB",
  category: "",
  date: "",
  purchase_date: "",
  maturity_date: "",
  interest_rate: "",
  quantity: "",
  broker: "",
  ticker: "",
  dividend_yield: "",
  is_reserve: false,
  notes: "",
};

export interface Investment {
  id: string;
  name: string;
  description?: string;
  amount: number;
  initial_investment?: number;
  net_value?: number;
  gross_yield?: number;
  investment_type: string;
  purpose: string;
  category?: string;
  date: string;
  purchase_date?: string;
  maturity_date?: string;
  interest_rate?: number;
  quantity?: number;
  broker?: string;
  ticker?: string;
  dividend_yield?: number;
  status: string;
  is_reserve?: boolean;
  notes?: string;
  updated_at?: string;
}

export interface MaturedInvestment {
  id: string;
  name: string;
  description: string | null;
  investment_type: string;
  category: string | null;
  amount: number;
  gross_yield: number | null;
  net_value: number | null;
  interest_rate: number | null;
  quantity: number | null;
  broker: string | null;
  ticker: string | null;
  purchase_date: string | null;
  maturity_date: string | null;
  is_reserve: boolean;
}

// Forma mínima que o dialog de resgate consome — atende tanto um item da
// listagem do portfólio (Investment) quanto um vencido pendente
// (MaturedInvestment), sem forçar os dois tipos a convergirem.
export interface RedeemTarget {
  id: string;
  name: string;
  investment_type: string;
  amount: number;
  quantity?: number | null;
  gross_yield?: number | null;
  net_value?: number | null;
  maturity_date?: string | null;
  is_reserve?: boolean;
  // Usados só para pré-preencher o cadastro no fluxo de reinvestimento
  description?: string | null;
  category?: string | null;
  interest_rate?: number | null;
  broker?: string | null;
  ticker?: string | null;
}

// Resumo do que o backend fez no resgate (usado no toast de confirmação)
export interface RedeemOutcome {
  partial: boolean;
  redeemedValue: number;
  principalWithdrawn: number;
  yieldWithdrawn: number;
  incomeAmount: number;
  remainingAmount: number;
  remainingNetValue: number;
}

// Resgate parcial só faz sentido onde o valor aplicado é um montante único.
// Tipos cotados (ações, BDR, ETF, FII, Fiagro) são precificados por cota: sair
// de parte da posição é vender cotas, não sacar um valor.
export const supportsPartialRedeem = (investmentType: string): boolean =>
  !isUnitPricedType(investmentType);

export interface InvestmentYieldUpdate {
  gross_yield: string;
  net_value: string;
}

export interface YieldChange {
  id: string;
  name: string;
  type: string;
  previousGrossYield: number;
  newGrossYield: number;
  grossYieldDiff: number;
  grossYieldDiffPercent: number;
  previousNetValue: number;
  newNetValue: number;
  netValueDiff: number;
  netValueDiffPercent: number;
}

export interface Portfolio {
  summary: {
    totalInvested: number;
    currentValue: number;
    netValue: number;
    totalReturn: number;
    returnPercentage: number;
    lastUpdated: string;
  };
  allInvestments: Investment[];
}

export interface InvestmentHistoryEntry {
  date: string;
  grossYield: number;
  netValue: number | null;
}

export interface InvestmentHistory {
  id: string;
  history: InvestmentHistoryEntry[];
}

export interface CdiComparisonPoint {
  date: string;
  actual: number;
  cdi: number;
  invested: number;
}

export interface CdiComparisonSummary {
  totalInvested: number;
  currentValue: number;
  cdiValue: number;
  actualReturn: number;
  cdiReturn: number;
  actualReturnPct: number;
  cdiReturnPct: number;
  percentOfCdi: number | null;
}

export interface CdiComparison {
  series: CdiComparisonPoint[];
  summary: CdiComparisonSummary | null;
  // Itens de renda fixa isolados por valor atual < aplicado (resgate mal registrado)
  flaggedCount?: number;
}

export type PeriodPreset = "30d" | "3m" | "6m" | "1y" | "all";

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  "30d": "Últimos 30 dias",
  "3m": "Últimos 3 meses",
  "6m": "Últimos 6 meses",
  "1y": "Último ano",
  all: "Desde o início",
};

export const formatCurrency = (value: number): string => {
  return (Math.round(value * 100) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
};

export const getTreasuryCategoryLabel = (category: string): string => {
  const labels: Record<string, string> = {
    SELIC: "Tesouro Selic",
    PREFIXADO: "Tesouro Prefixado",
    IPCA: "Tesouro IPCA+",
    IPCA_SEMESTRAL: "Tesouro IPCA+ com Juros Semestrais",
    PREFIXADO_SEMESTRAL: "Tesouro Prefixado com Juros Semestrais",
    RENDA_MAIS: "Tesouro RendA+",
    EDUCA_MAIS: "Tesouro Educa+",
  };
  return labels[category] || category;
};

// Tipos cotados: valor efetivo = preço da cota × quantidade
export const getEffectiveAmount = (inv: {
  amount: number;
  quantity?: number | null;
  investment_type: string;
}): number => {
  if (isUnitPricedType(inv.investment_type) && inv.quantity) {
    return inv.amount * inv.quantity;
  }
  return inv.amount;
};
