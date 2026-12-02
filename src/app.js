'use strict';

/**
 * Montagem da aplicação Express (sem chamar listen).
 * Permite subir o app em porta efêmera nos testes.
 */

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const routes = require('./routes');
const { errorHandler } = require('./utils/errors');

/**
 * Cria e configura a instância do Express.
 * @returns {import('express').Express}
 */
function createApp() {
  const app = express();

  // Não expõe o cabeçalho X-Powered-By
  app.disable('x-powered-by');

  // Cabeçalhos de segurança. A CSP padrão do helmet já bloqueia scripts
  // inline; o frontend usa apenas arquivos externos (css/js), então é compatível.
  // O upgrade para HTTPS é delegado ao proxy reverso (ver README).
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'upgrade-insecure-requests': null,
        },
      },
      hsts: false,
    })
  );

  // Corpo JSON limitado a 1 MB.
  // A importação CSV (texto, até 2 MB) usa express.text na própria rota.
  app.use(express.json({ limit: '1mb' }));

  // Frontend estático
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // Respostas da API nunca devem ser armazenadas em cache do navegador
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Rotas da API
  app.use(routes);

  // Rota de API inexistente
  app.use('/api', (req, res) => {
    res.status(404).json({ erro: 'Rota não encontrada', campo: null });
  });

  // Tratamento centralizado de erros
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
