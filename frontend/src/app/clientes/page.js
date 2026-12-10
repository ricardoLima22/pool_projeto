// src/app/clientes/page.js
'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase'; // Caminho relativo corrigido
import { useRouter } from 'next/navigation';
import SplashScreen from '../../components/SplashScreen';
import { DIAS_SEMANA } from '../../lib/scheduleGenerator';
import GpsNavigationModal from '../../components/GpsNavigationModal';
import PageHeader from '../../components/PageHeader';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Navigation, MoreVertical, Calendar, Package, X } from 'lucide-react';

const LEGACY_DAY_MATCHERS = [
    { id: 1, pattern: /(?:^|[\s,;/|-])seg/ },
    { id: 2, pattern: /(?:^|[\s,;/|-])ter/ },
    { id: 3, pattern: /(?:^|[\s,;/|-])qua/ },
    { id: 4, pattern: /(?:^|[\s,;/|-])qui/ },
    { id: 5, pattern: /(?:^|[\s,;/|-])sex/ },
    { id: 6, pattern: /(?:^|[\s,;/|-])sab/ },
    { id: 0, pattern: /(?:^|[\s,;/|-])dom/ },
];

function getDiasRotaCliente(cliente) {
    if (Array.isArray(cliente.customer_cleaning_days) && cliente.customer_cleaning_days.length > 0) {
        return cliente.customer_cleaning_days
            .map((d) => Number(d.dia_semana))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    }

    if (typeof cliente.dia_limpeza === 'string' && cliente.dia_limpeza.trim() !== '') {
        const normalizado = cliente.dia_limpeza
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();

        return LEGACY_DAY_MATCHERS
            .filter(({ pattern }) => pattern.test(normalizado))
            .map(({ id }) => id);
    }

    return [];
}

export default function ListagemClientes() {
    const [clientes, setClientes] = useState([]);
    const [busca, setBusca] = useState('');
    const [loading, setLoading] = useState(true);
    const [userRole, setUserRole] = useState('');
    const [gpsClient, setGpsClient] = useState(null);
    const [funcionarios, setFuncionarios] = useState([]);
    const [filtroFuncionario, setFiltroFuncionario] = useState('');
    const [filtroDia, setFiltroDia] = useState('');
    const router = useRouter();

    useEffect(() => {
        const role = localStorage.getItem('user_role');
        if (role) setUserRole(role.toLowerCase());

        async function fetchClientes() {
            const { data: { user } } = await supabase.auth.getUser();

            if (user) {
                // 1. Primeiro pegamos a empresa e a role do perfil do usuário
                const { data: profile } = await supabase
                    .from('profiles')
                    .select('company_id, role_id, roles(name)')
                    .eq('id', user.id)
                    .single();

                if (profile?.company_id) {
                    const roleName = Array.isArray(profile.roles)
                        ? profile.roles[0]?.name
                        : profile.roles?.name;

                    const storedRole = localStorage.getItem('user_role');
                    const isFuncionario = (roleName?.toLowerCase() === 'funcionario') || (storedRole?.toLowerCase() === 'funcionario');

                    // 2. Buscamos os clientes filtrados por essa empresa trazendo os dias de limpeza
                    let query = supabase
                        .from('customers')
                        .select('*, customer_cleaning_days(dia_semana)')
                        .eq('company_id', profile.company_id);

                    // Se for funcionário, exibe apenas os clientes atribuídos a ele
                    if (isFuncionario) {
                        query = query.eq('funcionario_id', user.id);
                    } else {
                        // Para dono/admin: busca a lista de funcionários da empresa para o filtro
                        const { data: funcData } = await supabase
                            .from('profiles')
                            .select('id, full_name')
                            .eq('company_id', profile.company_id)
                            .order('full_name', { ascending: true });
                        setFuncionarios(funcData || []);
                    }

                    const { data } = await query.order('name', { ascending: true });

                    setClientes(data || []);
                }
            }
            setLoading(false);
        }
        fetchClientes();
    }, []);

    // Filtro de busca em tempo real + filtro por funcionário + filtro por dia da rota
    const temFiltroAtivo = busca.trim() !== '' || filtroFuncionario !== '' || filtroDia !== '';

    const clientesFiltrados = clientes.filter(c => {
        const matchNome = (c.name || '').toLowerCase().includes(busca.toLowerCase());
        const matchFuncionario =
            filtroFuncionario === '' ||
            (filtroFuncionario === '__sem_funcionario__' ? !c.funcionario_id : c.funcionario_id === filtroFuncionario);

        let matchDia = true;
        if (filtroDia === '__sem_dia__') {
            matchDia = getDiasRotaCliente(c).length === 0;
        } else if (filtroDia !== '') {
            matchDia = getDiasRotaCliente(c).includes(Number(filtroDia));
        }

        return matchNome && matchFuncionario && matchDia;
    });

    const limparFiltros = () => {
        setBusca('');
        setFiltroFuncionario('');
        setFiltroDia('');
    };

    if (loading) {
        return <SplashScreen message="Carregando seus clientes..." />;
    }

    return (
        <main className="min-h-screen bg-[#fcfbf8]">
            <PageHeader
                title="Clientes"
                onBack={() => router.push('/home')}
                actions={
                    <>
                        {/* Desktop / tablet: 3 ações inline preservadas */}
                        <div className="hidden sm:flex items-center gap-2">
                            <button
                                onClick={() => router.push('/produtos-clientes')}
                                className="flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200/80 shadow-xs whitespace-nowrap"
                            >
                                Ausentes
                            </button>
                            {userRole !== 'funcionario' && (
                                <>
                                    <button
                                        onClick={() => router.push('/visita/nova')}
                                        className="flex items-center gap-1 px-4 py-2 rounded-full text-sm font-semibold text-white shadow-sm whitespace-nowrap"
                                        style={{ background: "#2ECC71" }}
                                    >
                                        Visita
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/></svg>
                                    </button>
                                    <button
                                        onClick={() => router.push('/clientes/novo')}
                                        className="flex items-center gap-1 px-4 py-2 rounded-full text-sm font-semibold text-white shadow-sm whitespace-nowrap"
                                        style={{ background: "#3b82f6" }}
                                    >
                                        Novo
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/></svg>
                                    </button>
                                </>
                            )}
                        </div>

                        {/* Mobile (< sm): ação principal visível + menu suspenso de ações secundárias */}
                        <div className="flex sm:hidden items-center gap-1.5">
                            {userRole === 'funcionario' ? (
                                <button
                                    onClick={() => router.push('/produtos-clientes')}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200/80 shadow-xs whitespace-nowrap"
                                >
                                    Ausentes
                                </button>
                            ) : (
                                <>
                                    <button
                                        onClick={() => router.push('/clientes/novo')}
                                        className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold text-white shadow-sm whitespace-nowrap"
                                        style={{ background: "#3b82f6" }}
                                    >
                                        Novo
                                        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/></svg>
                                    </button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <button
                                                type="button"
                                                aria-label="Mais ações"
                                                className="p-2 rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-xs transition-colors"
                                            >
                                                <MoreVertical className="h-4 w-4" />
                                            </button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-48 rounded-xl bg-white border border-slate-200 shadow-lg p-1">
                                            <DropdownMenuItem
                                                onClick={() => router.push('/visita/nova')}
                                                className="flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-700 rounded-lg cursor-pointer focus:bg-slate-100 focus:text-slate-900"
                                            >
                                                <Calendar className="h-4 w-4 text-[#2ECC71]" />
                                                Registrar Visita
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onClick={() => router.push('/produtos-clientes')}
                                                className="flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-700 rounded-lg cursor-pointer focus:bg-slate-100 focus:text-slate-900"
                                            >
                                                <Package className="h-4 w-4 text-[#008080]" />
                                                Produtos Ausentes
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </>
                            )}
                        </div>
                    </>
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-6 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-4">
                {/* Search */}
                <div className="relative">
                    <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                    <input
                        type="text"
                        placeholder="Buscar cliente..."
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm"
                    />
                </div>

                {/* Filtros: Funcionário (dono/admin) e Dia da rota */}
                <div className={`grid grid-cols-1 gap-3 ${userRole !== 'funcionario' && funcionarios.length > 0 ? 'sm:grid-cols-2' : ''}`}>
                    {userRole !== 'funcionario' && funcionarios.length > 0 && (
                        <div className="relative">
                            <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                            <select
                                aria-label="Filtrar por funcionário"
                                value={filtroFuncionario}
                                onChange={(e) => setFiltroFuncionario(e.target.value)}
                                className="w-full pl-9 pr-9 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm appearance-none cursor-pointer"
                            >
                                <option value="">Todos os funcionários</option>
                                <option value="__sem_funcionario__">Sem funcionário atribuído</option>
                                {funcionarios.map(f => (
                                    <option key={f.id} value={f.id}>{f.full_name}</option>
                                ))}
                            </select>
                            <svg className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                        </div>
                    )}

                    {/* Combobox de filtro por dia da rota */}
                    <div className="relative">
                        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                        <select
                            aria-label="Filtrar por dia da rota"
                            value={filtroDia}
                            onChange={(e) => setFiltroDia(e.target.value)}
                            className="w-full pl-9 pr-9 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm appearance-none cursor-pointer"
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
                </div>

                {temFiltroAtivo && (
                    <div className="flex items-center justify-between px-1 text-xs">
                        <span className="font-medium text-slate-500 tabular-nums">
                            {clientesFiltrados.length}{' '}
                            {clientesFiltrados.length === 1 ? 'cliente encontrado' : 'clientes encontrados'}
                        </span>
                        <button
                            type="button"
                            onClick={limparFiltros}
                            className="inline-flex items-center gap-1 font-semibold text-[#008080] hover:text-teal-800 transition-colors cursor-pointer"
                        >
                            <X className="h-3.5 w-3.5" />
                            Limpar filtros
                        </button>
                    </div>
                )}

                <div className="space-y-2.5 animate-fade-in">
                    {clientesFiltrados.map(cliente => (
                            <div
                                key={cliente.id}
                                onClick={() => router.push(`/clientes/${cliente.id}`)}
                                className="group w-full bg-white rounded-2xl border border-slate-200/75 px-4 py-3.5 flex items-center justify-between hover:border-[#008080]/40 hover:-translate-y-0.5 hover:shadow-xs transition-all duration-200 text-left active:scale-[0.98] cursor-pointer"
                            >
                                <div className="space-y-1.5 flex-1 min-w-0 pr-3">
                                    <p className="font-semibold text-slate-900 text-sm sm:text-base truncate">{cliente.name}</p>
                                    <div className="flex items-center gap-1.5">
                                        <p className="text-xs text-slate-500 flex items-center gap-1 truncate">
                                            <svg className="h-3.5 w-3.5 text-slate-400 shrink-0" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                                            <span className="truncate">{cliente.address || 'Endereço não informado'}</span>
                                        </p>
                                        {cliente.address && (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setGpsClient(cliente);
                                                }}
                                                className="shrink-0 flex items-center gap-1 text-[10px] font-medium text-[#008080] bg-[#008080]/[0.06] hover:bg-[#008080]/10 border border-[#008080]/20 px-1.5 py-0.5 rounded-md transition-colors"
                                                title="Abrir GPS"
                                            >
                                                <Navigation className="h-2.5 w-2.5" strokeWidth={1.75} />
                                                GPS
                                            </button>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-[11px]">
                                        <span className="font-medium text-slate-500 tabular-nums">
                                            {cliente.pool_volume_m3} m³
                                        </span>
                                        {userRole !== 'funcionario' && cliente.price != null && (
                                            <span className="font-semibold text-slate-800 tabular-nums">
                                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cliente.price)}
                                            </span>
                                        )}
                                        {userRole !== 'funcionario' && cliente.dia_pagamento != null && (
                                            <span className="font-medium text-slate-500 tabular-nums">
                                                Venc. dia {cliente.dia_pagamento}
                                            </span>
                                        )}
                                        {(() => {
                                            const diasFormatados = cliente.customer_cleaning_days && cliente.customer_cleaning_days.length > 0
                                                ? [...cliente.customer_cleaning_days]
                                                    .sort((a,b) => (a.dia_semana === 0 ? 7 : a.dia_semana) - (b.dia_semana === 0 ? 7 : b.dia_semana))
                                                    .map(d => DIAS_SEMANA.find(ds => ds.id === d.dia_semana)?.label)
                                                    .filter(Boolean)
                                                    .join(', ')
                                                : cliente.dia_limpeza;

                                            return diasFormatados ? (
                                                <span className="font-medium text-[#008080]">
                                                    Limpeza: {diasFormatados}
                                                </span>
                                            ) : null;
                                        })()}
                                    </div>
                                </div>
                                <svg className="h-4 w-4 text-slate-300 group-hover:text-[#008080] group-hover:translate-x-0.5 transition-all duration-200 shrink-0" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                            </div>
                        ))}

                        {clientesFiltrados.length === 0 && (
                            <div className="text-center py-10 space-y-2">
                                <p className="text-slate-400 text-sm">
                                    {temFiltroAtivo
                                        ? 'Nenhum cliente encontrado para os filtros selecionados.'
                                        : 'Nenhum cliente encontrado.'}
                                </p>
                                {temFiltroAtivo && (
                                    <button
                                        type="button"
                                        onClick={limparFiltros}
                                        className="text-xs font-semibold text-[#008080] hover:text-teal-800 transition-colors cursor-pointer"
                                    >
                                        Limpar filtros
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
            </div>

            <GpsNavigationModal
                isOpen={!!gpsClient}
                onClose={() => setGpsClient(null)}
                address={gpsClient?.address}
                clientName={gpsClient?.name}
            />
        </main>
    );
}
