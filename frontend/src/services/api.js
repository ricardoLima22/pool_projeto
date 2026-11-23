import { supabase } from '../lib/supabase';

const API_URL = "http://127.0.0.1:8000";

const getAuthHeaders = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  return {
    "Content-Type": "application/json",
    "Authorization": session ? `Bearer ${session.access_token}` : ""
  };
};

export const api = {
  // Buscar clientes do piscineiro
  getClientes: async (piscineiroId) => {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_URL}/clientes/${piscineiroId}`, { headers });
    return response.json();
  },
  
  // Registrar uma nova visita
  postVisita: async (dados) => {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_URL}/visitas/`, {
      method: "POST",
      headers,
      body: JSON.stringify(dados),
    });
    return response.json();
  },

  // Buscar produtos ausentes nos clientes (respeitando o perfil do usuário)
  getProdutosAusentesClientes: async () => {
    const headers = await getAuthHeaders();
    const response = await fetch(`/api/produtos-clientes`, { headers });
    return response.json();
  },

  // Registrar um ou mais produtos como ausentes na residência do cliente
  adicionarProdutosAusentesNoCliente: async (customerId, productIds) => {
    const headers = await getAuthHeaders();
    const ids = Array.isArray(productIds) ? productIds : [productIds];
    const response = await fetch(`/api/produtos-clientes`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        customer_id: customerId,
        product_ids: ids,
      }),
    });
    return response.json();
  },

  // Remover um produto da lista de ausentes do cliente
  removerProdutoAusenteNoCliente: async (customerId, productId) => {
    const headers = await getAuthHeaders();
    const response = await fetch(`/api/produtos-clientes`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({
        customer_id: customerId,
        product_id: productId,
      }),
    });
    return response.json();
  },

  // Designar ou remover cliente de um funcionário (exclusivo Dono)
  designarClienteFuncionario: async (customerId, funcionarioId) => {
    const headers = await getAuthHeaders();
    const response = await fetch(`/api/produtos-clientes`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        customer_id: customerId,
        funcionario_id: funcionarioId || null,
      }),
    });
    return response.json();
  }
};
