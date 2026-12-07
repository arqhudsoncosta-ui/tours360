"""Tours 360° — sistema independente (extraído do CostaFerrari OS)."""
import hmac
import os
import re
import unicodedata
import uuid
from datetime import timedelta

import requests
from flask import Flask, jsonify, request, send_from_directory, session
from sqlalchemy.pool import NullPool

from database import db
from models import TourScene, VirtualTour

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, 'static')
PUBLIC_DIR = os.path.join(os.path.dirname(BASE_DIR), 'public')

app = Flask(__name__)

# ── Configuração ─────────────────────────────────────────────
db_url = os.environ.get('DATABASE_URL')
if db_url:
    # Força o driver psycopg2 (o que está no requirements.txt), seja qual for o prefixo colado
    db_url = re.sub(r'^postgres(ql)?(\+\w+)?://', 'postgresql+psycopg2://', db_url.strip(), count=1)
    app.config['SQLALCHEMY_DATABASE_URI'] = db_url
    # Serverless + pooler do Supabase: sem pool local
    app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {'poolclass': NullPool}
else:
    app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(BASE_DIR, 'tours.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'dev-troque-em-producao')
app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(days=14)
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SECURE'] = bool(os.environ.get('VERCEL'))

ADMIN_PASSWORD = os.environ.get('ADMIN_PASSWORD', '')
SUPABASE_URL = (os.environ.get('SUPABASE_URL') or '').rstrip('/')
SUPABASE_SERVICE_KEY = os.environ.get('SUPABASE_SERVICE_KEY') or ''
SUPABASE_BUCKET = os.environ.get('SUPABASE_BUCKET', 'tours360')
ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp'}

# Na Vercel o rewrite entrega o caminho como /api/index.py?__vp=<caminho original>;
# aqui restauramos o caminho real para o Flask achar as rotas.
class _RestorePath:
    def __init__(self, wsgi):
        self.wsgi = wsgi

    def __call__(self, environ, start_response):
        from urllib.parse import parse_qsl, urlencode
        if environ.get('PATH_INFO', '').startswith('/api/index'):
            pairs = parse_qsl(environ.get('QUERY_STRING', ''), keep_blank_values=True)
            orig = next((v for k, v in pairs if k == '__vp'), None)
            if orig is not None:
                environ['PATH_INFO'] = '/api/' + orig.lstrip('/')
                environ['QUERY_STRING'] = urlencode([(k, v) for k, v in pairs if k != '__vp'])
        return self.wsgi(environ, start_response)


app.wsgi_app = _RestorePath(app.wsgi_app)

db.init_app(app)

# Não deixa o servidor "morrer" no import: guarda o erro e mostra em /api/status
DB_ERROR = None
if os.environ.get('VERCEL') and not os.environ.get('DATABASE_URL'):
    DB_ERROR = 'DATABASE_URL não configurada na Vercel.'
elif os.environ.get('SKIP_DB_INIT') != '1':
    try:
        with app.app_context():
            db.create_all()
    except Exception as e:  # noqa: BLE001
        DB_ERROR = f'Falha ao conectar no banco: {type(e).__name__}'


# ── Auth (senha única de administrador) ──────────────────────
def is_admin():
    return bool(session.get('admin'))


def _unauthorized():
    return jsonify({'error': 'Não autorizado.'}), 401


@app.route('/api/auth/login', methods=['POST'])
def login():
    if not ADMIN_PASSWORD:
        return jsonify({'error': 'ADMIN_PASSWORD não configurada no servidor.'}), 500
    pwd = (request.json or {}).get('password', '')
    if not hmac.compare_digest(pwd.encode(), ADMIN_PASSWORD.encode()):
        return jsonify({'error': 'Senha incorreta.'}), 401
    session.permanent = True
    session['admin'] = True
    return jsonify({'success': True})


@app.route('/api/auth/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({'success': True})


@app.route('/api/auth/me')
def me():
    return jsonify({'authenticated': is_admin()})


def _public_base_url():
    # Endereço público dos links dos tours: PUBLIC_BASE_URL, ou o domínio de produção da Vercel
    base = (os.environ.get('PUBLIC_BASE_URL') or '').strip().rstrip('/')
    if not base and os.environ.get('VERCEL_PROJECT_PRODUCTION_URL'):
        base = 'https://' + os.environ['VERCEL_PROJECT_PRODUCTION_URL'].strip()
    return base


@app.route('/api/status')
def status():
    # Diagnóstico sem expor valores: só diz o que está configurado
    missing = [k for k in ('DATABASE_URL', 'ADMIN_PASSWORD', 'SECRET_KEY',
                           'SUPABASE_URL', 'SUPABASE_SERVICE_KEY') if not os.environ.get(k)]
    return jsonify({'ok': DB_ERROR is None and not missing, 'db_error': DB_ERROR, 'missing_env': missing,
                    'public_base_url': _public_base_url()})


@app.before_request
def _guard_db():
    if DB_ERROR and request.path.startswith('/api/') and request.endpoint not in ('status', 'me'):
        return jsonify({'error': DB_ERROR}), 503


# ── Helpers ──────────────────────────────────────────────────
def _allowed(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def _slugify(text):
    text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode('utf-8')
    text = re.sub(r'[^\w\s-]', '', text).strip().lower()
    return re.sub(r'[-\s]+', '-', text) or 'tour'


# ── Rota pública (visualizador) ──────────────────────────────
@app.route('/api/public/tours/<identifier>')
def public_tour(identifier):
    tour = VirtualTour.query.get(int(identifier)) if identifier.isdigit() else None
    if not tour:
        tour = VirtualTour.query.filter_by(slug=identifier).first()
    if not tour:
        return jsonify({'error': 'Tour não encontrado ou link expirado.'}), 404
    if tour.is_public is False:
        return jsonify({'error': 'Este tour não está disponível publicamente.'}), 403
    try:
        tour.views_count = (tour.views_count or 0) + 1
        db.session.commit()
    except Exception:
        db.session.rollback()
    return jsonify(tour.to_dict(include_scenes=True))


# ── Administração de tours ───────────────────────────────────
@app.route('/api/tours', methods=['GET'])
def list_tours():
    if not is_admin():
        return _unauthorized()
    out = []
    for t in VirtualTour.query.order_by(VirtualTour.created_at.desc()).all():
        d = t.to_dict()
        d['scenes_count'] = len(t.scenes)
        out.append(d)
    return jsonify(out)


@app.route('/api/tours', methods=['POST'])
def create_tour():
    if not is_admin():
        return _unauthorized()
    data = request.json or {}
    title = (data.get('title') or '').strip()
    if not title:
        return jsonify({'error': 'O título do tour é obrigatório.'}), 400
    base = _slugify(data.get('slug') or title)
    slug, n = base, 1
    while VirtualTour.query.filter_by(slug=slug).first():
        slug = f'{base}-{n}'
        n += 1
    tour = VirtualTour(
        title=title, slug=slug,
        description=data.get('description', ''),
        client_name=data.get('client_name', ''),
        logo_url=data.get('logo_url', ''),
        whatsapp_contact=data.get('whatsapp_contact', ''),
        is_public=data.get('is_public', True),
    )
    db.session.add(tour)
    db.session.commit()
    return jsonify(tour.to_dict(include_scenes=True)), 201


@app.route('/api/tours/<int:tour_id>', methods=['GET'])
def get_tour(tour_id):
    if not is_admin():
        return _unauthorized()
    tour = VirtualTour.query.get(tour_id)
    if not tour:
        return jsonify({'error': 'Tour não encontrado.'}), 404
    return jsonify(tour.to_dict(include_scenes=True))


@app.route('/api/tours/<int:tour_id>', methods=['PUT'])
def update_tour(tour_id):
    if not is_admin():
        return _unauthorized()
    tour = VirtualTour.query.get(tour_id)
    if not tour:
        return jsonify({'error': 'Tour não encontrado.'}), 404
    data = request.json or {}
    for f in ('description', 'client_name', 'initial_scene_id', 'logo_url', 'whatsapp_contact'):
        if f in data:
            setattr(tour, f, data[f])
    if 'title' in data:
        tour.title = data['title'].strip()
    if 'is_public' in data:
        tour.is_public = bool(data['is_public'])
    db.session.commit()
    return jsonify(tour.to_dict(include_scenes=True))


@app.route('/api/tours/<int:tour_id>', methods=['DELETE'])
def delete_tour(tour_id):
    if not is_admin():
        return _unauthorized()
    tour = VirtualTour.query.get(tour_id)
    if not tour:
        return jsonify({'error': 'Tour não encontrado.'}), 404
    db.session.delete(tour)
    db.session.commit()
    return jsonify({'success': True})


# ── Cenas (ambientes) ────────────────────────────────────────
@app.route('/api/tours/<int:tour_id>/scenes', methods=['POST'])
def add_scene(tour_id):
    if not is_admin():
        return _unauthorized()
    tour = VirtualTour.query.get(tour_id)
    if not tour:
        return jsonify({'error': 'Tour não encontrado.'}), 404
    data = request.json or {}
    name = (data.get('name') or '').strip()
    image_url = (data.get('image_url') or '').strip()
    if not name or not image_url:
        return jsonify({'error': 'Nome e URL da imagem 360 são obrigatórios.'}), 400
    top = db.session.query(db.func.max(TourScene.order_index)).filter_by(tour_id=tour_id).scalar() or 0
    scene = TourScene(
        tour_id=tour_id, name=name, image_url=image_url,
        thumbnail_url=data.get('thumbnail_url') or image_url,
        order_index=top + 1,
        default_yaw=float(data.get('default_yaw') or 0.0),
        default_pitch=float(data.get('default_pitch') or 0.0),
        hotspots=data.get('hotspots') or [],
    )
    db.session.add(scene)
    db.session.flush()
    if not tour.initial_scene_id:
        tour.initial_scene_id = scene.id
    db.session.commit()
    return jsonify(scene.to_dict()), 201


@app.route('/api/tours/scenes/<int:scene_id>', methods=['PUT'])
def update_scene(scene_id):
    if not is_admin():
        return _unauthorized()
    scene = TourScene.query.get(scene_id)
    if not scene:
        return jsonify({'error': 'Cena não encontrada.'}), 404
    data = request.json or {}
    if 'name' in data:
        scene.name = data['name'].strip()
    if 'image_url' in data:
        scene.image_url = data['image_url'].strip()
    if 'thumbnail_url' in data:
        scene.thumbnail_url = data['thumbnail_url'].strip()
    if 'order_index' in data:
        scene.order_index = int(data['order_index'])
    if 'default_yaw' in data:
        scene.default_yaw = float(data['default_yaw'])
    if 'default_pitch' in data:
        scene.default_pitch = float(data['default_pitch'])
    if 'hotspots' in data:
        scene.hotspots = data['hotspots']
    db.session.commit()
    return jsonify(scene.to_dict())


@app.route('/api/tours/scenes/<int:scene_id>', methods=['DELETE'])
def delete_scene(scene_id):
    if not is_admin():
        return _unauthorized()
    scene = TourScene.query.get(scene_id)
    if not scene:
        return jsonify({'error': 'Cena não encontrada.'}), 404
    tour = VirtualTour.query.get(scene.tour_id)
    if tour and tour.initial_scene_id == scene_id:
        other = TourScene.query.filter(TourScene.tour_id == scene.tour_id, TourScene.id != scene_id).first()
        tour.initial_scene_id = other.id if other else None
    db.session.delete(scene)
    db.session.commit()
    return jsonify({'success': True})


def _supabase_headers():
    # Chaves novas (sb_secret_...) vão só em 'apikey'; a antiga (JWT service_role) também em Authorization.
    h = {'apikey': SUPABASE_SERVICE_KEY}
    if SUPABASE_SERVICE_KEY.startswith('eyJ'):
        h['Authorization'] = f'Bearer {SUPABASE_SERVICE_KEY}'
    return h


# ── Upload de renders ────────────────────────────────────────
# Produção (Vercel): o navegador envia o arquivo DIRETO ao Supabase Storage
# com uma URL assinada (renders 360 passam do limite de 4,5 MB da Vercel).
# Local (sem Supabase): grava em backend/static/tours.
@app.route('/api/tours/upload-url', methods=['POST'])
def upload_url():
    if not is_admin():
        return _unauthorized()
    filename = (request.json or {}).get('filename', '')
    if not _allowed(filename):
        return jsonify({'error': 'Formato não suportado. Envie JPG, PNG ou WEBP.'}), 400
    if not (SUPABASE_URL and SUPABASE_SERVICE_KEY):
        return jsonify({'mode': 'local'})
    ext = filename.rsplit('.', 1)[1].lower()
    path = f'renders/render_360_{uuid.uuid4().hex[:12]}.{ext}'
    r = requests.post(
        f'{SUPABASE_URL}/storage/v1/object/upload/sign/{SUPABASE_BUCKET}/{path}',
        headers=_supabase_headers(),
        timeout=15,
    )
    if not r.ok:
        print(f'[storage] sign falhou {r.status_code}: {r.text[:300]}', flush=True)
        return jsonify({'error': 'Falha ao preparar upload no Storage.',
                        'detail': f'Supabase respondeu {r.status_code}: {r.text[:200]}'}), 502
    signed = r.json().get('url', '')  # ex.: /object/upload/sign/bucket/path?token=...
    return jsonify({
        'mode': 'supabase',
        'upload_url': f'{SUPABASE_URL}/storage/v1{signed}',
        'public_url': f'{SUPABASE_URL}/storage/v1/object/public/{SUPABASE_BUCKET}/{path}',
    })


@app.route('/api/tours/upload', methods=['POST'])
def upload_local():
    if not is_admin():
        return _unauthorized()
    if SUPABASE_URL:
        return jsonify({'error': 'Use /api/tours/upload-url (Storage configurado).'}), 400
    f = request.files.get('file')
    if not f or not _allowed(f.filename or ''):
        return jsonify({'error': 'Envie JPG, PNG ou WEBP.'}), 400
    ext = f.filename.rsplit('.', 1)[1].lower()
    name = f'render_360_{uuid.uuid4().hex[:12]}.{ext}'
    os.makedirs(os.path.join(STATIC_DIR, 'tours'), exist_ok=True)
    f.save(os.path.join(STATIC_DIR, 'tours', name))
    return jsonify({'success': True, 'url': f'/static/tours/{name}'}), 201


# ── Arquivos estáticos / páginas ─────────────────────────────
@app.route('/static/<path:filename>')
def static_files(filename):
    return send_from_directory(STATIC_DIR, filename)


@app.route('/')
def index():
    return send_from_directory(PUBLIC_DIR, 'index.html')


@app.route('/<path:filename>')
def public_files(filename):
    return send_from_directory(PUBLIC_DIR, filename)
