'use strict';

const { AppError } = require('./utils/errors');

// Unidades aceitas. As discretas exigem quantidades inteiras.
const DISCRETE_UNITS = ['un', 'peça', 'caixa', 'pacote', 'saco', 'par', 'kit'];
const CONTINUOUS_UNITS = ['kg', 'm', 'm2', 'm²', 'm3', 'm³', 'l'];
const VALID_UNITS = [...DISCRETE_UNITS, ...CONTINUOUS_UNITS];

// Motivos válidos para saída de estoque.
const EXIT_REASONS = ['venda', 'perda', 'avaria', 'uso interno'];

const MAX_TEXT = { sku: 40, name: 120, category: 60, supplier: 120, note: 300 };
const MAX_NUMBER = 1e9;

/** Remove caracteres de controle e espaços extras. */
function cleanText(value) {
  return String(value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lê texto obrigatório ou opcional, validando tamanho. */
function readText(data, field, label, { required, max }) {
  const raw = data[field];
  if (raw === undefined || raw === null || cleanText(raw) === '') {
    if (required) throw new AppError(400, `${label} é obrigatório`, field);
    return '';
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    throw new AppError(400, `${label} inválido`, field);
  }
  const text = cleanText(raw);
  if (text.length > max) {
    throw new AppError(400, `${label} deve ter no máximo ${max} caracteres`, field);
  }
  return text;
}

/** Converte para número não negativo e finito. */
function readNumber(raw, field, label) {
  if (raw === undefined || raw === null || raw === '' || typeof raw === 'boolean') {
    throw new AppError(400, `${label} é obrigatório`, field);
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n)) throw new AppError(400, `${label} deve ser um número válido`, field);
  if (n < 0) throw new AppError(400, `${label} não pode ser negativo`, field);
  if (n > MAX_NUMBER) throw new AppError(400, `${label} excede o valor máximo permitido`, field);
  return n;
}

/** Arredonda para 3 casas (quantidades contínuas). */
function round3(n) {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

/** Arredonda para 2 casas (valores monetários). */
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isDiscrete(unit) {
  return DISCRETE_UNITS.includes(unit);
}

/**
 * Valida e normaliza os dados de um produto.
 * Com partial=true, apenas os campos presentes são validados.
 */
function validateProductInput(data, { partial = false } = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError(400, 'Dados do produto inválidos');
  }
  const out = {};
  const has = (f) => data[f] !== undefined;
  const need = (f) => !partial || has(f);

  if (need('sku')) {
    const sku = readText(data, 'sku', 'SKU', { required: true, max: MAX_TEXT.sku }).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(sku)) {
      throw new AppError(400, 'SKU deve conter apenas letras, números, ponto, hífen ou sublinhado', 'sku');
    }
    out.sku = sku;
  }
  if (need('name')) {
    out.name = readText(data, 'name', 'Nome', { required: true, max: MAX_TEXT.name });
  }
  if (need('category')) {
    out.category = readText(data, 'category', 'Categoria', { required: true, max: MAX_TEXT.category });
  }
  if (need('unit')) {
    const unit = readText(data, 'unit', 'Unidade', { required: true, max: 10 }).toLowerCase();
    if (!VALID_UNITS.includes(unit)) {
      throw new AppError(400, `Unidade inválida. Use: ${VALID_UNITS.join(', ')}`, 'unit');
    }
    out.unit = unit;
  }

  // Unidade usada para checar inteiros: a informada ou, em edição parcial, a existente
  const unitRef = out.unit || (typeof data.unit === 'string' ? data.unit.toLowerCase() : null);

  for (const [field, label] of [['quantity', 'Quantidade'], ['minStock', 'Estoque mínimo']]) {
    if (need(field)) {
      const n = readNumber(data[field], field, label);
      if (unitRef && isDiscrete(unitRef) && !Number.isInteger(n)) {
        throw new AppError(400, `${label} deve ser inteira para a unidade "${unitRef}"`, field);
      }
      out[field] = round3(n);
    }
  }
  if (need('price')) {
    out.price = round2(readNumber(data.price, 'price', 'Preço'));
  }
  return out;
}

/**
 * Valida dados de movimentação. type: 'entry' ou 'exit'.
 */
function validateMovementInput(data, type) {
  if (type !== 'entry' && type !== 'exit') {
    throw new AppError(500, 'Tipo de movimentação inválido');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError(400, 'Dados da movimentação inválidos');
  }
  const sku = readText(data, 'sku', 'SKU', { required: true, max: MAX_TEXT.sku }).toUpperCase();
  const quantity = round3(readNumber(data.quantity, 'quantity', 'Quantidade'));
  if (quantity <= 0) throw new AppError(400, 'Quantidade deve ser maior que zero', 'quantity');

  const out = { sku, quantity, note: readText(data, 'note', 'Observação', { required: false, max: MAX_TEXT.note }) };

  if (type === 'entry') {
    out.supplier = readText(data, 'supplier', 'Fornecedor', { required: false, max: MAX_TEXT.supplier });
  } else {
    const reason = readText(data, 'reason', 'Motivo', { required: true, max: 30 }).toLowerCase();
    if (!EXIT_REASONS.includes(reason)) {
      throw new AppError(400, `Motivo inválido. Use: ${EXIT_REASONS.join(', ')}`, 'reason');
    }
    out.reason = reason;
  }
  return out;
}

module.exports = {
  validateProductInput,
  validateMovementInput,
  VALID_UNITS,
  DISCRETE_UNITS,
  EXIT_REASONS,
  isDiscrete,
  round2,
  round3,
};
