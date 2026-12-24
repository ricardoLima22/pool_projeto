// src/app/clientes/[id]/page.js
'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useParams, useRouter } from 'next/navigation';
import SplashScreen from '../../../components/SplashScreen';
import { toast } from 'sonner';
import ConfirmDeleteDialog from '../../../components/ConfirmDeleteDialog';
import GpsNavigationModal from '../../../components/GpsNavigationModal';
import PageHeader from '../../../components/PageHeader';
import { Navigation } from 'lucide-react';
import { DIAS_SEMANA, gerarAgendaCliente, sincronizarAgendaCliente } from '../../../lib/scheduleGenerator';
import {
    calculateProportionalCharge,
    formatDateDayMonthBR,
    formatDateShortBR,
    resolveCustomerCommissionPercent,
} from '../../../lib/billingEngine';
import {
    cancelCustomerPayment,
    fetchCustomerProportionalCharge,
    formatBRL,
    getBrazilTodayString,
    upsertProportionalCharge,
} from '../../../services/payments';

export default function DetalhesCliente() {
    const [cliente, setCliente] = useState(null);
    const [loading, setLoading] = useState(true);
    const [editando, setEditando] = useState(false);
    const [nome, setNome] = useState('');
    const [whatsapp, setWhatsapp] = useState('');
    const [email, setEmail] = useState('');
    const [endereco, setEndereco] = useState('');
    const [volume, setVolume] = useState('');
    const [price, setPrice] = useState('');
    const [diaPagamento, setDiaPagamento] = useState('');
    const [dataInicioServico, setDataInicioServico] = useState('');
    const [comissaoPercentual, setComissaoPercentual] = useState('');
    const [valorInicial, setValorInicial] = useState('');
    const [activeProportional, setActiveProportional] = useState(null);
    const [funcionarioId, setFuncionarioId] = useState('');
    const [diasSemana, setDiasSemana] = useState([]); // Array de id (0 a 6)
    const [initialDiasSemana, setInitialDiasSemana] = useState([]);
    const [funcionarios, setFuncionarios] = useState([]);
    const [salvando, setSalvando] = useState(false);
    const [userRole, setUserRole] = useState('');
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [gpsModalOpen, setGpsModalOpen] = useState(false);

    const toggleDiaSemana = (diaId) => {
        setDiasSemana((prev) =>
            prev.includes(diaId) ? prev.filter((d) => d !== diaId) : [...prev, diaId]
        );
    };

    const params = useParams();
    const router = useRouter();
    const { id } = params;

    useEffect(() => {
        const role = (localStorage.getItem('user_role') || '').toLowerCase();

        async function fetchCliente() {
            if (!id) return;

            const { data } = await supabase
                .from('customers')
                .select('*')
                .eq('id', id)
                .single();

            if (role) setUserRole(role);

            if (data) {
                setCliente(data);
                setNome(data.name);
                setWhatsapp(data.whatsapp);
                setEmail(data.email || '');
                setEndereco(data.address || '');
                setVolume(data.pool_volume_m3 ?? '');
                setPrice(data.price ?? '');
                setDiaPagamento(data.dia_pagamento != null ? String(data.dia_pagamento) : '');
                setDataInicioServico(data.data_inicio_servico || '');
                const resolvedPct = resolveCustomerCommissionPercent({
                    comissaoPercentual: data.comissao_percentual,
                    poolSize: data.pool_size,
                });
                setComissaoPercentual(resolvedPct ? String(resolvedPct) : '');
                setFuncionarioId(data.funcionario_id || '');

                // Busca dias de limpeza recorrentes
                const { data: daysData } = await supabase
                    .from('customer_cleaning_days')
                    .select('dia_semana')
                    .eq('customer_id', id);

                const loadedDias = (daysData || []).map((d) => d.dia_semana);
                setDiasSemana(loadedDias);
                setInitialDiasSemana(loadedDias);

                // Busca funcionários/donos ativos da mesma empresa
                const { data: funcs } = await supabase
                    .from('profiles')
                    .select('id, full_name, ativo, roles(name)')
                    .eq('company_id', data.company_id)
                    .eq('ativo', true);

                const apenasFunc = (funcs || []).filter((p) => {
                    const roleName = (Array.isArray(p.roles) ? p.roles[0]?.name : p.roles?.name)?.toLowerCase();
                    return p.ativo === true && ['funcionario', 'dono', 'admin'].includes(roleName);
                });
                setFuncionarios(apenasFunc);

                // Carrega 1ª cobrança inicial/proporcional (apenas para Dono/Admin)
                if ((role || '').toLowerCase() !== 'funcionario') {
                    try {
                        const propRes = await fetchCustomerProportionalCharge(String(id));
                        setActiveProportional(propRes.activeProportional);
                        setValorInicial(
                            propRes.activeProportional?.valor_referencia != null
                                ? Number(propRes.activeProportional.valor_referencia).toFixed(2)
                                : ''
                        );
                    } catch {
                        // ignore if not authorized
                    }
                }
            }
            setLoading(false);
        }
        fetchCliente();
    }, [id]);

    const propSuggestion = useMemo(() => {
        const diaNum = String(diaPagamento).trim() !== '' ? parseInt(String(diaPagamento).trim(), 10) : null;
        return calculateProportionalCharge({
            startDate: dataInicioServico || null,
            dueDay: Number.isInteger(diaNum) ? diaNum : null,
            monthlyPrice: price !== '' ? parseFloat(price) : null,
        });
    }, [dataInicioServico, diaPagamento, price]);

    const isProportionalLocked = activeProportional?.status === 'confirmado';

    const performDelete = async () => {
        setLoading(true);
        const { error } = await supabase.from('customers').delete().eq('id', id);
        if (!error) {
            router.push('/clientes');
        } else {
            toast.error('Erro ao excluir: ' + error.message);
            setLoading(false);
        }
    };

    const handleDelete = () => {
        setDeleteDialogOpen(true);
    };

    const handleUpdate = async (e) => {
        e.preventDefault();

        const nomeLimpo = nome.trim();
        if (nomeLimpo.length < 3) {
            toast.error('Por favor, informe um nome de cliente válido com pelo menos 3 letras.');
            return;
        }

        const somenteNumeros = whatsapp.replace(/\D/g, '');
        if (somenteNumeros.length < 10 || somenteNumeros.length > 15) {
            toast.error('Por favor, informe um número de WhatsApp válido contendo DDD (Mínimo de 10 e Máximo de 15 números).');
            return;
        }

        let diaPagamentoNum = null;
        if (String(diaPagamento).trim() !== '') {
            if (!/^\d+$/.test(String(diaPagamento).trim())) {
                toast.error('O Dia do pagamento deve ser um número inteiro entre 1 e 31.');
                return;
            }
            diaPagamentoNum = parseInt(String(diaPagamento).trim(), 10);
            if (!Number.isInteger(diaPagamentoNum) || diaPagamentoNum < 1 || diaPagamentoNum > 31) {
                toast.error('O Dia do pagamento deve estar entre 1 e 31.');
                return;
            }
        }

        const valorInicialNum = String(valorInicial).trim() !== '' ? parseFloat(valorInicial) : null;
        if (valorInicialNum !== null && (!Number.isFinite(valorInicialNum) || valorInicialNum < 0)) {
            toast.error('O Valor inicial não pode ser negativo.');
            return;
        }

        const comissaoNum =
            comissaoPercentual === '40' || comissaoPercentual === '50'
                ? Number(comissaoPercentual)
                : null;

        setSalvando(true);
        const { error } = await supabase
            .from('customers')
            .update({
                name: nomeLimpo,
                whatsapp: somenteNumeros,
                email: email || null,
                address: endereco,
                pool_volume_m3: parseFloat(volume),
                pool_size: comissaoNum === 50 ? 'Grande' : comissaoNum === 40 ? 'Normal' : cliente.pool_size || null,
                price: price !== '' ? parseFloat(price) : null,
                dia_pagamento: diaPagamentoNum,
                data_inicio_servico: dataInicioServico || null,
                comissao_percentual: comissaoNum,
                funcionario_id: funcionarioId || null,
            })
            .eq('id', id);

        if (!error) {
            // Atualizar funcionario_id nos agendamentos pendentes do cliente
            await supabase
                .from('cleaning_schedules')
                .update({ funcionario_id: funcionarioId || null })
                .eq('customer_id', id)
                .eq('status', 'pendente');

            // Atualizar dias da semana na tabela customer_cleaning_days
            await supabase.from('customer_cleaning_days').delete().eq('customer_id', id);

            if (diasSemana.length > 0) {
                const cleaningDaysData = diasSemana.map((diaId) => ({
                    customer_id: id,
                    dia_semana: diaId,
                    funcionario_id: funcionarioId || null,
                }));
                await supabase.from('customer_cleaning_days').insert(cleaningDaysData);
                await gerarAgendaCliente(id, cliente.company_id, funcionarioId, diasSemana);
            }

            await sincronizarAgendaCliente(id, diasSemana);

            // Gerencia 1ª cobrança inicial/proporcional apenas quando NÃO está paga (preserva histórico pago!)
            if (userRole !== 'funcionario' && !isProportionalLocked) {
                try {
                    if (valorInicialNum !== null && valorInicialNum > 0) {
                        const savedProp = await upsertProportionalCharge({
                            customerId: String(id),
                            valorInicial: valorInicialNum,
                            dataInicioServico: dataInicioServico || getBrazilTodayString(),
                            diaPagamento: diaPagamentoNum,
                        });
                        setActiveProportional(savedProp);
                    } else if (activeProportional && activeProportional.status === 'pendente') {
                        await cancelCustomerPayment({
                            paymentId: activeProportional.id,
                            motivoCancelamento: 'Valor inicial removido no cadastro antes do pagamento',
                            reabrirPendente: false,
                        });
                        setActiveProportional(null);
                    }
                } catch (propErr) {
                    toast.warning(
                        'Cliente atualizado, mas houve um aviso na 1ª cobrança inicial: ' +
                            (propErr instanceof Error ? propErr.message : '')
                    );
                }
            }

            setCliente({
                ...cliente,
                name: nomeLimpo,
                whatsapp: somenteNumeros,
                email: email || null,
                address: endereco,
                pool_volume_m3: parseFloat(volume),
                pool_size: comissaoNum === 50 ? 'Grande' : comissaoNum === 40 ? 'Normal' : cliente.pool_size || null,
                price: price !== '' ? parseFloat(price) : null,
                dia_pagamento: diaPagamentoNum,
                data_inicio_servico: dataInicioServico || null,
                comissao_percentual: comissaoNum,
                funcionario_id: funcionarioId || null,
            });
            setNome(nomeLimpo);
            setInitialDiasSemana([...diasSemana]);
            setEditando(false);
            toast.success('Cliente atualizado com sucesso!');
        } else {
            toast.error('Erro ao atualizar: ' + error.message);
        }
        setSalvando(false);
    };

    if (loading) {
        return <SplashScreen message="Carregando detalhes..." />;
    }

    if (!cliente) {
        return (
            <main className="min-h-screen bg-[#fcfbf8] p-6 flex flex-col justify-center items-center">
                <p className="text-slate-500 mb-4 text-sm font-medium">Cliente não encontrado.</p>
                <button onClick={() => router.back()} className="text-white font-bold px-4 py-2 bg-[#008080] rounded-xl text-sm">Voltar à lista</button>
            </main>
        );
    }

    const displayCommissionPct = resolveCustomerCommissionPercent({
        comissaoPercentual: cliente.comissao_percentual,
        poolSize: cliente.pool_size,
    });

    return (
        <main className="min-h-screen bg-[#fcfbf8] pb-[calc(6rem+env(safe-area-inset-bottom))]">
            <ConfirmDeleteDialog 
                isOpen={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
                onConfirm={performDelete}
                description={`Tem certeza que deseja APAGAR o cliente "${cliente?.name}"? (Esta ação não pode ser desfeita)`}
            />
            <PageHeader
                title={editando ? "Editar Cliente" : "Detalhes do Cliente"}
                onBack={() => router.push('/clientes')}
            />

            <div className="max-w-4xl mx-auto px-4 pt-2 pb-6 space-y-1">
                {!editando ? (
                    <div className="space-y-1">
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Nome</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium break-words">{cliente.name}</p>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">WhatsApp</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium break-words">{cliente.whatsapp || 'Não informado'}</p>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">E-mail</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium break-words">{cliente.email || 'Não informado'}</p>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Endereço</h2>
                            {cliente.address ? (
                                <div
                                    onClick={() => setGpsModalOpen(true)}
                                    className="w-full border-b-2 border-slate-200 hover:border-[#008080] bg-transparent py-3 flex items-center justify-between gap-2 cursor-pointer group transition-all"
                                    role="button"
                                    tabIndex={0}
                                    title="Clique para abrir no Google Maps, Waze ou Apple Maps"
                                >
                                    <div className="flex items-start min-w-0 pr-1">
                                        <p className="text-slate-800 text-sm font-medium leading-tight break-words group-hover:text-teal-900 transition-colors">
                                            {cliente.address}
                                        </p>
                                    </div>
                                    <span className="shrink-0 flex items-center gap-1 text-xs font-semibold text-[#008080] bg-teal-50 group-hover:bg-teal-100 px-2.5 py-1 rounded-full border border-teal-200/80 transition-all shadow-xs whitespace-nowrap">
                                        <Navigation className="w-3 h-3 text-[#008080]" />
                                        Abrir GPS
                                    </span>
                                </div>
                            ) : (
                                <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-400 text-sm font-medium">Não informado</p>
                            )}
                        </div>
                        {userRole !== 'funcionario' && (
                        <>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Valor da Mensalidade (R$)</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">
                                {cliente.price != null ? formatBRL(cliente.price) : 'Não informado'}
                            </p>
                        </div>
                        <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Data de Início</h2>
                                <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">
                                    {cliente.data_inicio_servico ? formatDateShortBR(cliente.data_inicio_servico) : 'Não informada'}
                                </p>
                            </div>
                            <div>
                                <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Dia do Pagamento</h2>
                                <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">
                                    {cliente.dia_pagamento != null ? `Todo dia ${cliente.dia_pagamento}` : 'Não definido'}
                                </p>
                            </div>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Comissão do Profissional</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">
                                {displayCommissionPct === 40
                                    ? '40% — Normal'
                                    : displayCommissionPct === 50
                                    ? '50% — Grande'
                                    : 'Não definida'}
                            </p>
                        </div>
                        {activeProportional && (
                            <div className="pt-4">
                                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 space-y-1.5 text-xs">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="font-bold text-[#008080] uppercase tracking-wide text-[11px]">
                                            1ª Cobrança Inicial (Proporcional)
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                                activeProportional.status === 'confirmado'
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                            }`}
                                        >
                                            {activeProportional.status === 'confirmado'
                                                ? `Pago em ${formatDateShortBR(activeProportional.data_pagamento)}`
                                                : 'Pendente'}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                                        <span>
                                            Valor: <strong>{formatBRL(activeProportional.valor_referencia)}</strong>
                                        </span>
                                        {activeProportional.periodo_inicio && activeProportional.periodo_fim && (
                                            <span>
                                                Período: <strong>{formatDateDayMonthBR(activeProportional.periodo_inicio)} a {formatDateDayMonthBR(activeProportional.periodo_fim)}</strong>
                                                {activeProportional.dias_proporcionais ? ` (${activeProportional.dias_proporcionais} dias)` : ''}
                                            </span>
                                        )}
                                        {activeProportional.data_repasse_prevista && (
                                            <span>
                                                Repasse: <strong>{formatDateShortBR(activeProportional.data_repasse_prevista)}</strong>
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                        </>
                        )}
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Volume da Piscina (m³)</h2>
                            <div className="w-full border-b-2 border-slate-200 bg-transparent py-3">
                                <p className="text-sm font-bold text-[#3b82f6] bg-blue-50 inline-block px-3 py-1 rounded-md">{cliente.pool_volume_m3} m³</p>
                            </div>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Funcionário Responsável</h2>
                            <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">
                                {funcionarios.find(f => f.id === cliente.funcionario_id)?.full_name || 'Não atribuído'}
                            </p>
                        </div>
                        <div className="pt-4">
                            <h2 className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Dias da Limpeza (Recorrentes)</h2>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                {diasSemana.length > 0 ? (
                                    [...diasSemana].sort((a,b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b)).map((dId) => {
                                        const diaObj = DIAS_SEMANA.find((d) => d.id === dId);
                                        return (
                                            <span key={dId} className="bg-teal-50 text-[#008080] border border-teal-200 text-xs font-semibold px-2.5 py-1 rounded-md">
                                                {diaObj?.fullName || diaObj?.label}
                                            </span>
                                        );
                                    })
                                ) : (
                                    <p className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 text-sm font-medium">Não informado</p>
                                )}
                            </div>
                        </div>

                        {userRole !== 'funcionario' && (
                            <div className="pt-8 flex gap-2.5 sm:gap-4">
                                <button
                                    onClick={() => setEditando(true)}
                                    className="flex-1 bg-[#2ECC71] hover:bg-[#27ae60] text-white py-3.5 px-2 sm:px-4 rounded-xl font-bold text-xs sm:text-sm tracking-wide shadow-sm active:scale-95 transition-all text-center uppercase"
                                >
                                    Editar Cliente
                                </button>
                                <button
                                    onClick={handleDelete}
                                    className="flex-1 bg-white border border-red-500 text-red-500 hover:bg-red-50 py-3.5 px-2 sm:px-4 rounded-xl font-bold active:scale-95 transition-all text-xs sm:text-sm uppercase text-center"
                                >
                                    Excluir Cliente
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <form onSubmit={handleUpdate} className="space-y-1 flex flex-col">
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Nome</label>
                            <input
                                required type="text" value={nome} onChange={(e) => setNome(e.target.value)}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">WhatsApp</label>
                            <input
                                required type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">E-mail</label>
                            <input
                                type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Endereço</label>
                            <input
                                type="text" value={endereco} onChange={(e) => setEndereco(e.target.value)}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Valor da Mensalidade (R$)</label>
                            <input
                                type="number" step="0.01" min="0" value={price}
                                placeholder="Ex: 350.00"
                                onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '' || Number(val) >= 0) setPrice(val);
                                }}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="data-inicio-edit" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Data de Início dos Serviços</label>
                                <input
                                    id="data-inicio-edit"
                                    type="date"
                                    value={dataInicioServico}
                                    onChange={(e) => setDataInicioServico(e.target.value)}
                                    className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                                />
                            </div>
                            <div>
                                <label htmlFor="dia-pagamento-edit" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Dia do pagamento</label>
                                <input
                                    id="dia-pagamento-edit"
                                    type="number"
                                    inputMode="numeric"
                                    step="1"
                                    min="1"
                                    max="31"
                                    value={diaPagamento}
                                    placeholder="Ex: 30 (dia 1 a 31)"
                                    onKeyDown={(e) => {
                                        if (['.', ',', '-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                                    }}
                                    onChange={(e) => {
                                        const raw = e.target.value.replace(/\D/g, '');
                                        if (raw === '') {
                                            setDiaPagamento('');
                                            return;
                                        }
                                        const n = parseInt(raw, 10);
                                        if (n >= 1 && n <= 31) {
                                            setDiaPagamento(String(n));
                                        }
                                    }}
                                    className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                                />
                            </div>
                        </div>

                        {/* Valor Inicial (1ª cobrança) */}
                        <div className="pt-4">
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <label htmlFor="valor-inicial-edit" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase">
                                    Valor Inicial — 1ª Cobrança Proporcional (R$)
                                </label>
                                {!isProportionalLocked && propSuggestion.hasProportional && (
                                    <button
                                        type="button"
                                        onClick={() => setValorInicial(propSuggestion.suggestedAmount.toFixed(2))}
                                        className="text-[11px] font-semibold text-[#008080] hover:underline cursor-pointer"
                                    >
                                        Calcular proporcional ({formatBRL(propSuggestion.suggestedAmount)})
                                    </button>
                                )}
                            </div>
                            <input
                                id="valor-inicial-edit"
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={isProportionalLocked}
                                value={valorInicial}
                                placeholder="Opcional — apenas para a 1ª cobrança inicial"
                                onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '' || Number(val) >= 0) setValorInicial(val);
                                }}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm disabled:opacity-60"
                            />
                            <p className="text-[11px] text-slate-400 mt-1">
                                {isProportionalLocked
                                    ? 'A 1ª cobrança inicial já foi paga e está travada para preservar o histórico financeiro.'
                                    : 'Vale somente para o primeiro período. Nos meses seguintes segue o valor normal da mensalidade.'}
                            </p>
                        </div>

                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Volume (m³)</label>
                            <input
                                required type="number" step="0.1" min="0" value={volume}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === '' || Number(val) >= 0) setVolume(val);
                                }}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
                            />
                        </div>
                        {/* Percentual de Comissão por Cliente (40% ou 50%) */}
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-2">
                                Comissão do Profissional (%)
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    { value: '40', label: '40%', hint: 'Normal' },
                                    { value: '50', label: '50%', hint: 'Grande' },
                                ].map((opt) => {
                                    const active = comissaoPercentual === opt.value;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => setComissaoPercentual(opt.value)}
                                            className={`py-2.5 px-3 rounded-xl border text-left transition-all cursor-pointer ${
                                                active
                                                    ? 'bg-teal-50 border-[#008080] text-[#008080] shadow-xs'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                                            }`}
                                        >
                                            <p className="text-sm font-bold leading-tight">{opt.label}</p>
                                            <p className="text-[11px] opacity-75">{opt.hint}</p>
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1">
                                Alterar a comissão vale apenas para novas cobranças; o histórico já registrado permanece intacto.
                            </p>
                        </div>

                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Funcionário Responsável</label>
                            <select
                                value={funcionarioId}
                                onChange={(e) => setFuncionarioId(e.target.value)}
                                className="w-full border-b-2 border-slate-200 bg-transparent py-3 pr-7 text-slate-800 focus:border-[#008080] focus:outline-none transition-colors text-sm appearance-none"
                                style={{ backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2394a3b8%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.4-12.8z%22%2F%3E%3C%2Fsvg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.5rem center', backgroundSize: '0.65em auto' }}
                            >
                                <option value="">Selecione um funcionário...</option>
                                {funcionarios.map((f) => (
                                    <option key={f.id} value={f.id}>{f.full_name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Múltiplos Dias da Limpeza */}
                        <div className="pt-4">
                            <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-2">Dias da Limpeza (Recorrentes)</label>
                            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                                {DIAS_SEMANA.map((dia) => {
                                    const isSelected = diasSemana.includes(dia.id);
                                    return (
                                        <button
                                            key={dia.id}
                                            type="button"
                                            onClick={() => toggleDiaSemana(dia.id)}
                                            className={`py-2 px-0.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all border ${
                                                isSelected
                                                    ? 'bg-[#008080] text-white border-[#008080] shadow-sm'
                                                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                                            }`}
                                        >
                                            {dia.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="pt-8 flex gap-2.5 sm:gap-4">
                            <button
                                type="button"
                                onClick={() => {
                                    setNome(cliente.name);
                                    setWhatsapp(cliente.whatsapp);
                                    setEmail(cliente.email || '');
                                    setEndereco(cliente.address || '');
                                    setVolume(cliente.pool_volume_m3 ?? '');
                                    setPrice(cliente.price ?? '');
                                    setDiaPagamento(cliente.dia_pagamento != null ? String(cliente.dia_pagamento) : '');
                                    setDataInicioServico(cliente.data_inicio_servico || '');
                                    const pct = resolveCustomerCommissionPercent({
                                        comissaoPercentual: cliente.comissao_percentual,
                                        poolSize: cliente.pool_size,
                                    });
                                    setComissaoPercentual(pct ? String(pct) : '');
                                    setValorInicial(
                                        activeProportional?.valor_referencia != null
                                            ? Number(activeProportional.valor_referencia).toFixed(2)
                                            : ''
                                    );
                                    setFuncionarioId(cliente.funcionario_id || '');
                                    setDiasSemana([...initialDiasSemana]);
                                    setEditando(false);
                                }}
                                disabled={salvando}
                                className="flex-1 bg-white border border-slate-300 text-slate-600 hover:bg-slate-50 py-3.5 px-2 sm:px-4 rounded-xl font-bold active:scale-95 transition-all text-xs sm:text-sm uppercase text-center"
                            >
                                Cancelar
                            </button>
                            <button
                                type="submit" disabled={salvando}
                                className="flex-1 bg-[#2ECC71] hover:bg-[#27ae60] text-white py-3.5 px-2 sm:px-4 rounded-xl font-bold tracking-wide shadow-sm active:scale-95 transition-all text-xs sm:text-sm uppercase text-center"
                            >
                                {salvando ? 'Salvando...' : 'Salvar Alterações'}
                            </button>
                        </div>
                    </form>
                )}
            </div>

            <GpsNavigationModal
                isOpen={gpsModalOpen}
                onClose={() => setGpsModalOpen(false)}
                address={cliente?.address}
                clientName={cliente?.name}
            />
        </main>
    );
}
