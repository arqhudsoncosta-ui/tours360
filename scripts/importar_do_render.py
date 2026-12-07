#!/usr/bin/env python3
"""Importa tours 360 do sistema antigo (Render) para o novo (Vercel).

Lê cada tour pelo link público do sistema antigo (não precisa de login lá), baixa as
imagens, envia para o novo sistema (Supabase Storage) e recria ambientes e pontos
de navegação, mantendo o mesmo "slug" do link.

Uso:
  pip install requests
  python importar_do_render.py \
      --antigo https://costa-ferrari-os.onrender.com \
      --novo   https://tours360-sigma.vercel.app \
      --slugs  lana-e-ricardo-2510 outro-tour

A senha do painel NOVO (ADMIN_PASSWORD) é pedida no terminal.
"""
import argparse
import getpass
import sys
from urllib.parse import urljoin

import requests

TIMEOUT = 180  # Render gratuito pode levar ~1 min para "acordar"


def abs_url(base, url):
    return urljoin(base.rstrip('/') + '/', url) if url else url


def baixar(base, url):
    r = requests.get(abs_url(base, url), timeout=TIMEOUT)
    r.raise_for_status()
    return r.content


def enviar_imagem(novo, sess, nome_arquivo, conteudo):
    """Sobe a imagem pelo novo sistema e devolve a URL pública final."""
    prep = sess.post(f'{novo}/api/tours/upload-url', json={'filename': nome_arquivo}, timeout=TIMEOUT)
    info = prep.json()
    if not prep.ok:
        raise RuntimeError(f"upload-url falhou: {info}")
    if info.get('mode') == 'supabase':
        up = requests.put(info['upload_url'],
                          files={'cacheControl': (None, '31536000'), '': (nome_arquivo, conteudo)},
                          timeout=TIMEOUT)
        if not up.ok:
            raise RuntimeError(f'envio ao Storage falhou: {up.status_code} {up.text[:200]}')
        return info['public_url']
    up = sess.post(f'{novo}/api/tours/upload', files={'file': (nome_arquivo, conteudo)}, timeout=TIMEOUT)
    if not up.ok:
        raise RuntimeError(f'upload local falhou: {up.text[:200]}')
    return abs_url(novo, up.json()['url'])


def importar(antigo, novo, sess, slug):
    print(f'\n=== {slug}')
    r = requests.get(f'{antigo}/api/public/tours/{slug}', timeout=TIMEOUT)
    if not r.ok:
        print(f'  ! não consegui ler o tour no sistema antigo ({r.status_code}). Pulando.')
        return False
    t = r.json()
    cenas = sorted(t.get('scenes', []), key=lambda s: s.get('order_index') or 0)
    print(f"  {t['title']} — {len(cenas)} ambiente(s)")

    logo = t.get('logo_url') or ''
    if logo.startswith('/'):
        try:
            logo = enviar_imagem(novo, sess, logo.rsplit('/', 1)[-1] or 'logo.png', baixar(antigo, logo))
        except Exception as e:  # logo é secundário
            print(f'  ! logo não copiado: {e}')
            logo = ''

    c = sess.post(f'{novo}/api/tours', json={
        'title': t['title'], 'slug': slug,
        'description': t.get('description') or '', 'client_name': t.get('client_name') or '',
        'whatsapp_contact': t.get('whatsapp_contact') or '', 'logo_url': logo,
        'is_public': t.get('is_public', True),
    }, timeout=TIMEOUT)
    if not c.ok:
        print(f'  ! falha ao criar tour no sistema novo: {c.text[:200]}')
        return False
    novo_tour = c.json()
    print(f"  tour criado com link: {novo}/tour.html?id={novo_tour['slug']}")

    mapa = {}  # id antigo -> id novo
    for i, cena in enumerate(cenas, 1):
        nome_arq = (cena['image_url'].rsplit('/', 1)[-1] or f'cena{i}.jpg').split('?')[0]
        if '.' not in nome_arq:
            nome_arq += '.jpg'
        print(f"  [{i}/{len(cenas)}] {cena['name']}: baixando e enviando…", flush=True)
        url_nova = enviar_imagem(novo, sess, nome_arq, baixar(antigo, cena['image_url']))
        cr = sess.post(f"{novo}/api/tours/{novo_tour['id']}/scenes", json={
            'name': cena['name'], 'image_url': url_nova,
            'default_yaw': cena.get('default_yaw') or 0, 'default_pitch': cena.get('default_pitch') or 0,
        }, timeout=TIMEOUT)
        if not cr.ok:
            raise RuntimeError(f'falha ao criar ambiente: {cr.text[:200]}')
        mapa[cena['id']] = cr.json()['id']

    # pontos de navegação: precisam dos ids novos dos ambientes
    for cena in cenas:
        hs = []
        for h in cena.get('hotspots') or []:
            h = dict(h)
            if h.get('target_scene_id') in mapa:
                h['target_scene_id'] = mapa[h['target_scene_id']]
            hs.append(h)
        if hs:
            sess.put(f"{novo}/api/tours/scenes/{mapa[cena['id']]}", json={'hotspots': hs}, timeout=TIMEOUT)

    ini = mapa.get(t.get('initial_scene_id'))
    if ini:
        sess.put(f"{novo}/api/tours/{novo_tour['id']}", json={'initial_scene_id': ini}, timeout=TIMEOUT)
    print('  ok ✔')
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--antigo', required=True)
    ap.add_argument('--novo', required=True)
    ap.add_argument('--slugs', nargs='+', required=True)
    a = ap.parse_args()
    antigo, novo = a.antigo.rstrip('/'), a.novo.rstrip('/')

    sess = requests.Session()
    lg = sess.post(f'{novo}/api/auth/login', json={'password': getpass.getpass('Senha do painel NOVO: ')},
                   timeout=TIMEOUT)
    if not lg.ok:
        sys.exit(f'Login recusado: {lg.text[:200]}')

    ok = sum(importar(antigo, novo, sess, s) for s in a.slugs)
    print(f'\nConcluído: {ok}/{len(a.slugs)} tour(s) importado(s).')


if __name__ == '__main__':
    main()
