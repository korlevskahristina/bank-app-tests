// Demo Bank front end. Vanilla JS; all text goes in with textContent (never innerHTML) to prevent XSS.
const $ = (sel) => document.querySelector(sel);
const fmt = (n) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(n);
let accounts = [];

async function api(path, options = {}) {
  const token = sessionStorage.getItem('token');
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(options.body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });
  const data = res.status === 204 ? null : await res.json();
  if (res.status === 401 && token) {
    logout('Your session has expired. Please log in again.');
    throw new Error('expired');
  }
  if (!res.ok) throw Object.assign(new Error(data.error), { data, status: res.status });
  return data;
}

function show(loggedIn) {
  $('#login-view').hidden = loggedIn;
  $('#dashboard-view').hidden = !loggedIn;
  $('#user-bar').hidden = !loggedIn;
}

function logout(message = '') {
  $('[data-testid=transfer-button]').disabled = true;
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('name');
  show(false);
  $('[data-testid=login-error]').textContent = message;
}

async function loadDashboard() {
  $('[data-testid=welcome]').textContent = `Hello, ${sessionStorage.getItem('name')}`;
  show(true);
  accounts = await api('/accounts');
  const list = $('#accounts');
  list.replaceChildren(...accounts.map((a) => {
    const li = document.createElement('li');
    li.dataset.testid = `account-${a.id}`;
    const name = document.createElement('span');
    name.textContent = `${a.type[0].toUpperCase()}${a.type.slice(1)} · ${a.id}`;
    const bal = document.createElement('strong');
    bal.dataset.testid = 'balance';
    bal.textContent = fmt(a.balance);
    li.append(name, bal);
    return li;
  }));
  for (const sel of ['#from', '#history-account']) {
    const select = $(sel);
    const keep = select.value;
    select.replaceChildren(...accounts.map((a) => new Option(`${a.id} (${fmt(a.balance)})`, a.id)));
    if (keep) select.value = keep;
  }
  $('[data-testid=transfer-button]').disabled = accounts.length === 0; // can't send before accounts are loaded
  await loadTransactions();
}

async function loadTransactions() {
  const id = $('#history-account').value;
  if (!id) return;
  const { items } = await api(`/accounts/${id}/transactions?limit=50`);
  $('[data-testid=no-transactions]').hidden = items.length > 0;
  $('[data-testid=transactions] tbody').replaceChildren(...items.map((t) => {
    const tr = document.createElement('tr');
    tr.dataset.testid = 'transaction-row';
    const cells = [new Date(t.at).toLocaleString('en-GB'), t.description || '—', t.counterparty, fmt(t.amount), fmt(t.balanceAfter)];
    cells.forEach((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i >= 3) td.className = 'num';
      if (i === 3 && t.amount < 0) td.classList.add('neg');
      tr.append(td);
    });
    return tr;
  }));
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('[data-testid=login-error]');
  error.textContent = '';
  const username = $('#username').value.trim();
  const password = $('#password').value;
  if (!username || !password) {
    error.textContent = 'Please enter your username and password.';
    return;
  }
  try {
    const { token, name } = await api('/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('name', name);
    $('#password').value = '';
    await loadDashboard();
  } catch (err) {
    error.textContent = err.message;
  }
});

$('#transfer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('[data-testid=transfer-error]');
  const success = $('[data-testid=transfer-success]');
  error.textContent = success.textContent = '';
  const raw = $('#amount').value.trim().replace(',', '.');
  const amount = Number(raw);
  if (!raw || Number.isNaN(amount)) {
    error.textContent = 'Please enter an amount.';
    return;
  }
  try {
    const tx = await api('/transfers', {
      method: 'POST',
      body: JSON.stringify({
        fromAccount: $('#from').value,
        toAccount: $('#to').value.trim(),
        amount,
        description: $('#description').value,
      }),
    });
    success.textContent = `Sent ${fmt(tx.amount)} to ${tx.toAccount}.`;
    $('#transfer-form').reset();
    await loadDashboard();
  } catch (err) {
    if (err.message === 'expired') return;
    const details = err.data?.details;
    error.textContent = details ? Object.entries(details).map(([k, v]) => `${k} ${v}`).join('; ') : err.message;
  }
});

$('#history-account').addEventListener('change', loadTransactions);
$('#logout').addEventListener('click', () => logout());

if (sessionStorage.getItem('token')) loadDashboard().catch(() => {});
else show(false);
