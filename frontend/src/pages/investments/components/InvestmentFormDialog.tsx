import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

import {
  INVESTMENT_FORM_DEFAULTS,
  investmentFormSchema,
  type Investment,
  type InvestmentFormValues,
} from "../types";
import {
  useCreateInvestmentMutation,
  usePortfolioQuery,
  useUpdateInvestmentMutation,
} from "../hooks/useInvestments";
import {
  FIXED_INCOME_INDEXERS,
  getInvestmentFamily,
  getInvestmentTypeDef,
  INVESTMENT_GROUPS,
  INVESTMENT_TYPES,
  type InvestmentFamily,
} from "@/lib/investment-types";

interface InvestmentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Investimento em edição (null = criação)
  editing: Investment | null;
  // Valores pré-preenchidos para criação (fluxo de reinvestimento / importação)
  prefill: Partial<InvestmentFormValues> | null;
  // Chamado após uma criação bem-sucedida (não dispara em edição). Recebe os
  // valores enviados — usado pelo fluxo de importação para somar a alocação.
  onCreated?: (values: InvestmentFormValues) => void;
}

// `category` só tem significado em renda fixa (indexador), Tesouro (título) e
// tipo personalizado (nome do tipo). Nos demais, vai vazio para não deixar
// lixo de um tipo anterior.
const sanitizeCategory = (type: string, category?: string): string => {
  const family = getInvestmentFamily(type);
  if (type === "OTHER" || family === "fixed" || family === "treasury") {
    return category?.trim() ?? "";
  }
  return "";
};

// Converte os campos texto do formulário no corpo esperado pelo backend
const buildRequestBody = (values: InvestmentFormValues) => ({
  name: values.name,
  description: values.description,
  amount: parseFloat(values.amount),
  net_value: values.net_value ? parseFloat(values.net_value) : undefined,
  gross_yield: values.gross_yield ? parseFloat(values.gross_yield) : undefined,
  investment_type: values.investment_type,
  category: sanitizeCategory(values.investment_type, values.category),
  date: values.date || undefined,
  purchase_date: values.purchase_date || undefined,
  maturity_date: values.maturity_date || undefined,
  interest_rate: values.interest_rate ? parseFloat(values.interest_rate) : undefined,
  quantity: values.quantity ? parseFloat(values.quantity) : undefined,
  broker: values.broker || undefined,
  ticker: values.ticker || undefined,
  dividend_yield: values.dividend_yield ? parseFloat(values.dividend_yield) : undefined,
  is_reserve: values.is_reserve ?? false,
  notes: values.notes || undefined,
});

const valuesFromInvestment = (investment: Investment): InvestmentFormValues => ({
  name: investment.name,
  description: investment.description || "",
  amount: investment.amount.toString(),
  initial_investment: investment.initial_investment?.toString() || "",
  net_value: investment.net_value?.toString() || "",
  gross_yield: investment.gross_yield?.toString() || "",
  investment_type: investment.investment_type as InvestmentFormValues["investment_type"],
  category: investment.category || "",
  date: investment.date ? investment.date.split("T")[0] : "",
  purchase_date: investment.purchase_date ? investment.purchase_date.split("T")[0] : "",
  maturity_date: investment.maturity_date ? investment.maturity_date.split("T")[0] : "",
  interest_rate: investment.interest_rate?.toString() || "",
  quantity: investment.quantity?.toString() || "",
  broker: investment.broker || "",
  ticker: investment.ticker || "",
  dividend_yield: investment.dividend_yield?.toString() || "",
  is_reserve: investment.is_reserve ?? false,
  notes: investment.notes || "",
});

// O que `category` significa em cada família: indexador (renda fixa), título
// (Tesouro) ou o nome do tipo personalizado (OTHER). Ao trocar de tipo, só
// mantém o valor se o significado continua o mesmo.
const categoryMeaning = (type: string, family: InvestmentFamily): string =>
  type === "OTHER" ? "custom" : family === "fixed" ? "indexer" : family === "treasury" ? "treasury" : "none";

export function InvestmentFormDialog({
  open,
  onOpenChange,
  editing,
  prefill,
  onCreated,
}: InvestmentFormDialogProps) {
  const [selectedInvestmentType, setSelectedInvestmentType] = useState<string>("CDB");
  const createMutation = useCreateInvestmentMutation();
  const updateMutation = useUpdateInvestmentMutation();
  const portfolioQuery = usePortfolioQuery();
  const loading = createMutation.isPending || updateMutation.isPending;

  const family = getInvestmentFamily(selectedInvestmentType);
  const typeDef = getInvestmentTypeDef(selectedInvestmentType);
  const isCustom = selectedInvestmentType === "OTHER";

  // Nomes de tipos personalizados já usados, para sugerir no campo
  const customTypeSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const inv of portfolioQuery.data?.allInvestments ?? []) {
      if (inv.investment_type === "OTHER" && inv.category?.trim()) {
        names.add(inv.category.trim());
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [portfolioQuery.data]);

  const form = useForm<InvestmentFormValues>({
    resolver: zodResolver(investmentFormSchema),
    defaultValues: INVESTMENT_FORM_DEFAULTS,
  });

  const indexer = form.watch("category");

  // Repovoa o formulário sempre que o diálogo abre (criação, edição ou reinvestimento)
  useEffect(() => {
    if (!open) return;
    const values = editing
      ? valuesFromInvestment(editing)
      : { ...INVESTMENT_FORM_DEFAULTS, ...(prefill ?? {}) };
    // Renda fixa nova começa em "% do CDI", o caso mais comum
    if (!editing && getInvestmentFamily(values.investment_type) === "fixed" && !values.category) {
      values.category = "CDI";
    }
    setSelectedInvestmentType(values.investment_type);
    form.reset(values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, prefill]);

  const handleTypeChange = (value: string) => {
    const previous = selectedInvestmentType;
    setSelectedInvestmentType(value);
    const prevMeaning = categoryMeaning(previous, getInvestmentFamily(previous));
    const nextMeaning = categoryMeaning(value, getInvestmentFamily(value));
    if (prevMeaning !== nextMeaning) {
      form.setValue("category", nextMeaning === "indexer" ? "CDI" : "");
    }
  };

  const onSubmit = async (values: InvestmentFormValues) => {
    const body = buildRequestBody(values);
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, body });
      } else {
        await createMutation.mutateAsync(body);
        onCreated?.(values);
      }
      onOpenChange(false);
      form.reset(INVESTMENT_FORM_DEFAULTS);
    } catch {
      // erro já tratado com toast no onError da mutation
    }
  };

  // Campos reutilizados entre as famílias
  const textField = (
    name: "broker" | "ticker",
    label: string,
    placeholder: string,
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input placeholder={placeholder} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const numberField = (
    name: "interest_rate" | "quantity" | "gross_yield" | "net_value",
    label: string,
    placeholder: string,
    step = "0.01",
  ) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input type="number" step={step} placeholder={placeholder} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const dateField = (name: "purchase_date" | "maturity_date", label: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input type="date" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const currentValueFields = (
    <div className="grid grid-cols-2 gap-4">
      {numberField("gross_yield", "Valor Bruto Atual (opcional)", "Ex: 5250,00")}
      {numberField("net_value", "Valor Líquido Atual (opcional)", "Ex: 4980,00")}
    </div>
  );

  const indexerDef = FIXED_INCOME_INDEXERS.find((item) => item.value === indexer);
  const sectionTitle = isCustom ? "Informações do investimento" : `Informações — ${typeDef?.label ?? "investimento"}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar" : "Novo"} Investimento</DialogTitle>
          <DialogDescription>
            {editing
              ? "Edite as informações do investimento"
              : "Adicione um novo investimento ao seu portfolio"}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome do Investimento</FormLabel>
                    <FormControl>
                      <Input placeholder={typeDef?.namePlaceholder ?? "Ex: CDB Inter 110% CDI"} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="investment_type"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tipo</FormLabel>
                    <Select
                      onValueChange={(value) => {
                        field.onChange(value);
                        handleTypeChange(value);
                      }}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Selecione o tipo" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {INVESTMENT_GROUPS.map((group) => (
                          <SelectGroup key={group}>
                            <SelectLabel>{group}</SelectLabel>
                            {INVESTMENT_TYPES.filter((def) => def.group === group).map((def) => (
                              <SelectItem key={def.code} value={def.code}>
                                {def.code === "OTHER" ? "Personalizado (criar tipo)" : def.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {isCustom && (
              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Nome do tipo</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Ex: Consórcio, Ouro, CPR, Previdência privada..."
                        list="custom-investment-types"
                        {...field}
                      />
                    </FormControl>
                    <datalist id="custom-investment-types">
                      {customTypeSuggestions.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                    <p className="text-xs text-muted-foreground">
                      Vira um tipo próprio no portfólio. Use o mesmo nome para agrupar.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <div className="grid grid-cols-1 gap-4">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {family === "unit" ? "Preço por Cota/Ação (R$)" : "Valor Investido"}
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder={family === "unit" ? "Ex: 9.69" : "1000,00"}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {/* Campos dinâmicos baseados na família do tipo */}
            {family === "fixed" && (
              <div className="border-t pt-4 space-y-4">
                <h4 className="font-medium mb-3">{sectionTitle}</h4>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Indexador</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || undefined}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Selecione" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {FIXED_INCOME_INDEXERS.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {numberField(
                    "interest_rate",
                    indexer === "CDI" ? "Taxa (% do CDI)" : indexer === "IPCA" ? "Taxa (IPCA + % a.a.)" : "Taxa (% a.a.)",
                    indexerDef?.ratePlaceholder ?? "Ex: 110",
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {textField("broker", "Banco/Corretora", "Ex: Inter, XP, BTG...")}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {dateField("purchase_date", "Data de Aplicação")}
                  {dateField("maturity_date", "Data de Vencimento")}
                </div>
                {currentValueFields}
              </div>
            )}

            {family === "treasury" && (
              <div className="border-t pt-4 space-y-4">
                <h4 className="font-medium mb-3">Informações do Tesouro Direto</h4>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tipo de Título</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Selecione o título" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="SELIC">Tesouro Selic</SelectItem>
                            <SelectItem value="PREFIXADO">Tesouro Prefixado</SelectItem>
                            <SelectItem value="IPCA">Tesouro IPCA+</SelectItem>
                            <SelectItem value="IPCA_SEMESTRAL">
                              Tesouro IPCA+ com Juros Semestrais
                            </SelectItem>
                            <SelectItem value="PREFIXADO_SEMESTRAL">
                              Tesouro Prefixado com Juros Semestrais
                            </SelectItem>
                            <SelectItem value="RENDA_MAIS">Tesouro RendA+</SelectItem>
                            <SelectItem value="EDUCA_MAIS">Tesouro Educa+</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {numberField("interest_rate", "Taxa (% a.a.)", "Ex: 12,50")}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {dateField("purchase_date", "Data de Compra")}
                  {dateField("maturity_date", "Data de Vencimento")}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {numberField("quantity", "Quantidade de Títulos", "Ex: 0.5", "0.001")}
                </div>
              </div>
            )}

            {family === "unit" && (
              <div className="border-t pt-4 space-y-4">
                <h4 className="font-medium mb-3">{sectionTitle}</h4>
                <div className="grid grid-cols-2 gap-4">
                  {textField("ticker", "Ticker", typeDef?.tickerPlaceholder ?? "Ex: PETR4")}
                  {textField("broker", "Corretora", "Ex: Inter, XP, BTG...")}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  {numberField("quantity", "Quantidade", "Ex: 10", "any")}
                  {dateField("purchase_date", "Data da Compra")}
                </div>
              </div>
            )}

            {family === "generic" && (
              <div className="border-t pt-4 space-y-4">
                <h4 className="font-medium mb-3">{sectionTitle}</h4>
                <div className="grid grid-cols-2 gap-4">
                  {textField("broker", "Instituição/Corretora", "Ex: Inter, XP, Binance...")}
                  {numberField(
                    "interest_rate",
                    selectedInvestmentType === "SAVINGS"
                      ? "Rentabilidade (% a.a., opcional)"
                      : "Rentabilidade esperada (% a.a., opcional)",
                    "Ex: 10",
                  )}
                </div>
                {typeDef?.tickerPlaceholder && (
                  <div className="grid grid-cols-2 gap-4">
                    {textField("ticker", "Ticker/código (opcional)", typeDef.tickerPlaceholder)}
                    {numberField("quantity", "Quantidade (opcional)", "Ex: 0.015", "any")}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4">
                  {dateField("purchase_date", "Data de Aplicação")}
                  {selectedInvestmentType !== "SAVINGS" &&
                    selectedInvestmentType !== "CRYPTO" &&
                    dateField("maturity_date", "Vencimento (opcional)")}
                </div>
                {currentValueFields}
              </div>
            )}

            <FormField
              control={form.control}
              name="is_reserve"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                  <div className="space-y-0.5 pr-4">
                    <FormLabel>Liquidez diária / reserva</FormLabel>
                    <p className="text-xs text-muted-foreground">
                      Dinheiro que pode ser resgatado a qualquer momento (ex.:
                      CDB de liquidez diária). Só marca a posição no portfólio —
                      o aporte sai do saldo do mês igual a qualquer outro.
                    </p>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value ?? false}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Observações sobre o investimento..."
                      className="min-h-[60px]"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? "Salvando..." : editing ? "Atualizar" : "Criar"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
