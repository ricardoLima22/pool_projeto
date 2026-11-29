'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import SplashScreen from '../../components/SplashScreen';
import PageHeader from '../../components/PageHeader';
import {
    loadCustomerProductsData,
    addAbsentCustomerProducts,
    removeAbsentCustomerProduct,
    assignCustomerToEmployee,
} from '../../services/customerProducts';
import {
    Search,
    Package,
    Users,
    AlertTriangle,
    ChevronDown,
    Check,
    User,
    Loader2,
    UserCheck,
    Plus,
    X,
    Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

export default function ProdutosAusentesClientesPage() {
    const router = useRouter();

    const [loading, setLoading] = useState(true);
    const [companyId, setCompanyId] = useState('');
    const [isDono, setIsDono] = useState(false);
    const [customers, setCustomers] = useState([]);
    const [products, setProducts] = useState([]);
    const [employees, setEmployees] = useState([]);

    // Pesquisa e filtros
    const [busca, setBusca] = useState('');
    const [filtroAusentes, setFiltroAusentes] = useState('TODOS'); // 'TODOS' | 'COM_AUSENTES' | 'SEM_AUSENTES'
    const [filtroFuncionario, setFiltroFuncionario] = useState('');

    // Controle de cards expandidos e operações em andamento
    const [expandedIds, setExpandedIds] = useState({});
    const [removingKeys, setRemovingKeys] = useState({});
    const [addingCustomerId, setAddingCustomerId] = useState(null);
    const [assigningCustomerId, setAssigningCustomerId] = useState(null);

    // Seletor inline para adicionar produtos ausentes por cliente
    const [pickerCustomerId, setPickerCustomerId] = useState(null);
    const [selectedToAdd, setSelectedToAdd] = useState([]);
    const [pickerSearch, setPickerSearch] = useState('');

    useEffect(() => {
        let active = true;

        async function init() {
            try {
                const data = await loadCustomerProductsData();
                if (!active) return;

                if (!data) {
                    router.push('/login');
                    return;
                }

                setCompanyId(data.companyId);
                setIsDono(data.isDono);
                setCustomers(data.customers);
                setProducts(data.products);
                setEmployees(data.employees);
            } catch (err) {
                console.error('Erro ao carregar Produtos Ausentes:', err);
                toast.error(err?.message || 'Erro ao carregar dados.');
            } finally {
                if (active) setLoading(false);
            }
        }

        init();
        return () => {
            active = false;
        };
    }, [router]);

    const toggleExpand = (customerId) => {
        setExpandedIds((prev) => {
            const nextExpanded = !prev[customerId];
            if (!nextExpanded && pickerCustomerId === customerId) {
                setPickerCustomerId(null);
                setSelectedToAdd([]);
                setPickerSearch('');
            }
            return {
                ...prev,
                [customerId]: nextExpanded,
            };
        });
    };

    const openAddPicker = (customerId) => {
        if (pickerCustomerId === customerId) {
            setPickerCustomerId(null);
            setSelectedToAdd([]);
            setPickerSearch('');
            return;
        }
        setPickerCustomerId(customerId);
        setSelectedToAdd([]);
        setPickerSearch('');
    };

    const closeAddPicker = () => {
        setPickerCustomerId(null);
        setSelectedToAdd([]);
        setPickerSearch('');
    };

    const toggleSelectToAdd = (productId) => {
        setSelectedToAdd((prev) =>
            prev.includes(productId)
                ? prev.filter((id) => id !== productId)
                : [...prev, productId]
        );
    };

    // Handler para adicionar um ou mais produtos à lista de ausentes do cliente
    const handleConfirmAddAbsent = async (customerId) => {
        const idsToAdd = Array.from(new Set(selectedToAdd.filter(Boolean)));
        if (idsToAdd.length === 0 || addingCustomerId === customerId) return;

        const targetCustomer = customers.find((c) => c.id === customerId);
        const prevAbsentIds = targetCustomer?.absentProductIds || [];
        const mergedIds = Array.from(new Set([...prevAbsentIds, ...idsToAdd]));

        setAddingCustomerId(customerId);

        // Atualização otimista imediata
        setCustomers((prev) =>
            prev.map((c) =>
                c.id === customerId ? { ...c, absentProductIds: mergedIds } : c
            )
        );

        try {
            await addAbsentCustomerProducts({
                customerId,
                productIds: idsToAdd,
                companyId,
            });
            toast.success(
                idsToAdd.length === 1
                    ? 'Produto registrado como ausente.'
                    : `${idsToAdd.length} produtos registrados como ausentes.`
            );
            closeAddPicker();
        } catch (err) {
            // Rollback em caso de erro de autorização ou falha de rede
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === customerId
                        ? { ...c, absentProductIds: prevAbsentIds }
                        : c
                )
            );
            toast.error(err?.message || 'Não foi possível registrar o produto ausente.');
        } finally {
            setAddingCustomerId(null);
        }
    };

    // Handler para remover um produto da lista de ausentes do cliente
    const handleRemoveAbsentProduct = async (customerId, productId) => {
        const key = `${customerId}_${productId}`;
        if (removingKeys[key]) return;

        const targetCustomer = customers.find((c) => c.id === customerId);
        const prevAbsentIds = targetCustomer?.absentProductIds || [];

        // Atualização otimista imediata
        setCustomers((prev) =>
            prev.map((c) =>
                c.id === customerId
                    ? {
                          ...c,
                          absentProductIds: (c.absentProductIds || []).filter(
                              (id) => id !== productId
                          ),
                      }
                    : c
            )
        );

        setRemovingKeys((prev) => ({ ...prev, [key]: true }));

        try {
            await removeAbsentCustomerProduct({
                customerId,
                productId,
                companyId,
            });
            toast.success('Produto removido da lista de ausentes.');
        } catch (err) {
            // Rollback
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === customerId
                        ? { ...c, absentProductIds: prevAbsentIds }
                        : c
                )
            );
            toast.error(err?.message || 'Não foi possível remover o produto ausente.');
        } finally {
            setRemovingKeys((prev) => {
                const next = { ...prev };
                delete next[key];
                return next;
            });
        }
    };

    // Handler para o Dono designar ou remover cliente de um funcionário
    const handleDesignarFuncionario = async (customerId, novoFuncionarioId) => {
        if (!isDono) {
            toast.error('Apenas o dono pode alterar a designação de clientes.');
            return;
        }

        const targetFuncId = novoFuncionarioId || null;
        const empObj = employees.find((e) => e.id === targetFuncId);
        const targetFuncName = empObj ? empObj.full_name : null;

        const clienteAnterior = customers.find((c) => c.id === customerId);
        const prevFuncId = clienteAnterior?.funcionario_id || null;
        const prevFuncName = clienteAnterior?.funcionario_name || null;

        setAssigningCustomerId(customerId);

        // Atualização otimista
        setCustomers((prev) =>
            prev.map((c) =>
                c.id === customerId
                    ? { ...c, funcionario_id: targetFuncId, funcionario_name: targetFuncName }
                    : c
            )
        );

        try {
            await assignCustomerToEmployee(customerId, targetFuncId);
            toast.success(
                targetFuncName
                    ? `Cliente designado para ${targetFuncName}.`
                    : 'Designação de funcionário removida.'
            );
        } catch (err) {
            // Rollback
            setCustomers((prev) =>
                prev.map((c) =>
                    c.id === customerId
                        ? { ...c, funcionario_id: prevFuncId, funcionario_name: prevFuncName }
                        : c
                )
            );
            toast.error(err?.message || 'Erro ao atualizar designação do cliente.');
        } finally {
            setAssigningCustomerId(null);
        }
    };

    // Base filtrada pelo funcionário selecionado (apenas quando Dono filtra por funcionário)
    const customersBase = useMemo(() => {
        if (!isDono || !filtroFuncionario) return customers;
        if (filtroFuncionario === '__sem_funcionario__') {
            return customers.filter((c) => !c.funcionario_id);
        }
        return customers.filter((c) => c.funcionario_id === filtroFuncionario);
    }, [customers, isDono, filtroFuncionario]);

    // Indicadores gerais de produtos ausentes
    const indicadores = useMemo(() => {
        const totalClientes = customersBase.length;
        let clientesComAusentes = 0;
        let totalProdutosAusentes = 0;

        for (const c of customersBase) {
            const count = c.absentProductIds?.length || 0;
            if (count > 0) clientesComAusentes += 1;
            totalProdutosAusentes += count;
        }

        return {
            totalClientes,
            clientesComAusentes,
            clientesSemAusentes: totalClientes - clientesComAusentes,
            totalProdutosAusentes,
        };
    }, [customersBase]);

    // Lista final após busca por nome + filtro de ausências
    const clientesFiltrados = useMemo(() => {
        const termo = busca.trim().toLowerCase();

        return customersBase.filter((c) => {
            const matchNome = !termo || (c.name || '').toLowerCase().includes(termo);
            if (!matchNome) return false;

            const qtd = c.absentProductIds?.length || 0;
            if (filtroAusentes === 'COM_AUSENTES') return qtd > 0;
            if (filtroAusentes === 'SEM_AUSENTES') return qtd === 0;
            return true;
        });
    }, [customersBase, busca, filtroAusentes]);

    // Mapa auxiliar de produtos por ID para exibir nomes rápidos
    const productById = useMemo(() => {
        const map = {};
        for (const p of products) {
            map[p.id] = p;
        }
        return map;
    }, [products]);

    if (loading) {
        return <SplashScreen message="Carregando produtos ausentes..." />;
    }

    return (
        <main className="min-h-screen bg-[#fcfbf8] pb-[calc(6rem+env(safe-area-inset-bottom))]">
            <PageHeader
                title="Produtos Ausentes"
                subtitle={
                    isDono
                        ? 'Controle de produtos faltantes nos clientes'
                        : 'Produtos faltantes nos clientes designados a você'
                }
                onBack={() => router.push(isDono ? '/home' : '/funcionario')}
                actions={
                    isDono ? (
                        <button
                            type="button"
                            onClick={() => router.push('/produtos')}
                            className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[11px] sm:text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200/80 hover:bg-teal-100 transition-colors shrink-0 whitespace-nowrap"
                        >
                            <Package className="w-3.5 h-3.5" />
                            Estoque
                        </button>
                    ) : null
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
                {/* Indicadores */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 animate-fade-in">
                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <div className="flex items-center justify-between gap-1.5 mb-2">
                            <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">
                                Total clientes
                            </p>
                            <Users className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} />
                        </div>
                        <span className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900">
                            {indicadores.totalClientes}
                        </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <div className="flex items-center justify-between gap-1.5 mb-2">
                            <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">
                                Com ausências
                            </p>
                            <AlertTriangle className={`w-4 h-4 shrink-0 ${indicadores.clientesComAusentes > 0 ? 'text-[#008080]' : 'text-slate-400'}`} strokeWidth={1.75} />
                        </div>
                        <span className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none ${indicadores.clientesComAusentes > 0 ? 'text-[#008080]' : 'text-slate-900'}`}>
                            {indicadores.clientesComAusentes}
                        </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <div className="flex items-center justify-between gap-1.5 mb-2">
                            <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">
                                Ausentes
                            </p>
                            <Package className={`w-4 h-4 shrink-0 ${indicadores.totalProdutosAusentes > 0 ? 'text-[#008080]' : 'text-slate-400'}`} strokeWidth={1.75} />
                        </div>
                        <span className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none ${indicadores.totalProdutosAusentes > 0 ? 'text-[#008080]' : 'text-slate-900'}`}>
                            {indicadores.totalProdutosAusentes}
                        </span>
                    </div>
                </div>

                {/* Pesquisa por nome do cliente */}
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                        type="text"
                        placeholder="Buscar cliente pelo nome..."
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm"
                    />
                </div>

                {/* Filtro por funcionário — visível apenas para o Dono */}
                {isDono && employees.length > 0 && (
                    <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                        <select
                            value={filtroFuncionario}
                            onChange={(e) => setFiltroFuncionario(e.target.value)}
                            className="w-full pl-9 pr-9 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm appearance-none cursor-pointer"
                        >
                            <option value="">Todos os funcionários</option>
                            <option value="__sem_funcionario__">Sem funcionário atribuído</option>
                            {employees.map((f) => (
                                <option key={f.id} value={f.id}>
                                    {f.full_name}
                                </option>
                            ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                    </div>
                )}

                {/* Filtros: Todos / Com ausências / Sem ausências */}
                <div className="bg-white rounded-xl border border-slate-200 p-1 flex gap-1 shadow-sm">
                    <button
                        type="button"
                        onClick={() => setFiltroAusentes('TODOS')}
                        className={`flex-1 py-2 px-1.5 sm:px-2 text-[11px] sm:text-xs font-bold leading-tight rounded-lg transition-all ${
                            filtroAusentes === 'TODOS'
                                ? 'bg-[#008080] text-white shadow-sm'
                                : 'text-slate-500 hover:text-slate-800'
                        }`}
                    >
                        Todos ({indicadores.totalClientes})
                    </button>
                    <button
                        type="button"
                        onClick={() => setFiltroAusentes('COM_AUSENTES')}
                        className={`flex-1 py-2 px-1.5 sm:px-2 text-[11px] sm:text-xs font-bold leading-tight rounded-lg transition-all ${
                            filtroAusentes === 'COM_AUSENTES'
                                ? 'bg-[#008080] text-white shadow-sm'
                                : 'text-slate-500 hover:text-slate-800'
                        }`}
                    >
                        Com ausências ({indicadores.clientesComAusentes})
                    </button>
                    <button
                        type="button"
                        onClick={() => setFiltroAusentes('SEM_AUSENTES')}
                        className={`flex-1 py-2 px-1.5 sm:px-2 text-[11px] sm:text-xs font-bold leading-tight rounded-lg transition-all ${
                            filtroAusentes === 'SEM_AUSENTES'
                                ? 'bg-[#008080] text-white shadow-sm'
                                : 'text-slate-500 hover:text-slate-800'
                        }`}
                    >
                        Sem ausências ({indicadores.clientesSemAusentes})
                    </button>
                </div>

                {/* Listagem de Clientes em Cards Expansíveis */}
                <div className="space-y-3">
                    {clientesFiltrados.map((cliente) => {
                        const absentIds = cliente.absentProductIds || [];
                        const absentSet = new Set(absentIds);
                        const absentProducts = absentIds
                            .map((pid) => productById[pid])
                            .filter(Boolean)
                            .sort((a, b) => a.name.localeCompare(b.name));
                        const qtd = absentProducts.length;
                        const isExpanded = !!expandedIds[cliente.id];
                        const isPickerOpen = pickerCustomerId === cliente.id;
                        const isAdding = addingCustomerId === cliente.id;
                        const labelQtd =
                            qtd === 0
                                ? 'Sem ausências'
                                : `${qtd} ${qtd === 1 ? 'ausente' : 'ausentes'}`;

                        const availableToAdd = isPickerOpen
                            ? products.filter((p) => {
                                  if (absentSet.has(p.id)) return false;
                                  const term = pickerSearch.trim().toLowerCase();
                                  if (!term) return true;
                                  return (
                                      (p.name || '').toLowerCase().includes(term) ||
                                      (p.brand_name || '').toLowerCase().includes(term)
                                  );
                              })
                            : [];
                        const totalAvailableCount = products.filter(
                            (p) => !absentSet.has(p.id)
                        ).length;

                        return (
                            <div
                                key={cliente.id}
                                className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden transition-all"
                            >
                                {/* Cabeçalho do Card (Expansível) */}
                                <button
                                    type="button"
                                    onClick={() => toggleExpand(cliente.id)}
                                    className="w-full p-4 text-left hover:bg-slate-50/70 transition-colors flex items-center justify-between gap-3"
                                >
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                                            <p className="font-bold text-slate-800 text-sm sm:text-base truncate">
                                                {cliente.name}
                                            </p>
                                        </div>

                                        {isDono && (
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                                                <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                                                    <User className="w-3 h-3 text-[#008080] shrink-0" />
                                                    {cliente.funcionario_name || 'Sem funcionário'}
                                                </span>
                                            </div>
                                        )}

                                        {/* Resumo rápido dos produtos ausentes quando o card está fechado */}
                                        {!isExpanded && qtd > 0 && (
                                            <div className="flex flex-wrap gap-1.5 pt-1">
                                                {absentProducts.map((prod) => (
                                                    <span
                                                        key={prod.id}
                                                        className="inline-flex items-center gap-1 text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 px-2 py-0.5 rounded-full"
                                                    >
                                                        <AlertTriangle className="w-2.5 h-2.5" />
                                                        {prod.name}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                                        <span
                                            className={`text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-1 rounded-full border whitespace-nowrap ${
                                                qtd > 0
                                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                    : 'bg-slate-100 text-slate-500 border-slate-200'
                                            }`}
                                        >
                                            {labelQtd}
                                        </span>
                                        <ChevronDown
                                            className={`h-5 w-5 text-[#008080] shrink-0 transition-transform duration-200 ${
                                                isExpanded ? 'rotate-180' : ''
                                            }`}
                                        />
                                    </div>
                                </button>

                                {/* Corpo Expandido: Designação (para o Dono) + Seção Produtos Ausentes */}
                                {isExpanded && (
                                    <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-slate-50/40 space-y-4">
                                        {/* Controle de designação de funcionário — exclusivo para o Dono */}
                                        {isDono && (
                                            <div className="bg-white rounded-xl p-3 border border-slate-200/80 shadow-xs">
                                                <label className="text-[10px] font-bold tracking-wider text-[#008080] uppercase flex items-center gap-1.5 mb-1.5">
                                                    <UserCheck className="w-3.5 h-3.5" />
                                                    Funcionário Responsável pelo Cliente
                                                </label>
                                                <div className="relative">
                                                    <select
                                                        value={cliente.funcionario_id || ''}
                                                        disabled={assigningCustomerId === cliente.id}
                                                        onChange={(e) =>
                                                            handleDesignarFuncionario(
                                                                cliente.id,
                                                                e.target.value
                                                            )
                                                        }
                                                        className="w-full pr-8 pl-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:outline-none focus:border-[#008080] transition-colors appearance-none cursor-pointer disabled:opacity-60"
                                                    >
                                                        <option value="">
                                                            Sem funcionário (remover designação)
                                                        </option>
                                                        {employees.map((emp) => (
                                                            <option key={emp.id} value={emp.id}>
                                                                {emp.full_name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                                                </div>
                                            </div>
                                        )}

                                        {/* Seção Produtos Ausentes */}
                                        <div className="space-y-3">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <p className="text-[10px] font-bold tracking-wider text-slate-600 uppercase flex items-center gap-1.5">
                                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                                                    Produtos Ausentes
                                                </p>

                                                <button
                                                    type="button"
                                                    disabled={products.length === 0 || totalAvailableCount === 0}
                                                    onClick={() => openAddPicker(cliente.id)}
                                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#008080] text-white hover:bg-[#006b6b] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                                                >
                                                    {isPickerOpen ? (
                                                        <>
                                                            <X className="w-3.5 h-3.5" />
                                                            Fechar
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Plus className="w-3.5 h-3.5" />
                                                            Adicionar ausente
                                                        </>
                                                    )}
                                                </button>
                                            </div>

                                            {/* Painel de seleção para adicionar produtos ausentes */}
                                            {isPickerOpen && (
                                                <div className="bg-white rounded-xl border border-[#008080]/30 p-3 space-y-3 shadow-xs">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className="text-xs font-bold text-slate-700">
                                                            Selecionar produtos ausentes da empresa
                                                        </p>
                                                        {selectedToAdd.length > 0 && (
                                                            <span className="text-[11px] font-semibold text-[#008080]">
                                                                {selectedToAdd.length}{' '}
                                                                {selectedToAdd.length === 1
                                                                    ? 'selecionado'
                                                                    : 'selecionados'}
                                                            </span>
                                                        )}
                                                    </div>

                                                    {totalAvailableCount > 5 && (
                                                        <div className="relative">
                                                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                                                            <input
                                                                type="text"
                                                                placeholder="Filtrar produto..."
                                                                value={pickerSearch}
                                                                onChange={(e) =>
                                                                    setPickerSearch(e.target.value)
                                                                }
                                                                className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]"
                                                            />
                                                        </div>
                                                    )}

                                                    {availableToAdd.length === 0 ? (
                                                        <p className="text-xs text-slate-400 text-center py-2">
                                                            {totalAvailableCount === 0
                                                                ? 'Todos os produtos cadastrados já estão na lista de ausentes.'
                                                                : 'Nenhum produto encontrado para o filtro informado.'}
                                                        </p>
                                                    ) : (
                                                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                                                            {availableToAdd.map((prod) => {
                                                                const isSelected =
                                                                    selectedToAdd.includes(prod.id);
                                                                return (
                                                                    <button
                                                                        key={prod.id}
                                                                        type="button"
                                                                        onClick={() =>
                                                                            toggleSelectToAdd(prod.id)
                                                                        }
                                                                        className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-all ${
                                                                            isSelected
                                                                                ? 'bg-teal-50/70 border-[#008080]/50'
                                                                                : 'bg-slate-50/60 border-slate-200 hover:border-slate-300'
                                                                        }`}
                                                                    >
                                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                                            <div
                                                                                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                                                                                    isSelected
                                                                                        ? 'bg-[#008080] border-[#008080] text-white'
                                                                                        : 'bg-white border-slate-300'
                                                                                }`}
                                                                            >
                                                                                {isSelected && (
                                                                                    <Check className="w-3 h-3 stroke-[3]" />
                                                                                )}
                                                                            </div>
                                                                            <div className="min-w-0">
                                                                                <p className="text-xs font-semibold text-slate-800 truncate">
                                                                                    {prod.name}
                                                                                </p>
                                                                                {prod.brand_name && (
                                                                                    <p className="text-[10px] text-slate-400 truncate">
                                                                                        {prod.brand_name}
                                                                                    </p>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    )}

                                                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                                                        <button
                                                            type="button"
                                                            onClick={closeAddPicker}
                                                            disabled={isAdding}
                                                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
                                                        >
                                                            Cancelar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={
                                                                selectedToAdd.length === 0 || isAdding
                                                            }
                                                            onClick={() =>
                                                                handleConfirmAddAbsent(cliente.id)
                                                            }
                                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#008080] text-white hover:bg-[#006b6b] transition-colors disabled:opacity-50"
                                                        >
                                                            {isAdding && (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            )}
                                                            Confirmar
                                                            {selectedToAdd.length > 0
                                                                ? ` (${selectedToAdd.length})`
                                                                : ''}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {/* Lista de Produtos Ausentes do Cliente */}
                                            {products.length === 0 ? (
                                                <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
                                                    <p className="text-xs text-slate-400">
                                                        Nenhum produto cadastrado na empresa.
                                                    </p>
                                                </div>
                                            ) : absentProducts.length === 0 ? (
                                                <div className="bg-white rounded-xl border border-dashed border-slate-200 p-4 text-center">
                                                    <p className="text-xs font-medium text-slate-500">
                                                        Nenhum produto ausente registrado para este cliente.
                                                    </p>
                                                    <p className="text-[11px] text-slate-400 mt-0.5">
                                                        Use &ldquo;Adicionar ausente&rdquo; para registrar produtos que estejam faltando na residência.
                                                    </p>
                                                </div>
                                            ) : (
                                                <div className="space-y-2">
                                                    {absentProducts.map((produto) => {
                                                        const removeKey = `${cliente.id}_${produto.id}`;
                                                        const isRemoving = !!removingKeys[removeKey];

                                                        return (
                                                            <div
                                                                key={produto.id}
                                                                className={`flex items-center justify-between gap-3 p-3 rounded-xl border bg-white border-amber-200/80 shadow-xs transition-opacity ${
                                                                    isRemoving ? 'opacity-60' : ''
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-3 min-w-0">
                                                                    <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shrink-0">
                                                                        <AlertTriangle className="w-4 h-4" />
                                                                    </div>
                                                                    <div className="min-w-0">
                                                                        <p className="text-sm font-semibold text-slate-800 truncate">
                                                                            {produto.name}
                                                                        </p>
                                                                        {produto.brand_name && (
                                                                            <p className="text-[11px] text-slate-400 truncate">
                                                                                {produto.brand_name}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                <button
                                                                    type="button"
                                                                    disabled={isRemoving}
                                                                    onClick={() =>
                                                                        handleRemoveAbsentProduct(
                                                                            cliente.id,
                                                                            produto.id
                                                                        )
                                                                    }
                                                                    aria-label={`Remover ${produto.name} da lista de ausentes`}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200/80 hover:bg-rose-100 transition-colors shrink-0 disabled:opacity-50"
                                                                >
                                                                    {isRemoving ? (
                                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                    ) : (
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    )}
                                                                    Remover
                                                                </button>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {clientesFiltrados.length === 0 && (
                        <div className="bg-white rounded-xl border border-slate-100 p-8 text-center shadow-sm">
                            <Package className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-slate-600 font-semibold text-sm">
                                Nenhum cliente encontrado.
                            </p>
                            <p className="text-slate-400 text-xs mt-1">
                                {busca || filtroAusentes !== 'TODOS' || filtroFuncionario
                                    ? 'Tente ajustar a pesquisa ou os filtros selecionados.'
                                    : isDono
                                    ? 'Cadastre clientes para controlar os produtos ausentes nas residências.'
                                    : 'Você ainda não possui clientes designados ao seu perfil.'}
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </main>
    );
}
