'use strict';

/**
 * Serviço de produtos: regras de negócio sobre o cache em memória.
 */

const { store } = require('../cache/store');
const config = require('../config');
const { AppError } = require('../utils/errors');
const { validateProductInput } = require('../validators');

/** Retorna cópia do produto para não expor a referência interna do cache. */
function publicProduct(product) {
  return { ...product, lowStock: isLowStock(product) };
}

/**
 * Indica se o produto está com estoque baixo (quantidade <= mínimo).
 */
function isLowStock(product) {
  return Number(product.quantity) <= Number(product.minStock);
}

/**
 * Cadastra um novo produto. SKU duplicado resulta em 409.
 */
function createProduct(data) {
  store.touch();
  const input = validateProductInput(data, { partial: false });

  if (store.products.has(input.sku)) {
    throw new AppError(409, 'SKU já cadastrado', 'sku');
  }
  if (store.isFull()) {
    throw new AppError(
      507,
      `Limite de ${config.cacheMaxProducts} produtos no cache atingido`
    );
  }

  const now = new Date().toISOString();
  const product = { ...input, createdAt: now, updatedAt: now };
  store.products.set(product.sku, product);
  return publicProduct(product);
}

/**
 * Lista produtos com busca, filtro por categoria, estoque baixo e paginação.
 */
function listProducts({ search, category, lowStock, page, pageSize } = {}) {
  store.touch();

  let size = Number.parseInt(pageSize, 10);
  if (!Number.isFinite(size) || size < 1) size = 20;
  if (size > 200) size = 200;

  let pg = Number.parseInt(page, 10);
  if (!Number.isFinite(pg) || pg < 1) pg = 1;

  const term = search ? String(search).trim().toLowerCase() : '';
  const cat = category ? String(category).trim().toLowerCase() : '';
  const onlyLow = lowStock === true || lowStock === 'true' || lowStock === '1' || lowStock === 1;

  let items = Array.from(store.products.values());

  if (term) {
    items = items.filter(
      (p) =>
        p.sku.toLowerCase().includes(term) ||
        p.name.toLowerCase().includes(term) ||
        p.category.toLowerCase().includes(term)
    );
  }
  if (cat) {
    items = items.filter((p) => p.category.toLowerCase() === cat);
  }
  if (onlyLow) {
    items = items.filter(isLowStock);
  }

  items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const total = items.length;
  const start = (pg - 1) * size;
  return {
    items: items.slice(start, start + size).map(publicProduct),
    total,
    page: pg,
    pageSize: size,
  };
}

/**
 * Busca um produto pelo SKU (404 se não existir).
 */
function getProduct(sku) {
  store.touch();
  const key = String(sku || '').trim().toUpperCase();
  const product = store.products.get(key);
  if (!product) {
    throw new AppError(404, 'Produto não encontrado', 'sku');
  }
  return publicProduct(product);
}

/**
 * Atualiza dados do produto. O SKU é imutável.
 */
function updateProduct(sku, data) {
  store.touch();
  const key = String(sku || '').trim().toUpperCase();
  const current = store.products.get(key);
  if (!current) {
    throw new AppError(404, 'Produto não encontrado', 'sku');
  }

  if (data && typeof data === 'object' && data.sku !== undefined) {
    const informed = String(data.sku).trim().toUpperCase();
    if (informed !== key) {
      throw new AppError(400, 'O SKU não pode ser alterado', 'sku');
    }
  }

  // Valida a união dos dados atuais com os novos, para checar unidade x quantidade
  const body = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const { sku: _ignored, ...rest } = body;
  const merged = {
    name: current.name,
    category: current.category,
    unit: current.unit,
    quantity: current.quantity,
    minStock: current.minStock,
    price: current.price,
    ...rest,
  };
  const input = validateProductInput({ ...merged, sku: key }, { partial: false });

  const updated = {
    ...current,
    ...input,
    sku: key,
    updatedAt: new Date().toISOString(),
  };
  store.products.set(key, updated);
  return publicProduct(updated);
}

/**
 * Remove o produto e as movimentações associadas.
 */
function deleteProduct(sku) {
  store.touch();
  const key = String(sku || '').trim().toUpperCase();
  if (!store.products.has(key)) {
    throw new AppError(404, 'Produto não encontrado', 'sku');
  }
  const snap = store.snapshot();
  try {
    store.products.delete(key);
    const remaining = store.movements.filter((m) => m.sku !== key);
    store.movements.length = 0;
    for (const m of remaining) store.movements.push(m);
  } catch (err) {
    store.restore(snap);
    throw err;
  }
  return { removido: key };
}

module.exports = {
  createProduct,
  listProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  isLowStock,
};
