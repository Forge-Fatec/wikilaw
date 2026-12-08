package db.migration;

import forge.wikilaw.backend.service.ResultadoDecisao;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * Guarda o resultado do recurso (provido, desprovido...) já classificado em
 * cada decisão, para o dashboard contar com GROUP BY em vez de ler o texto da
 * decisão e aplicar as expressões regulares a cada consulta.
 *
 * <p>É uma migration Java porque a classificação existente está em
 * {@link ResultadoDecisao}: refazer as mesmas regras em SQL poderia dar
 * resultados diferentes entre o banco e a aplicação. As decisões já gravadas
 * são classificadas em lotes, sem carregar o acervo inteiro na memória. Novas
 * decisões são classificadas pela entidade ao serem salvas.
 */
public class V16__resultado_decisao extends BaseJavaMigration {

    static final int TAMANHO_LOTE = 1_000;

    @Override
    public void migrate(Context context) throws Exception {
        Connection conexao = context.getConnection();
        try (Statement ddl = conexao.createStatement()) {
            ddl.execute("ALTER TABLE decisao_judicial ADD COLUMN resultado VARCHAR(20)");
        }
        classificarDecisoes(conexao);
        try (Statement ddl = conexao.createStatement()) {
            ddl.execute("ALTER TABLE decisao_judicial ALTER COLUMN resultado SET NOT NULL");
            ddl.execute("COMMENT ON COLUMN decisao_judicial.resultado IS "
                    + "'Resultado do recurso classificado a partir de decisao (ResultadoDecisao)'");
        }
    }

    /** Percorre as decisões pela chave, um lote por vez, até não restar nenhuma sem resultado. */
    static void classificarDecisoes(Connection conexao) throws SQLException {
        long ultimoId = 0;
        try (PreparedStatement consulta = conexao.prepareStatement(
                        "SELECT id_decisao, decisao FROM decisao_judicial WHERE id_decisao > ? "
                                + "ORDER BY id_decisao LIMIT " + TAMANHO_LOTE);
                PreparedStatement atualizacao = conexao.prepareStatement(
                        "UPDATE decisao_judicial SET resultado = ? WHERE id_decisao = ?")) {
            while (true) {
                consulta.setLong(1, ultimoId);
                int lidas = 0;
                try (var linhas = consulta.executeQuery()) {
                    while (linhas.next()) {
                        ultimoId = linhas.getLong(1);
                        atualizacao.setString(1, ResultadoDecisao.classificar(linhas.getString(2)).name());
                        atualizacao.setLong(2, ultimoId);
                        atualizacao.addBatch();
                        lidas++;
                    }
                }
                if (lidas == 0) {
                    return;
                }
                atualizacao.executeBatch();
            }
        }
    }
}
