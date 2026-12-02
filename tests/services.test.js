'use strict';

/**
 * Testes unitários dos serviços: movementService (atomicidade com rollback),
 * validators e utils/csv.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { store } = require('../src/cache/store');
const { AppError } = require('../src/utils/errors');
const { toCsv, parseCsv, timestampName } = require('../src/utils/csv');
const { validateProductInput, validateMovementInput } = require('../src/validators');
const { createProduct } = require('../src/services/productService');
const { registerEntry, registerExit, listMovements } = require('../src/services/movementService');

/** Limpa o cache e cria um produto de teste. */
function resetWithProduct(overrides = {}) {
  store.clear();
  return createProduct({
    sku: 'TEL-001',
    name: 'Telha de barro',
    category: 'Telhas',
    unit: 'un',
    quantity: 10,
    minStock: 2,
    price: 5.5,
    ...overrides,
  });
}

// ---------- movementService ----------

test('entrada aumenta o saldo e grava o histórico', () => {
  resetWithProduct();
  const { movement, product } = registerEntry({ sku: 'tel-001', quantity: 5, supplier: 'Forn' }, 'op');
  assert.equal(product.quantity, 15);
  assert.equal(movement.balanceBefore, 10);
  assert.equal(movement.balanceAfter, 15);
  assert.equal(listMovements({ sku: 'TEL-001' }).length, 1);
});

test('saída acima do saldo é bloqueada e informa o saldo atual', () => {
  resetWithProduct();
  assert.throws(
    () => registerExit({ sku: 'TEL-001', quantity: 11, reason: 'venda' }, 'op'),
    (err) => err instanceof AppError && err.status === 409 && /Saldo insuficiente/.test(err.message) && /10/.test(err.message)
  );
  assert.equal(store.products.get('TEL-001').quantity, 10);
  assert.equal(store.movements.length, 0);
});

test('rollback restaura o saldo se a gravação do histórico falhar', () => {
  resetWithProduct();
  const originalPush = store.movements.push;
  store.movements.push = () => {
    throw new Error('falha simulada');
  };
  try {
    assert.throws(() => registerEntry({ sku: 'TEL-001', quantity: 3 }, 'op'), /falha simulada/);
  } finally {
    store.movements.push = originalPush;
  }
  assert.equal(store.products.get('TEL-001').quantity, 10);
  assert.equal(store.movements.length, 0);
});

test('histórico é ordenado do mais recente ao mais antigo', () => {
  resetWithProduct();
  registerEntry({ sku: 'TEL-001', quantity: 1 }, 'op');
  registerExit({ sku: 'TEL-001', quantity: 2, reason: 'perda' }, 'op');
  const list = listMovements({});
  assert.equal(list[0].type, 'exit');
  assert.equal(list[1].type, 'entry');
  assert.equal(listMovements({ type: 'entry' }).length, 1);
});

// ---------- validators ----------

test('validateProductInput normaliza dados válidos', () => {
  const out = validateProductInput({
    sku: ' abc-1 ',
    name: 'Prego',
    category: 'Ferragens',
    unit: 'KG',
    quantity: '2,5',
    minStock: 1,
    price: '10.456',
  });
  assert.equal(out.sku, 'ABC-1');
  assert.equal(out.unit, 'kg');
  assert.equal(out.quantity, 2.5);
  assert.equal(out.price, 10.46);
});

test('validateProductInput rejeita negativos, faltantes e fracionados em unidade discreta', () => {
  const base = { sku: 'A1', name: 'N', category: 'C', unit: 'un', quantity: 1, minStock: 1, price: 1 };
  assert.throws(() => validateProductInput({ ...base, price: -1 }), (e) => e.field === 'price');
  assert.throws(() => validateProductInput({ ...base, name: '' }), (e) => e.field === 'name');
  assert.throws(() => validateProductInput({ ...base, quantity: 1.5 }), (e) => e.field === 'quantity');
  assert.throws(() => validateProductInput({ ...base, unit: 'xx' }), (e) => e.field === 'unit');
});

test('validateMovementInput exige motivo válido na saída', () => {
  assert.throws(() => validateMovementInput({ sku: 'A', quantity: 1 }, 'exit'), (e) => e.field === 'reason');
  assert.throws(() => validateMovementInput({ sku: 'A', quantity: 1, reason: 'roubo' }, 'exit'), (e) => e.field === 'reason');
  assert.throws(() => validateMovementInput({ sku: 'A', quantity: 0 }, 'entry'), (e) => e.field === 'quantity');
  const ok = validateMovementInput({ sku: 'a', quantity: 2, reason: 'Venda' }, 'exit');
  assert.equal(ok.reason, 'venda');
  assert.equal(ok.sku, 'A');
});

// ---------- csv ----------

test('toCsv gera BOM, ponto e vírgula e escapa aspas', () => {
  const csv = toCsv(['a', 'b'], [['x;y', 'diz "oi"'], [1, 2]]);
  assert.equal(csv.charAt(0), '\uFEFF');
  assert.ok(csv.includes('a;b'));
  assert.ok(csv.includes('"x;y";"diz ""oi"""'));
  assert.ok(csv.includes('1;2'));
});

test('parseCsv lê cabeçalho, aspas e BOM', () => {
  const text = toCsv(['sku', 'nome'], [['A1', 'Com; ponto'], ['B2', 'Aspas "x"']]);
  const rows = parseCsv(text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].sku, 'A1');
  assert.equal(rows[0].nome, 'Com; ponto');
  assert.equal(rows[1].nome, 'Aspas "x"');
});

test('parseCsv retorna vazio para texto vazio', () => {
  assert.deepEqual(parseCsv(''), []);
});

test('timestampName segue o formato prefix_AAAAMMDD_HHMMSS.csv', () => {
  assert.match(timestampName('produtos'), /^produtos_\d{8}_\d{6}\.csv$/);
});
