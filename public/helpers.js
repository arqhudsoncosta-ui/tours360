// Auxiliares extraídos do CostaFerrari OS (modais, confirmação) + login.

function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

function showDynamicModal(title, fields, onSubmit) {
    const existing = document.getElementById('dynamic-modal-overlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'dynamic-modal-overlay';
    overlay.style.zIndex = '9999';

    const modal = document.createElement('div');
    modal.className = 'modal';

    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    let fieldsHtml = '';
    fields.forEach(f => {
        if (f.type === 'textarea') {
            fieldsHtml += `<div class="form-group mb-12"><label class="field-label">${f.label}</label>
                <textarea class="form-input" name="${f.name}" style="min-height:80px">${esc(f.value)}</textarea></div>`;
        } else {
            fieldsHtml += `<div class="form-group mb-12"><label class="field-label">${f.label}</label>
                <input type="${f.type || 'text'}" class="form-input" name="${f.name}" value="${esc(f.value)}" placeholder="${esc(f.placeholder)}"></div>`;
        }
    });

    modal.innerHTML = `
        <div class="modal-header">
            <span class="modal-title">${title}</span>
            <button class="modal-close" id="dynamic-modal-close-btn"><i class="ti ti-x"></i></button>
        </div>
        <div class="modal-body" style="max-height:400px; overflow-y:auto; padding:16px 0;">
            <form id="dynamic-modal-form">${fieldsHtml}</form>
        </div>
        <div class="modal-footer" style="display:flex; justify-content:flex-end; gap:8px; padding-top:12px; border-top:1px solid var(--cf-border);">
            <button class="btn btn-secondary" id="dynamic-modal-cancel-btn">Cancelar</button>
            <button class="btn btn-primary" id="dynamic-modal-submit-btn">Salvar</button>
        </div>`;
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    document.getElementById('dynamic-modal-close-btn').onclick = close;
    document.getElementById('dynamic-modal-cancel-btn').onclick = close;
    document.getElementById('dynamic-modal-submit-btn').onclick = (e) => {
        e.preventDefault();
        const fd = new FormData(document.getElementById('dynamic-modal-form'));
        const data = {};
        fields.forEach(f => { data[f.name] = fd.get(f.name); });
        close();
        onSubmit(data);
    };
}

function confirmarExclusao(titulo, msg, callback, btnLabel = 'Excluir', btnColor = 'var(--cf-red)', btnIcon = 'ti-trash') {
    const btn = document.getElementById('confirm-action-btn');
    document.getElementById('confirm-title').textContent = titulo;
    document.getElementById('confirm-message').textContent = msg;
    btn.innerHTML = `<i class="ti ${btnIcon}"></i>${btnLabel}`;
    btn.style.background = btnColor;
    btn.onclick = () => { closeModal('modal-confirmar-exclusao'); callback(); };
    openModal('modal-confirmar-exclusao');
}

// ── Sessão ──
async function checkAuth() {
    let authenticated = false;
    try {
        const r = await fetch('/api/auth/me');
        authenticated = (await r.json()).authenticated;
    } catch (e) { /* servidor fora: mostra a tela de login + diagnóstico */ }
    document.getElementById('login-screen').classList.toggle('hidden', authenticated);
    document.getElementById('app-screen').classList.toggle('hidden', !authenticated);
    if (authenticated) loadTours(); else showStatusWarning();
}

async function showStatusWarning() {
    const box = document.getElementById('status-warning');
    try {
        const st = await (await fetch('/api/status')).json();
        const msgs = [];
        if (st.db_error) msgs.push(st.db_error);
        if (st.missing_env && st.missing_env.length) msgs.push('Variáveis faltando na Vercel: ' + st.missing_env.join(', '));
        box.textContent = msgs.join(' — ');
        box.classList.toggle('hidden', msgs.length === 0);
    } catch (e) {
        box.textContent = 'Servidor não respondeu. Veja os logs na Vercel.';
        box.classList.remove('hidden');
    }
}

async function doLogin(ev) {
    ev.preventDefault();
    const err = document.getElementById('login-error');
    err.textContent = '';
    const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: document.getElementById('login-password').value })
    });
    if (r.ok) { document.getElementById('login-password').value = ''; checkAuth(); }
    else err.textContent = (await r.json()).error || 'Erro ao entrar.';
}

async function doLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    checkAuth();
}

document.addEventListener('DOMContentLoaded', checkAuth);
