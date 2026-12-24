'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/navigation';
import { useWeather } from '../../hooks/useWeather';
import { Droplets, LogOut, Camera, Users, UserPlus, Package, PlusCircle, Calendar, MapPin, Clock, TrendingUp, Waves, Thermometer, Wallet, User, DollarSign, Navigation, CalendarCheck2, X, AlertTriangle, Flag } from "lucide-react";
import SplashScreen from '../../components/SplashScreen';
import GpsNavigationModal from '../../components/GpsNavigationModal';
import VisitPriorityModal from '../../components/VisitPriorityModal';
import NotificationBell from '../../components/NotificationBell';
import { unsubscribeCurrentDeviceFromPush } from '../../services/notifications';
import { sortTodayVisits } from '../../services/visitPriority';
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

const QuickCard = ({ icon, title, subtitle, onClick }) => (
    <button onClick={onClick} className="bg-white w-full rounded-xl p-3.5 sm:p-4 shadow-sm border border-slate-200 text-left hover:shadow-md hover:border-cyan-200 transition-all group min-w-0">
        <div className="mb-2 group-hover:scale-110 transition-transform inline-block">{icon}</div>
        <p className="font-bold text-sm sm:text-base text-slate-800 leading-snug">{title}</p>
        <p className="text-[11px] sm:text-xs text-slate-500 mt-1 font-medium">{subtitle}</p>
    </button>
);

const VisitCard = ({ id, name, address, funcionarioName, time, status, cleaningDays, isPriority, priorityNote, onClick, onGpsClick, onPriorityClick }) => {
    const isCompleted = ["concluido", "concluído", "confirmada", "em_execucao"].includes(status?.toLowerCase());
    const showPriorityHighlight = Boolean(isPriority && !isCompleted);

    return (
        <div
            onClick={onClick}
            className={`w-full text-left rounded-xl p-3.5 sm:p-4 shadow-sm border flex items-center gap-3 sm:gap-4 hover:shadow-md transition-all cursor-pointer group ${
                showPriorityHighlight
                    ? 'bg-rose-50/40 border-rose-300 ring-1 ring-rose-200/70 hover:border-rose-400'
                    : 'bg-white border-slate-100 hover:border-blue-200'
            }`}
        >
            <div
                className={`rounded-full p-2.5 sm:p-3 border shrink-0 ${
                    showPriorityHighlight
                        ? 'bg-rose-100 border-rose-200'
                        : 'bg-cyan-50 border-cyan-100'
                }`}
            >
                {showPriorityHighlight ? (
                    <AlertTriangle className="h-5 w-5 text-rose-600" />
                ) : (
                    <Waves className="h-5 w-5 text-cyan-600" />
                )}
            </div>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="font-bold text-sm sm:text-base text-slate-800 truncate">{name}</p>
                    {showPriorityHighlight && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full border border-rose-200 shrink-0">
                            Prioridade
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1 min-w-0">
                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">{address || 'Endereço não cadastrado'}</span>
                    {onGpsClick && address && address !== 'Sem endereço' && address !== 'Endereço não cadastrado' && address !== 'Endereço não informado' && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onGpsClick(e);
                            }}
                            className="shrink-0 text-[10px] text-[#008080] bg-teal-50 hover:bg-teal-100 px-1.5 py-0.5 rounded border border-teal-200/60 font-semibold flex items-center gap-0.5 ml-1 transition-colors"
                            title="Abrir GPS"
                        >
                            <Navigation className="h-2.5 w-2.5" />
                            GPS
                        </button>
                    )}
                </div>
                {funcionarioName && (
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1 min-w-0">
                        <User className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{funcionarioName}</span>
                    </div>
                )}
                {showPriorityHighlight && priorityNote && (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 bg-white/90 border border-rose-200/80 rounded-lg px-2 py-1 max-w-full">
                        <AlertTriangle className="h-3 w-3 shrink-0 text-rose-500" />
                        <span className="truncate" title={priorityNote}>{priorityNote}</span>
                    </div>
                )}
                {cleaningDays && (
                    <p className="text-[11px] font-medium text-[#008080] mt-1 truncate">
                        Limpeza: {cleaningDays}
                    </p>
                )}
            </div>
            {(time || status || (onPriorityClick && !isCompleted)) && (
                <div className="text-right shrink-0 flex flex-col justify-between items-end gap-1.5">
                    {time && (
                        <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {time}
                        </div>
                    )}
                    {status && (
                        <span className={`text-[10px] sm:text-[11px] font-bold whitespace-nowrap ${isCompleted ? "text-emerald-600 bg-emerald-50 px-2 sm:px-2.5 py-0.5 rounded-full border border-emerald-100" : "text-amber-600 bg-amber-50 px-2 sm:px-2.5 py-0.5 rounded-full border border-amber-100"}`}>
                            {isCompleted ? 'Concluído' : 'Pendente'}
                        </span>
                    )}
                    {onPriorityClick && !isCompleted && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onPriorityClick(e);
                            }}
                            title={showPriorityHighlight ? 'Editar ou remover prioridade' : 'Marcar como prioridade'}
                            className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold whitespace-nowrap px-2 sm:px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                                showPriorityHighlight
                                    ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700 shadow-xs'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200'
                            }`}
                        >
                            <Flag className="h-3 w-3" />
                            {showPriorityHighlight ? 'Prioritária' : 'Priorizar'}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

export default function Dashboard() {
    const [profile, setProfile] = useState(null);
    const [loading, setLoading] = useState(true);
    const [gpsCustomer, setGpsCustomer] = useState(null);
    const [priorityModalVisit, setPriorityModalVisit] = useState(null);
    const router = useRouter();

    // Métricas reais do Supabase
    const [stats, setStats] = useState({ visitsToday: null, activeCustomers: null, totalRevenue: null });
    const [upcomingVisits, setUpcomingVisits] = useState([]);
    const [allCustomers, setAllCustomers] = useState([]);
    const [employeeMap, setEmployeeMap] = useState({});
    const [filtroDia, setFiltroDia] = useState('');
    const [dataLoading, setDataLoading] = useState(true);

    const currentHour = new Date().getHours();
    const greeting = currentHour < 12 ? "Bom dia" : currentHour < 18 ? "Boa tarde" : "Boa noite";
    const { weather, loading: weatherLoading } = useWeather();

    useEffect(() => {
        async function fetchUserAndData() {
            // iOS Safari Notch Sync
            const metaTheme = document.querySelector('meta[name="theme-color"]');
            if (metaTheme) metaTheme.setAttribute('content', '#122b3a');

            document.documentElement.style.backgroundColor = '#122b3a';
            document.body.style.backgroundColor = '#122b3a';

            setLoading(true);
            const { data: { user }, error: authError } = await supabase.auth.getUser();

            if (authError || !user) {
                router.push('/login');
                return;
            }

            const { data: userProfile } = await supabase
                .from('profiles')
                .select('full_name, company_id, role_id, roles(name)')
                .eq('id', user.id)
                .single();

            if (userProfile && userProfile.company_id) {
                const roleName = Array.isArray(userProfile.roles)
                    ? userProfile.roles[0]?.name
                    : userProfile.roles?.name;

                if (roleName?.toLowerCase() === 'funcionario') {
                    router.push('/funcionario');
                    return;
                }

                localStorage.setItem("company_id", userProfile.company_id);
                localStorage.setItem("role_id", userProfile.role_id);
                localStorage.setItem("user_role", roleName);

                setProfile({ ...userProfile, roleName });
                setLoading(false); // Libera a tela imediatamente

                // Busca dados em background
                fetchMetrics(userProfile.company_id);
            } else {
                // Sessão fantasma ou não vinculada a empresa
                await supabase.auth.signOut();
                router.push('/login?erro=sem_empresa');
            }
        }

        async function fetchMetrics(companyId) {
            setDataLoading(true);
            const agora = new Date();
            const todayStr = getHojeStr(agora);

            try {
                // Garante que a agenda do mês vigente esteja gerada para todos os clientes
                await garantirAgendaMesEmpresa(companyId);

                // ✅ Limites do dia LOCAL (evita contar visitas após 21h como do dia seguinte)
                const { inicioISO: inicioHoje, fimISO: fimHoje } = getLimitesDiaLocalISO(agora);

                const [customersRes, schedulesTodayRes, employeesRes, allCustomersRes, visitsTodayRes] = await Promise.all([
                    supabase.from('customers').select('*', { count: 'exact', head: true }).eq('company_id', companyId),
                    supabase.from('cleaning_schedules')
                        .select('*, customers(*)')
                        .eq('company_id', companyId)
                        .eq('data_agendada', todayStr)
                        .order('created_at', { ascending: true }),
                    supabase.from('profiles')
                        .select('id, full_name')
                        .eq('company_id', companyId),
                    supabase.from('customers')
                        .select('id, name, address, pool_size, price, funcionario_id, dia_limpeza, customer_cleaning_days(dia_semana)')
                        .eq('company_id', companyId)
                        .order('name', { ascending: true }),
                    supabase.from('visits')
                        .select('customer_id')
                        .gte('created_at', inicioHoje)
                        .lt('created_at', fimHoje)
                ]);

                const completedCustomerIds = new Set(
                    (visitsTodayRes.data || []).map(v => v.customer_id)
                );

                const employeeMapObj = {};
                (employeesRes.data || []).forEach((emp) => {
                    employeeMapObj[emp.id] = emp.full_name;
                });

                const customerMap = {};
                let totalRevenueSum = 0;
                const companyCustomers = allCustomersRes.data || [];
                companyCustomers.forEach((cust) => {
                    customerMap[cust.id] = cust;
                    totalRevenueSum += cust.price || 0;
                });

                const formattedRevenue = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalRevenueSum);

                const visitsWithFunc = (schedulesTodayRes.data || []).map((visit) => {
                    const cust = customerMap[visit.customer_id] || (Array.isArray(visit.customers) ? visit.customers[0] : visit.customers);
                    const assignedId = cust?.funcionario_id || visit.funcionario_id;
                    const funcionarioName = assignedId ? (employeeMapObj[assignedId] || 'Não informado') : 'Não atribuído';
                    
                    const isCompletedInSchedule = visit.status?.toLowerCase() === 'concluido' || visit.status?.toLowerCase() === 'concluído';
                    const isCompletedInVisits = completedCustomerIds.has(visit.customer_id);
                    const resolvedStatus = (isCompletedInSchedule || isCompletedInVisits) ? 'concluido' : 'pendente';

                    return {
                        ...visit,
                        customers: cust || visit.customers,
                        assignedEmployeeId: assignedId || null,
                        funcionarioName,
                        status: resolvedStatus
                    };
                });

                setStats({
                    activeCustomers: customersRes.count || 0,
                    visitsToday: visitsWithFunc.length,
                    totalRevenue: formattedRevenue
                });
                setEmployeeMap(employeeMapObj);
                setAllCustomers(companyCustomers);
                setUpcomingVisits(sortTodayVisits(visitsWithFunc));
            } catch (error) {
                console.error("Erro ao buscar métricas", error);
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

    const handleLogout = async () => {
        await unsubscribeCurrentDeviceFromPush().catch(() => {});
        localStorage.removeItem('company_id');
        localStorage.removeItem('role_id');
        localStorage.removeItem('user_role');
        supabase.auth.signOut().catch(console.error);
        router.push('/login');
    };

    const handlePrioritySaved = (updatedSchedule) => {
        setUpcomingVisits((prev) =>
            sortTodayVisits(
                prev.map((v) =>
                    v.id === updatedSchedule.id
                        ? {
                              ...v,
                              is_priority: updatedSchedule.is_priority,
                              priority_note: updatedSchedule.priority_note,
                              priority_set_at: updatedSchedule.priority_set_at,
                              priority_set_by: updatedSchedule.priority_set_by,
                          }
                        : v
                )
            )
        );
    };

    const diaSemanaHoje = new Date().getDay();
    const exibindoHoje = filtroDia === '' || (filtroDia !== '__sem_dia__' && Number(filtroDia) === diaSemanaHoje);
    const diaSelecionadoInfo = DIAS_SEMANA.find((d) => String(d.id) === filtroDia);

    const tituloSecaoVisitas = exibindoHoje
        ? 'Visitas de Hoje'
        : filtroDia === '__sem_dia__'
            ? 'Clientes sem Dia de Rota'
            : `Rota de ${diaSelecionadoInfo?.fullName || ''}`;

    const clientesRotaFiltrados = exibindoHoje
        ? []
        : allCustomers.filter((cust) => filtrarClientePorDiaRota(cust, filtroDia));

    const totalExibido = exibindoHoje ? upcomingVisits.length : clientesRotaFiltrados.length;
    const priorityPendingCount = exibindoHoje
        ? upcomingVisits.filter((v) => v.is_priority && v.status === 'pendente').length
        : 0;

    if (loading) {
        return <SplashScreen message="Carregando painel..." />;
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
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold animate-fade-in">{greeting}, {profile?.full_name?.split(' ')[0] || 'Usuário'}!</h1>
                        <p className="text-sm opacity-75 mt-1">O que vamos fazer hoje?</p>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <div className="flex-1 bg-slate-50 pb-[calc(6rem+env(safe-area-inset-bottom))]">
                <main className="max-w-4xl mx-auto px-4 sm:px-5 -mt-8 relative z-20">
                    {/* Weather Card */}
                    <div className="mb-4 animate-slide-up bg-white/40 backdrop-blur-sm rounded-xl p-3.5 sm:p-4 border border-cyan-100 shadow-sm">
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
                        <StatCard icon={<Calendar className="h-6 w-6" />} value={stats.visitsToday !== null ? stats.visitsToday : '...'} label="Visitas hoje" />
                        <StatCard icon={<Users className="h-6 w-6" />} value={stats.activeCustomers !== null ? stats.activeCustomers : '...'} label="Clientes ativos" />
                        <StatCard 
                            icon={<TrendingUp className="h-6 w-6 text-emerald-500" />} 
                            value={stats.totalRevenue !== null ? stats.totalRevenue : '...'} 
                            label="Faturamento total" 
                            onClick={() => router.push('/funcionarios/comissoes')}
                        />
                    </div>

                    {/* Register Visit CTA */}
                    <div className="animate-slide-up mb-8" style={{ animationDelay: "0.2s" }}>
                        <button onClick={() => router.push('/visita/nova')} className="w-full gradient-success text-white rounded-xl p-5 text-left shadow-md hover:shadow-xl transition-shadow group relative overflow-hidden">
                            <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-10 -mt-10 group-active:scale-110 transition-transform"></div>
                            <div className="flex items-center justify-between relative z-10">
                                <div>
                                    <p className="text-lg font-bold tracking-tight mb-0.5">Registrar Visita</p>
                                    <p className="text-emerald-50 text-sm opacity-90">Fotos, medições e cobrança</p>
                                </div>
                                <div className="bg-emerald-700/30 rounded-full p-3 group-hover:scale-110 transition-transform">
                                    <Camera className="h-6 w-6 text-white" />
                                </div>
                            </div>
                        </button>
                    </div>

                    {/* Quick Access */}
                    <section className="mb-8 animate-slide-up" style={{ animationDelay: "0.3s" }}>
                        <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-4">Acesso Rápido</h2>
                        <div className="grid grid-cols-2 gap-3">
                            <QuickCard onClick={() => router.push('/clientes')} icon={<Users className="h-5 w-5 text-blue-500" />} title="Meus Clientes" subtitle="Sua carteira" />
                            <QuickCard onClick={() => router.push('/clientes/novo')} icon={<UserPlus className="h-5 w-5 text-blue-500" />} title="Novo Cliente" subtitle="Cadastrar" />
                            <QuickCard onClick={() => router.push('/produtos')} icon={<Package className="h-5 w-5 text-blue-500" />} title="Meus Produtos" subtitle="Seu estoque" />
                            <QuickCard onClick={() => router.push('/produtos/novo')} icon={<PlusCircle className="h-5 w-5 text-blue-500" />} title="Novo Produto" subtitle="Cadastrar" />
                            <QuickCard onClick={() => router.push('/produtos-clientes')} icon={<Package className="h-5 w-5 text-blue-500" />} title="Produtos Ausentes" subtitle="Faltantes nos clientes" />
                            {/* <QuickCard onClick={() => router.push('/chamados')} icon={<Calendar className="h-5 w-5 text-blue-500" />} title="Meus Chamados" subtitle="Agendamentos" /> */}
                            {/* <QuickCard onClick={() => router.push('/chamados/novo')} icon={<PlusCircle className="h-5 w-5 text-blue-500" />} title="Novo Chamado" subtitle="Gerar serviço" /> */}
                            <QuickCard onClick={() => router.push('/funcionarios/comissoes')} icon={<Wallet className="h-5 w-5 text-blue-500" />} title="Comissões" subtitle="Fechamento mensal" />
                            {profile?.roleName?.toLowerCase() !== 'funcionario' && (
                                <>
                                    <QuickCard onClick={() => router.push('/financeiro')} icon={<DollarSign className="h-5 w-5 text-blue-500" />} title="Financeiro" subtitle="Controle de gastos" />
                                    <QuickCard onClick={() => router.push('/pagamentos')} icon={<CalendarCheck2 className="h-5 w-5 text-blue-500" />} title="Controle de Pagamentos" subtitle="Mensalidades dos clientes" />
                                </>
                            )}
                        </div>
                    </section>

                    {/* Upcoming Visits / Route by Day */}
                    <section className="mb-8 animate-slide-up" style={{ animationDelay: "0.4s" }}>
                        <div className="flex items-center justify-between gap-2 mb-3">
                            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">{tituloSecaoVisitas}</h2>
                            {priorityPendingCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
                                    <AlertTriangle className="h-3 w-3" />
                                    {priorityPendingCount}{' '}
                                    {priorityPendingCount === 1 ? 'prioridade' : 'prioridades'}
                                </span>
                            )}
                        </div>

                        {/* Combobox de filtro por dia da rota */}
                        <div className="mb-3 space-y-2">
                            <div className="relative">
                                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                                <select
                                    aria-label="Filtrar visitas por dia da rota"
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
                                        {totalExibido}{' '}
                                        {totalExibido === 1 ? 'cliente na rota' : 'clientes na rota'}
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
                                <div className="bg-white rounded-[20px] p-6 text-center border border-slate-100 shadow-sm animate-pulse">
                                    <div className="bg-slate-100 w-full h-12 rounded-lg mb-2"></div>
                                    <div className="bg-slate-100 w-full h-12 rounded-lg mb-2"></div>
                                </div>
                            ) : exibindoHoje ? (
                                upcomingVisits.length > 0 ? (
                                    upcomingVisits.map((visit) => {
                                        return (
                                            <VisitCard
                                                key={visit.id}
                                                id={visit.id}
                                                name={visit.customers?.name || 'Cliente Desconhecido'}
                                                address={visit.customers?.address || ''}
                                                funcionarioName={visit.funcionarioName}
                                                status={visit.status}
                                                isPriority={Boolean(visit.is_priority)}
                                                priorityNote={visit.priority_note}
                                                onClick={() => router.push(`/visita/nova?clienteId=${visit.customer_id}`)}
                                                onGpsClick={() => setGpsCustomer({
                                                    name: visit.customers?.name,
                                                    address: visit.customers?.address
                                                })}
                                                onPriorityClick={() => setPriorityModalVisit({
                                                    id: visit.id,
                                                    customerName: visit.customers?.name || 'Cliente Desconhecido',
                                                    funcionarioName: visit.funcionarioName,
                                                    hasAssignedEmployee: Boolean(visit.assignedEmployeeId),
                                                    isPriority: Boolean(visit.is_priority),
                                                    priorityNote: visit.priority_note || '',
                                                })}
                                            />
                                        );
                                    })
                                ) : (
                                    <div className="bg-white rounded-[20px] p-8 text-center border border-slate-100 shadow-sm">
                                        <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3">
                                            <Calendar className="h-8 w-8 text-slate-300" />
                                        </div>
                                        <p className="text-slate-800 font-bold">Agenda Livre Hoje!</p>
                                        <p className="text-slate-400 text-sm font-medium mt-1">Nenhuma limpeza agendada para o dia de hoje.</p>
                                    </div>
                                )
                            ) : clientesRotaFiltrados.length > 0 ? (
                                clientesRotaFiltrados.map((cust) => {
                                    const funcionarioName = cust.funcionario_id
                                        ? (employeeMap[cust.funcionario_id] || 'Não informado')
                                        : 'Não atribuído';
                                    return (
                                        <VisitCard
                                            key={cust.id}
                                            id={cust.id}
                                            name={cust.name || 'Cliente Desconhecido'}
                                            address={cust.address || ''}
                                            funcionarioName={funcionarioName}
                                            cleaningDays={formatarDiasRotaCliente(cust)}
                                            onClick={() => router.push(`/clientes/${cust.id}`)}
                                            onGpsClick={() => setGpsCustomer({
                                                name: cust.name,
                                                address: cust.address
                                            })}
                                        />
                                    );
                                })
                            ) : (
                                <div className="bg-white rounded-[20px] p-8 text-center border border-slate-100 shadow-sm space-y-2">
                                    <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3">
                                        <Calendar className="h-8 w-8 text-slate-300" />
                                    </div>
                                    <p className="text-slate-800 font-bold">
                                        {filtroDia === '__sem_dia__'
                                            ? 'Todos os clientes têm rota definida'
                                            : `Agenda Livre — ${diaSelecionadoInfo?.fullName || 'dia selecionado'}`}
                                    </p>
                                    <p className="text-slate-400 text-sm font-medium">
                                        {filtroDia === '__sem_dia__'
                                            ? 'Nenhum cliente está sem dia de limpeza cadastrado.'
                                            : 'Nenhum cliente cadastrado para este dia da rota.'}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setFiltroDia('')}
                                        className="text-xs font-semibold text-[#008080] hover:text-teal-800 transition-colors cursor-pointer pt-1"
                                    >
                                        Limpar filtro
                                    </button>
                                </div>
                            )}
                        </div>
                    </section>
                </main>
            </div>

            <GpsNavigationModal
                isOpen={!!gpsCustomer}
                onClose={() => setGpsCustomer(null)}
                address={gpsCustomer?.address}
                clientName={gpsCustomer?.name}
            />

            <VisitPriorityModal
                isOpen={!!priorityModalVisit}
                onClose={() => setPriorityModalVisit(null)}
                visit={priorityModalVisit}
                onSaved={handlePrioritySaved}
            />
        </div>
    );
};
