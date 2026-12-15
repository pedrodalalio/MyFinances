import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Plus, Trash2, Trophy } from "lucide-react";

import { api } from "@/utils/api";
import { queryKeys } from "@/lib/query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getInvestmentFamily,
  getInvestmentTypeLabel,
  INVESTMENT_GROUPS,
  INVESTMENT_TYPES,
} from "@/lib/investment-types";
import {
  defaultScenarioFor,
  simulateScenario,
  type SimAssumptions,
  type SimModel,
  type SimScenario,
  type TaxRule,
} from "@/lib/investment-simulation";
import { usePortfolioQuery } from "@/pages/investments/hooks/useInvestments";
import type { Investment } from "@/pages/investments/types";

const MAX_SCENARIOS = 8;

const COLORS = [
  "oklch(0.74 0.17 152)",
  "oklch(0.72 0.16 220)",
  "oklch(0.74 0.18 340)",
  "oklch(0.82 0.18 75)",
  "oklch(0.72 0.19 300)",
  "oklch(0.7 0.15 180)",
  "oklch(0.68 0.18 30)",
  "oklch(0.66 0.15 260)",
];

const MODEL_OPTIONS: { value: SimModel; label: string }[] = [
  { value: "CDI", label: "Pós-fixado (% do CDI)" },
  { value: "PREFIXADO", label: "Prefixado (% a.a.)" },
  { value: "IPCA", label: "IPCA + taxa" },
  { value: "SAVINGS", label: "Regra da poupança" },
  { value: "VARIABLE", label: "Renda variável" },
];

const TAX_OPTIONS: { value: TaxRule; label: string }[] = [
  { value: "REGRESSIVE", label: "Regressivo (22,5% a 15%)" },
  { value: "EXEMPT", label: "Isento" },
  { value: "FLAT", label: "Alíquota fixa" },
];

const DEFAULT_IPCA = 4.5;
const DEFAULT_CDI = 14.9;

const formatBRL = (value: number): string =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

const formatPct = (value: number | null, digits = 2): string =>
  value === null || !Number.isFinite(value)
    ? "—"
    : `${value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

const compactBRL = (value: number): string => {
  if (Math.abs(value) >= 1_000_000) return `R$${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `R$${(value / 1_000).toFixed(0)}k`;
  return `R$${value.toFixed(0)}`;
};

let nextId = 0;
const newId = () => `sc-${Date.now()}-${nextId++}`;

/**
 * Input numérico que guarda o texto enquanto o usuário digita ("6," ou "")
 * e só repassa número válido para fora.
 */
function NumberField({
  label,
  value,
  onChange,
  suffix,
  step = "0.01",
  min,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  step?: string;
  min?: number;
}) {
  const [text, setText] = useState(String(value));
  const lastValue = useRef(value);

  // Valor mudou por fora (troca de tipo, importar da carteira): ressincroniza
  useEffect(() => {
    if (value !== lastValue.current) {
      lastValue.current = value;
      setText(String(value));
    }
  }, [value]);

  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <div className="relative">
        <Input
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={text}
          className={suffix ? "pr-14" : undefined}
          onChange={(e) => {
            setText(e.target.value);
            const parsed = parseFloat(e.target.value.replace(",", "."));
            const next = Number.isFinite(parsed) ? parsed : 0;
            lastValue.current = next;
            onChange(next);
          }}
        />
        {suffix && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

function TypeSelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {INVESTMENT_GROUPS.map((group) => (
          <SelectGroup key={group}>
            <SelectLabel>{group}</SelectLabel>
            {INVESTMENT_TYPES.filter((def) => def.group === group).map((def) => (
              <SelectItem key={def.code} value={def.code}>
                {def.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Converte um investimento da carteira num cenário com a taxa dele */
function scenarioFromInvestment(inv: Investment): SimScenario {
  const scenario = defaultScenarioFor(inv.investment_type, newId());
  const typeLabel = getInvestmentTypeLabel(inv.investment_type, inv.category);
  scenario.name = inv.name || typeLabel;
  const rate = inv.interest_rate;
  if (rate == null || rate <= 0) return scenario;

  const family = getInvestmentFamily(inv.investment_type);
  if (family === "fixed") {
    const indexer = inv.category || (rate >= 50 ? "CDI" : "PREFIXADO");
    scenario.model = indexer === "IPCA" ? "IPCA" : indexer === "CDI" ? "CDI" : "PREFIXADO";
    scenario.rate = rate;
  } else if (family === "treasury") {
    const title = inv.category ?? "";
    if (title.startsWith("IPCA") || title === "RENDA_MAIS" || title === "EDUCA_MAIS") {
      scenario.model = "IPCA";
      scenario.rate = rate;
    } else if (title === "SELIC") {
      // Tesouro Selic: taxa cadastrada é o ágio sobre a Selic ≈ 100% do CDI
      scenario.model = "CDI";
      scenario.rate = 100;
    } else {
      scenario.model = "PREFIXADO";
      scenario.rate = rate;
    }
  } else if (scenario.model === "VARIABLE") {
    scenario.appreciation = rate;
  } else if (scenario.model !== "SAVINGS") {
    scenario.model = "PREFIXADO";
    scenario.rate = rate;
  }
  return scenario;
}

function ScenarioEditor({
  scenario,
  color,
  canRemove,
  onChange,
  onRemove,
}: {
  scenario: SimScenario;
  color: string;
  canRemove: boolean;
  onChange: (next: SimScenario) => void;
  onRemove: () => void;
}) {
  const set = <K extends keyof SimScenario>(key: K, value: SimScenario[K]) =>
    onChange({ ...scenario, [key]: value });

  const rateLabel =
    scenario.model === "CDI"
      ? "Taxa"
      : scenario.model === "IPCA"
        ? "IPCA +"
        : "Taxa";
  const rateSuffix = scenario.model === "CDI" ? "% CDI" : "% a.a.";

  return (
    <div className="space-y-3 rounded-lg border p-3" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Nome</Label>
          <Input value={scenario.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Tipo</Label>
          <TypeSelect
            value={scenario.typeCode}
            onChange={(code) => onChange(defaultScenarioFor(code, scenario.id))}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Como rende</Label>
          <Select value={scenario.model} onValueChange={(v) => set("model", v as SimModel)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODEL_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive"
          disabled={!canRemove}
          onClick={onRemove}
          title="Remover cenário"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        {(scenario.model === "CDI" || scenario.model === "PREFIXADO" || scenario.model === "IPCA") && (
          <NumberField
            label={rateLabel}
            value={scenario.rate}
            suffix={rateSuffix}
            onChange={(v) => set("rate", v)}
          />
        )}
        {scenario.model === "VARIABLE" && (
          <>
            <NumberField
              label="Valorização esperada"
              value={scenario.appreciation}
              suffix="% a.a."
              onChange={(v) => set("appreciation", v)}
            />
            <NumberField
              label="Dividend yield"
              value={scenario.dividendYield}
              suffix="% a.a."
              min={0}
              onChange={(v) => set("dividendYield", v)}
            />
          </>
        )}
        <NumberField
          label="Custos (adm./custódia)"
          value={scenario.fee}
          suffix="% a.a."
          min={0}
          onChange={(v) => set("fee", v)}
        />
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            {scenario.model === "VARIABLE" ? "IR sobre o ganho na venda" : "Imposto de renda"}
          </Label>
          <Select value={scenario.taxRule} onValueChange={(v) => set("taxRule", v as TaxRule)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TAX_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {(scenario.taxRule === "FLAT" ||
          (scenario.model === "VARIABLE" && !scenario.dividendsExempt)) && (
          <NumberField
            label="Alíquota"
            value={scenario.flatTaxRate}
            suffix="%"
            min={0}
            onChange={(v) => set("flatTaxRate", v)}
          />
        )}
      </div>

      {scenario.model === "VARIABLE" && scenario.dividendYield > 0 && (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={scenario.reinvestDividends}
              onCheckedChange={(v) => set("reinvestDividends", v)}
            />
            Reinvestir proventos
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={scenario.dividendsExempt}
              onCheckedChange={(v) => set("dividendsExempt", v)}
            />
            Proventos isentos de IR
          </label>
        </div>
      )}
    </div>
  );
}

const ChartTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: number;
}) => {
  if (!active || !payload?.length) return null;
  const month = label ?? 0;
  const years = Math.floor(month / 12);
  const rest = month % 12;
  const when = years > 0 ? `${years}a${rest ? ` ${rest}m` : ""}` : `${rest}m`;
  return (
    <div className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs shadow-md">
      <p className="mb-1 font-medium">Mês {month} ({when})</p>
      {[...payload]
        .sort((a, b) => b.value - a.value)
        .map((entry) => (
          <p key={entry.name} className="flex items-center gap-1.5">
            <span className="inline-block size-2 rounded-full" style={{ background: entry.color }} />
            <span className="text-muted-foreground">{entry.name}:</span>
            <span className="font-medium">{formatBRL(entry.value)}</span>
          </p>
        ))}
    </div>
  );
};

export const InvestmentSimulator = () => {
  const [initial, setInitial] = useState(10000);
  const [monthly, setMonthly] = useState(1000);
  const [years, setYears] = useState(5);
  const [cdi, setCdi] = useState(DEFAULT_CDI);
  const [ipca, setIpca] = useState(DEFAULT_IPCA);
  const [newType, setNewType] = useState("CDB");
  const [scenarios, setScenarios] = useState<SimScenario[]>(() =>
    ["CDB", "LCI_LCA", "TREASURY", "FII"].map((code) => defaultScenarioFor(code, newId())),
  );

  // CDI realizado nos últimos 12 meses como ponto de partida
  const cdiQuery = useQuery<{ annualRate: number; asOf: string }>({
    queryKey: queryKeys.cdiRate,
    queryFn: async () => (await api.get("/investments/cdi-rate")).data,
    staleTime: 60 * 60_000,
  });
  const cdiInitialized = useRef(false);
  useEffect(() => {
    if (cdiInitialized.current || !cdiQuery.data) return;
    cdiInitialized.current = true;
    setCdi(Math.round(cdiQuery.data.annualRate * 100) / 100);
  }, [cdiQuery.data]);

  const portfolioQuery = usePortfolioQuery();
  const portfolioOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Investment[] = [];
    for (const inv of portfolioQuery.data?.allInvestments ?? []) {
      if (inv.status !== "ACTIVE") continue;
      const key = `${inv.name}_${inv.interest_rate ?? ""}_${inv.investment_type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push(inv);
    }
    return options.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [portfolioQuery.data]);

  const assumptions: SimAssumptions = useMemo(
    () => ({
      initial: Math.max(0, initial),
      monthly: Math.max(0, monthly),
      months: Math.max(1, Math.round(years * 12)),
      cdi,
      ipca,
    }),
    [initial, monthly, years, cdi, ipca],
  );

  const results = useMemo(
    () => scenarios.map((scenario) => ({ scenario, result: simulateScenario(scenario, assumptions) })),
    [scenarios, assumptions],
  );

  const ranked = useMemo(
    () => [...results].sort((a, b) => b.result.summary.net - a.result.summary.net),
    [results],
  );
  const bestId = ranked[0]?.scenario.id;

  const colorOf = (id: string) => COLORS[scenarios.findIndex((s) => s.id === id) % COLORS.length];
  const labelOf = (s: SimScenario, i: number) => s.name.trim() || `Cenário ${i + 1}`;

  // Pontos do gráfico: no máximo ~120 para não pesar em prazos longos
  const chartData = useMemo(() => {
    const months = assumptions.months;
    const stride = Math.max(1, Math.ceil(months / 120));
    const rows: Array<Record<string, number>> = [];
    for (let m = 1; m <= months; m++) {
      if (m % stride !== 0 && m !== months && m !== 1) continue;
      const row: Record<string, number> = { month: m };
      results.forEach(({ scenario, result }) => {
        row[scenario.id] = result.points[m - 1]?.net ?? 0;
      });
      row.__contributed = results[0]?.result.points[m - 1]?.contributed ?? 0;
      rows.push(row);
    }
    return rows;
  }, [results, assumptions.months]);

  // Marcas do eixo: anos inteiros (ou a cada 3 meses em prazos curtos)
  const xTicks = useMemo(() => {
    const months = assumptions.months;
    const step = months > 24 ? 12 * Math.max(1, Math.ceil(months / 12 / 12)) : 3;
    const ticks: number[] = [];
    for (let m = step; m <= months; m += step) ticks.push(m);
    return ticks;
  }, [assumptions.months]);

  const addScenario = (scenario: SimScenario) =>
    setScenarios((prev) => (prev.length >= MAX_SCENARIOS ? prev : [...prev, scenario]));

  const updateScenario = (next: SimScenario) =>
    setScenarios((prev) => prev.map((s) => (s.id === next.id ? next : s)));

  const removeScenario = (id: string) => setScenarios((prev) => prev.filter((s) => s.id !== id));

  const full = scenarios.length >= MAX_SCENARIOS;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Premissas</CardTitle>
          <p className="text-sm text-muted-foreground">
            Valem para todos os cenários. O aporte mensal entra todo mês, a partir do primeiro.
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 grid-cols-2 md:grid-cols-5">
            <NumberField label="Valor inicial" value={initial} suffix="R$" step="100" min={0} onChange={setInitial} />
            <NumberField label="Aporte mensal" value={monthly} suffix="R$" step="50" min={0} onChange={setMonthly} />
            <NumberField label="Prazo" value={years} suffix="anos" step="1" min={1} onChange={setYears} />
            <div>
              <NumberField label="CDI projetado" value={cdi} suffix="% a.a." onChange={setCdi} />
              {cdiQuery.data && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Últimos 12 meses: {formatPct(cdiQuery.data.annualRate)}
                </p>
              )}
            </div>
            <NumberField label="IPCA projetado" value={ipca} suffix="% a.a." onChange={setIpca} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Cenários</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-48">
                <TypeSelect value={newType} onChange={setNewType} />
              </div>
              <Button
                variant="outline"
                disabled={full}
                onClick={() => addScenario(defaultScenarioFor(newType, newId()))}
              >
                <Plus className="mr-2 h-4 w-4" />
                Adicionar
              </Button>
              {portfolioOptions.length > 0 && (
                <Select
                  value=""
                  onValueChange={(id) => {
                    const inv = portfolioOptions.find((item) => item.id === id);
                    if (inv) addScenario(scenarioFromInvestment(inv));
                  }}
                  disabled={full}
                >
                  <SelectTrigger className="w-52">
                    <SelectValue placeholder="Da minha carteira..." />
                  </SelectTrigger>
                  <SelectContent>
                    {portfolioOptions.map((inv) => (
                      <SelectItem key={inv.id} value={inv.id}>
                        {inv.name} · {getInvestmentTypeLabel(inv.investment_type, inv.category)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Compare até {MAX_SCENARIOS} investimentos. Trocar o tipo carrega valores típicos, que você
            pode ajustar.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {scenarios.map((scenario) => (
            <ScenarioEditor
              key={scenario.id}
              scenario={scenario}
              color={colorOf(scenario.id)}
              canRemove={scenarios.length > 1}
              onChange={updateScenario}
              onRemove={() => removeScenario(scenario.id)}
            />
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Resultado em {years} {years === 1 ? "ano" : "anos"}</CardTitle>
          <p className="text-sm text-muted-foreground">
            Valores líquidos, como se resgatasse tudo no fim. Total aportado:{" "}
            <span className="font-medium text-foreground">
              {formatBRL(ranked[0]?.result.summary.contributed ?? 0)}
            </span>
          </p>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="p-2 text-left font-medium">Cenário</th>
                  <th className="p-2 text-right font-medium">Bruto</th>
                  <th className="p-2 text-right font-medium">IR</th>
                  <th className="p-2 text-right font-medium">Líquido</th>
                  <th className="p-2 text-right font-medium">Ganho líquido</th>
                  <th className="p-2 text-right font-medium">Rent. líq. a.a.</th>
                  <th className="p-2 text-right font-medium" title="Comparado a um CDB 100% do CDI com os mesmos aportes, já com IR">
                    % do CDI líq.
                  </th>
                  <th className="p-2 text-right font-medium" title="Valor líquido em reais de hoje, descontando o IPCA projetado">
                    Em reais de hoje
                  </th>
                </tr>
              </thead>
              <tbody>
                {ranked.map(({ scenario, result }) => {
                  const s = result.summary;
                  const index = scenarios.findIndex((item) => item.id === scenario.id);
                  return (
                    <tr key={scenario.id} className="border-b last:border-0">
                      <td className="p-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: colorOf(scenario.id) }} />
                          <span className="font-medium">{labelOf(scenario, index)}</span>
                          {scenario.id === bestId && ranked.length > 1 && (
                            <Badge className="gap-1 text-[10px]">
                              <Trophy className="h-3 w-3" />
                              Melhor
                            </Badge>
                          )}
                        </div>
                        {s.dividendsPaid > 0 && (
                          <p className="ml-4.5 text-xs text-muted-foreground">
                            inclui {formatBRL(s.dividendsPaid)} de proventos recebidos
                          </p>
                        )}
                      </td>
                      <td className="p-2 text-right">{formatBRL(s.gross + s.dividendsPaid)}</td>
                      <td className="p-2 text-right text-muted-foreground">
                        {s.tax > 0 ? `− ${formatBRL(s.tax)}` : "isento"}
                      </td>
                      <td className="p-2 text-right font-semibold">{formatBRL(s.net)}</td>
                      <td className={`p-2 text-right ${s.netGain >= 0 ? "text-success" : "text-destructive"}`}>
                        {formatBRL(s.netGain)}
                      </td>
                      <td className="p-2 text-right">{formatPct(s.annualNetPct)}</td>
                      <td className="p-2 text-right">{formatPct(s.percentOfCdi, 0)}</td>
                      <td className="p-2 text-right text-muted-foreground">{formatBRL(s.realNet)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Evolução do valor líquido</CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
              <XAxis
                dataKey="month"
                type="number"
                domain={[1, assumptions.months]}
                ticks={xTicks}
                tick={{ fontSize: 12 }}
                tickFormatter={(m: number) => (assumptions.months > 24 ? `${m / 12}a` : `${m}m`)}
                className="text-muted-foreground"
              />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={compactBRL} width={72} className="text-muted-foreground" />
              <Tooltip content={<ChartTooltip />} />
              <Legend />
              {scenarios.map((scenario, i) => (
                <Line
                  key={scenario.id}
                  type="monotone"
                  dataKey={scenario.id}
                  name={labelOf(scenario, i)}
                  stroke={colorOf(scenario.id)}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
              <Line
                type="monotone"
                dataKey="__contributed"
                name="Total aportado"
                stroke="var(--muted-foreground)"
                strokeWidth={1.5}
                strokeDasharray="5 5"
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
          <p className="mt-3 text-xs text-muted-foreground">
            Simulação com taxas constantes — não é recomendação. IR da renda fixa pela tabela
            regressiva aplicada a cada aporte pelo seu prazo; renda variável paga IR só sobre o
            ganho na venda. Poupança segue a regra atual (0,5% a.m. com Selic acima de 8,5%). Não
            considera come-cotas, IOF, TR nem isenções por volume de venda. LCI/LCA/CRI/CRA
            emitidas a partir de 2027 têm IR de 5%: use "Alíquota fixa" para simular.
          </p>
        </CardContent>
      </Card>
    </div>
  );
};
