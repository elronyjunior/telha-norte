'use strict';

/**
 * Configuração central da aplicação, lida de variáveis de ambiente.
 * Os valores padrão de senha servem apenas para demonstração e devem
 * ser substituídos em qualquer ambiente real via .env / variáveis de ambiente.
 */

/**
 * Converte uma variável de ambiente em inteiro não negativo.
 * Retorna o padrão se o valor estiver ausente ou for inválido.
 */
function readInt(value, fallback, { min = 0 } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < min) {
    return fallback;
  }
  return n;
}

const config = {
  // Porta HTTP do servidor
  port: readInt(process.env.PORT, 3000, { min: 0 }),

  // Tempo de vida da sessão (token) por inatividade, em minutos
  sessionTtlMin: readInt(process.env.SESSION_TTL_MIN, 30, { min: 1 }),

  // Limite máximo de produtos mantidos no cache em memória
  cacheMaxProducts: readInt(process.env.CACHE_MAX_PRODUCTS, 5000, { min: 1 }),

  // Expiração do cache por inatividade, em minutos (0 = sem expiração)
  cacheTtlMin: readInt(process.env.CACHE_TTL_MIN, 0, { min: 0 }),

  // Usuários padrão (senhas de demonstração; trocar via ambiente)
  users: [
    {
      username: 'admin',
      role: 'administrador',
      password: process.env.ADMIN_PASSWORD || 'admin123',
    },
    {
      username: 'gerente',
      role: 'gerente',
      password: process.env.MANAGER_PASSWORD || 'gerente123',
    },
    {
      username: 'operador',
      role: 'operador',
      password: process.env.OPERATOR_PASSWORD || 'operador123',
    },
  ],
};

module.exports = config;
