// src/app/clientes/novo/page.js
'use client';

import { useState, useEffect } from 'react';
import { supabase } from '../../../lib/supabase'; // Caminho relativo corrigido
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { DIAS_SEMANA, gerarAgendaCliente } from '../../../lib/scheduleGenerator';
import PageHeader from '../../../components/PageHeader';

export default function NovoCliente() {
    const [nome, setNome] = useState('');
    const [whatsapp, setWhatsapp] = useState('');
    const [email, setEmail] = useState('');
    const [endereco, setEndereco] = useState('');
    const [volume, setVolume] = useState('');
    const [tamanhoPiscina, setTamanhoPiscina] = useState('');
    const [price, setPrice] = useState('');
    const [diaPagamento, setDiaPagamento] = useState('');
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

            // Pega o company_id do usuário logado
            const { data: profile } = await supabase
                .from('profiles')
                .select('company_id')
                .eq('id', user.id)
                .single();

                
            if (profile) {
                setCompanyId(profile.company_id);

                // Busca perfis ativos da mesma empresa com role Funcionario ou Dono
                const { data: funcs } = await supabase
                    .from('profiles')
                    .select('id, full_name, ativo, roles(name)')
                    .eq('company_id', profile.company_id)
                    .eq('ativo', true);

                // Filtra para incluir papéis de Funcionario e Dono ativos
                const apenasFunc = (funcs || []).filter((p) => {
                    const roleName = (Array.isArray(p.roles) ? p.roles[0]?.name : p.roles?.name)?.toLowerCase();
                    return p.ativo === true && ['funcionario', 'dono', 'admin'].includes(roleName);
                });
                setFuncionarios(apenasFunc);
            }
        }
        init();
    }, []);

    const handleSalvar = async (e) => {
        e.preventDefault();
        
        // Tira todos os espaços vazios do início e do final
        const nomeLimpo = nome.trim();
        if (nomeLimpo.length < 3) {
            toast.error('Por favor, informe um nome de cliente válido com pelo menos 3 letras.');
            return;
        }

        // Validação Mínima e Máxima do WhatsApp (Permitir BR e Gringo)
        // Remove tudo que não for número
        const somenteNumeros = whatsapp.replace(/\D/g, '');
        
        // ITU-T E.164 (Padrão Internacional) diz que um número tem entre 10 e 15 dígitos.
        if (somenteNumeros.length < 10 || somenteNumeros.length > 15) {
            toast.error('Por favor, informe um número de WhatsApp válido contendo DDD (Mínimo de 10 e Máximo de 15 números).');
            return;
        }

        // Validação do Dia do pagamento (opcional, inteiro entre 1 e 31)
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

        setLoading(true);

        // Pega o ID do usuário logado
        const { data: { user } } = await supabase.auth.getUser();

        // 2. Inserimos o cliente amarrado à empresa (Multi-tenancy) e ao usuário
        const { data: newCustomer, error } = await supabase
            .from('customers')
            .insert([
                {
                    name: nomeLimpo,
                    whatsapp: somenteNumeros, // Salva formato limpo no banco
                    email: email || null,
                    address: endereco,
                    price: price !== '' ? parseFloat(price) : null,
                    dia_pagamento: diaPagamentoNum,
                    pool_volume_m3: parseFloat(volume),
                    pool_size: tamanhoPiscina,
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

        // 3. Inserir dias de limpeza na tabela customer_cleaning_days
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
                // 4. Gerar a agenda de limpezas do mês vigente
                await gerarAgendaCliente(newCustomer.id, companyId, funcionarioId, diasSemana);
            }
        }

        toast.success('Cliente cadastrado com sucesso!');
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
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Valor (R$)</label>
                    <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Ex: 150.00"
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm rounded-none appearance-none"
                        onChange={(e) => {
                            const val = e.target.value;
                            if (val === '' || Number(val) >= 0) {
                                setPrice(val);
                            }
                        }}
                    />
                </div>

                <div className="pt-4">
                    <label htmlFor="dia-pagamento-novo" className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Dia do pagamento</label>
                    <input
                        id="dia-pagamento-novo"
                        type="number"
                        inputMode="numeric"
                        step="1"
                        min="1"
                        max="31"
                        value={diaPagamento}
                        placeholder="Ex: 10 (dia de vencimento mensal, 1 a 31)"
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
                            }
                        }}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Opcional. Informe um dia entre 1 e 31 para acompanhamento mensal.</p>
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

                {/* Tamanho da Piscina */}
                <div className="pt-4">
                    <label className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1">Tamanho da Piscina</label>
                    <select
                        required
                        value={tamanhoPiscina}
                        onChange={(e) => setTamanhoPiscina(e.target.value)}
                        className="w-full border-b-2 border-slate-200 bg-transparent py-3 pr-7 text-slate-800 focus:border-[#008080] focus:outline-none transition-colors text-sm appearance-none"
                        style={{ backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%2394a3b8%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.4-12.8z%22%2F%3E%3C%2Fsvg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.5rem center', backgroundSize: '0.65em auto' }}
                    >
                        <option value="" disabled>Selecione o tamanho...</option>
                        <option value="Normal">Normal</option>
                        <option value="Grande">Grande</option>
                    </select>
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
