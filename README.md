# Tours 360°

Sistema independente de tours virtuais 360° (renders de arquitetura), extraído do módulo
"Tours 360°" do CostaFerrari OS. Link público sem senha para o cliente; painel protegido por senha.

## Estrutura
- `public/` — painel (`index.html`) e visualizador público (`tour.html?id=<slug>`)
- `backend/` — Flask + SQLAlchemy (tabelas `virtual_tours` e `tour_scenes`, as mesmas do CostaFerrari)
- `api/index.py` — entrada serverless da Vercel

## Variáveis de ambiente (Vercel → Settings → Environment Variables)
| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Postgres (Supabase, pooler transaction :6543). Sem ela usa SQLite local |
| `ADMIN_PASSWORD` | Senha de entrada no painel |
| `SECRET_KEY` | Texto aleatório longo (assina o cookie de sessão) |
| `SUPABASE_URL` | Ex.: `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_KEY` | Chave `service_role` (só no servidor, nunca no navegador) |
| `SUPABASE_BUCKET` | Nome do bucket **público** de Storage (padrão `tours360`) |

Os renders são enviados direto do navegador ao Supabase Storage (renders 360 passam do limite de 4,5 MB da Vercel).

## Rodar local
```bash
pip install -r requirements.txt
cd backend && ADMIN_PASSWORD=minhasenha flask --app app run
```
Sem `SUPABASE_*`, os renders ficam em `backend/static/tours/` (apenas para teste local).
