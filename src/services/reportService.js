'use strict';

/**
 * Serviço de relatórios: dashboard, exportação/importação CSV e limpeza do cache.
 */

const { store } = require('../cache/store');
const config = require('../config');
const { AppError } = require('../utils/errors');
const { toCsv, parseCsv, timestampName } = require('../utils/csv');
const { validateProductInput, round2 } = require('../validators');

/** Produto com estoque baixo: quantidade menor ou igual ao mínimo. */
function lowStock(p) {
  return Number(p.quantity) <= Number(p.minStock);
}

/** Ordena movimentações do mais recente para o mais antigo. */
function movementTime(m) {
  const t = Date.parse(m.date || m.createdAt || m.timestamp || '');
  return Number.isNaN(t) ? 0 : t;
}

/** Resumo do estoque para o dashboard. */
function getDashboard() {
  store.touch();
  let totalItems = 0;
  let totalValue = 0;
  let lowStockCount = 0;
  for (const p of store.products.values()) {
    totalItems += p.quantity;
    totalValue += p.quantity * p.price;
    if (lowStock(p)) lowStockCount++;
  }
  const lastMovements = store.movements
    .map((m, i) => ({ m, i }))
    .sort((a, b) => movementTime(b.m) - movementTime(a.m) || b.i - a.i)
    .slice(0, 5)
    .map((x) => ({ ...x.m }));
  return {
    totalProducts: store.products.size,
    totalItems: Math.round((totalItems + Number.EPSILON) * 1000) / 1000,
    totalValue: round2(totalValue),
    lowStockCount,
    lastMovements,
  };
}

/** Exporta produtos (filtros: search, category, lowStock). */
function exportProductsCsv(filters = {}) {
  store.touch();
  const search = String(filters.search || '').trim().toLowerCase();
  const category = String(filters.category || '').trim().toLowerCase();
  const onlyLow = filters.lowStock === true || filters.lowStock === 'true' || filters.lowStock === '1';

  const rows = [];
  for (const p of store.products.values()) {
    if (search && !`${p.sku} ${p.name}`.toLowerCase().includes(search)) continue;
    if (category && String(p.category).toLowerCase() !== category) continue;
    if (onlyLow && !lowStock(p)) continue;
    rows.push([p.sku, p.name, p.category, p.unit, p.quantity, p.minStock, p.price]);
  }
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const content = toCsv(
    ['SKU', 'Nome', 'Categoria', 'Unidade', 'Quantidade', 'Estoque mínimo', 'Preço'],
    rows
  );
  return { filename: timestampName('produtos'), content };
}

/** Exporta movimentações (filtros: sku, type, from, to). */
function exportMovementsCsv(filters = {}) {
  store.touch();
  const sku = String(filters.sku || '').trim().toUpperCase();
  const type = String(filters.type || '').trim();
  const from = filters.from ? Date.parse(filters.from) : NaN;
  let to = filters.to ? Date.parse(filters.to) : NaN;
  // Data final sem horário vale até o fim do dia
  if (!Number.isNaN(to) && /^\d{4}-\d{2}-\d{2}$/.test(String(filters.to))) to += 86400000 - 1;

  const list = store.movements
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => {
      if (sku && m.sku !== sku) return false;
      if (type && m.type !== type) return false;
      const t = movementTime(m);
      if (!Number.isNaN(from) && t < from) return false;
      if (!Number.isNaN(to) && t > to) return false;
      return true;
    })
    .sort((a, b) => movementTime(b.m) - movementTime(a.m) || b.i - a.i)
    .map(({ m }) => [
      m.date || m.createdAt || m.timestamp || '',
      m.type === 'entry' ? 'Entrada' : m.type === 'exit' ? 'Saída' : m.type,
      m.sku,
      m.productName || m.name || '',
      m.quantity,
      m.balanceAfter !== undefined ? m.balanceAfter : '',
      m.reason || '',
      m.supplier || '',
      m.note || '',
      m.username || m.user || '',
    ]);

  const content = toCsv(
    ['Data', 'Tipo', 'SKU', 'Produto', 'Quantidade', 'Saldo após', 'Motivo', 'Fornecedor', 'Observação', 'Usuário'],
    list
  );
  return { filename: timestampName('movimentacoes'), content };
}

// Mapeia cabeçalhos aceitos (português ou inglês) para campos internos.
const FIELD_ALIASES = {
  sku: 'sku',
  nome: 'name',
  name: 'name',
  categoria: 'category',
  category: 'category',
  unidade: 'unit',
  unit: 'unit',
  quantidade: 'quantity',
  quantity: 'quantity',
  'estoque mínimo': 'minStock',
  'estoque minimo': 'minStock',
  minstock: 'minStock',
  preço: 'price',
  preco: 'price',
  price: 'price',
};

/** Converte uma linha do CSV em objeto com campos internos. */
function mapRow(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    const field = FIELD_ALIASES[key.trim().toLowerCase()];
    if (field) out[field] = value;
  }
  return out;
}

/**
 * Importa produtos de um texto CSV.
 * mode 'merge': adiciona novos e atualiza existentes (por SKU).
 * mode 'replace': substitui todo o catálogo (e remove o histórico) se houver linhas válidas.
 * Linhas inválidas são rejeitadas com motivo; as válidas são aplicadas atomicamente.
 */
function importProductsCsv(text, mode = 'merge') {
  if (mode !== 'replace' && mode !== 'merge') {
    throw new AppError(400, "Modo de importação inválido. Use 'replace' ou 'merge'", 'mode');
  }
  if (typeof text !== 'string' || !text.trim()) {
    throw new AppError(400, 'Arquivo CSV vazio ou inválido');
  }
  store.touch();

  const rows = parseCsv(text);
  const rejected = [];
  const valid = new Map(); // SKU -> produto (última ocorrência prevalece)

  for (const row of rows) {
    const line = row.__line;
    try {
      const data = validateProductInput(mapRow(row));
      valid.set(data.sku, data);
    } catch (err) {
      if (err instanceof AppError) rejected.push({ line, reason: err.message });
      else throw err;
    }
  }

  if (valid.size === 0) {
    return { accepted: 0, rejected };
  }

  // Calcula quantos SKUs novos entrariam, respeitando o limite do cache
  const base = mode === 'replace' ? new Set() : new Set(store.products.keys());
  let newCount = 0;
  for (const sku of valid.keys()) if (!base.has(sku)) newCount++;
  if (base.size + newCount > config.cacheMaxProducts) {
    throw new AppError(
      413,
      `Limite de ${config.cacheMaxProducts} produtos no cache excedido pela importação`
    );
  }

  const snap = store.snapshot();
  try {
    if (mode === 'replace') {
      store.products.clear();
      store.movements.length = 0;
    }
    for (const [sku, data] of valid) {
      store.products.set(sku, { ...data });
    }
  } catch (err) {
    store.restore(snap);
    throw err;
  }
  return { accepted: valid.size, rejected };
}

/** Zera produtos e movimentações do cache. */
function clearCache() {
  store.clear();
  return { ok: true };
}

module.exports = {
  getDashboard,
  exportProductsCsv,
  exportMovementsCsv,
  importProductsCsv,
  clearCache,
};
