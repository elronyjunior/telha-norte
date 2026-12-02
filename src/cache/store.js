'use strict';

/**
 * Cache em memória da aplicação (sem banco de dados).
 *
 * Todos os dados vivem apenas na memória do processo Node.js e são perdidos
 * ao reiniciar o servidor.
 *
 * Limite de capacidade: o número máximo de produtos é definido por
 * config.cacheMaxProducts (padrão 5000). Os serviços devem consultar
 * store.isFull() antes de inserir novos produtos.
 *
 * Expiração por inatividade: se config.cacheTtlMin > 0 e não houver
 * nenhuma atividade (chamadas a touch()) por esse período, os dados de
 * produtos e movimentações são descartados na próxima verificação.
 * Com cacheTtlMin = 0 o cache nunca expira. As sessões não são afetadas
 * pela expiração do cache, pois têm TTL próprio.
 */

const config = require('../config');

const store = {
  // Produtos indexados por SKU
  products: new Map(),
  // Histórico de movimentações (array de objetos)
  movements: [],
  // Sessões ativas indexadas por token
  sessions: new Map(),
  // Instante (ms) da última atividade
  lastActivity: Date.now(),
};

/**
 * Indica se o cache de dados expirou por inatividade.
 */
function isExpired() {
  const ttlMs = config.cacheTtlMin * 60 * 1000;
  if (ttlMs <= 0) return false;
  return Date.now() - store.lastActivity > ttlMs;
}

/**
 * Registra atividade. Se o cache já havia expirado, limpa os dados
 * (produtos e movimentações) antes de renovar o contador.
 * Retorna true se uma expiração foi aplicada.
 */
function touch() {
  let expired = false;
  if (isExpired()) {
    store.products.clear();
    store.movements.length = 0;
    expired = true;
  }
  store.lastActivity = Date.now();
  return expired;
}

/**
 * Indica se o limite de produtos foi atingido.
 */
function isFull() {
  return store.products.size >= config.cacheMaxProducts;
}

/**
 * Gera uma cópia profunda dos dados (produtos e movimentações)
 * para permitir rollback em operações atômicas.
 */
function snapshot() {
  return {
    products: new Map(
      Array.from(store.products.entries(), ([sku, p]) => [sku, { ...p }])
    ),
    movements: store.movements.map((m) => ({ ...m })),
  };
}

/**
 * Restaura os dados a partir de um snapshot, mantendo as mesmas
 * referências de Map/array do store.
 */
function restore(snap) {
  store.products.clear();
  for (const [sku, p] of snap.products) {
    store.products.set(sku, { ...p });
  }
  store.movements.length = 0;
  for (const m of snap.movements) {
    store.movements.push({ ...m });
  }
}

/**
 * Zera produtos e movimentações (sessões são preservadas para que o
 * administrador continue autenticado).
 */
function clear() {
  store.products.clear();
  store.movements.length = 0;
  store.lastActivity = Date.now();
}

store.touch = touch;
store.isExpired = isExpired;
store.isFull = isFull;
store.snapshot = snapshot;
store.restore = restore;
store.clear = clear;

module.exports = { store, snapshot, restore, clear, touch, isExpired, isFull };
