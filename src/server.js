'use strict';

/**
 * Ponto de entrada da aplicação Telha Norte (controle de estoque).
 * Sobe o servidor HTTP na porta configurada. Todos os dados ficam
 * apenas em memória e são perdidos ao reiniciar o processo.
 */

const config = require('./config');
const { createApp } = require('./app');

const app = createApp();

const server = app.listen(config.port, () => {
  const address = server.address();
  const port = address && typeof address === 'object' ? address.port : config.port;
  console.log(`[Telha Norte] Servidor iniciado na porta ${port}.`);
  console.log(`[Telha Norte] Acesse: http://localhost:${port}`);
  console.log(
    `[Telha Norte] Limite do cache: ${config.cacheMaxProducts} produtos; ` +
      (config.cacheTtlMin > 0
        ? `expiração por inatividade: ${config.cacheTtlMin} min.`
        : 'sem expiração por inatividade.')
  );
  console.log('[Telha Norte] Aviso: os dados ficam somente em memória (volátil).');
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[Telha Norte] A porta ${config.port} já está em uso.`);
  } else {
    console.error('[Telha Norte] Falha ao iniciar o servidor:', err);
  }
  process.exit(1);
});

/** Encerramento ordenado ao receber sinais do sistema. */
function shutdown(signal) {
  console.log(`[Telha Norte] Sinal ${signal} recebido. Encerrando servidor...`);
  server.close(() => {
    console.log('[Telha Norte] Servidor encerrado.');
    process.exit(0);
  });
  // Força a saída caso conexões fiquem abertas
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
