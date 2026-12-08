-- SCRUM-301: as consultas combinam lower(campo) LIKE '%termo%' por OR.
-- Cada campo precisa de um índice para o PostgreSQL combinar os ramos com
-- BitmapOr. Os campos de precedentes já têm esses índices desde a V6.
CREATE INDEX idx_decisao_titulo_trgm
    ON decisao_judicial USING gin (lower(titulo) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_decisao_ementa_trgm
    ON decisao_judicial USING gin (lower(ementa) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_decisao_dispositivo_trgm
    ON decisao_judicial USING gin (lower(decisao) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_decisao_numero_processo_trgm
    ON decisao_judicial USING gin (lower(numero_processo) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_decisao_relator_trgm
    ON decisao_judicial USING gin (lower(relator) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_decisao_orgao_julgador_trgm
    ON decisao_judicial USING gin (lower(orgao_julgador) gin_trgm_ops) WHERE ativo;

CREATE INDEX idx_doutrina_titulo_trgm
    ON documento_doutrinario USING gin (lower(titulo) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_doutrina_resumo_trgm
    ON documento_doutrinario USING gin (lower(resumo) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_doutrina_autores_trgm
    ON documento_doutrinario USING gin (lower(autores) gin_trgm_ops) WHERE ativo;
CREATE INDEX idx_doutrina_palavras_chave_trgm
    ON documento_doutrinario USING gin (lower(palavras_chave) gin_trgm_ops) WHERE ativo;

-- Permite percorrer fonte, tribunal e período já na ordem da página.
CREATE INDEX idx_decisao_recorte_julgamento
    ON decisao_judicial (id_fonte, id_tribunal, data_julgamento DESC NULLS LAST, id_decisao DESC)
    WHERE ativo;
