package db.migration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.Map;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A migration roda contra um H2 próprio, com só as colunas que ela usa. */
class V16ResultadoDecisaoMigrationTest {

    private Connection conexao;

    @BeforeEach
    void criarTabela() throws SQLException {
        conexao = DriverManager.getConnection("jdbc:h2:mem:v16;MODE=PostgreSQL;DB_CLOSE_DELAY=-1");
        try (var ddl = conexao.createStatement()) {
            ddl.execute("CREATE TABLE decisao_judicial (id_decisao BIGINT PRIMARY KEY, decisao TEXT)");
        }
    }

    @AfterEach
    void fechar() throws SQLException {
        try (var ddl = conexao.createStatement()) {
            ddl.execute("DROP ALL OBJECTS");
        }
        conexao.close();
    }

    @Test
    void classifiesEveryExistingDecisaoAcrossBatches() throws Exception {
        String[] textos = {"Deram provimento ao recurso.", "Recurso desprovido.",
                "Recurso parcialmente provido.", "Julgamento convertido em diligência.", null};
        int quantidade = V16__resultado_decisao.TAMANHO_LOTE * 2 + 7;
        try (var insercao = conexao.prepareStatement("INSERT INTO decisao_judicial VALUES (?, ?)")) {
            for (int id = 1; id <= quantidade; id++) {
                insercao.setLong(1, id);
                insercao.setString(2, textos[id % textos.length]);
                insercao.addBatch();
            }
            insercao.executeBatch();
        }

        new V16__resultado_decisao().migrate(contexto());

        assertThat(contarPorResultado()).containsOnly(
                Map.entry("PROVIDO", 401L),
                Map.entry("DESPROVIDO", 402L),
                Map.entry("PARCIAL", 402L),
                Map.entry("INDEFINIDO", 802L));
        assertThat(resultadoDe(1)).isEqualTo("DESPROVIDO");
        assertThat(resultadoDe(quantidade)).isEqualTo("PARCIAL");
    }

    @Test
    void worksOnAnEmptyTableAndMakesTheColumnRequired() throws Exception {
        new V16__resultado_decisao().migrate(contexto());

        assertThat(contarPorResultado()).isEmpty();
        assertThatThrownBy(() -> {
            try (var insercao = conexao.createStatement()) {
                insercao.execute("INSERT INTO decisao_judicial (id_decisao, decisao) VALUES (1, 'x')");
            }
        }).isInstanceOf(SQLException.class);
    }

    private Map<String, Long> contarPorResultado() throws SQLException {
        Map<String, Long> contagem = new HashMap<>();
        try (var consulta = conexao.createStatement();
                var linhas = consulta.executeQuery(
                        "SELECT resultado, COUNT(*) FROM decisao_judicial GROUP BY resultado")) {
            while (linhas.next()) {
                contagem.put(linhas.getString(1), linhas.getLong(2));
            }
        }
        return contagem;
    }

    private String resultadoDe(long id) throws SQLException {
        try (var consulta = conexao.prepareStatement("SELECT resultado FROM decisao_judicial WHERE id_decisao = ?")) {
            consulta.setLong(1, id);
            try (var linhas = consulta.executeQuery()) {
                linhas.next();
                return linhas.getString(1);
            }
        }
    }

    private Context contexto() {
        return new Context() {
            @Override
            public Configuration getConfiguration() {
                return null;
            }

            @Override
            public Connection getConnection() {
                return conexao;
            }
        };
    }
}
