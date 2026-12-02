'use strict';

/**
 * Erro de domínio da aplicação.
 * Carrega o status HTTP, a mensagem (em português) e, opcionalmente,
 * o nome do campo que originou o erro.
 */
class AppError extends Error {
  /**
   * @param {number} status Código HTTP (ex.: 400, 404, 409)
   * @param {string} message Mensagem amigável ao usuário
   * @param {string} [field] Campo relacionado ao erro
   */
  constructor(status, message, field) {
    super(message);
    this.name = 'AppError';
    this.status = Number.isInteger(status) ? status : 500;
    this.field = field || null;
    Error.captureStackTrace?.(this, AppError);
  }
}

/**
 * Middleware de tratamento de erros do Express.
 * Responde JSON {erro, campo}. Erros inesperados retornam 500 genérico,
 * sem expor detalhes internos.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return res.status(err.status).json({ erro: err.message, campo: err.field });
  }

  // Corpo JSON malformado
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: 'JSON inválido na requisição', campo: null });
  }

  // Corpo acima do limite permitido
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ erro: 'Corpo da requisição muito grande', campo: null });
  }

  console.error('Erro inesperado:', err);
  return res.status(500).json({ erro: 'Erro interno do servidor', campo: null });
}

module.exports = { AppError, errorHandler };
