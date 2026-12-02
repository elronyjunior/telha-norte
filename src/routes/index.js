'use strict';

/**
 * Rotas da API REST do sistema de estoque.
 */

const express = require('express');
const authService = require('../services/authService');
const productService = require('../services/productService');
const movementService = require('../services/movementService');
const reportService = require('../services/reportService');
const { requireAuth, requireRole } = require('../middleware/auth');
const { AppError } = require('../utils/errors');

const router = express.Router();

const MANAGER_ROLES = ['gerente', 'administrador'];

/** Encapsula handlers para repassar erros ao errorHandler. */
const wrap = (fn) => (req, res, next) => {
  try {
    fn(req, res, next);
  } catch (err) {
    next(err);
  }
};

/** Extrai o token do cabeçalho Authorization: Bearer. */
function getToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : '';
}

/** Envia um CSV como download. */
function sendCsv(res, { filename, content }) {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.set('Cache-Control', 'no-store');
  res.send(content);
}

// ---------- Autenticação ----------
router.post(
  '/api/auth/login',
  wrap((req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(authService.login(body.username, body.password));
  })
);

router.post(
  '/api/auth/logout',
  requireAuth,
  wrap((req, res) => {
    authService.logout(getToken(req));
    res.json({ ok: true });
  })
);

// ---------- Produtos ----------
router.get(
  '/api/products',
  requireAuth,
  wrap((req, res) => {
    const { search, category, lowStock, page, pageSize } = req.query;
    res.json(productService.listProducts({ search, category, lowStock, page, pageSize }));
  })
);

router.post(
  '/api/products',
  requireAuth,
  wrap((req, res) => {
    res.status(201).json(productService.createProduct(req.body));
  })
);

router.get(
  '/api/products/:sku',
  requireAuth,
  wrap((req, res) => {
    res.json(productService.getProduct(req.params.sku));
  })
);

router.put(
  '/api/products/:sku',
  requireAuth,
  wrap((req, res) => {
    res.json(productService.updateProduct(req.params.sku, req.body));
  })
);

router.delete(
  '/api/products/:sku',
  requireAuth,
  requireRole(...MANAGER_ROLES),
  wrap((req, res) => {
    res.json(productService.deleteProduct(req.params.sku));
  })
);

// ---------- Movimentações ----------
router.post(
  '/api/movements/entry',
  requireAuth,
  wrap((req, res) => {
    res.status(201).json(movementService.registerEntry(req.body, req.user.username));
  })
);

router.post(
  '/api/movements/exit',
  requireAuth,
  wrap((req, res) => {
    res.status(201).json(movementService.registerExit(req.body, req.user.username));
  })
);

router.get(
  '/api/movements',
  requireAuth,
  wrap((req, res) => {
    const { sku, type, from, to } = req.query;
    res.json({ items: movementService.listMovements({ sku, type, from, to }) });
  })
);

// ---------- Dashboard ----------
router.get(
  '/api/dashboard',
  requireAuth,
  wrap((req, res) => {
    res.json(reportService.getDashboard());
  })
);

// ---------- Exportação ----------
router.get(
  '/api/export/products',
  requireAuth,
  requireRole(...MANAGER_ROLES),
  wrap((req, res) => {
    sendCsv(res, reportService.exportProductsCsv(req.query));
  })
);

router.get(
  '/api/export/movements',
  requireAuth,
  requireRole(...MANAGER_ROLES),
  wrap((req, res) => {
    sendCsv(res, reportService.exportMovementsCsv(req.query));
  })
);

// ---------- Importação (corpo texto CSV, até 2 MB) ----------
router.post(
  '/api/import',
  requireAuth,
  requireRole(...MANAGER_ROLES),
  express.text({ type: ['text/*', 'application/csv'], limit: '2mb' }),
  wrap((req, res) => {
    if (typeof req.body !== 'string') {
      throw new AppError(400, 'Envie o conteúdo do CSV como texto');
    }
    const mode = req.query.mode || 'merge';
    res.json(reportService.importProductsCsv(req.body, mode));
  })
);

// ---------- Administração ----------
router.post(
  '/api/cache/clear',
  requireAuth,
  requireRole('administrador'),
  wrap((req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.confirm !== 'LIMPAR') {
      throw new AppError(400, 'Digite LIMPAR para confirmar a limpeza do cache', 'confirm');
    }
    res.json(reportService.clearCache());
  })
);

module.exports = router;
