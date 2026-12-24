"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import PageHeader from "@/components/PageHeader";
import SplashScreen from "@/components/SplashScreen";
import {
  buildMonthlyPaymentItems,
  cancelCustomerPayment,
  computePaymentSummary,
  confirmCustomerPayment,
  CustomerPaymentViewItem,
  fetchMonthlyPayments,
  filterAndSortPaymentItems,
  formatPeriodoLabel,
  formatPeriodoReferencia,
  getBrazilCurrentYearMonth,
  getBrazilTodayString,
  MONTH_NAMES_PT,
  MonthlyPaymentsResponse,
  PaymentChargeTypeFilter,
  PaymentSortOrder,
  PaymentStatusFilter,
  sendPaymentWhatsApp,
  stepPeriodo,
} from "@/services/payments";
import { PaymentSummaryCards } from "./components/PaymentSummaryCards";
import { PaymentClientCard } from "./components/PaymentClientCard";
import { ConfirmPaymentModal } from "./components/ConfirmPaymentModal";
import { CancelPaymentModal } from "./components/CancelPaymentModal";
import { WhatsAppBillingModal } from "./components/WhatsAppBillingModal";
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Filter,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";

export default function ControlePagamentosPage() {
  const router = useRouter();
  const initialPeriod = useMemo(() => getBrazilCurrentYearMonth(), []);

  const [authorized, setAuthorized] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  // Período selecionado (mês e ano)
  const [refYear, setRefYear] = useState(initialPeriod.year);
  const [refMonth, setRefMonth] = useState(initialPeriod.month);

  // Dados carregados do período
  const [payload, setPayload] = useState<MonthlyPaymentsResponse | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filtros e ordenação
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<PaymentStatusFilter>("todos");
  const [chargeTypeFilter, setChargeTypeFilter] =
    useState<PaymentChargeTypeFilter>("todos");
  const [sortOrder, setSortOrder] =
    useState<PaymentSortOrder>("vencimento_asc");

  // Modais
  const [confirmTarget, setConfirmTarget] =
    useState<CustomerPaymentViewItem | null>(null);
  const [cancelTarget, setCancelTarget] =
    useState<CustomerPaymentViewItem | null>(null);
  const [whatsappTarget, setWhatsappTarget] =
    useState<CustomerPaymentViewItem | null>(null);

  const periodo = useMemo(
    () => formatPeriodoReferencia(refYear, refMonth),
    [refYear, refMonth]
  );

  const isCurrentMonth =
    refYear === initialPeriod.year && refMonth === initialPeriod.month;

  const yearOptions = useMemo(() => {
    const base = initialPeriod.year;
    return Array.from(
      new Set([base - 2, base - 1, base, base + 1, refYear])
    ).sort((a, b) => a - b);
  }, [initialPeriod.year, refYear]);

  // ── Verificação de autenticação e permissão (somente Dono/Admin) ───────────
  useEffect(() => {
    let active = true;

    async function verifyAccess() {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (!active) return;

      if (userError || !user) {
        router.replace("/login");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("company_id, roles(name)")
        .eq("id", user.id)
        .single();

      if (!active) return;

      if (profileError || !profile) {
        setAuthError("Não foi possível carregar o perfil do usuário.");
        setLoadingData(false);
        return;
      }

      const rawRoles = profile.roles as
        | { name?: string }
        | Array<{ name?: string }>
        | null;
      const roleName = Array.isArray(rawRoles)
        ? rawRoles[0]?.name || ""
        : rawRoles?.name || "";
      const role = roleName.toLowerCase();

      if (role === "funcionario" || (!role.startsWith("dono") && !role.startsWith("admin"))) {
        router.replace("/funcionario");
        return;
      }

      if (!profile.company_id) {
        setAuthError("Usuário não vinculado a nenhuma empresa.");
        setLoadingData(false);
        return;
      }

      setCompanyId(String(profile.company_id));
      setAuthorized(true);
    }

    verifyAccess();
    return () => {
      active = false;
    };
  }, [router]);

  // ── Carregamento dos pagamentos do mês selecionado ─────────────────────────
  const loadPayments = useCallback(async () => {
    if (!authorized) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const data = await fetchMonthlyPayments(periodo);
      setPayload(data);
    } catch (err) {
      const e = err as Error & { status?: number };
      if (e.status === 401) {
        router.replace("/login");
        return;
      }
      if (e.status === 403) {
        router.replace("/funcionario");
        return;
      }
      setLoadError(
        e.message ||
          "Não foi possível carregar os pagamentos deste mês. Tente novamente."
      );
    } finally {
      setLoadingData(false);
    }
  }, [authorized, periodo, router]);

  useEffect(() => {
    if (!authorized) return;
    loadPayments();
  }, [authorized, loadPayments]);

  // ── Derivação determinística de itens, indicadores e lista filtrada ────────
  const allItems = useMemo(
    () => (payload ? buildMonthlyPaymentItems(payload) : []),
    [payload]
  );

  const summary = useMemo(() => computePaymentSummary(allItems), [allItems]);

  const filteredItems = useMemo(
    () =>
      filterAndSortPaymentItems(allItems, {
        search,
        statusFilter,
        chargeTypeFilter,
        sortOrder,
      }),
    [allItems, search, statusFilter, chargeTypeFilter, sortOrder]
  );

  // ── Handlers de período ────────────────────────────────────────────────────
  const handleStepMonth = (delta: number) => {
    const next = stepPeriodo(refYear, refMonth, delta);
    setRefYear(next.year);
    setRefMonth(next.month);
  };

  const handleGoToCurrentMonth = () => {
    const cur = getBrazilCurrentYearMonth();
    setRefYear(cur.year);
    setRefMonth(cur.month);
  };

  // ── Handlers de confirmação manual, estorno e WhatsApp ─────────────────────
  const handleConfirmPayment = async (params: {
    customerId: string;
    periodoReferencia: string;
    dataPagamento: string;
    observacao: string;
    paymentId?: string | null;
  }) => {
    await confirmCustomerPayment(params);
    setConfirmTarget(null);
    toast.success("Pagamento confirmado com sucesso!");
    await loadPayments();
  };

  const handleCancelPayment = async (params: {
    paymentId: string;
    motivoCancelamento: string;
  }) => {
    await cancelCustomerPayment(params);
    setCancelTarget(null);
    toast.success("Confirmação de pagamento estornada.");
    await loadPayments();
  };

  const handleSendWhatsApp = async (params: {
    customerId: string;
    periodoReferencia: string;
    mensagemTexto: string;
    paymentId?: string | null;
    tipoCobranca?: "proporcional" | "mensalidade";
  }) => {
    const targetCustomer =
      whatsappTarget?.customer ??
      payload?.customers.find((c) => c.id === params.customerId);

    const result = await sendPaymentWhatsApp({
      companyId: payload?.companyId || companyId,
      customerId: params.customerId,
      customerName: targetCustomer?.name || "Cliente",
      customerPhone: targetCustomer?.whatsapp ?? null,
      periodoReferencia: params.periodoReferencia,
      mensagemTexto: params.mensagemTexto,
      sessionId: payload?.whatsappSession ?? null,
      paymentId: params.paymentId ?? null,
      tipoCobranca: params.tipoCobranca,
    });
    setWhatsappTarget(null);
    toast.success(result.message);
    await loadPayments();
  };

  // Tela de carregamento padrão (SplashScreen) durante verificação de acesso e carga inicial
  if ((!authorized && !authError) || (loadingData && !payload && !loadError && !authError)) {
    return <SplashScreen message="Carregando Controle de Pagamento..." />;
  }

  return (
    <div className="min-h-screen bg-[#fcfbf8]">
      <PageHeader
        title="Controle de Pagamentos"
        subtitle={formatPeriodoLabel(periodo)}
        onBack={() => router.push("/home")}
        backLabel="Voltar para a home"
        maxWidthClass="max-w-5xl sm:px-6"
        actions={
          !isCurrentMonth ? (
            <button
              type="button"
              onClick={handleGoToCurrentMonth}
              className="px-3 py-1.5 rounded-full text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200/80 hover:bg-teal-100/70 transition-colors whitespace-nowrap"
            >
              Mês atual
            </button>
          ) : null
        }
      />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-[calc(3rem+env(safe-area-inset-bottom))] space-y-4">
        {/* Erro de autenticação/vínculo */}
        {authError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-2.5 text-red-700 text-sm"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{authError}</span>
          </div>
        )}

        {/* Seletor de Mês e Ano */}
        <section
          aria-label="Selecionar período de referência"
          className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="Mês anterior"
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <select
                value={refMonth}
                onChange={(e) => setRefMonth(Number(e.target.value))}
                aria-label="Mês de referência"
                className="chip-select flex-1 sm:flex-none min-w-0 px-3 py-2 bg-slate-50 border-slate-200 rounded-xl text-sm font-semibold text-slate-800 cursor-pointer"
              >
                {MONTH_NAMES_PT.map((label, idx) => (
                  <option key={label} value={idx + 1}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                value={refYear}
                onChange={(e) => setRefYear(Number(e.target.value))}
                aria-label="Ano de referência"
                className="chip-select shrink-0 px-3 py-2 bg-slate-50 border-slate-200 rounded-xl text-sm font-semibold text-slate-800 cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="Próximo mês"
                className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-full px-3 py-1.5 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-[#008080]" />
              <span className="font-semibold text-slate-700">
                {formatPeriodoLabel(periodo)}
              </span>
            </div>
          </div>
        </section>

        {/* Estado de erro de carregamento com retry */}
        {loadError && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 text-red-700 text-sm">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={loadPayments}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors self-start sm:self-auto shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </button>
          </div>
        )}

        {/* Indicadores superiores */}
        <PaymentSummaryCards
          summary={summary}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
          loading={loadingData}
        />

        {/* Pesquisa, filtro de status e ordenação */}
        <section
          aria-label="Pesquisar e filtrar clientes"
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <div className="relative sm:col-span-4">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar cliente pelo nome..."
              aria-label="Pesquisar cliente pelo nome"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080] shadow-xs"
            />
          </div>

          <div className="relative sm:col-span-3">
            <Filter className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as PaymentStatusFilter)
              }
              aria-label="Filtrar por status"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080] shadow-xs cursor-pointer"
            >
              <option value="todos">Todos os status</option>
              <option value="atrasado">Atrasados</option>
              <option value="vence_hoje">Vencem hoje</option>
              <option value="pendente">Pendentes</option>
              <option value="pago">Pagos</option>
              <option value="sem_vencimento">Sem dia definido</option>
            </select>
          </div>

          <div className="relative sm:col-span-2">
            <select
              value={chargeTypeFilter}
              onChange={(e) =>
                setChargeTypeFilter(e.target.value as PaymentChargeTypeFilter)
              }
              aria-label="Filtrar por tipo de cobrança"
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080] shadow-xs cursor-pointer"
            >
              <option value="todos">Todos os tipos</option>
              <option value="proporcional">Valor Inicial</option>
              <option value="mensalidade">Mensalidades</option>
            </select>
          </div>

          <div className="relative sm:col-span-3">
            <ArrowUpDown className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as PaymentSortOrder)}
              aria-label="Ordenar clientes"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080] shadow-xs cursor-pointer"
            >
              <option value="vencimento_asc">Vencimento (menor dia)</option>
              <option value="vencimento_desc">Vencimento (maior dia)</option>
              <option value="nome_asc">Nome (A–Z)</option>
            </select>
          </div>
        </section>

        {/* Lista de cards dos clientes */}
        <section aria-label="Lista de pagamentos dos clientes" className="space-y-3">
          {loadingData ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2.5 animate-pulse"
                >
                  <div className="flex justify-between gap-4">
                    <div className="h-4 w-44 bg-slate-100 rounded" />
                    <div className="h-5 w-20 bg-slate-100 rounded-full" />
                  </div>
                  <div className="h-3 w-36 bg-slate-100 rounded" />
                  <div className="flex gap-2 pt-2">
                    <div className="h-8 w-36 bg-slate-100 rounded-xl" />
                    <div className="h-8 w-44 bg-slate-100 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredItems.length > 0 ? (
            filteredItems.map((item) => (
              <PaymentClientCard
                key={item.itemKey}
                item={item}
                onConfirmClick={setConfirmTarget}
                onCancelClick={setCancelTarget}
                onWhatsAppClick={setWhatsappTarget}
              />
            ))
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-8 text-center shadow-xs">
              <p className="text-slate-700 font-semibold text-sm">
                Nenhum cliente encontrado para os filtros selecionados.
              </p>
              <p className="text-slate-400 text-xs mt-1">
                {search || statusFilter !== "todos"
                  ? "Tente limpar a busca ou alterar o filtro de status."
                  : "Cadastre clientes para acompanhar seus pagamentos mensais."}
              </p>
              {(search || statusFilter !== "todos" || chargeTypeFilter !== "todos") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("todos");
                    setChargeTypeFilter("todos");
                  }}
                  className="mt-3 px-4 py-2 rounded-xl text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200 hover:bg-teal-100/70 transition-colors"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}
        </section>
      </main>

      {/* Modal: Confirmação manual */}
      {confirmTarget && (
        <ConfirmPaymentModal
          key={`confirm-${confirmTarget.itemKey}`}
          item={confirmTarget}
          defaultDate={payload?.today || getBrazilTodayString()}
          onClose={() => setConfirmTarget(null)}
          onConfirm={handleConfirmPayment}
        />
      )}

      {/* Modal: Estorno / Cancelamento */}
      {cancelTarget && (
        <CancelPaymentModal
          key={`cancel-${cancelTarget.activePayment?.id || cancelTarget.itemKey}`}
          item={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onConfirmCancel={handleCancelPayment}
        />
      )}

      {/* Modal: Envio de cobrança via WhatsApp */}
      {whatsappTarget && (
        <WhatsAppBillingModal
          key={`whatsapp-${whatsappTarget.itemKey}`}
          item={whatsappTarget}
          companyId={companyId}
          hasWhatsappSession={Boolean(payload?.hasWhatsappSession)}
          onClose={() => setWhatsappTarget(null)}
          onSend={handleSendWhatsApp}
        />
      )}
    </div>
  );
}
