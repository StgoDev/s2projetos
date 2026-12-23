# Guia de Deploy em Produção — Hostinger VPS (`docker-compose.prod.yml`)

## 1. Como funciona o `/docker/s2projetos` na Hostinger (Importante!)

O **Docker Manager da Hostinger** clona o GitHub em uma pasta temporária (`/tmp/hstgr-...`), constrói as imagens lá e copia para `/docker/s2projetos` **apenas o `docker-compose.yml`, o `.env` e os `Dockerfile`s vazios** (sem as pastas de código `backend/apps`, `frontend/src`, etc.).

Por isso:
- **Para atualizar código / reconstruir imagens:** use o botão **Deploy / Redeploy** no painel web da Hostinger apontando para:
  ```text
  https://github.com/StgoDev/s2projetos/blob/main/docker-compose.prod.yml
  ```
- **Se estiver no terminal SSH dentro de `/docker/s2projetos`** (por exemplo, após editar `/docker/s2projetos/.env`): rode **sem `--build`**:
  ```bash
  cd /docker/s2projetos
  docker compose up -d
  ```
  *(Passar `--build` dentro de `/docker/s2projetos` falha porque o código-fonte não fica nessa pasta gerenciada pelo painel.)*

---

## 2. Alternativa 100% via Terminal SSH (Sem depender do Painel da Hostinger)

Caso prefira gerenciar o deploy diretamente por SSH com o repositório completo:

```bash
git clone https://github.com/StgoDev/s2projetos.git /opt/s2projetos
cd /opt/s2projetos
cp .env.prod.example .env
nano .env   # preencha as senhas fortes de produção
docker compose -f docker-compose.prod.yml up -d --build
```

---

## 3. Variáveis de Ambiente de Produção
Configure no `.env` (ou na aba **Environment Variables** do painel da Hostinger) os valores baseados em [`.env.prod.example`](../.env.prod.example):
- `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`;
- `DJANGO_SECRET_KEY`, `AUDIT_HMAC_PEPPER`, `LGPD_FIELD_ENCRYPTION_KEY`;
- `BOOTSTRAP_GESTOR_PASSWORD` e `BOOTSTRAP_HOMOLOGADOR_PASSWORD` (mínimo de 10 caracteres — cria os operadores `gestor.edital` e `homologador` automaticamente no boot do `backend`).
