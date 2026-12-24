"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  getExpenseCategories,
  createExpenseCategory,
  deleteExpenseCategory,
  createExpense,
  updateExpense,
  deleteExpense,
  getFinancialPeriodSnapshot,
  resolvePeriodRange,
  addMonths,
  getMonthBounds,
  ExpenseCategory,
  Expense,
  ExpenseCreate,
  ExpenseUpdate,
  FinancialPeriodSnapshot,
  PeriodPreset,
} from "@/services/financial";
import { ExpenseSummaryCards } from "./components/ExpenseSummaryCards";
import { ExpenseForm } from "./components/ExpenseForm";
import { ExpenseTable } from "./components/ExpenseTable";
import { ExpenseDashboard } from "./components/ExpenseDashboard";
import { PeriodFilterBar } from "./components/PeriodFilterBar";
import { BillingChargesPanel } from "./components/BillingChargesPanel";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import PageHeader from "@/components/PageHeader";
import SplashScreen from "@/components/SplashScreen";
import {
  Settings,
  BarChart3,
  List,
  Receipt,
  X,
  Plus,
  Trash2,
  AlertCircle,
  RefreshCw,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";

// ─── Color palette ────────────────────────────────────────────────────────────

const PALETTE = [
  "#3b82f6", // azul
  "#22d3ee", // ciano
  "#a855f7", // roxo
  "#f59e0b", // âmbar
  "#10b981", // verde
  "#ef4444", // vermelho
  "#f97316", // laranja
  "#6b7280", // cinza
];

// ─── Categories Modal ─────────────────────────────────────────────────────────

function CategoriesModal({
  categories,
  companyId,
  onCreated,
  onDeleted,
  onClose,
}: {
  categories: ExpenseCategory[];
  companyId: string;
  onCreated: (cat: ExpenseCategory) => void;
  onDeleted: (id: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [selectedColor, setSelectedColor] = useState(
    PALETTE[categories.length % PALETTE.length]
  );
  const [loading, setLoading] = useState(false);
  const [deletingCategory, setDeletingCategory] =
    useState<ExpenseCategory | null>(null);

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deletingCategory) onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, deletingCategory]);

  const handleCreate = async () => {
    if (!name.trim()) return toast.error("Informe o nome da categoria.");
    setLoading(true);
    try {
      const cat = await createExpenseCategory({
        name: name.trim().slice(0, 40),
        color: selectedColor,
        icon: "tag",
        company_id: companyId,
      });
      onCreated(cat);
      setName("");
      setSelectedColor(PALETTE[(categories.length + 1) % PALETTE.length]);
      toast.success("Categoria criada.");
    } catch (e) {
      console.error(e);
      toast.error("Erro ao criar categoria.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCategory) return;
    const catId = deletingCategory.id;
    try {
      await deleteExpenseCategory(catId, companyId);
      await onDeleted(catId);
      toast.success("Categoria removida.");
    } catch (e) {
      console.error(e);
      toast.error("Erro ao remover categoria.");
    } finally {
      setDeletingCategory(null);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-foreground/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
        onClick={onClose}
      >
        <div
          className="bg-card border border-border rounded-2xl w-full max-w-md max-h-[90dvh] flex flex-col p-4 sm:p-5 shadow-xl"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="categories-modal-title"
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h2
              id="categories-modal-title"
              className="font-bold text-card-foreground"
            >
              Categorias
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal de categorias"
              className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Formulário nova categoria */}
          <div className="mb-4 sm:mb-5 shrink-0">
            <div className="flex gap-2 mb-3">
              <span
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-full shrink-0 border-2 border-border self-center"
                style={{ backgroundColor: selectedColor }}
                aria-hidden
              />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreate()}
                maxLength={40}
                placeholder="Nova categoria"
                aria-label="Nome da nova categoria"
                className="input-base min-w-0 flex-1"
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={loading || !name.trim()}
                aria-label="Adicionar categoria"
                className="bg-primary text-primary-foreground rounded-xl px-3.5 sm:px-4 font-semibold shrink-0 disabled:opacity-50 transition-opacity hover:opacity-90"
              >
                {loading ? (
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Paleta de cores */}
            <div className="flex items-center gap-2 flex-wrap pl-0 sm:pl-12">
              {PALETTE.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setSelectedColor(color)}
                  aria-label={`Selecionar cor ${color}`}
                  title={color}
                  className="transition-transform focus:outline-none"
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    backgroundColor: color,
                    border:
                      selectedColor === color
                        ? "2px solid white"
                        : "2px solid transparent",
                    boxShadow:
                      selectedColor === color ? `0 0 0 2px ${color}` : "none",
                    transform:
                      selectedColor === color ? "scale(1.2)" : "scale(1)",
                  }}
                />
              ))}
            </div>
          </div>

          {/* Lista de categorias */}
          <div className="space-y-2 flex-1 min-h-0 max-h-72 overflow-y-auto">
            {categories.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                Nenhuma categoria.
              </p>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center gap-2 bg-muted/50 rounded-xl px-3 py-2"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: cat.color }}
                  />
                  <span className="flex-1 text-sm text-card-foreground">
                    {cat.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDeletingCategory(cat)}
                    aria-label={`Remover categoria ${cat.name}`}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ConfirmDeleteDialog
        isOpen={Boolean(deletingCategory)}
        onOpenChange={(open: boolean) => {
          if (!open) setDeletingCategory(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Remover categoria"
        description={
          deletingCategory
            ? `Tem certeza que deseja remover a categoria "${deletingCategory.name}"? Os lançamentos vinculados permanecerão salvos como "Sem Categoria".`
            : ""
        }
        confirmText="Remover"
        cancelText="Cancelar"
      />
    </>
  );
}

// ─── Tab Button ───────────────────────────────────────────────────────────────

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 pb-3 -mb-px text-sm font-semibold border-b-2 transition-colors ${
        active
          ? "border-primary text-primary"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function FinanceiroPage() {
  const initialDate = useMemo(() => new Date(), []);
  const initialBounds = useMemo(
    () =>
      getMonthBounds(initialDate.getFullYear(), initialDate.getMonth() + 1),
    [initialDate]
  );

  const [companyId, setCompanyId] = useState<string>("");
  const [userId, setUserId] = useState<string>("");
  const [authorized, setAuthorized] = useState(false);

  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [snapshot, setSnapshot] = useState<FinancialPeriodSnapshot | null>(
    null
  );

  // Estado do filtro global de período
  const [periodPreset, setPeriodPreset] =
    useState<PeriodPreset>("current_month");
  const [refMonth, setRefMonth] = useState(initialDate.getMonth() + 1);
  const [refYear, setRefYear] = useState(initialDate.getFullYear());
  const [customFrom, setCustomFrom] = useState(initialBounds.from);
  const [customTo, setCustomTo] = useState(initialBounds.to);

  // Filtro escopado apenas à lista de lançamentos (não corrompe KPIs globais)
  const [filterCategory, setFilterCategory] = useState("");

  const [editing, setEditing] = useState<Expense | null>(null);
  const [showMobileForm, setShowMobileForm] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "lancamentos" | "cobrancas" | "dashboard"
  >("lancamentos");
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const formSectionRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const periodRange = useMemo(
    () =>
      resolvePeriodRange(periodPreset, {
        refMonth,
        refYear,
        customFrom,
        customTo,
      }),
    [periodPreset, refMonth, refYear, customFrom, customTo]
  );

  // ── Auth: valida usuário no servidor Auth e checa role/empresa ────────────
  useEffect(() => {
    let active = true;
    async function verifyAccess() {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (!active) return;
      if (authError || !user) {
        router.replace("/login");
        return;
      }

      setUserId(user.id);

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("company_id, roles(name)")
        .eq("id", user.id)
        .single();

      if (!active) return;

      if (profileError || !profile) {
        setLoadError("Não foi possível carregar o perfil do usuário.");
        setLoadingData(false);
        return;
      }

      const roleName = Array.isArray(profile.roles)
        ? (profile.roles[0] as { name: string })?.name
        : ((profile.roles as unknown) as { name: string } | null)?.name;
      const role = roleName?.toLowerCase() ?? "";

      // Funcionários não têm acesso ao financeiro — redireciona direto para /funcionario
      if (role === "funcionario") {
        router.replace("/funcionario");
        return;
      }

      if (profile.company_id) {
        setCompanyId(profile.company_id);
        setAuthorized(true);
      } else {
        setLoadError("Usuário não vinculado a nenhuma empresa.");
        setLoadingData(false);
      }
    }

    verifyAccess();
    return () => {
      active = false;
    };
  }, [router]);

  // ── Carrega categorias + snapshot unificado do período ────────────────────
  const loadFinancialData = useCallback(async () => {
    if (!companyId) return;
    setLoadingData(true);
    setLoadError(null);
    try {
      const [cats, snap] = await Promise.all([
        getExpenseCategories(companyId),
        getFinancialPeriodSnapshot(companyId, periodRange),
      ]);
      setCategories(cats);
      setSnapshot(snap);
    } catch (e) {
      console.error("Erro ao carregar módulo financeiro:", e);
      setLoadError(
        "Não foi possível carregar os dados financeiros. Verifique sua conexão e tente novamente."
      );
    } finally {
      setLoadingData(false);
    }
  }, [companyId, periodRange]);

  useEffect(() => {
    if (!authorized || !companyId) return;
    loadFinancialData();
  }, [authorized, companyId, loadFinancialData]);

  // ── Handlers de Período ───────────────────────────────────────────────────
  const handlePresetChange = (nextPreset: PeriodPreset) => {
    const now = new Date();
    setPeriodPreset(nextPreset);
    if (nextPreset === "current_month") {
      setRefMonth(now.getMonth() + 1);
      setRefYear(now.getFullYear());
    } else if (nextPreset === "prev_month") {
      const prev = addMonths(now.getFullYear(), now.getMonth() + 1, -1);
      setRefMonth(prev.month);
      setRefYear(prev.year);
    }
  };

  const handleMonthYearChange = (month: number, year: number) => {
    const now = new Date();
    const isCurrent =
      month === now.getMonth() + 1 && year === now.getFullYear();
    const prev = addMonths(now.getFullYear(), now.getMonth() + 1, -1);
    const isPrev = month === prev.month && year === prev.year;

    setRefMonth(month);
    setRefYear(year);
    setPeriodPreset(isPrev && !isCurrent ? "prev_month" : "current_month");
  };

  const handleStepMonth = (delta: number) => {
    const next = addMonths(refYear, refMonth, delta);
    handleMonthYearChange(next.month, next.year);
  };

  // ── Handlers CRUD (sempre sincronizam snapshot completo) ──────────────────
  const handleCreate = async (data: ExpenseCreate | ExpenseUpdate) => {
    await createExpense(data as ExpenseCreate);
    setShowMobileForm(false);
    toast.success("Lançamento adicionado.");
    await loadFinancialData();
  };

  const handleUpdate = async (data: ExpenseCreate | ExpenseUpdate) => {
    if (!editing) return;
    await updateExpense(editing.id, data as ExpenseUpdate, companyId);
    setEditing(null);
    setShowMobileForm(false);
    toast.success("Lançamento atualizado.");
    await loadFinancialData();
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteExpense(id, companyId);
      if (editing?.id === id) setEditing(null);
      toast.success("Lançamento excluído.");
      await loadFinancialData();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao excluir lançamento.");
    }
  };

  // Tela de carregamento padrão (SplashScreen) durante verificação de acesso e carga inicial
  if ((!authorized && !loadError) || (loadingData && !snapshot && !loadError)) {
    return <SplashScreen message="Carregando Financeiro..." />;
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <>
      <div className="min-h-screen bg-[#fcfbf8]">
        <PageHeader
          title="Financeiro"
          onBack={() => router.push("/home")}
          backLabel="Voltar para a home"
          maxWidthClass="max-w-6xl sm:px-6"
          actions={
            <button
              type="button"
              onClick={() => setShowCategories(true)}
              disabled={!companyId}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs sm:text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50 shrink-0"
              style={{ background: "#3b82f6" }}
              aria-label="Abrir gerenciador de categorias"
            >
              <Settings className="h-3.5 w-3.5" />
              Categorias
            </button>
          }
        />

        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-[calc(3rem+env(safe-area-inset-bottom))]">
          {/* Barra Global de Período (visível em Lançamentos e Dashboard) */}
          <PeriodFilterBar
            preset={periodPreset}
            range={periodRange}
            refMonth={refMonth}
            refYear={refYear}
            customFrom={customFrom}
            customTo={customTo}
            onPresetChange={handlePresetChange}
            onMonthYearChange={handleMonthYearChange}
            onStepMonth={handleStepMonth}
            onCustomChange={(from, to) => {
              setCustomFrom(from);
              setCustomTo(to);
            }}
          />

          {/* Estado de erro com retry explícito */}
          {loadError && (
            <div
              role="alert"
              className="mb-5 bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 text-red-700 text-sm">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
              {companyId && (
                <button
                  type="button"
                  onClick={loadFinancialData}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors self-start sm:self-auto shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Tentar novamente
                </button>
              )}
            </div>
          )}

          {/* KPI Cards (desacoplados do filtro de categoria da tabela) */}
          <div style={{ animation: "slide-up 0.6s ease-out forwards" }}>
            <ExpenseSummaryCards
              totalDespesas={snapshot?.totalDespesas ?? 0}
              totalComissoes={snapshot?.totalComissoes ?? 0}
              totalRecorrente={snapshot?.totalRecorrente ?? 0}
              totalUnico={snapshot?.totalUnico ?? 0}
              previousTotalDespesas={snapshot?.previousTotalDespesas ?? 0}
              isSingleMonth={periodRange.isSingleMonth}
              loading={loadingData}
            />
          </div>

          {/* Tabs */}
          <div className="mt-6 sm:mt-8 border-b border-border flex gap-5 sm:gap-6 overflow-x-auto">
            <TabButton
              active={activeTab === "lancamentos"}
              onClick={() => setActiveTab("lancamentos")}
              icon={<List className="h-4 w-4" />}
              label="Lançamentos"
            />
            <TabButton
              active={activeTab === "cobrancas"}
              onClick={() => setActiveTab("cobrancas")}
              icon={<Receipt className="h-4 w-4" />}
              label="Cobranças"
            />
            <TabButton
              active={activeTab === "dashboard"}
              onClick={() => setActiveTab("dashboard")}
              icon={<BarChart3 className="h-4 w-4" />}
              label="Dashboard"
            />
          </div>

          {/* Tab Content */}
          {activeTab === "lancamentos" ? (
            <div
              className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5 mt-6"
              style={{ animation: "slide-up 0.6s ease-out forwards" }}
            >
              <div ref={formSectionRef} className="scroll-mt-20">
                {/* Controle recolhível exclusivo para mobile/tablet (< lg) */}
                <div className="lg:hidden mb-3">
                  {showMobileForm || editing ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMobileForm(false);
                        if (editing) setEditing(null);
                      }}
                      className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 py-2.5 px-4 rounded-xl font-semibold text-xs shadow-xs transition-colors"
                    >
                      <ChevronUp className="h-4 w-4" />
                      {editing ? "Cancelar edição e ocultar" : "Ocultar formulário"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowMobileForm(true)}
                      className="w-full flex items-center justify-center gap-2 bg-[#2ECC71] hover:bg-[#27ae60] text-white py-3 px-4 rounded-xl font-bold text-sm tracking-wide shadow-sm active:scale-[0.99] transition-all"
                    >
                      <Plus className="h-4 w-4" />
                      NOVO GASTO
                    </button>
                  )}
                </div>

                <div className={showMobileForm || editing ? "block" : "hidden lg:block"}>
                  <ExpenseForm
                    categories={categories}
                    companyId={companyId}
                    userId={userId}
                    editing={editing}
                    onSubmit={editing ? handleUpdate : handleCreate}
                    onCancel={() => {
                      setEditing(null);
                      setShowMobileForm(false);
                    }}
                  />
                </div>
              </div>

              <ExpenseTable
                expenses={snapshot?.expenses ?? []}
                categories={categories}
                loading={loadingData}
                isSingleMonth={periodRange.isSingleMonth}
                periodLabel={periodRange.label}
                onEdit={(exp) => {
                  setEditing(exp);
                  setActiveTab("lancamentos");
                  setShowMobileForm(true);
                  if (typeof window !== "undefined" && window.innerWidth < 1024) {
                    requestAnimationFrame(() => {
                      formSectionRef.current?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                    });
                  }
                }}
                onDelete={handleDelete}
                filterCategory={filterCategory}
                onFilterCategory={setFilterCategory}
              />
            </div>
          ) : activeTab === "cobrancas" ? (
            <div
              className="mt-6"
              style={{ animation: "slide-up 0.6s ease-out forwards" }}
            >
              <BillingChargesPanel
                periodo={
                  periodRange.months[periodRange.months.length - 1] ||
                  `${refYear}-${String(refMonth).padStart(2, "0")}`
                }
              />
            </div>
          ) : (
            <div
              className="mt-6"
              style={{ animation: "slide-up 0.6s ease-out forwards" }}
            >
              <ExpenseDashboard
                monthlySummary={snapshot?.monthlySummary ?? []}
                categorySummary={snapshot?.categorySummary ?? []}
                totalDespesas={snapshot?.totalDespesas ?? 0}
                totalComissoes={snapshot?.totalComissoes ?? 0}
                isSingleMonth={periodRange.isSingleMonth}
                periodLabel={periodRange.label}
                loading={loadingData}
              />
            </div>
          )}
        </main>
      </div>

      {/* ── Categories Modal ────────────────────────────────────────────── */}
      {showCategories && (
        <CategoriesModal
          categories={categories}
          companyId={companyId}
          onCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onDeleted={async (id) => {
            setCategories((prev) => prev.filter((c) => c.id !== id));
            if (filterCategory === id) setFilterCategory("");
            await loadFinancialData();
          }}
          onClose={() => setShowCategories(false)}
        />
      )}
    </>
  );
}
