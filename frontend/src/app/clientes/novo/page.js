// src/app/clientes/novo/page.js
'use client';

import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { DIAS_SEMANA, gerarAgendaCliente } from '../../../lib/scheduleGenerator';
import PageHeader from '../../../components/PageHeader';
import {
    calculateCommissionSplit,
    calculatePayoutDate,
    calculateProportionalCharge,
    formatDateDayMonthBR,
    formatDateShortBR,
    isEmployeeRoleName,
    resolveCustomerCommissionPercent,
} from '../../../lib/billingEngine';
import {
    formatBRL,
    getBrazilTodayString,
    upsertProportionalCharge,
} from '../../../services/payments';

export default function NovoCliente() {
    const [nome, setNome] = useState('');
    const [whatsapp, setWhatsapp] = useState('');
    const [email, setEmail] = useState('');
    const [endereco, setEndereco] = useState('');
    const [volume, setVolume] = useState('');
    const [price, setPrice] = useState('');
    const [diaPagamento, setDiaPagamento] = useState('');
    const [dataInicioServico, setDataInicioServico] = useState('');
    const [comissaoPercentual, setComissaoPercentual] = useState('40');
    const [valorInicial, setValorInicial] = useState('');
    const [valorInicialManual, setValorInicialManual] = useState(false);
    const [diasSemana, setDiasSemana] = useState([]); // Array de id (0 a 6)
    const [funcionarios, setFuncionarios] = useState([]);
    const [funcionarioId, setFuncionarioId] = useState('');
    const [companyId, setCompanyId] = useState(null);
    const [loading, setLoading] = useState(false);
    const router = useRouter();

    const toggleDiaSemana = (diaId) => {
        setDiasSemana((prev) =>
            prev.includes(diaId) ? prev.filter((d) => d !== diaId) : [...prev, diaId]
        );
    };

    // 1. Ao carregar a tela, pegamos o ID da empresa e buscamos os funcionários
    useEffect(() => {
        async function init() {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            const { data: profile } = await supabase
                .from('profiles')
                .select('company_id')
                .eq('id', user.id)
                .single();

            if (profile) {
                setCompanyId(profile.company_id);

                const { data: funcs } = await supabase
                    .from('profiles')
                    .select('id, full_name, ativo, roles(name)')
                    .eq('company_id', profile.company_id)
                    .eq('ativo', true);

                const apenasFunc = (funcs || []).filter((p) => {
                    const roleName = (Array.isArray(p.roles) ? p.roles[0]?.name : p.roles?.name)?.toLowerCase();
                    return p.ativo === true && ['funcionario', 'dono', 'admin'].includes(roleName);
                });
                setFuncionarios(apenasFunc);
            }
        }
        init();
    }, []);

    // Cálculo automático da 1ª cobrança proporcional (base 30 dias)
    const propCalc = useMemo(() => {
        const diaNum = diaPagamento.trim() !== '' ? parseInt(diaPagamento.trim(), 10) : null;
        return calculateProportionalCharge({
            startDate: dataInicioServico || null,
            dueDay: Number.isInteger(diaNum) ? diaNum : null,
            monthlyPrice: price !== '' ? parseFloat(price) : null,
        });
    }, [dataInicioServico, diaPagamento, price]);

    // Valor inicial derivado (auto-sugerido sem useEffect, editável manualmente)
    const activeValorInicial = valorInicialManual
        ? valorInicial
        : propCalc.hasProportional && propCalc.suggestedAmount > 0
        ? propCalc.suggestedAmount.toFixed(2)
        : '';

    // Dados do profissional selecionado para prévia de comissão e repasses
    const selectedFuncInfo = useMemo(() => {
        const found = funcionarios.find((f) => f.id === funcionarioId);
        if (!found) return { name: null, isEmployee: false };
        const roleName = Array.isArray(found.roles) ? found.roles[0]?.name : found.roles?.name;
        return {
            name: found.full_name || 'Profissional',
            isEmployee: isEmployeeRoleName(roleName),
        };
    }, [funcionarios, funcionarioId]);

    const effectiveCommissionPct = useMemo(
        () =>
            resolveCustomerCommissionPercent({
                comissaoPercentual: comissaoPercentual || null,
            }),
        [comissaoPercentual]
    );

    const previewFinancial = useMemo(() => {
        const initialNum = activeValorInicial !== '' ? parseFloat(activeValorInicial) : 0;
        const monthlyNum = price !== '' ? parseFloat(price) : 0;
        if (!(initialNum > 0)) return null;

        const initialSplit = calculateCommissionSplit({
            amount: initialNum,
            commissionPercent: effectiveCommissionPct,
            isEmployee: selectedFuncInfo.isEmployee,
        });

        const startFallback = dataInicioServico || getBrazilTodayString();
        const periodoRefProp = propCalc.periodoReferencia || startFallback.slice(0, 7);
        const periodoFimProp = propCalc.periodoFim || startFallback;

        const initialPayoutDate = selectedFuncInfo.isEmployee
            ? calculatePayoutDate({
                  tipoCobranca: 'proporcional',
                  periodoReferencia: periodoRefProp,
                  periodoFim: periodoFimProp,
              })
            : null;

        const monthlySplit =
            monthlyNum > 0
                ? calculateCommissionSplit({
                      amount: monthlyNum,
                      commissionPercent: effectiveCommissionPct,
                      isEmployee: selectedFuncInfo.isEmployee,
                  })
                : null;

        const diaNum = diaPagamento.trim() !== '' ? parseInt(diaPagamento.trim(), 10) : null;
        const monthlyPayoutDate =
            selectedFuncInfo.isEmployee && propCalc.firstMonthlyPeriodo
                ? calculatePayoutDate({
                      tipoCobranca: 'mensalidade',
                      periodoReferencia: propCalc.firstMonthlyPeriodo,
                      dueDate: propCalc.firstMonthlyDueDate,
                      dueDay: Number.isInteger(diaNum) ? diaNum : null,
                      hasServiceStartDate: Boolean(dataInicioServico),
                      hasProportionalInSameMonth:
                          propCalc.firstMonthlyPeriodo === periodoRefProp,
                  })
                : null;

        return {
            initialSplit,
            initialPayoutDate,
            monthlySplit,
            monthlyPayoutDate,
        };
    }, [
        activeValorInicial,
        price,
        effectiveCommissionPct,
        selectedFuncInfo.isEmployee,
        dataInicioServico,
        propCalc,
        diaPagamento,
    ]);

    const handleSalvar = async (e) => {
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
        if (diaPagamento.trim() !== '') {
            if (!/^\d+$/.test(diaPagamento.trim())) {
                toast.error('O Dia do pagamento deve ser um número inteiro entre 1 e 31.');
                return;
            }
            diaPagamentoNum = parseInt(diaPagamento.trim(), 10);
            if (!Number.isInteger(diaPagamentoNum) || diaPagamentoNum < 1 || diaPagamentoNum > 31) {
                toast.error('O Dia do pagamento deve estar entre 1 e 31.');
                return;
            }
        }

        const valorInicialNum = activeValorInicial.trim() !== '' ? parseFloat(activeValorInicial) : null;
        if (valorInicialNum !== null && (!Number.isFinite(valorInicialNum) || valorInicialNum < 0)) {
            toast.error('O Valor inicial não pode ser negativo.');
            return;
        }

        const comissaoNum =
            comissaoPercentual === '40' || comissaoPercentual === '50'
                ? Number(comissaoPercentual)
                : null;

        setLoading(true);

        const { data: { user } } = await supabase.auth.getUser();

        // 2. Inserimos o cliente amarrado à empresa (Multi-tenancy)
        const { data: newCustomer, error } = await supabase
            .from('customers')
            .insert([
                {
                    name: nomeLimpo,
                    whatsapp: somenteNumeros,
                    email: email || null,
                    address: endereco,
                    price: price !== '' ? parseFloat(price) : null,
                    dia_pagamento: diaPagamentoNum,
                    data_inicio_servico: dataInicioServico || null,
                    comissao_percentual: comissaoNum,
                    pool_volume_m3: parseFloat(volume),
                    pool_size: comissaoNum === 50 ? 'Grande' : comissaoNum === 40 ? 'Normal' : null,
                    company_id: companyId,
                    piscineiro_id: user?.id,
                    funcionario_id: funcionarioId || null,
                }
            ])
            .select('id')
            .single();

        if (error) {
            toast.error('Erro ao salvar cliente: ' + error.message);
            setLoading(false);
            return;
        }

        // 3. Se houver Valor Inicial (> 0), registra a 1ª cobrança proporcional/inicial pendente (separada da mensalidade)
        if (newCustomer && valorInicialNum !== null && valorInicialNum > 0) {
            try {
                await upsertProportionalCharge({
                    customerId: newCustomer.id,
                    valorInicial: valorInicialNum,
                    dataInicioServico: dataInicioServico || getBrazilTodayString(),
                    diaPagamento: diaPagamentoNum,
                });
            } catch (propErr) {
                console.error('Erro ao registrar primeira cobrança inicial:', propErr);
                toast.warning(
                    'Cliente salvo, mas houve um aviso ao registrar o valor inicial: ' +
                        (propErr instanceof Error ? propErr.message : 'verifique no Controle de Pagamentos.')
                );
            }
        }

        // 4. Inserir dias de limpeza na tabela customer_cleaning_days
        if (diasSemana.length > 0 && newCustomer) {
            const cleaningDaysData = diasSemana.map((diaId) => ({
                customer_id: newCustomer.id,
                dia_semana: diaId,
                funcionario_id: funcionarioId || null,
            }));

            const { error: daysError } = await supabase
                .from('customer_cleaning_days')
                .insert(cleaningDaysData);

            if (daysError) {
                console.error('Erro ao salvar dias de limpeza:', daysError);
            } else {
                await gerarAgendaCliente(newCustomer.id, companyId, funcionarioId, diasSemana);
            }
        }

        toast.success(
            valorInicialNum && valorInicialNum > 0
                ? 'Cliente cadastrado com 1ª cobrança inicial registrada!'
                : 'Cliente cadastrado com sucesso!'
        );
        router.push('/clientes');
        setLoading(false);
    };

    return (
        <main className="min-h-screen bg-[#fcfbf8] pb-[calc(6rem+env(safe-area-inset-bottom))]">
            <PageHeader title="Novo Cliente" onBack={() => router.back()} />

            <form onSubmit={handleSalvar} className="max-w-4xl mx-auto px-4 pt-2 pb-6 space-y-1">
                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Nome do Cliente</label>
                    <input
                        required
                        type="text"
                        placeholder="Ex: Casa do João"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => setNome(e.target.value)}
                    />
                </div>

                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">WhatsApp (DDD + Número)</label>
                    <input
                        required
                        type="tel"
                        placeholder="Ex: 27999887766"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => setWhatsapp(e.target.value)}
                    />
                </div>

                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">E-mail</label>
                    <input
                        type="email"
                        placeholder="Ex: cliente@email.com"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => setEmail(e.target.value)}
                    />
                </div>

                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Endereço</label>
                    <input
                        type="text"
                        placeholder="Rua, Número, Bairro"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => setEndereco(e.target.value)}
                    />
                </div>

                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Valor da Mensalidade (R$)</label>
                    <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={price}
                        placeholder="Ex: 350.00"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || Number(val) >= 0) {
                                setPrice(val);
                            }
                        }}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Valor normal cobrado mensalmente a partir do 1º vencimento.</p>
                </div>

                <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="data-inicio-novo" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Data de Início dos Serviços</label>
                        <input
                            id="data-inicio-novo"
                            type="date"
                            value={dataInicioServico}
                            onChange={(e) => {
                                setDataInicioServico(e.target.value);
                                setValorInicialManual(false);
                            }}
                            className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none"
                        />
                        <p className="text-[11px] text-slate-400 mt-1">Opcional. Usada para calcular o proporcional do 1º mês.</p>
                    </div>

                    <div>
                        <label htmlFor="dia-pagamento-novo" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Dia do Pagamento (Vencimento)</label>
                        <input
                            id="dia-pagamento-novo"
                            type="number"
                            inputMode="numeric"
                            step="1"
                            min="1"
                            max="31"
                            value={diaPagamento}
                            placeholder="Ex: 30 (dia 1 a 31)"
                            className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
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
                                    setValorInicialManual(false);
                                }
                            }}
                        />
                        <p className="text-[11px] text-slate-400 mt-1">Opcional. Dia de vencimento mensal (1 a 31).</p>
                    </div>
                </div>

                {/* Campo editável: Valor Inicial (somente 1º mês) */}
                <div className="pt-4">
                    <div className="flex items-center justify-between gap-2 mb-1">
                        <label htmlFor="valor-inicial-novo" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase">
                            Valor Inicial — 1ª Cobrança Proporcional (R$)
                        </label>
                        {valorInicialManual && propCalc.hasProportional && (
                            <button
                                type="button"
                                onClick={() => {
                                    setValorInicialManual(false);
                                    setValorInicial(propCalc.suggestedAmount.toFixed(2));
                                }}
                                className="text-[11px] font-semibold text-[#008080] hover:underline cursor-pointer"
                            >
                                Usar cálculo ({formatBRL(propCalc.suggestedAmount)})
                            </button>
                        )}
                    </div>
                    <input
                        id="valor-inicial-novo"
                        type="number"
                        step="0.01"
                        min="0"
                        value={activeValorInicial}
                        placeholder="Calculado automaticamente ou digite um valor inicial (opcional)"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || Number(val) >= 0) {
                                setValorInicialManual(true);
                                setValorInicial(val);
                            }
                        }}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                        Vale apenas para o 1º período inicial (base comercial de 30 dias). Nos meses seguintes segue o valor normal da mensalidade. Deixe vazio se não houver cobrança inicial.
                    </p>
                </div>

                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Volume da Piscina (m³)</label>
                    <input
                        required
                        type="number"
                        step="0.1"
                        min="0"
                        placeholder="Ex: 45.5"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || Number(val) >= 0) {
                                setVolume(val);
                            }
                        }}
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
                </div>

                {/* Funcionário Responsável */}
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

                {/* Resumo Visual da 1ª Cobrança Inicial + Mensalidade */}
                {previewFinancial && (
                    <div className="pt-4">
                        <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#008080]">
                                    Resumo Financeiro Inicial
                                </span>
                                {propCalc.hasProportional && propCalc.periodoInicio && propCalc.periodoFim && (
                                    <span className="text-[11px] font-semibold bg-white text-slate-700 px-2.5 py-0.5 rounded-full border border-teal-200/80">
                                        {formatDateDayMonthBR(propCalc.periodoInicio)} a {formatDateDayMonthBR(propCalc.periodoFim)} ({propCalc.days} dias)
                                    </span>
                                )}
                            </div>

                            {/* Lançamento 1: Valor inicial */}
                            <div className="bg-white rounded-xl p-3 border border-teal-100 space-y-1 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-800">1ª Cobrança (Valor Inicial)</span>
                                    <span className="font-bold text-[#008080] text-sm">
                                        {formatBRL(previewFinancial.initialSplit.amount)}
                                    </span>
                                </div>
                                {selectedFuncInfo.isEmployee ? (
                                    <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600 pt-0.5">
                                        <span>
                                            {selectedFuncInfo.name?.split(' ')[0]} ({previewFinancial.initialSplit.commissionPercent}%):{' '}
                                            <strong className="text-slate-800">
                                                {formatBRL(previewFinancial.initialSplit.commissionValue)}
                                            </strong>{' '}
                                            • Empresa:{' '}
                                            <strong className="text-slate-800">
                                                {formatBRL(previewFinancial.initialSplit.companyValue)}
                                            </strong>
                                        </span>
                                        {previewFinancial.initialPayoutDate && (
                                            <span className="text-[11px] font-semibold text-teal-700">
                                                Repasse: {formatDateShortBR(previewFinancial.initialPayoutDate)}
                                            </span>
                                        )}
                                    </div>
                                ) : (
                                    <p className="text-slate-500">100% empresa (sem comissão de funcionário).</p>
                                )}
                            </div>

                            {/* Lançamento 2: Mensalidade integral */}
                            {previewFinancial.monthlySplit && (
                                <div className="bg-white/80 rounded-xl p-3 border border-slate-200/80 space-y-1 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-slate-700">
                                            Mensalidade Normal
                                            {propCalc.firstMonthlyDueDate
                                                ? ` (1º venc. ${formatDateShortBR(propCalc.firstMonthlyDueDate)})`
                                                : ''}
                                        </span>
                                        <span className="font-bold text-slate-800 text-sm">
                                            {formatBRL(previewFinancial.monthlySplit.amount)}
                                        </span>
                                    </div>
                                    {selectedFuncInfo.isEmployee && (
                                        <div className="flex flex-wrap items-center justify-between gap-1 text-slate-600 pt-0.5">
                                            <span>
                                                {selectedFuncInfo.name?.split(' ')[0]} ({previewFinancial.monthlySplit.commissionPercent}%):{' '}
                                                <strong className="text-slate-800">
                                                    {formatBRL(previewFinancial.monthlySplit.commissionValue)}
                                                </strong>{' '}
                                                • Empresa:{' '}
                                                <strong className="text-slate-800">
                                                    {formatBRL(previewFinancial.monthlySplit.companyValue)}
                                                </strong>
                                            </span>
                                            {previewFinancial.monthlyPayoutDate && (
                                                <span className="text-[11px] font-semibold text-slate-600">
                                                    Repasse: {formatDateShortBR(previewFinancial.monthlyPayoutDate)}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                )}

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

                <div className="pt-8">
                    <button
                        disabled={loading}
                        className="w-full bg-[#2ECC71] hover:bg-[#27ae60] text-white py-3.5 rounded-xl font-bold text-sm tracking-wide shadow-sm active:scale-95 transition-all text-center"
                    >
                        {loading ? 'SALVANDO...' : 'CADASTRAR PISCINA'}
                    </button>
                </div>
            </form>
        </main>
    );
}
