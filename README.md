# Telha Norte – Controle de Estoque

Site interno de gestão de estoque simples para a Telha Norte. A aplicação roda em Node.js com Express, expõe uma API REST e serve um frontend estático em HTML, CSS e JavaScript puro. **Não há banco de dados**: todos os dados ficam em um cache em memória no servidor.

## Funcionalidades

- Cadastro, listagem, consulta, edição e exclusão (com confirmação) de produtos
- Registro de entrada e saída de estoque, com bloqueio de saída acima do saldo
- Histórico de movimentações com filtros
- Alertas de estoque baixo
- Dashboard resumido (total de produtos, itens, valor em estoque, alertas e últimas movimentações)
- Exportação e importação de dados em CSV
- Limpeza e reinicialização do cache (apenas administrador)
- Autenticação por sessão com token em memória e perfis de acesso

## Stack

- Node.js 20 (CommonJS)
- Express 4
- Helmet (cabeçalhos de segurança)
- Node crypto (scrypt) para hash de senhas
- Frontend estático (HTML, CSS e JavaScript puro, sem módulos ES)
- Node test runner (`node:test`) com `fetch` nativo

## Estrutura de pastas

```
.
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── index.html                 # página principal, servida em / pelo Express
├── public/
│   ├── css/styles.css
│   └── js/app.js
├── src/
│   ├── app.js                 # createApp(): monta o Express (sem listen)
│   ├── server.js              # ponto de entrada
│   ├── config.js              # configuração via variáveis de ambiente
│   ├── validators.js          # validação e normalização de entradas
│   ├── cache/store.js         # cache em memória
│   ├── middleware/auth.js     # requireAuth e requireRole
│   ├── routes/index.js        # rotas da API
│   ├── services/              # auth, produtos, movimentações e relatórios
│   └── utils/                 # errors.js e csv.js
└── tests/
    ├── api.test.js
    └── services.test.js
```

## Instalação

Requer Node.js 20 ou superior.

```bash
npm install
```

## Configuração

Copie o arquivo de exemplo e ajuste os valores:

```bash
cp .env.example .env
```

| Variável | Descrição | Padrão |
|---|---|---|
| `PORT` | Porta do servidor | 3000 |
| `SESSION_TTL_MIN` | Expiração da sessão por inatividade (minutos) | 30 |
| `CACHE_MAX_PRODUCTS` | Limite de produtos no cache | 5000 |
| `CACHE_TTL_MIN` | Expiração do cache por inatividade (minutos); 0 = sem expiração | 0 |
| `ADMIN_PASSWORD` | Senha do usuário administrador | valor de demonstração |
| `MANAGER_PASSWORD` | Senha do usuário gerente | valor de demonstração |
| `OPERATOR_PASSWORD` | Senha do usuário operador | valor de demonstração |

> O Node não carrega o `.env` automaticamente. Exporte as variáveis no ambiente ou use `node --env-file=.env src/server.js` (Node 20.6+). **Troque as senhas de demonstração antes de qualquer uso real.**

## Execução

```bash
npm start
```

Acesse `http://localhost:3000` (ou a porta configurada).

## Testes

```bash
npm test
```

Os testes sobem a aplicação em porta efêmera e usam `fetch` nativo. Também há testes unitários de serviços, validadores e CSV.

## Perfis e permissões

| Perfil | Permissões |
|---|---|
| Operador | Cadastrar, listar, consultar e editar produtos; registrar entradas e saídas |
| Gerente | Listar e consultar produtos; excluir produtos; histórico; alertas; dashboard; exportar e importar CSV |
| Administrador | Todas as ações de gerente e limpeza do cache |

Usuários padrão: `admin`, `gerente` e `operador` (consulte `src/config.js` para os nomes exatos). As senhas são lidas das variáveis de ambiente, hasheadas com scrypt ao iniciar e nunca expostas.

## Cache em memória (documentação técnica)

- **Mecanismo:** `src/cache/store.js` mantém `Map` de produtos (por SKU), array de movimentações e `Map` de sessões. Funções `snapshot()` e `restore()` garantem operações atômicas, com rollback em caso de falha.
- **Limite:** no máximo `CACHE_MAX_PRODUCTS` produtos (padrão 5000). Ao atingir o limite, novos cadastros são recusados.
- **Expiração por inatividade:** se `CACHE_TTL_MIN` for maior que 0, o cache é descartado após esse tempo sem uso. Com 0, não expira.
- **Volatilidade:** os dados **são perdidos** ao reiniciar o servidor, ao expirar o cache ou ao usar a limpeza do cache. A interface exibe um banner de aviso. Exporte CSV regularmente para manter cópias.

## Principais endpoints

| Método | Rota | Acesso |
|---|---|---|
| POST | `/api/auth/login`, `/api/auth/logout` | público / autenticado |
| GET, POST | `/api/products` | autenticado |
| GET, PUT | `/api/products/:sku` | autenticado |
| DELETE | `/api/products/:sku` | gerente, administrador |
| POST | `/api/movements/entry`, `/api/movements/exit` | autenticado |
| GET | `/api/movements` | autenticado |
| GET | `/api/dashboard` | autenticado |
| GET | `/api/export/products`, `/api/export/movements` | gerente, administrador |
| POST | `/api/import` | gerente, administrador |
| POST | `/api/cache/clear` | administrador (exige `confirm` = `LIMPAR`) |

As requisições autenticadas usam o cabeçalho `Authorization: Bearer <token>`.

## Importação e exportação CSV

- **Exportação:** gera arquivos `.csv` com BOM UTF-8, separador ponto e vírgula e cabeçalhos em português, nomeados com data e hora (`prefixo_AAAAMMDD_HHMMSS.csv`).
- **Importação:** envia o texto CSV (até 2 MB) para `/api/import`, com modo `replace` (substitui) ou `merge` (mescla). O retorno informa as linhas aceitas e as rejeitadas com o motivo.

## HTTPS

A aplicação atende apenas HTTP. Em produção, publique-a atrás de um proxy reverso (por exemplo Nginx ou Caddy) que faça a terminação TLS e encaminhe o tráfego para a porta configurada.

## Aviso

Este projeto foi gerado por IA (Fábrica de Software) a partir dos requisitos e deve ser revisado antes de ir para produção.
