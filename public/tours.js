/**
 * tours.js — Módulo de Tours Virtuais 360° (Renders de Arquitetura)
 * Estilo Panoraven com links públicos, hotspots de navegação e carrossel de ambientes.
 */

// Endereço público dos links (vem do servidor; se não vier, usa o endereço atual)
let PUBLIC_BASE = window.location.origin;
const PUBLIC_BASE_READY = fetch('/api/status').then(r => r.json()).then(st => { if (st.public_base_url) PUBLIC_BASE = st.public_base_url; }).catch(() => {});

// Os ícones de passagem ficam sempre na altura do olho (0° = horizonte); só o giro (yaw) é escolhido
const EYE_LEVEL_PITCH = 0;
// Altura do ícone: a que o usuário definiu (custom_pitch) ou, por padrão, a altura do olho (horizonte)
function hsPitch(h) { return h.custom_pitch ? Number(h.pitch) || 0 : EYE_LEVEL_PITCH; }

let _currentEditingTour = null;
let _currentEditingScene = null;

// ══════════════════════════════════════════════════════════════
// UPLOAD DO RENDER (Supabase Storage em produção; disco local em dev)
// ══════════════════════════════════════════════════════════════

// Gera uma miniatura leve (JPEG ~640px) no próprio navegador, para o cartão de pré-visualização
// e para o carrossel não carregarem a imagem 360 inteira (que pode ter dezenas de MB).
async function gerarMiniatura(file, largura = 640) {
    try {
        const bmp = await createImageBitmap(file);
        const w = Math.min(largura, bmp.width);
        const h = Math.round(bmp.height * (w / bmp.width));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
        bmp.close && bmp.close();
        return await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.8));
    } catch (e) {
        console.warn('Não foi possível gerar miniatura:', e);
        return null;
    }
}

// Envia um arquivo e devolve a URL pública dele
async function enviarArquivo(file, nome) {
    const prep = await fetch('/api/tours/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: nome })
    });
    const info = await prep.json();
    if (!prep.ok) throw new Error((info.error || 'Falha ao preparar upload.') + (info.detail ? '\n' + info.detail : ''));

    if (info.mode === 'supabase') {
        const fd = new FormData();
        fd.append('cacheControl', '31536000');
        fd.append('', file);
        const up = await fetch(info.upload_url, { method: 'PUT', body: fd });
        if (!up.ok) throw new Error('Falha no upload da imagem para o Storage.');
        return info.public_url;
    }

    const fd = new FormData();
    fd.append('file', file, nome);
    const up = await fetch('/api/tours/upload', { method: 'POST', body: fd });
    if (!up.ok) throw new Error('Falha no upload da imagem.');
    return (await up.json()).url;
}

// Envia o render 360 e a miniatura; devolve { url, thumb }
async function uploadRender(file) {
    const url = await enviarArquivo(file, file.name);
    let thumb = url;
    const mini = await gerarMiniatura(file);
    if (mini) {
        try { thumb = await enviarArquivo(mini, 'miniatura.jpg'); } catch (e) { console.warn('Miniatura não enviada:', e); }
    }
    return { url, thumb };
}

// ══════════════════════════════════════════════════════════════
// CARREGAMENTO DA LISTA DE TOURS
// ══════════════════════════════════════════════════════════════

async function loadTours() {
    await PUBLIC_BASE_READY;
    const grid = document.getElementById('tours-grid');
    if (!grid) return;

    grid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding: 40px; color: var(--cf-gray-500);"><i class="ti ti-loader" style="animation: spin 1s linear infinite; font-size:24px;"></i><p style="margin-top:8px;">Carregando tours 360°...</p></div>';

    try {
        const res = await fetch('/api/tours');
        if (!res.ok) throw new Error('Falha ao carregar tours.');
        const tours = await res.json();

        if (!tours || tours.length === 0) {
            grid.innerHTML = `
                <div style="grid-column: 1/-1; text-align:center; padding: 60px 20px; background: #ffffff; border: 1px dashed var(--cf-border); border-radius: 12px;">
                    <i class="ti ti-view-360" style="font-size: 48px; color: var(--cf-gray-400); margin-bottom: 12px; display:inline-block;"></i>
                    <h3 style="font-size: 16px; font-weight: 600; color: var(--cf-dark); margin-bottom: 6px;">Nenhum Tour 360° criado ainda</h3>
                    <p style="font-size: 13px; color: var(--cf-gray-500); max-width: 420px; margin: 0 auto 20px;">
                        Crie apresentações imersivas dos seus renders 3D para seus clientes caminharem pelos cômodos com link público sem senha.
                    </p>
                    <button class="btn btn-primary" onclick="openModalNovoTour()">
                        <i class="ti ti-plus"></i> Criar Primeiro Tour
                    </button>
                </div>
            `;
            return;
        }

        grid.innerHTML = tours.map(t => {
            const publicUrl = `${PUBLIC_BASE}/tour.html?id=${t.slug}`;
            const scenesBadge = t.scenes_count === 1 ? '1 ambiente' : `${t.scenes_count} ambientes`;
            const viewsBadge = t.views_count === 1 ? '1 visualização' : `${t.views_count} visualizações`;

            return `
                <div class="card" style="display:flex; flex-direction:column; justify-content:space-between; border-radius: 12px; border: 1px solid var(--cf-border); background:#ffffff; overflow:hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.04); transition: transform 0.2s, box-shadow 0.2s;">
                    <div style="padding: 20px;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 10px;">
                            <span class="badge badge-primary" style="font-size: 11px; padding: 3px 8px; border-radius: 9999px;">
                                <i class="ti ti-view-360"></i> 360° Render
                            </span>
                            <span style="font-size: 11px; color: var(--cf-gray-500); display:flex; align-items:center; gap:4px;">
                                <i class="ti ti-eye"></i> ${viewsBadge}
                            </span>
                        </div>
                        <h3 style="font-size: 16px; font-weight: 700; color: var(--cf-dark); margin-bottom: 6px; line-height: 1.3;">
                            ${t.title}
                        </h3>
                        <p style="font-size: 13px; color: var(--cf-gray-500); margin-bottom: 14px; min-height: 36px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">
                            ${t.client_name ? `<strong>Cliente:</strong> ${t.client_name}<br>` : ''}
                            ${t.description || 'Sem descrição.'}
                        </p>
                        <div style="display:flex; align-items:center; gap:6px; font-size: 12px; color: var(--cf-gray-600); background: var(--cf-gray-50); padding: 6px 10px; border-radius: 6px; border: 1px solid var(--cf-gray-200);">
                            <i class="ti ti-layout-grid"></i>
                            <strong>${scenesBadge}</strong>
                        </div>
                    </div>

                    <div style="padding: 12px 20px; background: var(--cf-gray-50); border-top: 1px solid var(--cf-border); display:flex; justify-content:space-between; align-items:center; gap:8px;">
                        <div style="display:flex; gap:6px;">
                            <button class="btn btn-sm btn-outline" onclick="openTourEditor(${t.id})" title="Gerenciar Ambientes e Hotspots">
                                <i class="ti ti-edit"></i> Editar Ambientes
                            </button>
                            <button class="btn btn-sm btn-ghost" onclick="copiarLinkPublico('${publicUrl}')" title="Copiar Link Público">
                                <i class="ti ti-copy"></i> Copiar Link
                            </button>
                        </div>
                        <div style="display:flex; gap:4px;">
                            <a href="${publicUrl}" target="_blank" class="btn btn-sm btn-primary" title="Abrir Tour">
                                <i class="ti ti-external-link"></i> Abrir
                            </a>
                            <button class="btn btn-sm btn-ghost text-danger" onclick="excluirTour(${t.id}, '${t.title.replace(/'/g, "\\'")}')" title="Excluir">
                                <i class="ti ti-trash"></i>
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

    } catch (err) {
        console.error(err);
        grid.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding: 20px; color: var(--cf-red);">Erro ao carregar os tours. Verifique a conexão com o servidor.</div>';
    }
}

// ══════════════════════════════════════════════════════════════
// CRIAÇÃO E EXCLUSÃO DE TOUR
// ══════════════════════════════════════════════════════════════

function openModalNovoTour() {
    showDynamicModal('Novo Tour Virtual 360°', [
        { label: 'Título do Projeto / Obra *', name: 'title', type: 'text', value: '' },
        { label: 'Final do link (opcional, ex: lana-e-ricardo-2510)', name: 'slug', type: 'text', value: '', placeholder: 'deixe em branco para gerar pelo título' },
        { label: 'Nome do Cliente (opcional)', name: 'client_name', type: 'text', value: '' },
        { label: 'WhatsApp para Contato no Tour (opcional)', name: 'whatsapp_contact', type: 'text', value: '', placeholder: 'Ex: 11999998888' },
        { label: 'Descrição do Projeto', name: 'description', type: 'textarea', value: '' }
    ], async (formData) => {
        if (!formData.title || !formData.title.trim()) {
            alert('O título do tour é obrigatório.');
            return;
        }

        try {
            const res = await fetch('/api/tours', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });
            if (!res.ok) throw new Error('Erro ao criar tour.');
            const newTour = await res.json();
            
            // Recarrega lista e abre editor para já adicionar as fotos
            await loadTours();
            openTourEditor(newTour.id);
        } catch (err) {
            alert(err.message);
        }
    });
}

function excluirTour(tourId, tourTitle) {
    confirmarExclusao(
        'Excluir Tour 360°',
        `Tem certeza que deseja excluir o tour "${tourTitle}" e todos os seus ambientes? O link público deixará de funcionar.`,
        async () => {
            try {
                const res = await fetch(`/api/tours/${tourId}`, { method: 'DELETE' });
                if (!res.ok) throw new Error('Falha ao excluir tour.');
                loadTours();
            } catch (err) {
                alert(err.message);
            }
        }
    );
}

function copiarLinkPublico(url) {
    if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => {
            alert('Link público copiado com sucesso! Você pode enviar no WhatsApp para qualquer pessoa.');
        });
    } else {
        prompt('Copie o link abaixo:', url);
    }
}

// ══════════════════════════════════════════════════════════════
// GERENCIADOR DE AMBIENTES E HOTSPOTS (EDITOR DO TOUR)
// ══════════════════════════════════════════════════════════════

async function openTourEditor(tourId) {
    await PUBLIC_BASE_READY;
    try {
        const res = await fetch(`/api/tours/${tourId}`);
        if (!res.ok) throw new Error('Falha ao buscar detalhes do tour.');
        _currentEditingTour = await res.json();

        renderTourEditorModal(_currentEditingTour);
    } catch (err) {
        alert(err.message);
    }
}

function renderTourEditorModal(tour) {
    const existing = document.getElementById('tour-editor-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'tour-editor-modal';
    overlay.style.zIndex = '9998';

    const scenes = tour.scenes || [];
    const publicUrl = `${PUBLIC_BASE}/tour.html?id=${tour.slug}`;

    const scenesListHtml = scenes.length === 0 
        ? '<div style="text-align:center; padding:30px; color:var(--cf-gray-500); background:var(--cf-gray-50); border-radius:8px; border:1px dashed var(--cf-border);">Nenhum ambiente adicionado ainda. Clique em "Adicionar Ambiente" para começar.</div>'
        : scenes.map((s, idx) => `
            <div style="display:flex; align-items:center; justify-content:space-between; padding:12px; border:1px solid var(--cf-border); border-radius:8px; margin-bottom:8px; background:#ffffff;">
                <div style="display:flex; align-items:center; gap:12px;">
                    <img src="${s.thumbnail_url || s.image_url}" style="width:64px; height:42px; object-fit:cover; border-radius:4px; border:1px solid var(--cf-border);" onerror="this.src='https://via.placeholder.com/64x42/111111/FFFFFF?text=360'">
                    <div>
                        <div style="font-weight:600; font-size:14px; color:var(--cf-dark);">
                            ${s.name} ${s.id == tour.initial_scene_id ? '<span class="badge badge-success" style="font-size:10px; padding:2px 6px;">Cena Inicial</span>' : ''}
                        </div>
                        <div style="font-size:12px; color:var(--cf-gray-500);">
                            ${(s.hotspots || []).length} ponto(s) de passagem (hotspots) configurado(s)
                        </div>
                    </div>
                </div>
                <div style="display:flex; gap:6px;">
                    <button class="btn btn-sm btn-outline" onclick="openHotspotVisualEditor(${s.id})" title="Configurar Hotspots 360 no Visualizador">
                        <i class="ti ti-view-360"></i> Hotspots (${(s.hotspots || []).length})
                    </button>
                    <button class="btn btn-sm btn-ghost text-danger" onclick="excluirCena(${s.id}, '${s.name.replace(/'/g, "\\'")}')" title="Remover">
                        <i class="ti ti-trash"></i>
                    </button>
                </div>
            </div>
        `).join('');

    overlay.innerHTML = `
        <div class="modal" style="max-width: 820px; width: 95%;">
            <div class="modal-header">
                <div>
                    <span class="modal-title">${tour.title}</span>
                    <div style="font-size:12px; color:var(--cf-gray-500); margin-top:2px;">
                        Gerenciar Ambientes 360° e Pontos de Navegação
                    </div>
                </div>
                <button class="modal-close" onclick="document.getElementById('tour-editor-modal').remove()"><i class="ti ti-x"></i></button>
            </div>
            
            <div class="modal-body" style="padding: 20px;">
                <!-- Barra de Atalhos -->
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 20px; padding: 12px; background: var(--cf-gray-50); border-radius: 8px; border: 1px solid var(--cf-border);">
                    <div style="font-size: 13px; color: var(--cf-dark);">
                        <strong>Link Público:</strong> <a href="${publicUrl}" target="_blank" style="color:var(--cf-primary); text-decoration:underline;">${publicUrl}</a>
                    </div>
                    <button class="btn btn-sm btn-outline" onclick="copiarLinkPublico('${publicUrl}')">
                        <i class="ti ti-copy"></i> Copiar
                    </button>
                </div>

                <!-- Lista de Ambientes -->
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 12px;">
                    <h4 style="font-size: 14px; font-weight: 700; text-transform:uppercase; color:var(--cf-gray-600); margin:0;">
                        Ambientes do Tour (${scenes.length})
                    </h4>
                    <button class="btn btn-sm btn-primary" onclick="openModalAdicionarAmbiente(${tour.id})">
                        <i class="ti ti-plus"></i> Adicionar Ambiente
                    </button>
                </div>

                <div style="max-height: 380px; overflow-y: auto;">
                    ${scenesListHtml}
                </div>
            </div>

            <div class="modal-footer" style="display:flex; justify-content:flex-end; gap:8px;">
                <button class="btn btn-ghost" onclick="document.getElementById('tour-editor-modal').remove()">Fechar</button>
                <a href="${publicUrl}" target="_blank" class="btn btn-primary">
                    <i class="ti ti-player-play"></i> Visualizar Tour Completo
                </a>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
}

// ══════════════════════════════════════════════════════════════
// ADICIONAR NOVO AMBIENTE (COM UPLOAD OU URL)
// ══════════════════════════════════════════════════════════════

function openModalAdicionarAmbiente(tourId) {
    const existing = document.getElementById('add-scene-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'add-scene-modal';
    overlay.style.zIndex = '9999';

    overlay.innerHTML = `
        <div class="modal" style="max-width: 520px; width: 95%;">
            <div class="modal-header">
                <span class="modal-title">Adicionar Ambiente 360°</span>
                <button class="modal-close" onclick="document.getElementById('add-scene-modal').remove()"><i class="ti ti-x"></i></button>
            </div>
            <div class="modal-body" style="padding: 20px;">
                <form id="form-add-scene">
                    <div class="form-group mb-16">
                        <label class="field-label">Nome do Ambiente *</label>
                        <input type="text" class="form-input" id="scene-name-input" placeholder="Ex: Living & Jantar, Cozinha Gourmet, Varanda..." required>
                    </div>

                    <div class="form-group mb-16">
                        <label class="field-label">Upload do Render 360° (Equiretangular)</label>
                        <input type="file" class="form-input" id="scene-file-input" accept="image/jpeg,image/png,image/webp">
                        <div style="font-size:11px; color:var(--cf-gray-500); margin-top:4px;">
                            Envie a imagem panorâmica 360° renderizada (JPG, PNG ou WEBP).
                        </div>
                    </div>

                    <div style="text-align:center; margin: 12px 0; font-size:12px; color:var(--cf-gray-400); font-weight:600;">
                        OU INFORME UMA URL DIRETA
                    </div>

                    <div class="form-group mb-16">
                        <label class="field-label">URL da Imagem 360°</label>
                        <input type="url" class="form-input" id="scene-url-input" placeholder="https://.../render360.jpg">
                    </div>

                    <div id="scene-upload-progress" class="hidden" style="text-align:center; padding:10px; color:var(--cf-primary);">
                        <i class="ti ti-loader" style="animation: spin 1s linear infinite;"></i> Enviando render 360°...
                    </div>
                </form>
            </div>
            <div class="modal-footer" style="display:flex; justify-content:flex-end; gap:8px;">
                <button class="btn btn-ghost" onclick="document.getElementById('add-scene-modal').remove()">Cancelar</button>
                <button class="btn btn-primary" id="btn-save-scene" onclick="salvarNovoAmbiente(${tourId})">Salvar Ambiente</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
}

async function salvarNovoAmbiente(tourId) {
    const name = document.getElementById('scene-name-input').value.trim();
    const fileInput = document.getElementById('scene-file-input');
    let imageUrl = document.getElementById('scene-url-input').value.trim();
    let thumbUrl = '';
    const progress = document.getElementById('scene-upload-progress');
    const btnSave = document.getElementById('btn-save-scene');

    if (!name) {
        alert('Informe o nome do ambiente.');
        return;
    }

    if (!fileInput.files[0] && !imageUrl) {
        alert('Faça o upload do render 360 ou informe a URL da imagem.');
        return;
    }

    btnSave.disabled = true;
    progress.classList.remove('hidden');

    try {
        // Se houver arquivo para upload
        if (fileInput.files[0]) {
            const up = await uploadRender(fileInput.files[0]);
            imageUrl = up.url;
            thumbUrl = up.thumb;
        }

        // Cria a cena no tour
        const sceneRes = await fetch(`/api/tours/${tourId}/scenes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: name,
                image_url: imageUrl,
                thumbnail_url: thumbUrl || imageUrl
            })
        });

        if (!sceneRes.ok) throw new Error('Erro ao salvar ambiente.');
        
        document.getElementById('add-scene-modal').remove();
        await openTourEditor(tourId);
        loadTours();
    } catch (err) {
        alert(err.message);
    } finally {
        btnSave.disabled = false;
        progress.classList.add('hidden');
    }
}

function excluirCena(sceneId, sceneName) {
    confirmarExclusao(
        'Remover Ambiente',
        `Deseja remover o ambiente "${sceneName}" deste tour?`,
        async () => {
            try {
                const res = await fetch(`/api/tours/scenes/${sceneId}`, { method: 'DELETE' });
                if (!res.ok) throw new Error('Falha ao remover ambiente.');
                openTourEditor(_currentEditingTour.id);
                loadTours();
            } catch (err) {
                alert(err.message);
            }
        }
    );
}

// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// EDITOR VISUAL INTERATIVO DE HOTSPOTS 360° (ESTILO PANORAVEN)
// ══════════════════════════════════════════════════════════════

let _editorViewer = null;
let _editorHotspots = [];
let _pendingCoords = null;

function getSceneNameById(sceneId) {
    if (!_currentEditingTour || !_currentEditingTour.scenes) return 'Outro Ambiente';
    const s = _currentEditingTour.scenes.find(sc => sc.id == sceneId);
    return s ? s.name : 'Outro Ambiente';
}

function openHotspotVisualEditor(sceneId) {
    const scene = (_currentEditingTour.scenes || []).find(s => s.id === sceneId);
    if (!scene) return;

    if (!scene.image_url) {
        alert('Este ambiente ainda não possui uma imagem 360° cadastrada. Adicione o render primeiro.');
        return;
    }

    _currentEditingScene = scene;
    const otherScenes = (_currentEditingTour.scenes || []).filter(s => s.id !== sceneId);
    _editorHotspots = JSON.parse(JSON.stringify(scene.hotspots || []));
    _pendingCoords = null;

    // Destroi viewer anterior se existir
    if (_editorViewer) {
        try { _editorViewer.destroy(); } catch (e) {}
        _editorViewer = null;
    }

    const existing = document.getElementById('hotspots-visual-editor-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'hotspots-visual-editor-modal';
    overlay.style.zIndex = '10000';

    overlay.innerHTML = `
        <div class="hotspot-editor-modal-container">
            <!-- Header do Editor -->
            <div class="modal-header" style="background:#ffffff; border-bottom:1px solid var(--cf-border); padding: 12px 20px; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:12px;">
                    <div style="width:38px; height:38px; border-radius:8px; background:rgba(192,57,43,0.1); display:flex; align-items:center; justify-content:center; color:var(--cf-red);">
                        <i class="ti ti-view-360" style="font-size:22px;"></i>
                    </div>
                    <div>
                        <div style="display:flex; align-items:center; gap:8px;">
                            <span class="modal-title" style="font-size:16px; font-weight:700;">Editor 360°: ${scene.name}</span>
                            <span class="badge badge-primary" style="font-size:10px; padding:2px 8px;">Modo Interativo</span>
                        </div>
                        <div style="font-size:12px; color:var(--cf-gray-500); margin-top:2px;">
                            Gire o ambiente em 360° e <strong>clique na porta ou passagem</strong> para fixar o ponto de navegação.
                        </div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:10px;">
                    <button class="btn btn-ghost btn-sm" onclick="fecharEditorVisual()">Cancelar</button>
                    <button class="btn btn-primary btn-sm" onclick="salvarHotspotsVisual()">
                        <i class="ti ti-check"></i> Salvar e Concluir
                    </button>
                    <button class="modal-close" onclick="fecharEditorVisual()"><i class="ti ti-x"></i></button>
                </div>
            </div>

            <!-- Corpo com Panorama (Esquerda) e Painel Lateral (Direita) -->
            <div class="hotspot-editor-body">
                <!-- Viewer 360 -->
                <div class="hotspot-editor-viewer-pane" id="editor-pane">
                    <div id="visual-editor-panorama" style="width:100%; height:100%;"></div>

                    <!-- Banner de Orientação Flutuante Superior -->
                    <div style="position:absolute; top:16px; left:50%; transform:translateX(-50%); background:rgba(15,23,42,0.88); backdrop-filter:blur(10px); border:1px solid rgba(255,255,255,0.15); border-radius:9999px; padding:7px 18px; color:#ffffff; font-size:12px; font-weight:500; display:flex; align-items:center; gap:8px; z-index:10; pointer-events:none; box-shadow:0 6px 20px rgba(0,0,0,0.4);">
                        <span style="width:8px; height:8px; border-radius:50%; background:#27ae60; display:inline-block;"></span>
                        <span>Clique diretamente na porta ou passagem do render 360°</span>
                    </div>

                    <!-- Popover Flutuante de Criação de Ponto -->
                    <div id="visual-editor-popover" style="display:none; position:absolute; top:20px; right:20px; width:330px; background:#ffffff; border-radius:12px; box-shadow:0 20px 48px rgba(0,0,0,0.55); border:1px solid var(--cf-border); z-index:30; padding:18px; color:var(--cf-dark);">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                            <div style="font-weight:700; font-size:14px; display:flex; align-items:center; gap:6px; color:var(--cf-dark);">
                                <i class="ti ti-map-pin" style="color:var(--cf-success); font-size:18px;"></i> Posicionar Ponto
                            </div>
                            <span id="pop-coords-badge" style="font-size:11px; font-family:monospace; background:var(--cf-gray-100); padding:3px 6px; border-radius:4px; color:var(--cf-gray-600);">
                                P: 0.0° | Y: 0.0°
                            </span>
                        </div>

                        ${otherScenes.length === 0 ? `
                            <div style="background:#fffbeb; border:1px solid #fef3c7; color:#92400e; padding:12px; border-radius:8px; font-size:12px; margin-bottom:14px; line-height:1.4;">
                                <i class="ti ti-alert-triangle" style="font-size:16px;"></i> 
                                Este tour possui apenas 1 ambiente. Cadastre outros cômodos (ex: Cozinha, Suíte) para criar pontos de passagem entre eles.
                            </div>
                            <button class="btn btn-ghost btn-sm" style="width:100%;" onclick="cancelarNovoHotspotVisual()">Fechar</button>
                        ` : `
                            <div class="form-group mb-12">
                                <label class="field-label" style="font-size:11px; margin-bottom:4px; text-transform:uppercase;">Levar para qual ambiente? *</label>
                                <select class="form-input" id="pop-target-scene" style="font-size:13px; height:38px;" onchange="onTargetSceneChange()">
                                    ${otherScenes.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}
                                </select>
                            </div>

                            <div class="form-group mb-16">
                                <label class="field-label" style="font-size:11px; margin-bottom:4px; text-transform:uppercase;">Texto da Etiqueta *</label>
                                <input type="text" class="form-input" id="pop-label" style="font-size:13px; height:38px;" placeholder="Ex: Ir para Cozinha Gourmet">
                            </div>

                            <div style="display:flex; justify-content:flex-end; gap:8px;">
                                <button class="btn btn-ghost btn-sm" onclick="cancelarNovoHotspotVisual()">Cancelar</button>
                                <button class="btn btn-primary btn-sm" onclick="confirmarNovoHotspotVisual()">
                                    <i class="ti ti-check"></i> Inserir Ponto
                                </button>
                            </div>
                        `}
                    </div>
                </div>

                <!-- Painel Lateral de Hotspots Cadastrados (Direita) -->
                <div class="hotspot-editor-sidebar">
                    <div style="padding: 16px; border-bottom: 1px solid var(--cf-border); background: var(--cf-gray-50);">
                        <div style="font-weight: 700; font-size: 13px; color: var(--cf-dark); text-transform: uppercase; letter-spacing: .5px; display:flex; justify-content:space-between; align-items:center;">
                            <span>Pontos Cadastrados</span>
                            <span id="ve-count-badge" class="badge badge-primary" style="font-size:11px; padding:2px 8px;">0</span>
                        </div>
                        <div style="font-size: 11px; color: var(--cf-gray-500); margin-top: 4px;">
                            Lista de portas e passagens ativas neste cômodo.
                        </div>
                    </div>

                    <div id="ve-hotspots-list" style="flex: 1; overflow-y: auto; padding: 14px;">
                        <!-- Itens renderizados dinamicamente -->
                    </div>

                    <div style="padding: 14px 16px; background: var(--cf-gray-50); border-top: 1px solid var(--cf-border);">
                        <div style="font-size: 11px; color: var(--cf-gray-500); line-height: 1.4; margin-bottom: 12px;">
                            💡 <strong>Dica:</strong> Para excluir um ponto, use o ícone de lixeira ou clique diretamente nele na tela 360°.
                        </div>
                        <button class="btn btn-primary" style="width:100%;" onclick="salvarHotspotsVisual()">
                            <i class="ti ti-check"></i> Salvar e Concluir
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    // Inicializa Pannellum após montagem no DOM
    setTimeout(() => {
        initVisualEditorPanorama(scene, otherScenes);
    }, 80);
}

function initVisualEditorPanorama(scene, otherScenes) {
    const container = document.getElementById('visual-editor-panorama');
    if (!container) return;

    if (typeof pannellum === 'undefined') {
        alert('A biblioteca 360° (Pannellum) ainda está carregando. Tente novamente em alguns segundos.');
        return;
    }

    // Prepara hotspots existentes
    const initialHotSpots = _editorHotspots.map(h => ({
        id: h.id,
        pitch: hsPitch(h),
        yaw: h.yaw,
        createTooltipFunc: createEditorHotspotDom,
        createTooltipArgs: {
            id: h.id,
            text: h.text,
            targetName: getSceneNameById(h.target_scene_id)
        }
    }));

    try {
        _editorViewer = pannellum.viewer('visual-editor-panorama', {
            type: 'equirectangular',
            panorama: scene.image_url,
            autoLoad: true,
            showControls: true,
            compass: false,
            mouseZoom: true,
            hfov: 110,
            pitch: scene.default_pitch || 0,
            yaw: scene.default_yaw || 0,
            hotSpots: initialHotSpots
        });
    } catch (err) {
        console.error('Erro ao instanciar Pannellum no editor:', err);
    }

    renderVisualEditorSidebar();

    // Detecção refinada de clique vs arraste
    let isMouseDown = false;
    let isDragging = false;
    let startX = 0, startY = 0;

    container.addEventListener('mousedown', (e) => {
        isMouseDown = true;
        isDragging = false;
        startX = e.clientX;
        startY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
        if (isMouseDown) {
            if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
                isDragging = true;
            }
        }
    });

    container.addEventListener('mouseup', (e) => {
        if (!isMouseDown) return;
        isMouseDown = false;

        // Se moveu o mouse mais de 6px, foi um arraste para girar a câmera
        if (isDragging) return;

        // Se clicou dentro do popover ou em um hotspot existente, ignora
        if (e.target.closest('#visual-editor-popover')) return;
        if (e.target.closest('.editor-hotspot-pin') || e.target.closest('.editor-temp-pin') || e.target.closest('.pnlm-hotspot-base')) return;

        // Clique limpo no panorama 360
        onEditorPanoramaClick(e);
    });
}

function createEditorHotspotDom(div, args) {
    div.className = 'editor-hotspot-pin';
    div.innerHTML = `
        <div class="pin-pulse"></div>
        <div class="pin-inner" title="Clique para gerenciar ou excluir">
            <i class="ti ti-arrow-right" style="font-size:14px;"></i>
        </div>
        <div class="pin-label">${args.text || 'Ir para o próximo cômodo'}</div>
    `;

    div.addEventListener('click', (e) => {
        e.stopPropagation();
        const confirmDelete = confirm(`Ponto de navegação:\n"${args.text}"\nDestino: ${args.targetName}\n\nDeseja excluir este ponto de passagem?`);
        if (confirmDelete) {
            removerHotspotVisual(args.id);
        }
    });
}

function onEditorPanoramaClick(e) {
    if (!_editorViewer) return;

    const coords = _editorViewer.mouseEventToCoords(e);
    if (!coords || !Array.isArray(coords)) return;

    const pitch = Math.max(-60, Math.min(60, coords[0]));   // altura clicada (ajustável depois)
    const yaw = coords[1];
    _pendingCoords = { pitch, yaw };

    // Remove marcador temporário anterior se existir
    try { _editorViewer.removeHotSpot('temp_marker'); } catch (err) {}

    // Adiciona pino temporário visual (verde pulsante) no ponto exato clicado
    _editorViewer.addHotSpot({
        id: 'temp_marker',
        pitch: pitch,
        yaw: yaw,
        createTooltipFunc: (div) => {
            div.className = 'editor-temp-pin';
            div.innerHTML = '<div class="temp-pulse"></div><div class="temp-inner"><i class="ti ti-map-pin"></i></div>';
        }
    });

    // Exibe popover para preencher nome e destino
    const popover = document.getElementById('visual-editor-popover');
    if (popover) {
        document.getElementById('pop-coords-badge').innerText = `Altura: ${pitch.toFixed(1)}° | Giro: ${yaw.toFixed(1)}°`;
        onTargetSceneChange();
        popover.style.display = 'block';
    }
}

function onTargetSceneChange() {
    const select = document.getElementById('pop-target-scene');
    const input = document.getElementById('pop-label');
    if (select && input) {
        const selectedText = select.options[select.selectedIndex]?.text || '';
        input.value = `Ir para ${selectedText}`;
    }
}

function confirmarNovoHotspotVisual() {
    if (!_pendingCoords) return;

    const targetSelect = document.getElementById('pop-target-scene');
    const labelInput = document.getElementById('pop-label');

    if (!targetSelect) return;
    const targetId = parseInt(targetSelect.value);
    const label = labelInput ? labelInput.value.trim() : '';

    if (!targetId) {
        alert('Selecione o ambiente de destino.');
        return;
    }

    const newHotspot = {
        id: 'hs_' + Date.now(),
        target_scene_id: targetId,
        text: label || `Ir para ${getSceneNameById(targetId)}`,
        pitch: _pendingCoords.pitch,
        custom_pitch: true,
        yaw: _pendingCoords.yaw
    };

    _editorHotspots.push(newHotspot);

    // Remove marcador temporário
    try { _editorViewer.removeHotSpot('temp_marker'); } catch (err) {}

    // Adiciona marcador permanente ao visualizador
    _editorViewer.addHotSpot({
        id: newHotspot.id,
        pitch: newHotspot.pitch,
        yaw: newHotspot.yaw,
        createTooltipFunc: createEditorHotspotDom,
        createTooltipArgs: {
            id: newHotspot.id,
            text: newHotspot.text,
            targetName: getSceneNameById(newHotspot.target_scene_id)
        }
    });

    cancelarNovoHotspotVisual();
    renderVisualEditorSidebar();
}

function cancelarNovoHotspotVisual() {
    if (_editorViewer) {
        try { _editorViewer.removeHotSpot('temp_marker'); } catch (err) {}
    }
    _pendingCoords = null;
    const popover = document.getElementById('visual-editor-popover');
    if (popover) popover.style.display = 'none';
}

function removerHotspotVisual(hsId) {
    _editorHotspots = _editorHotspots.filter(h => h.id !== hsId);
    if (_editorViewer) {
        try { _editorViewer.removeHotSpot(hsId); } catch (err) {}
    }
    renderVisualEditorSidebar();
}

// Ajusta a altura (vertical) de um ponto já criado; o giro (horizontal) continua onde foi clicado
function ajustarAlturaHotspot(hsId, valor, final) {
    const h = _editorHotspots.find(x => x.id === hsId);
    if (!h) return;
    const v = valor === 'olho' ? EYE_LEVEL_PITCH : Number(valor);
    h.pitch = v;
    h.custom_pitch = valor !== 'olho';
    if (_editorViewer) {
        try { _editorViewer.removeHotSpot(hsId); } catch (err) {}
        _editorViewer.addHotSpot({
            id: h.id, pitch: hsPitch(h), yaw: h.yaw,
            createTooltipFunc: createEditorHotspotDom,
            createTooltipArgs: { id: h.id, text: h.text, targetName: getSceneNameById(h.target_scene_id) }
        });
        _editorViewer.lookAt(hsPitch(h), h.yaw, 100, 0);
    }
    if (final || valor === 'olho') renderVisualEditorSidebar();
}

function mirarCameraNoHotspot(pitch, yaw) {
    if (_editorViewer) {
        _editorViewer.lookAt(pitch, yaw, 100, 800);
    }
}

function renderVisualEditorSidebar() {
    const list = document.getElementById('ve-hotspots-list');
    const countBadge = document.getElementById('ve-count-badge');
    if (countBadge) countBadge.innerText = _editorHotspots.length;

    if (!list) return;

    if (_editorHotspots.length === 0) {
        list.innerHTML = `
            <div style="text-align:center; padding:36px 16px; color:var(--cf-gray-500); background:var(--cf-gray-50); border-radius:8px; border:1px dashed var(--cf-border); margin-top:10px;">
                <i class="ti ti-target" style="font-size:32px; color:var(--cf-gray-400); display:block; margin-bottom:10px;"></i>
                <strong style="display:block; font-size:13px; color:var(--cf-dark); margin-bottom:4px;">Nenhum ponto criado</strong>
                Gire o 360° e clique na porta para criar um ponto de navegação.
            </div>
        `;
        return;
    }

    list.innerHTML = _editorHotspots.map(h => {
        const destName = getSceneNameById(h.target_scene_id);
        return `
            <div style="background:#ffffff; border:1px solid var(--cf-border); border-radius:8px; padding:10px 12px; margin-bottom:8px; box-shadow:0 1px 3px rgba(0,0,0,0.03);">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
                    <div>
                        <div style="font-weight:700; font-size:13px; color:var(--cf-dark); display:flex; align-items:center; gap:4px;">
                            <i class="ti ti-door-enter" style="color:var(--cf-red);"></i> ${destName}
                        </div>
                        <div style="font-size:11px; color:var(--cf-gray-500); margin-top:2px;">
                            "${h.text}"
                        </div>
                    </div>
                    <button class="btn btn-sm btn-ghost text-danger" onclick="removerHotspotVisual('${h.id}')" title="Excluir este ponto" style="padding:4px;">
                        <i class="ti ti-trash"></i>
                    </button>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid var(--cf-gray-100); padding-top:6px; margin-top:6px;">
                    <span style="font-size:10px; font-family:monospace; color:var(--cf-gray-500);">
                        ${h.custom_pitch ? 'Altura ' + hsPitch(h).toFixed(1) + '°' : 'Altura do olho'} | Giro: ${Number(h.yaw).toFixed(1)}°
                    </span>
                    <button class="btn btn-sm btn-ghost" onclick="mirarCameraNoHotspot(${hsPitch(h)}, ${h.yaw})" title="Mirar câmera no ponto" style="font-size:11px; padding:2px 6px; height:24px;">
                        <i class="ti ti-eye"></i> Mirar Câmera
                    </button>
                </div>
                <div style="display:flex; align-items:center; gap:6px; margin-top:6px;">
                    <span style="font-size:10px; color:var(--cf-gray-500);">Altura</span>
                    <input type="range" min="-40" max="40" step="0.5" value="${hsPitch(h)}" style="flex:1;"
                        oninput="ajustarAlturaHotspot('${h.id}', this.value, false)" onchange="ajustarAlturaHotspot('${h.id}', this.value, true)">
                    <button class="btn btn-sm btn-ghost" onclick="ajustarAlturaHotspot('${h.id}', 'olho', true)" title="Voltar à altura do olho" style="font-size:10px; padding:2px 6px; height:22px;">Olho</button>
                </div>
            </div>
        `;
    }).join('');
}

async function salvarHotspotsVisual() {
    try {
        const res = await fetch(`/api/tours/scenes/${_currentEditingScene.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                hotspots: _editorHotspots
            })
        });

        if (!res.ok) throw new Error('Falha ao salvar hotspots no servidor.');

        _currentEditingScene.hotspots = _editorHotspots;

        // Atualiza a cena no tour local
        const sceneInTour = (_currentEditingTour.scenes || []).find(s => s.id === _currentEditingScene.id);
        if (sceneInTour) sceneInTour.hotspots = _editorHotspots;

        // Limpa visual editor
        if (_editorViewer) {
            try { _editorViewer.destroy(); } catch (e) {}
            _editorViewer = null;
        }

        const modal = document.getElementById('hotspots-visual-editor-modal');
        if (modal) modal.remove();

        // Atualiza lista de cenas no modal pai
        renderTourEditorModal(_currentEditingTour);
        alert('Pontos de passagem salvos com sucesso!');
    } catch (err) {
        alert(err.message);
    }
}

function fecharEditorVisual() {
    if (_editorViewer) {
        try { _editorViewer.destroy(); } catch (e) {}
        _editorViewer = null;
    }
    const modal = document.getElementById('hotspots-visual-editor-modal');
    if (modal) modal.remove();
}

// Alias de compatibilidade retroativa
window.openHotspotConfigModal = openHotspotVisualEditor;

// ══════════════════════════════════════════════════════════════
// INICIALIZAÇÃO
// ══════════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', () => {
    // Carrega quando a aba Tours for acionada
    const tourNav = document.querySelector('[onclick*="tours-360"]');
    if (tourNav) {
        tourNav.addEventListener('click', () => {
            loadTours();
        });
    }
});
