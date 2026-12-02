'use strict';

/**
 * Lógica do cliente - Telha Norte (gestão de estoque).
 * JavaScript de navegador sem módulos ES. Todo texto dinâmico é escapado
 * com escapeHtml antes de ser inserido no DOM.
 */

(function () {
  // ---------- Estado ----------
  var state = {
    token: sessionStorage.getItem('tn_token') || '',
    role: sessionStorage.getItem('tn_role') || '',
    username: sessionStorage.getItem('tn_user') || '',
    page: 1,
    pageSize: 20,
    totalPages: 1,
    editingSku: null,
    deletingSku: null,
    lastFocus: null
  };

  var UNIT_DISCRETE = ['un', 'cx', 'pc'];

  // ---------- Utilitários ----------
  function $(id) {
    return document.getElementById(id);
  }

  /** Escapa texto para inserção segura em HTML. */
  function escapeHtml(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(value) {
    return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  }

  function formatDate(iso) {
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR');
  }

  function isLow(p) {
    return Number(p.quantity) <= Number(p.minStock);
  }

  function isManager() {
    return state.role === 'gerente' || state.role === 'administrador';
  }

  function showMessage(text, isError) {
    var el = $('message');
    el.textContent = text || '';
    el.className = 'message' + (text ? (isError ? ' error' : ' success') : '');
  }

  function setText(id, text) {
    $(id).textContent = text || '';
  }

  /**
   * Chamada à API com token da sessão.
   * Lança Error com message em português e propriedade field quando falha.
   */
  function api(path, options) {
    options = options || {};
    var headers = Object.assign({}, options.headers || {});
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    var body = options.body;
    if (body !== undefined && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    return fetch(path, { method: options.method || 'GET', headers: headers, body: body }).then(function (res) {
      if (res.status === 401 && path !== '/api/auth/login') {
        clearSession();
        showLogin('Sessão expirada. Entre novamente.');
        throw new Error('Sessão expirada');
      }
      var type = res.headers.get('Content-Type') || '';
      if (!res.ok) {
        return (type.indexOf('json') >= 0 ? res.json() : Promise.resolve({})).then(function (data) {
          var err = new Error((data && data.erro) || 'Erro inesperado. Tente novamente.');
          err.field = data && data.campo;
          err.status = res.status;
          throw err;
        });
      }
      if (options.raw) return res;
      return res.json();
    });
  }

  // ---------- Sessão ----------
  function clearSession() {
    state.token = '';
    state.role = '';
    state.username = '';
    sessionStorage.removeItem('tn_token');
    sessionStorage.removeItem('tn_role');
    sessionStorage.removeItem('tn_user');
  }

  function showLogin(msg) {
    $('app-screen').hidden = true;
    $('login-screen').hidden = false;
    setText('login-error', msg || '');
    $('login-username').focus();
  }

  function showApp() {
    $('login-screen').hidden = true;
    $('app-screen').hidden = false;
    $('user-info').textContent = state.username + ' (' + state.role + ')';
    // Itens restritos por perfil
    $('btn-admin').hidden = state.role !== 'administrador';
    $('btn-io').hidden = !isManager();
    $('btn-history').hidden = !isManager();
    $('btn-io').disabled = !isManager();
    selectTab('dashboard');
    refreshAlerts();
  }

  function login(username, password) {
    return api('/api/auth/login', { method: 'POST', body: { username: username, password: password } }).then(function (data) {
      state.token = data.token;
      state.role = data.role;
      state.username = data.username;
      sessionStorage.setItem('tn_token', data.token);
      sessionStorage.setItem('tn_role', data.role);
      sessionStorage.setItem('tn_user', data.username);
      showApp();
    });
  }

  function logout() {
    var done = function () {
      clearSession();
      showLogin('');
    };
    api('/api/auth/logout', { method: 'POST' }).then(done, done);
  }

  // ---------- Abas ----------
  function selectTab(name) {
    var tabs = document.querySelectorAll('.tab');
    var panels = document.querySelectorAll('.tab-panel');
    Array.prototype.forEach.call(tabs, function (t) {
      var active = t.getAttribute('data-tab') === name;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    Array.prototype.forEach.call(panels, function (p) {
      p.hidden = p.id !== 'tab-' + name;
    });
    showMessage('');
    if (name === 'dashboard') loadDashboard();
    if (name === 'products') loadProducts();
    if (name === 'history') loadHistory();
  }

  // ---------- Alertas ----------
  function refreshAlerts() {
    api('/api/dashboard').then(function (d) {
      $('alert-counter').textContent = 'Alertas: ' + (d.lowStockCount || 0);
    }, function () {});
  }

  // ---------- Dashboard ----------
  function movementsTable(items) {
    if (!items.length) return '<p>Nenhuma movimentação registrada.</p>';
    var rows = items.map(function (m) {
      var date = m.date || m.createdAt || m.timestamp;
      return '<tr><td>' + escapeHtml(formatDate(date)) + '</td>' +
        '<td>' + (m.type === 'entry' ? 'Entrada' : 'Saída') + '</td>' +
        '<td>' + escapeHtml(m.sku) + '</td>' +
        '<td>' + escapeHtml(formatNumber(m.quantity)) + '</td>' +
        '<td>' + escapeHtml(m.balanceAfter !== undefined ? formatNumber(m.balanceAfter) : '') + '</td>' +
        '<td>' + escapeHtml(m.reason || m.supplier || '') + '</td>' +
        '<td>' + escapeHtml(m.username || m.user || '') + '</td></tr>';
    }).join('');
    return '<table><thead><tr><th scope="col">Data</th><th scope="col">Tipo</th><th scope="col">SKU</th>' +
      '<th scope="col">Quantidade</th><th scope="col">Saldo</th><th scope="col">Motivo/Fornecedor</th>' +
      '<th scope="col">Usuário</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function loadDashboard() {
    api('/api/dashboard').then(function (d) {
      $('alert-counter').textContent = 'Alertas: ' + (d.lowStockCount || 0);
      $('dashboard-cards').innerHTML =
        card('Produtos', formatNumber(d.totalProducts)) +
        card('Itens em estoque', formatNumber(d.totalItems)) +
        card('Valor total', formatMoney(d.totalValue)) +
        card('Estoque baixo', formatNumber(d.lowStockCount));
      $('dashboard-movements').innerHTML = movementsTable(d.lastMovements || []);
    }, function (e) { showMessage(e.message, true); });
  }

  function card(label, value) {
    return '<div class="card summary-card"><span class="card-label">' + escapeHtml(label) +
      '</span><strong class="card-value">' + escapeHtml(value) + '</strong></div>';
  }

  // ---------- Produtos ----------
  function loadProducts() {
    var params = new URLSearchParams();
    var search = $('filter-search').value.trim();
    var category = $('filter-category').value.trim();
    if (search) params.set('search', search);
    if (category) params.set('category', category);
    if ($('filter-low').checked) params.set('lowStock', 'true');
    params.set('page', String(state.page));
    params.set('pageSize', String(state.pageSize));

    api('/api/products?' + params.toString()).then(function (data) {
      state.totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
      state.page = data.page;
      renderProducts(data.items);
      $('page-info').textContent = 'Página ' + data.page + ' de ' + state.totalPages + ' (' + data.total + ' produtos)';
      $('prev-page').disabled = data.page <= 1;
      $('next-page').disabled = data.page >= state.totalPages;
    }, function (e) { showMessage(e.message, true); });
  }

  function renderProducts(items) {
    if (!items.length) {
      $('products-table').innerHTML = '<p>Nenhum produto encontrado.</p>';
      return;
    }
    var canDelete = isManager();
    var rows = items.map(function (p) {
      var low = isLow(p);
      var status = low
        ? '<span class="low-stock"><span aria-hidden="true">⚠</span> Estoque baixo</span>'
        : 'Normal';
      var sku = escapeHtml(p.sku);
      return '<tr' + (low ? ' class="low-stock-row"' : '') + '>' +
        '<td>' + sku + '</td>' +
        '<td>' + escapeHtml(p.name) + '</td>' +
        '<td>' + escapeHtml(p.category) + '</td>' +
        '<td>' + escapeHtml(formatNumber(p.quantity)) + ' ' + escapeHtml(p.unit) + '</td>' +
        '<td>' + escapeHtml(formatNumber(p.minStock)) + '</td>' +
        '<td>' + escapeHtml(formatMoney(p.price)) + '</td>' +
        '<td>' + status + '</td>' +
        '<td class="actions">' +
        '<button type="button" class="btn" data-action="edit" data-sku="' + sku + '">Editar</button>' +
        (canDelete ? ' <button type="button" class="btn btn-danger" data-action="delete" data-sku="' + sku + '">Excluir</button>' : '') +
        '</td></tr>';
    }).join('');
    $('products-table').innerHTML =
      '<table><thead><tr><th scope="col">SKU</th><th scope="col">Nome</th><th scope="col">Categoria</th>' +
      '<th scope="col">Quantidade</th><th scope="col">Mínimo</th><th scope="col">Preço</th>' +
      '<th scope="col">Situação</th><th scope="col">Ações</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  // ---------- Modais ----------
  function openModal(id, focusId) {
    state.lastFocus = document.activeElement;
    $(id).hidden = false;
    $(focusId).focus();
  }

  function closeModal(id) {
    $(id).hidden = true;
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  function openProductForm(sku) {
    var form = $('product-form');
    form.reset();
    setText('product-error', '');
    state.editingSku = sku || null;
    $('product-sku').disabled = !!sku;
    $('product-modal-title').textContent = sku ? 'Editar produto' : 'Novo produto';
    if (!sku) {
      openModal('product-modal', 'product-sku');
      return;
    }
    api('/api/products/' + encodeURIComponent(sku)).then(function (p) {
      $('product-sku').value = p.sku;
      $('product-name').value = p.name;
      $('product-category').value = p.category;
      $('product-unit').value = p.unit;
      $('product-quantity').value = p.quantity;
      $('product-minstock').value = p.minStock;
      $('product-price').value = p.price;
      openModal('product-modal', 'product-name');
    }, function (e) { showMessage(e.message, true); });
  }

  function submitProduct(ev) {
    ev.preventDefault();
    setText('product-error', '');
    var unit = $('product-unit').value;
    var data = {
      name: $('product-name').value.trim(),
      category: $('product-category').value.trim(),
      unit: unit,
      quantity: Number($('product-quantity').value),
      minStock: Number($('product-minstock').value),
      price: Number($('product-price').value)
    };
    if (UNIT_DISCRETE.indexOf(unit) >= 0 && (!Number.isInteger(data.quantity) || !Number.isInteger(data.minStock))) {
      setText('product-error', 'Para esta unidade, quantidade e estoque mínimo devem ser inteiros.');
      return;
    }
    var req;
    if (state.editingSku) {
      req = api('/api/products/' + encodeURIComponent(state.editingSku), { method: 'PUT', body: data });
    } else {
      data.sku = $('product-sku').value.trim();
      req = api('/api/products', { method: 'POST', body: data });
    }
    req.then(function () {
      var edited = !!state.editingSku;
      closeModal('product-modal');
      showMessage(edited ? 'Produto atualizado com sucesso.' : 'Produto cadastrado com sucesso.', false);
      loadProducts();
      refreshAlerts();
    }, function (e) {
      setText('product-error', (e.field ? e.field + ': ' : '') + e.message);
    });
  }

  function openDeleteModal(sku) {
    state.deletingSku = sku;
    api('/api/products/' + encodeURIComponent(sku)).then(function (p) {
      var text = 'Deseja excluir o produto ' + p.sku + ' - ' + p.name + '? ' +
        'As movimentações associadas também serão removidas.';
      if (Number(p.quantity) > 0) {
        text += ' Atenção: o produto ainda possui saldo de ' + formatNumber(p.quantity) + ' ' + p.unit + '.';
      }
      $('delete-modal-text').textContent = text;
      openModal('delete-modal', 'delete-cancel');
    }, function (e) { showMessage(e.message, true); });
  }

  function confirmDelete() {
    var sku = state.deletingSku;
    if (!sku) return;
    api('/api/products/' + encodeURIComponent(sku), { method: 'DELETE' }).then(function () {
      closeModal('delete-modal');
      state.deletingSku = null;
      showMessage('Produto excluído com sucesso.', false);
      loadProducts();
      refreshAlerts();
    }, function (e) {
      closeModal('delete-modal');
      showMessage(e.message, true);
    });
  }

  // ---------- Movimentações ----------
  function submitEntry(ev) {
    ev.preventDefault();
    var body = {
      sku: $('entry-sku').value.trim(),
      quantity: Number($('entry-quantity').value),
      supplier: $('entry-supplier').value.trim(),
      note: $('entry-note').value.trim()
    };
    api('/api/movements/entry', { method: 'POST', body: body }).then(function () {
      $('entry-form').reset();
      showMessage('Entrada registrada com sucesso.', false);
      refreshAlerts();
    }, function (e) { showMessage(e.message, true); });
  }

  function submitExit(ev) {
    ev.preventDefault();
    var body = {
      sku: $('exit-sku').value.trim(),
      quantity: Number($('exit-quantity').value),
      reason: $('exit-reason').value,
      note: $('exit-note').value.trim()
    };
    api('/api/movements/exit', { method: 'POST', body: body }).then(function () {
      $('exit-form').reset();
      showMessage('Saída registrada com sucesso.', false);
      refreshAlerts();
    }, function (e) { showMessage(e.message, true); });
  }

  // ---------- Histórico ----------
  function loadHistory() {
    var params = new URLSearchParams();
    var sku = $('history-sku').value.trim();
    var type = $('history-type').value;
    var from = $('history-from').value;
    var to = $('history-to').value;
    if (sku) params.set('sku', sku);
    if (type) params.set('type', type);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    api('/api/movements?' + params.toString()).then(function (data) {
      $('history-table').innerHTML = movementsTable(data.items || []);
    }, function (e) { showMessage(e.message, true); });
  }

  // ---------- Exportação ----------
  function downloadCsv(path, fallbackName) {
    api(path, { raw: true }).then(function (res) {
      var disp = res.headers.get('Content-Disposition') || '';
      var match = /filename="?([^";]+)"?/i.exec(disp);
      var name = match ? match[1] : fallbackName;
      return res.blob().then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        showMessage('Arquivo ' + name + ' gerado.', false);
      });
    }).catch(function (e) { showMessage(e.message, true); });
  }

  // ---------- Importação ----------
  function submitImport(ev) {
    ev.preventDefault();
    var input = $('import-file');
    var report = $('import-report');
    var file = input.files && input.files[0];
    if (!file) {
      showMessage('Selecione um arquivo CSV.', true);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage('O arquivo excede o limite de 2 MB.', true);
      return;
    }
    var mode = $('import-mode').value;
    if (mode === 'replace' && !window.confirm('Todos os produtos atuais serão substituídos. Continuar?')) return;

    var reader = new FileReader();
    reader.onload = function () {
      api('/api/import?mode=' + encodeURIComponent(mode), {
        method: 'POST',
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        body: String(reader.result)
      }).then(function (r) {
        var html = '<p>Linhas aceitas: <strong>' + escapeHtml(r.accepted) + '</strong>. Rejeitadas: <strong>' +
          escapeHtml((r.rejected || []).length) + '</strong>.</p>';
        if (r.rejected && r.rejected.length) {
          html += '<ul>' + r.rejected.map(function (x) {
            return '<li>Linha ' + escapeHtml(x.line) + ': ' + escapeHtml(x.reason) + '</li>';
          }).join('') + '</ul>';
        }
        report.innerHTML = html;
        showMessage('Importação concluída.', false);
        refreshAlerts();
      }, function (e) { showMessage(e.message, true); });
    };
    reader.onerror = function () { showMessage('Não foi possível ler o arquivo.', true); };
    reader.readAsText(file, 'utf-8');
  }

  // ---------- Limpeza do cache ----------
  function submitClearCache(ev) {
    ev.preventDefault();
    var confirmText = $('clear-confirm').value.trim();
    if (confirmText !== 'LIMPAR') {
      showMessage('Digite LIMPAR para confirmar a limpeza do cache.', true);
      return;
    }
    api('/api/cache/clear', { method: 'POST', body: { confirm: confirmText } }).then(function () {
      $('clear-confirm').value = '';
      showMessage('Cache limpo com sucesso.', false);
      refreshAlerts();
    }, function (e) { showMessage(e.message, true); });
  }

  // ---------- Inicialização ----------
  function init() {
    $('login-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var u = $('login-username').value.trim();
      var p = $('login-password').value;
      if (!u || !p) {
        setText('login-error', 'Informe usuário e senha.');
        return;
      }
      setText('login-error', '');
      login(u, p).then(function () {
        $('login-password').value = '';
      }, function (e) { setText('login-error', e.message); });
    });

    $('logout-btn').addEventListener('click', logout);

    $('tabs').addEventListener('click', function (ev) {
      var btn = ev.target.closest('.tab');
      if (btn) selectTab(btn.getAttribute('data-tab'));
    });

    $('alert-counter').addEventListener('click', function (ev) {
      ev.preventDefault();
      $('filter-low').checked = true;
      state.page = 1;
      selectTab('products');
    });

    $('product-filter-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      state.page = 1;
      loadProducts();
    });
    $('new-product-btn').addEventListener('click', function () { openProductForm(null); });
    $('prev-page').addEventListener('click', function () {
      if (state.page > 1) { state.page--; loadProducts(); }
    });
    $('next-page').addEventListener('click', function () {
      if (state.page < state.totalPages) { state.page++; loadProducts(); }
    });

    $('products-table').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-action]');
      if (!btn) return;
      var sku = btn.getAttribute('data-sku');
      if (btn.getAttribute('data-action') === 'edit') openProductForm(sku);
      else openDeleteModal(sku);
    });

    $('product-form').addEventListener('submit', submitProduct);
    $('product-cancel').addEventListener('click', function () { closeModal('product-modal'); });
    $('delete-cancel').addEventListener('click', function () { closeModal('delete-modal'); });
    $('delete-confirm').addEventListener('click', confirmDelete);

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      if (!$('product-modal').hidden) closeModal('product-modal');
      if (!$('delete-modal').hidden) closeModal('delete-modal');
    });

    $('entry-form').addEventListener('submit', submitEntry);
    $('exit-form').addEventListener('submit', submitExit);

    $('history-filter-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      loadHistory();
    });

    $('export-products-btn').addEventListener('click', function () {
      downloadCsv('/api/export/products', 'produtos.csv');
    });
    $('export-movements-btn').addEventListener('click', function () {
      downloadCsv('/api/export/movements', 'movimentacoes.csv');
    });
    $('import-form').addEventListener('submit', submitImport);
    $('clear-cache-form').addEventListener('submit', submitClearCache);

    if (state.token) showApp();
    else showLogin('');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
