-- Extensões necessárias para integridade criptográfica, buscas case-insensitive e janelas temporais sem sobreposição
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Schema dedicado opcional para trilhas append-only e snapshots homologados de classificação
CREATE SCHEMA IF NOT EXISTS audit;
COMMENT ON SCHEMA audit IS 'Trilhas append-only e snapshots imutáveis de classificação de certames (s2projetos.com.br)';
