// src/app/funcionarios/comissoes/page.js
'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useRouter } from 'next/navigation';
import { ChevronDown, AlertCircle } from 'lucide-react';
import PageHeader from '../../../components/PageHeader';

// ─── Helpers ─────────────────────────────────────────────────────────────────
const fmt = (value) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

const RATE_NORMAL = 0.40;
const RATE_GRANDE = 0.50;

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



function PoolTypeBadge({ type, clientes, totalValor, comissao }) {
    const isGrande = type === 'Grande';
    return (
        <div className={`rounded-xl p-3 ${isGrande ? 'bg-blue-50 border border-blue-100' : 'bg-cyan-50 border border-cyan-100'}`}>
            <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`text-xs font-bold uppercase tracking-wider truncate ${isGrande ? 'text-blue-700' : 'text-cyan-700'}`}>
                        {type} <span className="font-normal opacity-70">({isGrande ? '50%' : '40%'})</span>
                    </span>
                </div>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap ${isGrande ? 'bg-blue-100 text-blue-700' : 'bg-cyan-100 text-cyan-700'}`}>
                    {clientes} cliente{clientes !== 1 ? 's' : ''}
                </span>
            </div>
            <div className="flex items-end justify-between gap-2 mt-2">
                <div className="min-w-0">
                    <p className="text-[11px] text-slate-500">Faturamento fixo</p>
                    <p className={`font-bold text-sm whitespace-nowrap ${isGrande ? 'text-blue-800' : 'text-cyan-800'}`}>{fmt(totalValor)}</p>
                </div>
                <div className="text-right shrink-0">
                    <p className="text-[11px] text-slate-500">Comissão</p>
                    <p className={`font-bold text-base whitespace-nowrap ${isGrande ? 'text-blue-600' : 'text-cyan-600'}`}>{fmt(comissao)}</p>
                </div>
            </div>
        </div>
    );
}

function FuncionarioCard({ funcionario }) {
    const [expanded, setExpanded] = useState(false);
    const { name, normal, grande, isDono } = funcionario;

    const totalNormal = normal?.total || 0;
    const totalGrande = grande?.total || 0;
    const qtdNormal = normal?.count || 0;
    const qtdGrande = grande?.count || 0;

    const comissaoNormal = totalNormal * RATE_NORMAL;
    const comissaoGrande = totalGrande * RATE_GRANDE;
    const faturamentoTotal = totalNormal + totalGrande;
    // Dono recebe o valor integral (sem desconto de porcentagem)
    const comissaoTotal = isDono
        ? faturamentoTotal
        : comissaoNormal + comissaoGrande;
    const totalClientes = qtdNormal + qtdGrande;

    const initials = name
        .split(' ')
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase();

    return (
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
            {/* Card Header */}
            <button
                onClick={() => setExpanded((v) => !v)}
                className="w-full p-4 text-left hover:bg-slate-50 transition-colors"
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
                            <p className="text-[10px] sm:text-[11px] text-slate-500 mb-0.5 whitespace-nowrap">{isDono ? 'Total a receber' : 'Comissão a receber'}</p>
                             <p className="font-bold text-emerald-600 text-sm sm:text-base whitespace-nowrap">{fmt(comissaoTotal)}</p>
                        </div>
                        <ChevronDown
                            className={`h-5 w-5 text-[#008080] shrink-0 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                        />
                    </div>
                </div>

                {/* Progress bar visual */}
                {faturamentoTotal > 0 && (
                    <div className="mt-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-cyan-400 to-blue-500 rounded-full transition-all duration-500"
                            style={{ width: `${Math.min((comissaoTotal / faturamentoTotal) * 100 * 2, 100)}%` }}
                        />
                    </div>
                )}
            </button>

            {/* Expanded Details */}
            {expanded && (
                <div className="px-4 pb-4 space-y-2 border-t border-slate-100 pt-4">
                    {qtdNormal > 0 && (
                        <PoolTypeBadge
                            type="Normal"
                            clientes={qtdNormal}
                            totalValor={totalNormal}
                            comissao={comissaoNormal}
                        />
                    )}
                    {qtdGrande > 0 && (
                        <PoolTypeBadge
                            type="Grande"
                            clientes={qtdGrande}
                            totalValor={totalGrande}
                            comissao={comissaoGrande}
                        />
                    )}

                    {/* Total Row */}
                    <div className="bg-gradient-to-r from-emerald-500 to-teal-600 rounded-xl p-3.5 sm:p-4 mt-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div>
                                <p className="text-emerald-100 text-xs font-medium">Faturamento do mês</p>
                                <p className="text-white font-bold whitespace-nowrap">{fmt(faturamentoTotal)}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-emerald-100 text-xs font-medium">{isDono ? 'Total a receber' : 'Comissão a pagar'}</p>
                                <p className="text-white font-bold text-base sm:text-lg whitespace-nowrap">{fmt(comissaoTotal)}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function ComissoesFuncionarios() {
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [funcionarios, setFuncionarios] = useState([]);
    const [nullCount, setNullCount] = useState(0);
    const [error, setError] = useState(null);

    useEffect(() => {
        async function fetchData() {
            setLoading(true);
            setError(null);

            // 1. Autentica e pega o company_id
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) { router.push('/login'); return; }

            const { data: profile } = await supabase
                .from('profiles')
                .select('company_id')
                .eq('id', user.id)
                .single();

            if (!profile?.company_id) {
                setError('Não foi possível identificar a empresa.');
                setLoading(false);
                return;
            }

            // 2. Busca TODOS os clientes com pool_size definido (com ou sem funcionario_id)
            //    Clientes sem funcionario_id ou atribuídos a Dono/Admin não geram comissão a pagar
            const { data: clientes, error: clientErr } = await supabase
                .from('customers')
                .select('funcionario_id, pool_size, price, profiles!customers_funcionario_id_fkey(full_name, roles(name))')
                .eq('company_id', profile.company_id)
                .not('pool_size', 'is', null);

            // 3. Conta clientes sem pool_size (para aviso)
            const { count: nullCountRes } = await supabase
                .from('customers')
                .select('*', { count: 'exact', head: true })
                .eq('company_id', profile.company_id)
                .is('pool_size', null);

            if (clientErr) {
                setError('Erro ao buscar dados dos clientes.');
                setLoading(false);
                return;
            }

            setNullCount(nullCountRes || 0);

            // 4. Agrupa por funcionario_id; clientes sem funcionario_id ou de Dono/Admin recebem isDono = true
            const DONO_KEY = '__dono__';
            const mapa = {};
            (clientes || []).forEach((c) => {
                const profileObj = Array.isArray(c.profiles) ? c.profiles[0] : c.profiles;
                const rolesObj = profileObj?.roles;
                const roleName = (Array.isArray(rolesObj) ? rolesObj[0]?.name : rolesObj?.name)?.toLowerCase() ?? '';
                const isOwnerOrAdmin = !c.funcionario_id || roleName !== 'funcionario';

                const id = c.funcionario_id ?? DONO_KEY;
                const nome = c.funcionario_id
                    ? (profileObj?.full_name || 'Desconhecido')
                    : 'Dono (Sem atribuição)';

                if (!mapa[id]) mapa[id] = {
                    name: nome,
                    isDono: isOwnerOrAdmin,
                    normal: { total: 0, count: 0 },
                    grande: { total: 0, count: 0 },
                };

                const price = Number(c.price) || 0;
                if (c.pool_size === 'Normal') {
                    mapa[id].normal.total = Math.round((mapa[id].normal.total + price) * 100) / 100;
                    mapa[id].normal.count += 1;
                } else if (c.pool_size === 'Grande') {
                    mapa[id].grande.total = Math.round((mapa[id].grande.total + price) * 100) / 100;
                    mapa[id].grande.count += 1;
                }
            });

            // Ordena: funcionários em ordem alfabética, Dono/Admin sempre por último
            const lista = Object.values(mapa).sort((a, b) => {
                if (a.isDono !== b.isDono) return a.isDono ? 1 : -1;
                return a.name.localeCompare(b.name);
            });
            setFuncionarios(lista);
            setLoading(false);
        }

        fetchData();
    }, [router]);

    // Totais gerais — apenas perfis Funcionario entram em "Comissões a pagar" (mesma regra do Financeiro)
    const totalComissoes = Math.round(
        funcionarios
            .filter((f) => !f.isDono)
            .reduce((acc, f) => {
                return acc
                    + Math.round((f.normal?.total || 0) * 100 * RATE_NORMAL)
                    + Math.round((f.grande?.total || 0) * 100 * RATE_GRANDE);
            }, 0)
    ) / 100;

    const totalFuncionarios = funcionarios.filter((f) => !f.isDono).length;

    const totalFaturamento = Math.round(
        funcionarios.reduce((acc, f) => {
            return acc + Math.round(((f.normal?.total || 0) + (f.grande?.total || 0)) * 100);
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
                        <p className="text-[11px] text-slate-500">Total a pagar</p>
                        <p className="font-bold text-emerald-600 text-sm sm:text-base whitespace-nowrap">{fmt(totalComissoes)}</p>
                    </div>
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-6 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-4">

                {/* Summary Cards */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3 animate-fade-in">
                    <div className="bg-white rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 border border-slate-200/75 text-left min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <p className="text-xs font-medium text-slate-500 mb-2 truncate">Faturamento total</p>
                        <p className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900 truncate">{fmt(totalFaturamento)}</p>
                    </div>
                    <div className="bg-white rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 border border-slate-200/75 text-left min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <p className="text-xs font-medium text-slate-500 mb-2 truncate">Funcionários</p>
                        <p className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900">{totalFuncionarios}</p>
                    </div>
                </div>

                {/* Regra de comissão */}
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

                {/* Aviso clientes sem pool_size */}
                {nullCount > 0 && (
                    <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-4">
                        <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-amber-700">
                            <span className="font-bold">{nullCount} cliente{nullCount !== 1 ? 's' : ''}</span> sem tamanho de piscina cadastrado — não entram no cálculo. Edite os cadastros para incluí-los.
                        </p>
                    </div>
                )}

                {/* Lista de funcionários */}
                <section>
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                        Detalhamento por Funcionário
                    </h2>

                    {loading ? (
                        <div className="space-y-3">
                            <SkeletonCard />
                            <SkeletonCard />
                        </div>
                    ) : error ? (
                        <div className="bg-white rounded-xl p-8 text-center border border-red-100 shadow-sm">
                            <AlertCircle className="h-8 w-8 text-red-400 mx-auto mb-2" />
                            <p className="text-slate-600 font-medium text-sm">{error}</p>
                        </div>
                    ) : funcionarios.length === 0 ? (
                        <div className="bg-white rounded-xl p-8 text-center border border-slate-100 shadow-sm">
                            <p className="text-slate-400 text-sm">Nenhum dado encontrado.</p>
                            <p className="text-slate-400 text-xs mt-1">Cadastre clientes com tamanho de piscina para visualizar as comissões.</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {funcionarios.map((func) => (
                                <FuncionarioCard key={func.name} funcionario={func} />
                            ))}
                        </div>
                    )}
                </section>



            </div>
        </main>
    );
}
