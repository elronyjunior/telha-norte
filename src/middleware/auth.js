'use strict';

/**
 * Middlewares de autenticação e autorização.
 * - requireAuth: valida o token Bearer e anexa req.user ({username, role}).
 * - requireRole: restringe o acesso aos perfis informados.
 */

const { getSession, hasRole } = require('../services/authService');
const { AppError } = require('../utils/errors');

/**
 * Extrai o token do cabeçalho Authorization (formato "Bearer <token>").
 * @returns {string|null}
 */
function extractToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

/**
 * Exige sessão válida; caso contrário responde 401 via errorHandler.
 */
function requireAuth(req, res, next) {
  const token = extractToken(req);
  const session = token ? getSession(token) : null;

  if (!session) {
    return next(new AppError(401, 'Sessão inválida ou expirada. Faça login novamente'));
  }

  req.user = { username: session.username, role: session.role };
  req.token = token;
  return next();
}

/**
 * Exige que o perfil do usuário autenticado esteja entre os permitidos.
 * Deve ser usado após requireAuth.
 * @param {...string} roles Perfis permitidos
 */
function requireRole(...roles) {
  return function checkRole(req, res, next) {
    if (!req.user) {
      return next(new AppError(401, 'Autenticação necessária'));
    }
    if (!hasRole(req.user.role, roles)) {
      return next(new AppError(403, 'Você não tem permissão para esta operação'));
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
