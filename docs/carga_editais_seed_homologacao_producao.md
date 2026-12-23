# Estratégia de Carga de Editais, Seed e Espelhamento — Desenvolvimento, Homologação e Produção

> **Contexto importante:** Como o PDF oficial de referência ([`backend/apps/editais/fixtures/edital_buriti_dos_lopes_002_2026.pdf`](../backend/apps/editais/fixtures/edital_buriti_dos_lopes_002_2026.pdf)) e o motor determinístico de extração ([`backend/apps/editais/pdf_extractor.py`](../backend/apps/editais/pdf_extractor.py)) já estão versionados no repositório Git, **não é necessário usar `pg_dump` nem copiar banco local** para reaproveitar a configuração do primeiro edital em novos servidores.

---

## 1. A Melhor Opção (Recomendada para Homologação Oficial e Produção): Cadastrar pela Tela `/gestao/editais/novo`

O extrator utilizado pelo comando de seed local é **exatamente o mesmo motor** acionado pela interface web `/gestao/editais/novo`. Por isso, ao subir Homologação Oficial ou Produção:

1. Aplique apenas as migrações do banco (`python manage.py migrate`) e crie os **usuários reais** da equipe (`GESTOR_EDITAL` e `HOMOLOGADOR`);
2. Acesse `/gestao/editais/novo` e selecione o arquivo `.pdf` oficial enviado pelo órgão (ex.: `Edital_Buriti_dos_Lopes_2027_-_atualizada.pdf` e todos os editais posteriores);
3. Em poucos segundos, o sistema calcula o `SHA-256`, abre o PDF lado a lado e pré-preenche automaticamente:
   - **Órgão Contratante** (ex.: `PMBL-PI` — `CNPJ 06.554.455/0001-35`);
   - **Quadro completo de cargos, vagas, cotas, jornada, vencimentos e taxas** (`9` cargos, `38` vagas imediatas + `CR`, `R$ 2.433,89`, taxa `R$ 100,00` exclusiva via `BOLETO`);
   - **Cronograma Físico Oficial** (`20` etapas em `America/Sao_Paulo`, já sinalizando eventuais erros materiais do documento);
4. Clique em **Salvar Rascunho** (`GESTOR_EDITAL`) e aprove na fila de homologação (`HOMOLOGADOR`).

### Por que esta opção é superior ao `seed` em servidores oficiais?
- **Trilha de Auditoria Limpa:** o `CertameEdicaoHistorico` e a cadeia `AuditLogEntry` (`HMAC-SHA256`) já nascem assinados pelos **operadores reais da S2 Projetos** (sem eventos `system:seed_inicial`);
- **Segurança de Credenciais:** evita criar em servidor contas de demonstração com senha padrão de desenvolvimento (`S2Admin@2026`);
- **Datas 100% Fiéis ao Diário Oficial:** o `seed_inicial` antecipa o início das inscrições para o dia atual a fim de facilitar testes locais imediatos, enquanto o cadastro pela tela preserva as datas oficiais exatas do PDF (`28/12/2026 a 08/01/2027`) — podendo usar o botão auditado **`Liberar Janela Agora`** apenas se desejar testar inscrições antecipadamente em homologação;
- **Padrão Operacional Único:** o primeiro certame e todos os posteriores seguem exatamente o mesmo rito pelo navegador, sem depender de acesso SSH ao servidor.

---

## 2. Opção Alternativa para Desenvolvimento Local ou Homologação Interna Rápida (`seed_inicial`)

Quando o objetivo for subir rapidamente uma máquina de desenvolvimento ou um ambiente interno de testes já pré-populado com os 8 perfis RBAC de teste e o Edital nº `002/2026` pronto para inscrição imediata:

```powershell
docker compose exec backend python manage.py migrate
docker compose exec backend python manage.py seed_inicial
```

---

## 3. Referência Técnica: Como Espelhar um Banco Existente Quando Necessário

Caso no futuro seja necessário clonar **exatamente** o estado de um servidor de Homologação para depuração local:

### 3.1. Clone completo bit a bit do PostgreSQL (`pg_dump` / `pg_restore`)
Preserva todos os UUIDs, inscrições de teste, cobranças, snapshots e a cadeia `HMAC-SHA256`:

```bash
# 1. No servidor de Homologação:
docker compose exec -T db pg_dump -U s2projetos_app -d s2projetos_dev -Fc --no-owner --no-acl > homologacao.dump
```

```powershell
# 2. Na máquina local (Windows PowerShell):
docker compose stop backend worker
docker cp .\homologacao.dump s2projetos-db-1:/tmp/homologacao.dump
docker compose exec db pg_restore -U s2projetos_app -d s2projetos_dev --clean --if-exists --no-owner --no-acl /tmp/homologacao.dump
docker compose exec db rm /tmp/homologacao.dump
docker compose start backend worker
docker compose exec backend python manage.py migrate
```

### 3.2. Exportação apenas dos cadastros normativos de Editais (`dumpdata` / `loaddata`, sem PII)
```powershell
# Exportar órgãos, certames, cargos, cotas, cronogramas e histórico de edições:
docker compose exec -T backend python manage.py dumpdata editais --indent 2 > backend/apps/editais/fixtures/homologacao_editais.json

# Importar em outro ambiente após migrate:
docker compose exec backend python manage.py loaddata homologacao_editais.json
```

### 3.3. Três cuidados obrigatórios ao restaurar dumps (`s2projetos.com.br`)
1. **Chaves criptográficas do `.env`:** ao restaurar um `pg_restore` completo, utilize os mesmos valores de `AUDIT_HMAC_PEPPER` e `LGPD_FIELD_ENCRYPTION_KEY` do ambiente de origem para manter a validade da cadeia `HMAC-SHA256` e a leitura dos campos `Fernet`.
2. **Binários PDF no MinIO/S3:** o PostgreSQL armazena as chaves e hashes `SHA-256`, enquanto os arquivos residem nos buckets privados `s2-editais-normativos` e `s2-docs-private`. Sincronize o bucket normativo caso precise abrir PDFs enviados apenas no servidor remoto.
3. **Conformidade LGPD no Git:** jamais faça commit de arquivos `.dump` ou `.sql` contendo CPFs ou documentos reais de candidatos (já bloqueados por padrão no [`.gitignore`](../.gitignore)).
