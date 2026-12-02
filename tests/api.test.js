const test = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../src/app');
const { store } = require('../src/cache/store');

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test.beforeEach(() => {
  // Garante isolamento entre testes: zera produtos e movimentações
  store.clear();
});

/** Chamada auxiliar à API. */
async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const opts = { method, headers: { ...headers } };
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    if (typeof body === 'string') {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  const res = await fetch(baseUrl + path, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    // resposta não JSON (ex.: CSV)
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function login(username, password) {
  const r = await call('/api/auth/login', { method: 'POST', body: { username, password } });
  assert.equal(r.status, 200);
  return r.json.token;
}

const loginAdmin = () => login('admin', process.env.ADMIN_PASSWORD || 'admin123');
const loginManager = () => login('gerente', process.env.MANAGER_PASSWORD || 'gerente123');
const loginOperator = () => login('operador', process.env.OPERATOR_PASSWORD || 'operador123');

const sampleProduct = (overrides = {}) => ({
  sku: 'TEL-001',
  name: 'Telha cerâmica',
  category: 'Telhas',
  unit: 'un',
  quantity: 10,
  minStock: 5,
  price: 12.5,
  ...overrides,
});

test('login válido retorna token, perfil e usuário', async () => {
  const r = await call('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: process.env.ADMIN_PASSWORD || 'admin123' },
  });
  assert.equal(r.status, 200);
  assert.ok(r.json.token);
  assert.equal(r.json.role, 'administrador');
  assert.equal(r.json.username, 'admin');
});

test('login com senha errada é rejeitado', async () => {
  const r = await call('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'senha-errada-xyz' },
  });
  assert.ok(r.status === 401 || r.status === 400);
  assert.ok(!r.json.token);
});

test('requisição sem token retorna 401', async () => {
  const r = await call('/api/products');
  assert.equal(r.status, 401);
});

test('cadastro com SKU duplicado retorna 409', async () => {
  const token = await loginOperator();
  const first = await call('/api/products', { method: 'POST', token, body: sampleProduct() });
  assert.equal(first.status, 201);
  const dup = await call('/api/products', { method: 'POST', token, body: sampleProduct() });
  assert.equal(dup.status, 409);
  assert.match(dup.json.erro, /SKU já cadastrado/);
});

test('entrada aumenta o saldo e saída acima do saldo é bloqueada', async () => {
  const token = await loginOperator();
  await call('/api/products', { method: 'POST', token, body: sampleProduct() });

  const entry = await call('/api/movements/entry', {
    method: 'POST',
    token,
    body: { sku: 'TEL-001', quantity: 5, supplier: 'Fornecedor X' },
  });
  assert.equal(entry.status, 201);

  const prod = await call('/api/products/TEL-001', { token });
  assert.equal(prod.json.quantity, 15);

  const exit = await call('/api/movements/exit', {
    method: 'POST',
    token,
    body: { sku: 'TEL-001', quantity: 100, reason: 'venda' },
  });
  assert.ok(exit.status >= 400 && exit.status < 500);
  assert.match(exit.json.erro, /Saldo insuficiente/);

  // Saldo permanece inalterado após a falha
  const after = await call('/api/products/TEL-001', { token });
  assert.equal(after.json.quantity, 15);

  const okExit = await call('/api/movements/exit', {
    method: 'POST',
    token,
    body: { sku: 'TEL-001', quantity: 3, reason: 'venda' },
  });
  assert.equal(okExit.status, 201);
  const final = await call('/api/products/TEL-001', { token });
  assert.equal(final.json.quantity, 12);
});

test('operador recebe 403 ao limpar o cache', async () => {
  const token = await loginOperator();
  const r = await call('/api/cache/clear', { method: 'POST', token, body: { confirm: 'LIMPAR' } });
  assert.equal(r.status, 403);
});

test('administrador exige confirmação LIMPAR para limpar o cache', async () => {
  const token = await loginAdmin();
  await call('/api/products', { method: 'POST', token, body: sampleProduct() });

  const semConfirmar = await call('/api/cache/clear', { method: 'POST', token, body: {} });
  assert.equal(semConfirmar.status, 400);
  assert.equal(store.products.size, 1);

  const ok = await call('/api/cache/clear', { method: 'POST', token, body: { confirm: 'LIMPAR' } });
  assert.equal(ok.status, 200);
  assert.equal(store.products.size, 0);
});

test('dashboard reflete totais do estoque', async () => {
  const token = await loginManager();
  await call('/api/products', { method: 'POST', token, body: sampleProduct() });
  await call('/api/products', {
    method: 'POST',
    token,
    body: sampleProduct({ sku: 'TEL-002', name: 'Cumeeira', quantity: 2, minStock: 5, price: 20 }),
  });

  const r = await call('/api/dashboard', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json.totalProducts, 2);
  assert.equal(r.json.totalItems, 12);
  assert.equal(r.json.totalValue, 165);
  assert.equal(r.json.lowStockCount, 1);
  assert.ok(Array.isArray(r.json.lastMovements));
});

test('exportação CSV funciona para gerente e é negada ao operador', async () => {
  const manager = await loginManager();
  await call('/api/products', { method: 'POST', token: manager, body: sampleProduct() });

  const r = await call('/api/export/products', { token: manager });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.ok(r.text.includes('TEL-001'));
  assert.ok(r.text.includes(';'));

  const operator = await loginOperator();
  const denied = await call('/api/export/products', { token: operator });
  assert.equal(denied.status, 403);
});

test('logout invalida o token', async () => {
  const token = await loginOperator();
  const out = await call('/api/auth/logout', { method: 'POST', token });
  assert.equal(out.status, 200);
  const r = await call('/api/products', { token });
  assert.equal(r.status, 401);
});
