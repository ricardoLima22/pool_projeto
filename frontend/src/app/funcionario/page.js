'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/navigation';
import { useWeather } from '../../hooks/useWeather';
import { Droplets, LogOut, Users, AlertCircle, Thermometer, Camera, Calendar, TrendingUp, Package, X } from "lucide-react";
import SplashScreen from '../../components/SplashScreen';
import { ChamadoCard } from '../../components/ChamadoCard';
import { ClientCard } from '../../components/ClientCard';
import GpsNavigationModal from '../../components/GpsNavigationModal';
import NotificationBell from '../../components/NotificationBell';
import { unsubscribeCurrentDeviceFromPush } from '../../services/notifications';
import { sortTodayVisits } from '../../services/visitPriority';
import { resolveCustomerCommissionPercent } from '../../lib/billingEngine';
import {
    DIAS_SEMANA,
    filtrarClientePorDiaRota,
    formatarDiasRotaCliente,
    garantirAgendaMesEmpresa,
    getHojeStr,
    getLimitesDiaLocalISO
} from '../../lib/scheduleGenerator';

const StatCard = ({ icon, value, label, onClick }) => (
    <div
        onClick={onClick}
        className={`bg-white rounded-xl p-2.5 sm:p-4 shadow-sm border border-slate-200 text-center flex flex-col justify-between items-center overflow-hidden min-w-0 ${onClick ? 'cursor-pointer hover:shadow-md hover:border-cyan-200 transition-all active:scale-95' : ''}`}
    >
        <div className="flex justify-center text-cyan-600 mb-1">{icon}</div>
        <p className="text-xs sm:text-sm md:text-xl font-bold text-slate-800 tracking-tight truncate w-full" title={String(value)}>
            {value}
        </p>
        <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 truncate w-full">{label}</p>
    </div>
);

export default function EmployeeDashboard() {
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();
    
    // Métricas
    const [stats, setStats] = useState({ activeCustomers: 0, pendingTickets: 0, myCommissions: null });
    const [upcomingVisits, setUpcomingVisits] = useState([]);
    const [myCustomers, setMyCustomers] = useState([]);
    const [filtroDia, setFiltroDia] = useState('');
    const [dataLoading, setDataLoading] = useState(true);
    const [gpsCustomer, setGpsCustomer] = useState(null);

    const currentHour = new Date().getHours();
    const greeting = currentHour < 12 ? "Bom dia" : currentHour < 18 ? "Boa tarde" : "Boa noite";
    const { weather, loading: weatherLoading } = useWeather();

    useEffect(() => {
        async function fetchUserAndData() {
            setLoading(true);
            const { data: { user }, error: authError } = await supabase.auth.getUser();

            if (authError || !user) {
                router.push('/login');
                return;
            }

            const { data: userProfile } = await supabase
                .from('profiles')
                .select('id, full_name, company_id, role_id, roles(name)')
                .eq('id', user.id)
                .single();

            if (userProfile) {
                const roleName = Array.isArray(userProfile.roles) 
                    ? userProfile.roles[0]?.name 
                    : userProfile.roles?.name;

                // Salva no localStorage para uso geral
                localStorage.setItem("company_id", userProfile.company_id);
                localStorage.setItem("role_id", userProfile.role_id);
                localStorage.setItem("user_role", roleName);
                localStorage.setItem("profile_id", userProfile.id);

                setProfile({ ...userProfile, roleName });
                setLoading(false);

                // Busca dados específicos do funcionário
                fetchMetrics(userProfile.company_id, userProfile.id);
            } else {
                setLoading(false);
            }
        }

        async function fetchMetrics(companyId, profileId) {
            setDataLoading(true);
            const agora = new Date();
            const todayStr = getHojeStr(agora);

            try {
                // Garante que a agenda do mês vigente esteja gerada para todos os clientes da empresa
                await garantirAgendaMesEmpresa(companyId);

                // ✅ Limites do dia LOCAL convertidos para UTC (antes usava "T26:59", horário inválido que fazia a consulta falhar)
                const { inicioISO: inicioHoje, fimISO: fimHoje } = getLimitesDiaLocalISO(agora);

                const [myCustomersRes, allSchedulesRes, allCustomersRes, visitsTodayRes] = await Promise.all([
                    // Clientes atribuídos a este funcionário (com dias de limpeza)
                    supabase.from('customers')
                        .select('*, customer_cleaning_days(dia_semana)')
                        .eq('company_id', companyId)
                        .eq('funcionario_id', profileId)
                        .order('name', { ascending: true }),

                    // Limpezas de hoje na empresa
                    supabase.from('cleaning_schedules')
                        .select('*, customers(*)')
                        .eq('company_id', companyId)
                        .eq('data_agendada', todayStr)
                        .order('created_at', { ascending: true }),

                    // Todos os clientes atualizados da empresa
                    supabase.from('customers')
                        .select('id, name, address, pool_size, funcionario_id')
                        .eq('company_id', companyId),

                    // Visitas já realizadas hoje
                    supabase.from('visits')
                        .select('customer_id')
                        .gte('created_at', inicioHoje)
                        .lt('created_at', fimHoje)
                ]);

                const assignedCustomers = myCustomersRes.data || [];

                const completedCustomerIds = new Set(
                    (visitsTodayRes.data || []).map(v => v.customer_id)
                );

                const customerMap = {};
                (allCustomersRes.data || []).forEach((cust) => {
                    customerMap[cust.id] = cust;
                });

                // Filtrar apenas as limpezas de hoje dos clientes atribuídos a este funcionário
                const todayVisits = (allSchedulesRes.data || []).filter((s) => {
                    const cust = customerMap[s.customer_id] || (Array.isArray(s.customers) ? s.customers[0] : s.customers);
                    const assignedId = cust?.funcionario_id || s.funcionario_id;
                    return assignedId === profileId;
                }).map((s) => {
                    const cust = customerMap[s.customer_id] || (Array.isArray(s.customers) ? s.customers[0] : s.customers);
                    const isCompletedInSchedule = s.status?.toLowerCase() === 'concluido' || s.status?.toLowerCase() === 'concluído';
                    const isCompletedInVisits = completedCustomerIds.has(s.customer_id);
                    const resolvedStatus = (isCompletedInSchedule || isCompletedInVisits) ? 'concluido' : 'pendente';
                    return {
                        ...s,
                        customers: cust || s.customers,
                        status: resolvedStatus
                    };
                });

                let totalComissaoCents = 0;
                (assignedCustomers || []).forEach((c) => {
                    const priceCents = Math.round((Number(c.price) || 0) * 100);
                    if (priceCents <= 0) return;
                    const pct = resolveCustomerCommissionPercent({
                        comissaoPercentual: c.comissao_percentual,
                        poolSize: c.pool_size,
                    });
                    if (pct > 0) {
                        totalComissaoCents += Math.round((priceCents * pct) / 100);
                    }
                });
                const totalComissaoSum = totalComissaoCents / 100;
                const formattedCommission = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalComissaoSum);

                setStats({
                    activeCustomers: assignedCustomers.length,
                    // ✅ Conta apenas as visitas PENDENTES (não o total)
                    pendingTickets: todayVisits.filter(v => v.status === 'pendente').length,
                    myCommissions: formattedCommission
                });
                setUpcomingVisits(sortTodayVisits(todayVisits));
                setMyCustomers(assignedCustomers);
            } catch (error) {
                console.error("Erro ao buscar métricas do funcionário", error);
            } finally {
                setDataLoading(false);
            }
        }

        fetchUserAndData();

        return () => {
            const metaTheme = document.querySelector('meta[name="theme-color"]');
            if (metaTheme) metaTheme.setAttribute('content', '#ffffff');

            document.documentElement.style.backgroundColor = '#fcfbf8';
            document.body.style.backgroundColor = '#fcfbf8';
        };
    }, [router]);

    // Atualiza cards de "Visitas de Hoje" ao vivo quando o dono altera prioridade ou status
    useEffect(() => {
        if (!profile?.company_id) return;

        const channel = supabase
            .channel(`employee_schedules:${profile.company_id}`)
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'cleaning_schedules',
                    filter: `company_id=eq.${profile.company_id}`,
                },
                (payload) => {
                    const updated = payload.new;
                    if (!updated?.id) return;

                    setUpcomingVisits((prev) => {
                        const exists = prev.some((v) => v.id === updated.id);
                        if (!exists) return prev;
                        return sortTodayVisits(
                            prev.map((v) =>
                                v.id === updated.id
                                    ? {
                                          ...v,
                                          is_priority: Boolean(updated.is_priority),
                                          priority_note: updated.priority_note ?? null,
                                          priority_set_at: updated.priority_set_at ?? null,
                                          priority_set_by: updated.priority_set_by ?? null,
                                          status:
                                              updated.status?.toLowerCase() === 'concluido' ||
                                              updated.status?.toLowerCase() === 'concluído'
                                                  ? 'concluido'
                                                  : v.status,
                                      }
                                    : v
                            )
                        );
                    });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [profile?.company_id]);

    const handleLogout = async () => {
        await unsubscribeCurrentDeviceFromPush().catch(() => {});
        localStorage.removeItem('company_id');
        localStorage.removeItem('role_id');
        localStorage.removeItem('user_role');
        localStorage.removeItem('profile_id');
        supabase.auth.signOut().catch(console.error);
        router.push('/login');
    };

    const clientesFiltradosPorDia = myCustomers.filter((c) => filtrarClientePorDiaRota(c, filtroDia));
    const clientesExibidos = filtroDia === '' ? clientesFiltradosPorDia.slice(0, 4) : clientesFiltradosPorDia;
    const priorityPendingCount = upcomingVisits.filter(
        (v) => v.is_priority && v.status === 'pendente'
    ).length;

    if (loading) {
        return <SplashScreen message="Carregando painel do funcionário..." />;
    }

    return (
        <div className="min-h-screen font-sans flex flex-col">
            {/* Header */}
            <header className="gradient-hero px-4 sm:px-6 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-10 text-white shadow-md">
                <div className="max-w-4xl mx-auto">
                    <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2">
                            <Droplets className="h-6 w-6 text-cyan-200" />
                            <span className="font-bold tracking-tight text-lg">Pureza Azul</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <NotificationBell variant="light" />
                            <button onClick={handleLogout} className="flex items-center gap-2 text-sm opacity-80 hover:opacity-100 transition-opacity py-1 px-1.5 -mr-1.5">
                                <LogOut className="h-4 w-4" />
                                Sair
                            </button>
                        </div>
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold animate-fade-in">{greeting}, {profile?.full_name?.split(' ')[0] || 'Usuário'}!</h1>
                    <p className="text-sm opacity-75 mt-1">Veja seus clientes e chamados do dia</p>
                </div>
            </header>

            {/* Main Content */}
            <div className="flex-1 bg-slate-50 pb-[calc(6rem+env(safe-area-inset-bottom))]">
                <main className="max-w-4xl mx-auto px-4 sm:px-5 -mt-8 relative z-20">
                {/* Weather Card */}
                <div className="mb-4 animate-slide-up bg-white/60 backdrop-blur-sm rounded-xl p-3.5 sm:p-4 border border-cyan-100 shadow-sm">
                    {weatherLoading ? (
                        <div className="flex items-center gap-3 text-slate-600 justify-center py-2">
                            <Thermometer className="h-5 w-5 animate-pulse text-cyan-600" />
                            <span className="text-sm font-bold uppercase tracking-widest">Buscando clima...</span>
                        </div>
                    ) : weather ? (
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                                <span className="text-4xl sm:text-5xl drop-shadow-md shrink-0">{weather.icon}</span>
                                <div className="min-w-0">
                                    <div className="flex items-baseline gap-2 flex-wrap">
                                        <span className="text-2xl sm:text-3xl font-bold text-slate-800">{weather.temperature}°C</span>
                                        <span className="text-xs text-slate-500 uppercase truncate">{weather.city}</span>
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5 truncate">{weather.description}</p>
                                </div>
                            </div>
                        </div>
                    ) : null}
                </div>

                {/* Stats Row */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-8 animate-slide-up" style={{ animationDelay: "0.1s" }}>
                    <StatCard icon={<Calendar className="h-6 w-6" />} value={dataLoading ? '...' : stats.pendingTickets} label="Pendentes hoje" />
                    <StatCard icon={<Users className="h-6 w-6" />} value={dataLoading ? '...' : stats.activeCustomers} label="Meus clientes" />
                    <StatCard icon={<TrendingUp className="h-6 w-6 text-emerald-500" />} value={dataLoading ? '...' : (stats.myCommissions || 'R$ 0,00')} label="Comissão" />
                </div>

                {/* Register Visit CTA */}
                <div className="animate-slide-up mb-8" style={{ animationDelay: "0.15s" }}>
                    <button onClick={() => router.push('/visita/nova')} className="w-full gradient-success text-white rounded-xl p-5 text-left shadow-md hover:shadow-xl transition-shadow group relative overflow-hidden">
                        <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-10 -mt-10 group-active:scale-110 transition-transform"></div>
                        <div className="flex items-center justify-between gap-3 relative z-10">
                            <div className="min-w-0">
                                <p className="text-lg font-bold tracking-tight mb-0.5">Registrar Visita</p>
                                <p className="text-emerald-50 text-sm opacity-90">Fotos, medições e cobrança</p>
                            </div>
                            <div className="bg-emerald-700/30 rounded-full p-3 shrink-0 group-hover:scale-110 transition-transform">
                                <Camera className="h-6 w-6 text-white" />
                            </div>
                        </div>
                    </button>
                </div>

                {/* Produtos Ausentes CTA */}
                <div className="animate-slide-up mb-8" style={{ animationDelay: "0.18s" }}>
                    <button
                        onClick={() => router.push('/produtos-clientes')}
                        className="w-full bg-white rounded-xl p-3.5 sm:p-4 shadow-sm border border-slate-200 text-left hover:shadow-md hover:border-cyan-200 transition-all flex items-center justify-between gap-3 group"
                    >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="bg-teal-50 rounded-full p-2.5 sm:p-3 border border-teal-100 text-[#008080] shrink-0 group-hover:scale-105 transition-transform">
                                <Package className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                                <p className="font-bold text-slate-800 text-sm">Produtos Ausentes</p>
                                <p className="text-xs text-slate-500 mt-0.5">Gerencie os produtos faltantes nos seus clientes</p>
                            </div>
                        </div>
                        <span className="text-xs font-bold text-[#008080] bg-teal-50 px-2.5 sm:px-3 py-1.5 rounded-full border border-teal-200/70 shrink-0 whitespace-nowrap">
                            Acessar
                        </span>
                    </button>
                </div>

                {/* Visitas de Hoje Section */}
                <section className="animate-slide-up" style={{ animationDelay: "0.2s" }}>
                    <div className="flex items-center justify-between mb-4 gap-2">
                        <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Visitas de Hoje</h2>
                        {priorityPendingCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
                                <AlertCircle className="h-3 w-3" />
                                {priorityPendingCount}{' '}
                                {priorityPendingCount === 1 ? 'prioridade' : 'prioridades'}
                            </span>
                        )}
                    </div>
                    <div className="space-y-3">
                        {dataLoading ? (
                            <div className="space-y-3 animate-pulse">
                                <div className="bg-card h-24 rounded-xl border border-border"></div>
                                <div className="bg-card h-24 rounded-xl border border-border"></div>
                            </div>
                        ) : upcomingVisits.length > 0 ? (
                            upcomingVisits.map((visit) => {
                                return (
                                    <ChamadoCard
                                        key={visit.id}
                                        title={visit.customers?.pool_size ? `Piscina ${visit.customers.pool_size}` : 'Limpeza de Piscina'}
                                        client={visit.customers?.name || 'Cliente Desconhecido'}
                                        address={visit.customers?.address || 'Sem endereço'}
                                        status={visit.status}
                                        isPriority={Boolean(visit.is_priority)}
                                        priorityNote={visit.priority_note}
                                        onClick={() => router.push(`/visita/nova?clienteId=${visit.customer_id}`)}
                                        onGpsClick={() => setGpsCustomer({
                                            name: visit.customers?.name,
                                            address: visit.customers?.address
                                        })}
                                    />
                                );
                            })
                        ) : (
                            <div className="bg-card rounded-xl p-6 text-center border border-border mt-4">
                                <p className="text-muted-foreground font-medium text-sm">Nenhuma limpeza agendada para você hoje.</p>
                            </div>
                        )}
                    </div>
                </section>

                {/* Clientes Section */}
                <section className="mt-8 mb-8 animate-slide-up" style={{ animationDelay: "0.3s" }}>
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">Meus Clientes</h2>
                        <span onClick={() => router.push('/clientes')} className="text-xs text-primary font-medium cursor-pointer hover:underline">Ver todos</span>
                    </div>

                    {/* Combobox de filtro por dia da rota */}
                    <div className="mb-3 space-y-2">
                        <div className="relative">
                            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                            <select
                                aria-label="Filtrar meus clientes por dia da rota"
                                value={filtroDia}
                                onChange={(e) => setFiltroDia(e.target.value)}
                                className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm appearance-none cursor-pointer"
                            >
                                <option value="">Todos os dias da rota</option>
                                {DIAS_SEMANA.map((dia) => (
                                    <option key={dia.id} value={String(dia.id)}>
                                        {dia.fullName}
                                    </option>
                                ))}
                                <option value="__sem_dia__">Sem dia de rota definido</option>
                            </select>
                            <svg className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                        </div>

                        {filtroDia !== '' && !dataLoading && (
                            <div className="flex items-center justify-between px-1 text-xs">
                                <span className="font-medium text-slate-500 tabular-nums">
                                    {clientesFiltradosPorDia.length}{' '}
                                    {clientesFiltradosPorDia.length === 1 ? 'cliente na rota' : 'clientes na rota'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setFiltroDia('')}
                                    className="inline-flex items-center gap-1 font-semibold text-[#008080] hover:text-teal-800 transition-colors cursor-pointer"
                                >
                                    <X className="h-3.5 w-3.5" />
                                    Limpar filtro
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="space-y-3">
                        {dataLoading ? (
                             <div className="bg-card h-20 rounded-xl border border-border animate-pulse"></div>
                        ) : clientesExibidos.length > 0 ? (
                            clientesExibidos.map((customer) => (
                                <ClientCard 
                                    key={customer.id}
                                    name={customer.name} 
                                    address={customer.address || 'Sem endereço'} 
                                    phone={customer.whatsapp || 'Não informado'} 
                                    cleaningDays={formatarDiasRotaCliente(customer)}
                                    onClick={() => router.push(`/clientes/${customer.id}`)}
                                    onGpsClick={() => setGpsCustomer(customer)}
                                />
                            ))
                        ) : (
                            <div className="bg-card rounded-xl p-6 text-center border border-border mt-4 space-y-2">
                                <p className="text-muted-foreground font-medium text-sm">
                                    {filtroDia !== ''
                                        ? 'Nenhum cliente encontrado para este dia da rota.'
                                        : 'Nenhum cliente disponível no momento.'}
                                </p>
                                {filtroDia !== '' && (
                                    <button
                                        type="button"
                                        onClick={() => setFiltroDia('')}
                                        className="text-xs font-semibold text-[#008080] hover:text-teal-800 transition-colors cursor-pointer"
                                    >
                                        Limpar filtro
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </section>
            </main>

            <GpsNavigationModal
                isOpen={!!gpsCustomer}
                onClose={() => setGpsCustomer(null)}
                address={gpsCustomer?.address}
                clientName={gpsCustomer?.name}
            />
        </div>
    </div>
);
}
