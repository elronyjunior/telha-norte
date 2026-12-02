'use strict';

/**
 * Serviço de autenticação.
 * - Senhas são transformadas em hash scrypt (com sal aleatório) ao iniciar
 *   o módulo; o texto puro não é mantido em memória neste serviço.
 * - Sessões ficam em store.sessions (Map por token) com expiração por
 *   inatividade segundo config.sessionTtlMin.
 */

const crypto = require('crypto');
const config = require('../config');
const { store } = require('../cache/store');
const { AppError } = require('../utils/errors');

const KEY_LENGTH = 64;

/**
 * Gera o hash scrypt de uma senha com um sal aleatório.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEY_LENGTH);
  return { salt, hash };
}

// Usuários com senhas já hasheadas (calculado uma única vez ao iniciar)
const users = new Map();
for (const u of config.users) {
  const { salt, hash } = hashPassword(u.password);
  users.set(u.username, { username: u.username, role: u.role, salt, hash });
}

// Hash fictício para igualar o tempo de resposta quando o usuário não existe
const dummy = hashPassword(crypto.randomBytes(8).toString('hex'));

/**
 * Autentica o usuário e cria uma sessão.
 * @returns {{token: string, role: string, username: string}}
 */
function login(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    throw new AppError(400, 'Informe usuário e senha', 'username');
  }

  const user = users.get(username.trim().toLowerCase());
  const target = user || dummy;
  const candidate = crypto.scryptSync(password, target.salt, KEY_LENGTH);
  const ok = crypto.timingSafeEqual(candidate, target.hash) && Boolean(user);

  if (!ok) {
    throw new AppError(401, 'Usuário ou senha inválidos');
  }

  const token = crypto.randomBytes(32).toString('hex');
  store.sessions.set(token, {
    username: user.username,
    role: user.role,
    lastActivity: Date.now(),
  });
  return { token, role: user.role, username: user.username };
}

/**
 * Encerra a sessão. Retorna true se existia.
 */
function logout(token) {
  return store.sessions.delete(token);
}

/**
 * Obtém a sessão válida pelo token (renova a inatividade) ou null.
 */
function getSession(token) {
  if (typeof token !== 'string' || !token) return null;
  const session = store.sessions.get(token);
  if (!session) return null;

  const ttlMs = config.sessionTtlMin * 60 * 1000;
  if (Date.now() - session.lastActivity > ttlMs) {
    store.sessions.delete(token);
    return null;
  }
  session.lastActivity = Date.now();
  return { username: session.username, role: session.role };
}

/**
 * Verifica se o perfil está entre os permitidos (array ou valor único).
 */
function hasRole(role, allowed) {
  const list = Array.isArray(allowed) ? allowed : [allowed];
  return list.includes(role);
}

module.exports = { login, logout, getSession, hasRole };
