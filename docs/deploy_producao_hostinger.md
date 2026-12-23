# Guia de Deploy em Produção — Hostinger VPS Docker Manager (`docker-compose.prod.yml`)

## 1. URL Oficial do Compose para Produção
No **Docker Manager da Hostinger**, utilize o arquivo dedicado de produção (sem *bind mounts* locais):

```text
https://github.com/StgoDev/s2projetos/blob/main/docker-compose.prod.yml
```

> **Por que usar `docker-compose.prod.yml`?**
> - O [`docker-compose.yml`](../docker-compose.yml) permanece exclusivo para desenvolvimento local no Windows com *hot-reload* (`./backend:/app` e `./frontend:/app`).
> - O [`docker-compose.prod.yml`](../docker-compose.prod.yml) empacota todo o código dentro das imagens [`backend/Dockerfile`](../backend/Dockerfile) (`Gunicorn`), [`frontend/Dockerfile`](../frontend/Dockerfile) (`Next.js Production Build`) e [`infra/docker/postgres/Dockerfile`](../infra/docker/postgres/Dockerfile), evitando o erro `exit 2` em `/docker/s2projetos`.
> - Isola `db`, `redis`, `minio` e `backend` na rede interna sem expor portas `5432`/`6379`/`9000` na VPS (evitando conflito com outros containers do servidor), expondo apenas a porta `${FRONTEND_HOST_PORT:-3000}:3000`.

---

## 2. Variáveis de Ambiente para Configurar no Painel da Hostinger
Copie o modelo de [`.env.prod.example`](../.env.prod.example) para o campo de **Environment Variables** do projeto no painel da Hostinger e defina senhas/chaves fortes para:
- `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`;
- `DJANGO_SECRET_KEY`, `AUDIT_HMAC_PEPPER`, `LGPD_FIELD_ENCRYPTION_KEY`;
- `BOOTSTRAP_GESTOR_PASSWORD` e `BOOTSTRAP_HOMOLOGADOR_PASSWORD` (mínimo de 10 caracteres — o container `backend` criará automaticamente os dois operadores reais no primeiro boot sem precisar de SSH!).
- Caso a porta `3000` já esteja ocupada por outro app na VPS, basta definir `FRONTEND_HOST_PORT=3005` (ou a porta desejada) nas variáveis do painel.

---

## 3. Primeiro Acesso Após o Deploy
1. Acesse `https://s2projetos.com.br/gestao/login` (ou `http://<IP_DA_VPS>:3000/gestao/login`);
2. Entre com `BOOTSTRAP_GESTOR_USER` (`gestor.edital`) e a senha definida em `BOOTSTRAP_GESTOR_PASSWORD`;
3. Vá em **Cadastrar Novo Edital (PDF)** (`/gestao/editais/novo`), anexe o PDF oficial do órgão (como o de Buriti dos Lopes) e salve o rascunho;
4. Entre com `BOOTSTRAP_HOMOLOGADOR_USER` (`homologador`), confira o PDF e clique em **Homologar Publicação (4 Olhos)** + **Abrir Inscrições**.
