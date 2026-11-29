'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useRouter } from 'next/navigation';
import SplashScreen from '../../components/SplashScreen';
import PageHeader from '../../components/PageHeader';
import { Search, Plus, Package, ArrowRight } from "lucide-react";


export default function Produtos() {
    const [produtos, setProdutos] = useState([]);
    const [busca, setBusca] = useState("");
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        async function buscarProdutos() {
            const companyId = localStorage.getItem('company_id');

            if (!companyId) {
                router.push('/login');
                return;
            }

            try {
                const { data, error } = await supabase
                    .from('products')
                    .select('*, brands(name)')
                    .eq('company_id', companyId);

                if (error) throw error;
                // Add a "status" field for counting logic
                const computedProducts = (data || []).map(p => ({
                    ...p,
                    status: p.stock_quantity === 0 ? 'crítico' : (p.stock_quantity <= 5 ? 'baixo' : 'ok')
                }));
                
                setProdutos(computedProducts);
            } catch (error) {
                console.error(error);
            } finally {
                setLoading(false);
            }
        }

        buscarProdutos();
    }, [router]);

    const filtrados = produtos.filter((p) =>
        (p.name?.toLowerCase() || '').includes(busca.toLowerCase()) ||
        (p.brands?.name?.toLowerCase() || p.description?.toLowerCase() || '').includes(busca.toLowerCase())
    );

    if (loading) {
        return <SplashScreen message="Buscando produtos..." />;
    }

    return (
        <main className="min-h-screen bg-[#fcfbf8]">
            <PageHeader
                title="Meus Produtos"
                onBack={() => router.push('/home')}
                actions={
                    <>
                        <button
                            onClick={() => router.push('/produtos-clientes')}
                            className="flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full text-[11px] sm:text-xs font-semibold text-[#008080] bg-teal-50 border border-teal-200/80 shadow-xs whitespace-nowrap"
                        >
                            Ausentes
                        </button>
                        <button
                            onClick={() => router.push('/produtos/novo')}
                            className="flex items-center gap-1 px-3 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs sm:text-sm font-semibold text-white shadow-sm whitespace-nowrap"
                            style={{ background: "#3b82f6" }}
                        >
                            Novo 
                            <Plus className="w-3.5 h-3.5" />
                        </button>
                    </>
                }
            />

            <div className="max-w-4xl mx-auto px-4 py-6 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-4">
                {/* Summary */}
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3 animate-fade-in">
                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-2 truncate">Produtos</p>
                        <span className="text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none text-slate-900">
                            {produtos.length}
                        </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-2 truncate">Baixo</p>
                        <span className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none ${produtos.filter((p) => p.status === "baixo").length > 0 ? "text-[#008080]" : "text-slate-900"}`}>
                            {produtos.filter((p) => p.status === "baixo").length}
                        </span>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200/75 px-3 py-3 sm:px-4 sm:py-3.5 text-left flex flex-col justify-between min-w-0 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#008080]/30 hover:shadow-xs">
                        <p className="text-[11px] sm:text-xs font-medium text-slate-500 mb-2 truncate">Crítico</p>
                        <span className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums leading-none ${produtos.filter((p) => p.status === "crítico").length > 0 ? "text-red-600" : "text-slate-900"}`}>
                            {produtos.filter((p) => p.status === "crítico").length}
                        </span>
                    </div>
                </div>

                {/* Search */}
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                        type="text"
                        placeholder="Buscar produto ou marca..."
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        className="w-full pl-9 pr-4 py-3 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#008080]/40 transition-colors shadow-sm"
                    />
                </div>

                {/* Product List */}
                <div className="space-y-3">
                    {filtrados.map((p) => (
                        <button
                            key={p.id}
                            onClick={() => router.push(`/produtos/${p.id}`)}
                            className="w-full bg-white rounded-xl border border-slate-100 p-4 flex items-center justify-between hover:border-[#008080]/30 transition-colors text-left shadow-sm active:scale-[0.99]"
                        >
                            <div className="space-y-1 min-w-0 flex-1 pr-3">
                                <p className="font-bold text-slate-800 text-sm truncate">{p.name}</p>
                                <p className="text-xs text-slate-500 flex items-center gap-1 mt-1 min-w-0">
                                    <Package className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span className="truncate">{p.brands?.name || p.description || "Sem marca"}</span>
                                </p>
                                <p className={`text-xs mt-0.5 ${p.status === 'crítico' ? 'text-red-500' : 'text-slate-500'}`}>
                                    {p.stock_quantity} {p.unit}
                                </p>
                            </div>
                            <ArrowRight className="h-5 w-5 text-[#008080] shrink-0" />
                        </button>
                    ))}

                    {filtrados.length === 0 && (
                        <div className="text-center py-10">
                            <p className="text-slate-400 text-sm">Nenhum produto encontrado.</p>
                        </div>
                    )}
                </div>
            </div>
        </main>
    );
}
