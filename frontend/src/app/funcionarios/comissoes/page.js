// src/app/funcionarios/comissoes/page.js
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useRouter } from 'next/navigation';
import {
    AlertCircle,
    Calendar,
    CheckCircle2,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Clock,
    Loader2,
    Wallet,
} from 'lucide-react';
import PageHeader from '../../../components/PageHeader';
import { toast } from 'sonner';
import {
    formatDateDayMonthBR,
    formatDateShortBR,
    getNextPayoutDateStr,
    resolveCustomerCommissionPercent,
    stepPayoutDate,
} from '../../../lib/billingEngine';
import { getBrazilTodayString } from '../../../services/payments';

// ─── Helpers ─────────────────────────────────────────────────────────────────
const fmt = (value) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

const STATE_BADGE = {
    elegivel: {
        label: 'Elegível p/ repasse',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    prevista: {
        label: 'Prevista (aguardando cliente)',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
    },
    repassada: {
        label: 'Repassada',
        className: 'bg-teal-50 text-[#008080] border-teal-200',
    },
    proximo_periodo: {
        label: 'Próximo período',
        className: 'bg-slate-100 text-slate-600 border-slate-200',
    },
};

// ─── Sub-components ──────────────────────────────────────────────────────────
function SkeletonCard() {
    return (
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 animate-pulse">
            <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 bg-slate-200 rounded-full" />
                <div className="flex-1">
                    <div className="h-4 bg-slate-200 rounded w-32 mb-2" />
                    <div className="h-3 bg-slate-100 rounded w-20" />
                </div>
            </div>
            <div className="space-y-2">
                <div className="h-12 bg-slate-100 rounded-xl" />
                <div className="h-12 bg-slate-100 rounded-xl" />
            </div>
        </div>
    );
}

function PoolTypeBadge({ label, rateLabel, clientes, totalValor, comissao, isHigh }) {
    return (
        <div className={`rounded-xl p-3 ${isHigh ? 'bg-blue-50 border border-blue-100' : 'bg-cyan-50 border border-cyan-100'}`}>
            <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`text-xs font-bold uppercase tracking-wider truncate ${isHigh ? 'text-blue-700' : 'text-cyan-700'}`}>
                        {label} <span className="font-normal opacity-70">({rateLabel})</span>
                    </span>
                </div>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap ${isHigh ? 'bg-blue-100 text-blue-700' : 'bg-cyan-100 text-cyan-700'}`}>
                    {clientes} cliente{clientes !== 1 ? 's' : ''}
                </span>
            </div>
            <div className="flex items-end justify-between gap-2 mt-2">
                <div className="min-w-0">
                    <p className="text-[11px] text-slate-500">Faturamento fixo</p>
                    <p className={`font-bold text-sm whitespace-nowrap ${isHigh ? 'text-blue-800' : 'text-cyan-800'}`}>{fmt(totalValor)}</p>
                </div>
                <div className="text-right shrink-0">
                    <p className="text-[11px] text-slate-500">Comissão</p>
                    <p className={`font-bold text-base whitespace-nowrap ${isHigh ? 'text-blue-600' : 'text-cyan-600'}`}>{fmt(comissao)}</p>
                </div>
            </div>
        </div>
    );
}

function FuncionarioCarteiraCard({ funcionario }) {
    const [expanded, setExpanded] = useState(false);
    const { name, rate40, rate50, isDono } = funcionario;

    const total40 = rate40?.total || 0;
    const total50 = rate50?.total || 0;
    const qtd40 = rate40?.count || 0;
    const qtd50 = rate50?.count || 0;

    const comissao40 = Math.round(total40 * 100 * 0.40) / 100;
    const comissao50 = Math.round(total50 * 100 * 0.50) / 100;
    const faturamentoTotal = Math.round((total40 + total50) * 100) / 100;
    const comissaoTotal = isDono
        ? faturamentoTotal
        : Math.round((comissao40 + comissao50) * 100) / 100;
    const totalClientes = qtd40 + qtd50;

    const initials = name
        .split(' ')
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase();

    return (
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
            <button
                onClick={() => setExpanded((v) => !v)}
                className="w-full p-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm shadow-sm">
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <p className="font-bold text-slate-800 text-sm truncate">{name}</p>
                            <p className="text-xs text-slate-500 truncate">{totalClientes} cliente{totalClientes !== 1 ? 's' : ''} atribuído{totalClientes !== 1 ? 's' : ''}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <div className="text-right">
                            <p className="text-[10px] sm:text-[11px] text-slate-500 mb-0.5 whitespace-nowrap">{isDono ? 'Total a receber' : 'Comissão mensal estimada'}</p>
                            <p className="font-bold text-emerald-600 text-sm sm:text-base whitespace-nowrap">{fmt(comissaoTotal)}</p>
                        </div>
                        <ChevronDown
                            className={`h-5 w-5 text-[#008080] shrink-0 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                        />
                    </div>
                </div>

                {faturamentoTotal > 0 && (
                    <div className="mt-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full transition-all duration-500"
                            style={{ width: `${Math.min((comissaoTotal / faturamentoTotal) * 100 * 2, 100)}%` }}
                        />
                    </div>
                )}
            </button>

            {expanded && (
                <div className="px-4 pb-4 space-y-2 border-t border-slate-100 pt-4">
                    {qtd40 > 0 && (
                        <PoolTypeBadge
                            label="Normal"
                            rateLabel="40%"
                            clientes={qtd40}
                            totalValor={total40}
                            comissao={isDono ? total40 : comissao40}
                            isHigh={false}
                        />
                    )}
                    {qtd50 > 0 && (
                        <PoolTypeBadge
                            label="Grande"
                            rateLabel="50%"
                            clientes={qtd50}
                            totalValor={total50}
                            comissao={isDono ? total50 : comissao50}
                            isHigh={true}
                        />
                    )}

                    <div className="bg-gradient-to-r from-emerald-500 to-teal-600 rounded-xl p-3.5 sm:p-4 mt-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div>
                                <p className="text-emerald-100 text-xs font-medium">Faturamento mensal da carteira</p>
                                <p className="text-white font-bold whitespace-nowrap">{fmt(faturamentoTotal)}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-emerald-100 text-xs font-medium">{isDono ? 'Total a receber' : 'Comissão estimada'}</p>
                                <p className="text-white font-bold text-base sm:text-lg whitespace-nowrap">{fmt(comissaoTotal)}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function EmployeePayoutGroupCard({
    group,
    selectedPayoutDate,
    busyIds,
    onConfirmPayout,
}) {
    const [expanded, setExpanded] = useState(true);
    const eligiblePaymentIds = group.items
        .filter((i) => i.commissionState === 'elegivel' && i.paymentId)
        .map((i) => i.paymentId);
    const isGroupBusy = eligiblePaymentIds.some((id) => busyIds.has(id));

    const initials = group.funcionarioName
        .split(' ')
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase();

    return (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="w-full p-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
            >
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-[#008080] to-cyan-600 flex items-center justify-center text-white font-bold text-sm shadow-xs">
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <p className="font-bold text-slate-800 text-sm sm:text-base truncate">
                                Repasse de {group.funcionarioName} — {formatDateShortBR(selectedPayoutDate)}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 mt-0.5">
                                <span>{group.items.length} {group.items.length === 1 ? 'lançamento' : 'lançamentos'}</span>
                                {group.elegivel > 0 && (
                                    <span className="text-emerald-700 font-semibold">
                                        Elegível: {fmt(group.elegivel)}
                                    </span>
                                )}
                                {group.prevista > 0 && (
                                    <span className="text-amber-700 font-medium">
                                        Prevista: {fmt(group.prevista)}
                                    </span>
                                )}
                                {group.repassada > 0 && (
                                    <span className="text-[#008080] font-medium">
                                        Repassada: {fmt(group.repassada)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                            <p className="text-[10px] text-slate-500">Total no repasse</p>
                            <p className="font-bold text-slate-900 text-sm sm:text-base tabular-nums">
                                {fmt(group.total)}
                            </p>
                        </div>
                        <ChevronDown
                            className={`h-5 w-5 text-[#008080] transition-transform ${expanded ? 'rotate-180' : ''}`}
                        />
                    </div>
                </div>
            </button>

            {expanded && (
                <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-2.5">
                    {group.items.map((item) => {
                        const badge = STATE_BADGE[item.commissionState] || STATE_BADGE.prevista;
                        const isProp = item.tipoCobranca === 'proporcional';
                        const isBusy = item.paymentId ? busyIds.has(item.paymentId) : false;

                        return (
                            <div
                                key={item.itemKey}
                                className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                    isProp
                                        ? 'bg-teal-50/35 border-teal-200/80'
                                        : 'bg-slate-50/60 border-slate-200/70'
                                }`}
                            >
                                <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="font-bold text-slate-800 text-sm">
                                            {item.customerName}
                                        </p>
                                        <span
                                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                isProp
                                                    ? 'bg-teal-50 text-[#008080] border-teal-200'
                                                    : 'bg-white text-slate-600 border-slate-200'
                                            }`}
                                        >
                                            {isProp ? 'Proporcional (1ª cobrança)' : 'Mensalidade'}
                                        </span>
                                        <span
                                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.className}`}
                                        >
                                            {badge.label}
                                        </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                                        <span>
                                            Cobrança: <strong>{fmt(item.valorCobranca)}</strong>
                                        </span>
                                        <span>
                                            Taxa: <strong>{item.comissaoPercentual}%</strong>
                                        </span>
                                        {isProp && item.periodoInicio && item.periodoFim ? (
                                            <span>
                                                Período:{' '}
                                                <strong>
                                                    {formatDateDayMonthBR(item.periodoInicio)} a{' '}
                                                    {formatDateDayMonthBR(item.periodoFim)}
                                                </strong>
                                                {item.diasProporcionais ? ` (${item.diasProporcionais}d)` : ''}
                                            </span>
                                        ) : item.dataVencimento ? (
                                            <span>
                                                Venc.: <strong>{formatDateShortBR(item.dataVencimento)}</strong>
                                            </span>
                                        ) : null}
                                        <span>
                                            Pagamento:{' '}
                                            <strong
                                                className={
                                                    item.paymentStatus === 'confirmado'
                                                        ? 'text-emerald-700'
                                                        : 'text-amber-700'
                                                }
                                            >
                                                {item.paymentStatus === 'confirmado'
                                                    ? `Confirmado (${formatDateShortBR(item.dataPagamento)})`
                                                    : 'Aguardando confirmação'}
                                            </strong>
                                        </span>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70">
                                    <div className="text-left sm:text-right">
                                        <p className="text-[10px] text-slate-500">Comissão</p>
                                        <p className="font-bold text-emerald-700 text-sm sm:text-base tabular-nums">
                                            {fmt(item.comissaoValor)}
                                        </p>
                                    </div>

                                    {item.commissionState === 'elegivel' && item.paymentId && (
                                        <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => onConfirmPayout([item.paymentId])}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-[#008080] hover:bg-[#006b6b] transition-colors disabled:opacity-50 cursor-pointer"
                                        >
                                            {isBusy ? (
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <CheckCircle2 className="h-3.5 w-3.5" />
                                            )}
                                            Confirmar repasse
                                        </button>
                                    )}

                                    {item.commissionState === 'repassada' && item.repassadoEm && (
                                        <span className="text-[11px] font-semibold text-[#008080]">
                                            Pago em {formatDateShortBR(item.repassadoEm.slice(0, 10))}
                                        </span>
                                    )}
                                </div>
                            </div>
                        );
                    })}

                    {eligiblePaymentIds.length > 1 && (
                        <div className="pt-1 flex justify-end">
                            <button
                                type="button"
                                disabled={isGroupBusy}
                                onClick={() => onConfirmPayout(eligiblePaymentIds)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                {isGroupBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <Wallet className="h-3.5 w-3.5" />
                                )}
                                Confirmar todos os elegíveis ({fmt(group.elegivel)})
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function ComissoesFuncionarios() {
    const router = useRouter();
    const initialPayoutDate = useMemo(
        () => getNextPayoutDateStr(getBrazilTodayString()),
        []
    );

    const [activeTab, setActiveTab] = useState('repasses'); // 'repasses' | 'carteira'
    const [selectedPayoutDate, setSelectedPayoutDate] = useState(initialPayoutDate);

    // Estado da aba Repasses (por período dia 05)
    const [repasseData, setRepasseData] = useState(null);
    const [loadingRepasses, setLoadingRepasses] = useState(true);
    const [repasseError, setRepasseError] = useState(null);
    const [busyPaymentIds, setBusyPaymentIds] = useState(() => new Set());

    // Estado da aba Carteira Fixa (visão preservada)
    const [loadingCarteira, setLoadingCarteira] = useState(true);
    const [funcionarios, setFuncionarios] = useState([]);
    const [nullCount, setNullCount] = useState(0);
    const [carteiraError, setCarteiraError] = useState(null);

    const loadRepasses = useCallback(async (payoutDate) => {
        setLoadingRepasses(true);
        setRepasseError(null);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
                router.push('/login');
                return;
            }
            const res = await fetch(
                `/api/comissoes/repasses?repasse=${encodeURIComponent(payoutDate)}`,
                {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${session.access_token}` },
                    cache: 'no-store',
                }
            );
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (res.status === 401) {
                    router.push('/login');
                    return;
                }
                if (res.status === 403) {
                    router.replace('/funcionario');
                    return;
                }
                throw new Error(json?.error || 'Não foi possível carregar os repasses.');
            }
            setRepasseData(json);
        } catch (err) {
            setRepasseError(err instanceof Error ? err.message : 'Erro ao carregar repasses.');
        } finally {
            setLoadingRepasses(false);
        }
    }, [router]);

    useEffect(() => {
        loadRepasses(selectedPayoutDate);
    }, [selectedPayoutDate, loadRepasses]);

    useEffect(() => {
        async function fetchCarteira() {
            setLoadingCarteira(true);
            setCarteiraError(null);

            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
                router.push('/login');
                return;
            }

            const { data: profile } = await supabase
                .from('profiles')
                .select('company_id')
                .eq('id', user.id)
                .single();

            if (!profile?.company_id) {
                setCarteiraError('Não foi possível identificar a empresa.');
                setLoadingCarteira(false);
                return;
            }

            const { data: clientes, error: clientErr } = await supabase
                .from('customers')
                .select('funcionario_id, pool_size, comissao_percentual, price, profiles!customers_funcionario_id_fkey(full_name, roles(name))')
                .eq('company_id', profile.company_id);

            if (clientErr) {
                setCarteiraError('Erro ao buscar dados dos clientes.');
                setLoadingCarteira(false);
                return;
            }

            let semTaxa = 0;
            const DONO_KEY = '__dono__';
            const mapa = {};

            (clientes || []).forEach((c) => {
                const pct = resolveCustomerCommissionPercent({
                    comissaoPercentual: c.comissao_percentual,
                    poolSize: c.pool_size,
                });
                if (pct === 0) {
                    semTaxa += 1;
                    return;
                }

                const profileObj = Array.isArray(c.profiles) ? c.profiles[0] : c.profiles;
                const rolesObj = profileObj?.roles;
                const roleName = (Array.isArray(rolesObj) ? rolesObj[0]?.name : rolesObj?.name)?.toLowerCase() ?? '';
                const isOwnerOrAdmin = !c.funcionario_id || roleName !== 'funcionario';

                const id = c.funcionario_id ?? DONO_KEY;
                const nome = c.funcionario_id
                    ? (profileObj?.full_name || 'Desconhecido')
                    : 'Dono (Sem atribuição)';

                if (!mapa[id]) {
                    mapa[id] = {
                        name: nome,
                        isDono: isOwnerOrAdmin,
                        rate40: { total: 0, count: 0 },
                        rate50: { total: 0, count: 0 },
                    };
                }

                const price = Number(c.price) || 0;
                if (pct === 40) {
                    mapa[id].rate40.total = Math.round((mapa[id].rate40.total + price) * 100) / 100;
                    mapa[id].rate40.count += 1;
                } else if (pct === 50) {
                    mapa[id].rate50.total = Math.round((mapa[id].rate50.total + price) * 100) / 100;
                    mapa[id].rate50.count += 1;
                }
            });

            setNullCount(semTaxa);
            const lista = Object.values(mapa).sort((a, b) => {
                if (a.isDono !== b.isDono) return a.isDono ? 1 : -1;
                return a.name.localeCompare(b.name);
            });
            setFuncionarios(lista);
            setLoadingCarteira(false);
        }

        fetchCarteira();
    }, [router]);

    const handleConfirmPayout = async (paymentIds) => {
        if (!paymentIds || paymentIds.length === 0) return;

        setBusyPaymentIds((prev) => {
            const next = new Set(prev);
            paymentIds.forEach((id) => next.add(id));
            return next;
        });

        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
                router.push('/login');
                return;
            }

            const res = await fetch('/api/comissoes/repasses', {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ payment_ids: paymentIds }),
            });

            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(json?.error || 'Não foi possível confirmar o repasse.');
            }

            toast.success(
                json.updatedCount === 1
                    ? 'Repasse confirmado com sucesso!'
                    : `${json.updatedCount} repasses confirmados com sucesso!`
            );
            await loadRepasses(selectedPayoutDate);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Erro ao confirmar repasse.');
        } finally {
            setBusyPaymentIds((prev) => {
                const next = new Set(prev);
                paymentIds.forEach((id) => next.delete(id));
                return next;
            });
        }
    };

    // Agrupa itens do repasse selecionado por profissional
    const selectedGroups = useMemo(() => {
        const items = repasseData?.selectedItems ?? [];
        const map = new Map();
        for (const item of items) {
            if (!map.has(item.funcionarioId)) {
                map.set(item.funcionarioId, {
                    funcionarioId: item.funcionarioId,
                    funcionarioName: item.funcionarioName,
                    elegivel: 0,
                    prevista: 0,
                    repassada: 0,
                    total: 0,
                    items: [],
                });
            }
            const g = map.get(item.funcionarioId);
            g.items.push(item);
            const val = Number(item.comissaoValor) || 0;
            g.total = Math.round((g.total + val) * 100) / 100;
            if (item.commissionState === 'elegivel') {
                g.elegivel = Math.round((g.elegivel + val) * 100) / 100;
            } else if (item.commissionState === 'prevista') {
                g.prevista = Math.round((g.prevista + val) * 100) / 100;
            } else if (item.commissionState === 'repassada') {
                g.repassada = Math.round((g.repassada + val) * 100) / 100;
            }
        }
        return Array.from(map.values()).sort((a, b) =>
            a.funcionarioName.localeCompare(b.funcionarioName, 'pt-BR')
        );
    }, [repasseData]);

    // Agrupa itens de repasses futuros por data (ex.: 05/02/2027) e profissional
    const futureByDate = useMemo(() => {
        const items = repasseData?.futureItems ?? [];
        const dateMap = new Map();
        for (const item of items) {
            const dt = item.dataRepassePrevista;
            if (!dateMap.has(dt)) {
                dateMap.set(dt, { payoutDate: dt, total: 0, items: [] });
            }
            const bucket = dateMap.get(dt);
            bucket.items.push(item);
            bucket.total = Math.round((bucket.total + (Number(item.comissaoValor) || 0)) * 100) / 100;
        }
        return Array.from(dateMap.values()).sort((a, b) =>
            a.payoutDate.localeCompare(b.payoutDate)
        );
    }, [repasseData]);

    // Totais carteira fixa
    const totalComissoesCarteira = Math.round(
        funcionarios
            .filter((f) => !f.isDono)
            .reduce((acc, f) => {
                return acc
                    + Math.round((f.rate40?.total || 0) * 100 * 0.40)
                    + Math.round((f.rate50?.total || 0) * 100 * 0.50);
            }, 0)
    ) / 100;

    const totalFuncionarios = funcionarios.filter((f) => !f.isDono).length;

    const totalFaturamento = Math.round(
        funcionarios.reduce((acc, f) => {
            return acc + Math.round(((f.rate40?.total || 0) + (f.rate50?.total || 0)) * 100);
        }, 0)
    ) / 100;

    return (
        <main className="min-h-screen bg-[#fcfbf8]">
            <PageHeader
                title="Comissões"
                onBack={() => router.back()}
                backButtonId="btn-voltar-comissoes"
                actions={
                    <div className="text-right shrink-0">
                        <p className="text-[11px] text-slate-500">
                            {activeTab === 'repasses' ? 'Elegível no repasse' : 'Carteira estimada'}
                        </p>
                        <p className="font-bold text-emerald-600 text-sm sm:text-base whitespace-nowrap">
                            {activeTab === 'repasses'
                                ? fmt(repasseData?.summary?.elegivel ?? 0)
                                : fmt(totalComissoesCarteira)}
                        </p>
                    </div>
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] space-y-4">
                {/* Abas: Repasses por Período (Dia 05) vs Carteira Fixa */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-200/80 rounded-2xl p-1 shadow-xs">
                    <button
                        type="button"
                        onClick={() => setActiveTab('repasses')}
                        className={`flex-1 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                            activeTab === 'repasses'
                                ? 'bg-[#008080] text-white shadow-xs'
                                : 'text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                        Repasses (Dia 05)
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('carteira')}
                        className={`flex-1 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                            activeTab === 'carteira'
                                ? 'bg-[#008080] text-white shadow-xs'
                                : 'text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                        Carteira Mensal
                    </button>
                </div>

                {activeTab === 'repasses' ? (
                    <>
                        {/* Seletor de data de repasse (Dia 05) */}
                        <div className="bg-white rounded-2xl border border-slate-200/80 p-3 sm:p-3.5 shadow-xs flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    aria-label="Repasse anterior"
                                    onClick={() => setSelectedPayoutDate((d) => stepPayoutDate(d, -1))}
                                    className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-50/70 border border-teal-200/80">
                                    <Calendar className="h-4 w-4 text-[#008080]" />
                                    <span className="text-sm font-bold text-slate-800">
                                        Repasse {formatDateShortBR(selectedPayoutDate)}
                                    </span>
                                </div>
                                <button
                                    type="button"
                                    aria-label="Próximo repasse"
                                    onClick={() => setSelectedPayoutDate((d) => stepPayoutDate(d, 1))}
                                    className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </button>
                            </div>

                            {selectedPayoutDate !== initialPayoutDate && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedPayoutDate(initialPayoutDate)}
                                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200 hover:bg-teal-100 cursor-pointer"
                                >
                                    Próximo repasse ({formatDateShortBR(initialPayoutDate)})
                                </button>
                            )}
                        </div>

                        {/* Indicadores dos 4 estados de comissão */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                            <div className="bg-white rounded-2xl p-3.5 border border-emerald-200/80 shadow-xs">
                                <p className="text-xs font-medium text-slate-500">Elegível p/ repasse</p>
                                <p className="text-lg sm:text-xl font-bold text-emerald-700 tabular-nums mt-1">
                                    {loadingRepasses ? '...' : fmt(repasseData?.summary?.elegivel ?? 0)}
                                </p>
                                <p className="text-[11px] text-slate-400 mt-0.5">Pagamentos confirmados</p>
                            </div>

                            <div className="bg-white rounded-2xl p-3.5 border border-amber-200/80 shadow-xs">
                                <p className="text-xs font-medium text-slate-500">Prevista</p>
                                <p className="text-lg sm:text-xl font-bold text-amber-700 tabular-nums mt-1">
                                    {loadingRepasses ? '...' : fmt(repasseData?.summary?.prevista ?? 0)}
                                </p>
                                <p className="text-[11px] text-slate-400 mt-0.5">Aguardando cliente pagar</p>
                            </div>

                            <div className="bg-white rounded-2xl p-3.5 border border-teal-200/80 shadow-xs">
                                <p className="text-xs font-medium text-slate-500">Já repassada</p>
                                <p className="text-lg sm:text-xl font-bold text-[#008080] tabular-nums mt-1">
                                    {loadingRepasses ? '...' : fmt(repasseData?.summary?.repassada ?? 0)}
                                </p>
                                <p className="text-[11px] text-slate-400 mt-0.5">Confirmadas neste dia 05</p>
                            </div>

                            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
                                <p className="text-xs font-medium text-slate-500">Próximos períodos</p>
                                <p className="text-lg sm:text-xl font-bold text-slate-800 tabular-nums mt-1">
                                    {loadingRepasses ? '...' : fmt(repasseData?.summary?.proximoPeriodo ?? 0)}
                                </p>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                    A partir de {formatDateShortBR(stepPayoutDate(selectedPayoutDate, 1))}
                                </p>
                            </div>
                        </div>

                        {/* Lista do Repasse Selecionado */}
                        <section className="space-y-3">
                            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                Comissões previstas e elegíveis — {formatDateShortBR(selectedPayoutDate)}
                            </h2>

                            {loadingRepasses ? (
                                <div className="space-y-3">
                                    <SkeletonCard />
                                    <SkeletonCard />
                                </div>
                            ) : repasseError ? (
                                <div className="bg-white rounded-xl p-6 text-center border border-red-100 shadow-xs">
                                    <AlertCircle className="h-7 w-7 text-red-400 mx-auto mb-2" />
                                    <p className="text-slate-600 text-sm">{repasseError}</p>
                                </div>
                            ) : selectedGroups.length === 0 ? (
                                <div className="bg-white rounded-xl p-8 text-center border border-slate-200/80 shadow-xs">
                                    <Clock className="h-7 w-7 text-slate-300 mx-auto mb-2" />
                                    <p className="text-slate-600 font-semibold text-sm">
                                        Nenhuma comissão vinculada ao repasse de {formatDateShortBR(selectedPayoutDate)}.
                                    </p>
                                    <p className="text-slate-400 text-xs mt-1">
                                        Navegue entre as datas de repasse acima para visualizar períodos anteriores ou futuros.
                                    </p>
                                </div>
                            ) : (
                                selectedGroups.map((group) => (
                                    <EmployeePayoutGroupCard
                                        key={group.funcionarioId}
                                        group={group}
                                        selectedPayoutDate={selectedPayoutDate}
                                        busyIds={busyPaymentIds}
                                        onConfirmPayout={handleConfirmPayout}
                                    />
                                ))
                            )}
                        </section>

                        {/* Seção separada: Próximos Repasses (ex.: 05/02/2027) */}
                        {!loadingRepasses && futureByDate.length > 0 && (
                            <section className="space-y-3 pt-2">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                    Destinadas a Repasses Posteriores
                                </h2>

                                {futureByDate.map((bucket) => (
                                    <div
                                        key={bucket.payoutDate}
                                        className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3"
                                    >
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                            <div>
                                                <p className="font-bold text-slate-800 text-sm">
                                                    Repasse de {formatDateShortBR(bucket.payoutDate)}
                                                </p>
                                                <p className="text-xs text-slate-500">
                                                    {bucket.items.length}{' '}
                                                    {bucket.items.length === 1 ? 'lançamento previsto' : 'lançamentos previstos'}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="font-bold text-slate-900 text-sm sm:text-base tabular-nums">
                                                    {fmt(bucket.total)}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedPayoutDate(bucket.payoutDate)}
                                                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#008080] bg-teal-50 border border-teal-200 hover:bg-teal-100 cursor-pointer"
                                                >
                                                    Abrir período
                                                </button>
                                            </div>
                                        </div>

                                        <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1">
                                            {bucket.items.map((item) => (
                                                <div
                                                    key={item.itemKey}
                                                    className="py-2 flex items-center justify-between gap-2 text-xs"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="font-semibold text-slate-800 truncate">
                                                            {item.funcionarioName} • {item.customerName}{' '}
                                                            <span className="text-slate-500 font-normal">
                                                                ({item.tipoCobranca === 'proporcional' ? 'Proporcional' : 'Mensalidade'} {item.comissaoPercentual}%)
                                                            </span>
                                                        </p>
                                                        <p className="text-[11px] text-slate-500">
                                                            Cobrança {fmt(item.valorCobranca)}
                                                            {item.dataVencimento ? ` • Venc. ${formatDateShortBR(item.dataVencimento)}` : ''}
                                                            {' • '}
                                                            {item.paymentStatus === 'confirmado' ? 'Pago' : 'Aguardando pagamento'}
                                                        </p>
                                                    </div>
                                                    <span className="font-bold text-slate-800 tabular-nums shrink-0">
                                                        {fmt(item.comissaoValor)}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </section>
                        )}
                    </>
                ) : (
                    <>
                        {/* Aba Carteira Mensal (visão consolidada preservada) */}
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 animate-fade-in">
                            <div className="bg-white rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 border border-slate-200/75 text-left min-w-0">
                                <p className="text-xs font-medium text-slate-500 mb-2 truncate">Faturamento mensal da carteira</p>
                                <p className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900 truncate">{fmt(totalFaturamento)}</p>
                            </div>
                            <div className="bg-white rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 border border-slate-200/75 text-left min-w-0">
                                <p className="text-xs font-medium text-slate-500 mb-2 truncate">Funcionários</p>
                                <p className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900">{totalFuncionarios}</p>
                            </div>
                        </div>

                        <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100 flex gap-4">
                            <div className="flex-1 text-center">
                                <p className="text-xs text-slate-500">Piscina Normal</p>
                                <p className="font-bold text-cyan-600 text-sm">40% de comissão</p>
                            </div>
                            <div className="w-px bg-slate-100" />
                            <div className="flex-1 text-center">
                                <p className="text-xs text-slate-500">Piscina Grande</p>
                                <p className="font-bold text-blue-600 text-sm">50% de comissão</p>
                            </div>
                        </div>

                        {nullCount > 0 && (
                            <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-4">
                                <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                                <p className="text-xs text-amber-700">
                                    <span className="font-bold">{nullCount} cliente{nullCount !== 1 ? 's' : ''}</span> sem percentual de comissão cadastrado — não entram no cálculo.
                                </p>
                            </div>
                        )}

                        <section>
                            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                                Detalhamento por Funcionário
                            </h2>

                            {loadingCarteira ? (
                                <div className="space-y-3">
                                    <SkeletonCard />
                                    <SkeletonCard />
                                </div>
                            ) : carteiraError ? (
                                <div className="bg-white rounded-xl p-8 text-center border border-red-100 shadow-sm">
                                    <AlertCircle className="h-8 w-8 text-red-400 mx-auto mb-2" />
                                    <p className="text-slate-600 font-medium text-sm">{carteiraError}</p>
                                </div>
                            ) : funcionarios.length === 0 ? (
                                <div className="bg-white rounded-xl p-8 text-center border border-slate-100 shadow-sm">
                                    <p className="text-slate-400 text-sm">Nenhum dado encontrado.</p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {funcionarios.map((func) => (
                                        <FuncionarioCarteiraCard key={func.name} funcionario={func} />
                                    ))}
                                </div>
                            )}
                        </section>
                    </>
                )}
            </div>
        </main>
    );
}
