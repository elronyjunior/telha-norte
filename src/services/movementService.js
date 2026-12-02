'use strict';

/**
 * Serviço de movimentações de estoque (entradas e saídas).
 *
 * As operações são atômicas: antes de alterar o saldo é tirado um snapshot
 * do cache; se a gravação do histórico falhar, o snapshot é restaurado.
 */

const { store } = require('../cache/store');
const { AppError } = require('../utils/errors');
const { validateMovementInput, round3 } = require('../validators');

let sequence = 0;

/** Gera um identificador único de movimentação. */
function nextId() {
  sequence += 1;
  return `MOV-${Date.now()}-${sequence}`;
}

/** Busca o produto pelo SKU ou lança 404. */
function findProduct(sku) {
  const product = store.products.get(sku);
  if (!product) {
    throw new AppError(404, 'Produto não encontrado', 'sku');
  }
  return product;
}

/**
 * Aplica a movimentação de forma atômica: altera o saldo e grava o histórico.
 * Em caso de falha, restaura o estado anterior e propaga o erro.
 */
function applyMovement(product, newQuantity, movement) {
  const snap = store.snapshot();
  try {
    product.quantity = newQuantity;
    product.updatedAt = new Date().toISOString();
    store.movements.push(movement);
  } catch (err) {
    store.restore(snap);
    throw err;
  }
  return movement;
}

/**
 * Registra uma entrada de estoque.
 */
function registerEntry(data, username) {
  store.touch();
  const input = validateMovementInput(data, 'entry');
  const product = findProduct(input.sku);

  const balanceBefore = product.quantity;
  const balanceAfter = round3(balanceBefore + input.quantity);

  const movement = {
    id: nextId(),
    type: 'entry',
    sku: product.sku,
    productName: product.name,
    quantity: input.quantity,
    supplier: input.supplier || '',
    reason: '',
    note: input.note || '',
    balanceBefore,
    balanceAfter,
    user: username || '',
    date: new Date().toISOString(),
  };
  applyMovement(product, balanceAfter, movement);
  return { movement: { ...movement }, product: { ...product } };
}

/**
 * Registra uma saída de estoque, bloqueando se exceder o saldo.
 */
function registerExit(data, username) {
  store.touch();
  const input = validateMovementInput(data, 'exit');
  const product = findProduct(input.sku);

  const balanceBefore = product.quantity;
  if (input.quantity > balanceBefore) {
    throw new AppError(
      409,
      `Saldo insuficiente: saldo atual de ${balanceBefore} ${product.unit}`,
      'quantity'
    );
  }
  const balanceAfter = round3(balanceBefore - input.quantity);

  const movement = {
    id: nextId(),
    type: 'exit',
    sku: product.sku,
    productName: product.name,
    quantity: input.quantity,
    supplier: '',
    reason: input.reason,
    note: input.note || '',
    balanceBefore,
    balanceAfter,
    user: username || '',
    date: new Date().toISOString(),
  };
  applyMovement(product, balanceAfter, movement);
  return { movement: { ...movement }, product: { ...product } };
}

/** Converte filtro de data em timestamp; lança 400 se inválido. */
function parseDate(value, field, endOfDay) {
  if (value === undefined || value === null || value === '') return null;
  let text = String(value).trim();
  // Data sem hora (AAAA-MM-DD): considera o dia inteiro
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    text += endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
  }
  const t = Date.parse(text);
  if (Number.isNaN(t)) {
    throw new AppError(400, 'Data inválida', field);
  }
  return t;
}

/**
 * Lista movimentações, da mais recente para a mais antiga.
 */
function listMovements({ sku, type, from, to } = {}) {
  store.touch();
  const fromTs = parseDate(from, 'from', false);
  const toTs = parseDate(to, 'to', true);
  if (type && type !== 'entry' && type !== 'exit') {
    throw new AppError(400, 'Tipo de movimentação inválido', 'type');
  }
  const skuFilter = sku ? String(sku).trim().toUpperCase() : '';

  return store.movements
    .map((m, index) => ({ m, index }))
    .filter(({ m }) => {
      if (skuFilter && m.sku !== skuFilter) return false;
      if (type && m.type !== type) return false;
      const ts = Date.parse(m.date);
      if (fromTs !== null && ts < fromTs) return false;
      if (toTs !== null && ts > toTs) return false;
      return true;
    })
    // Mais recente primeiro; o índice desempata datas iguais
    .sort((a, b) => Date.parse(b.m.date) - Date.parse(a.m.date) || b.index - a.index)
    .map(({ m }) => ({ ...m }));
}

module.exports = { registerEntry, registerExit, listMovements };
