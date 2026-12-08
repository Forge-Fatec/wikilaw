package forge.wikilaw.backend.repository;

import static org.assertj.core.api.Assertions.assertThat;

import forge.wikilaw.backend.entity.DecisaoJudicial;
import forge.wikilaw.backend.service.ResultadoDecisao;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;

@DataJpaTest(showSql = false)
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class DecisaoJudicialRepositoryTest {

    private static final long FONTE_STF = 1L;
    private static final long FONTE_STJ = 2L;

    @Autowired
    private DecisaoJudicialRepository repository;

    @Autowired
    private TestEntityManager entityManager;

    @Test
    void findsDecisaoByFonteAndIdentificadorExterno() {
        repository.saveAndFlush(decisao(FONTE_STF, "RE-1000", true));

        assertThat(repository.findByIdFonteAndIdentificadorExterno(FONTE_STF, "RE-1000"))
                .get()
                .extracting(DecisaoJudicial::getTitulo)
                .isEqualTo("Decisão RE-1000");
        assertThat(repository.findByIdFonteAndIdentificadorExterno(FONTE_STJ, "RE-1000")).isEmpty();
    }

    @Test
    void countsOnlyActiveDecisoesOfGivenFonte() {
        repository.save(decisao(FONTE_STF, "RE-1000", true));
        repository.save(decisao(FONTE_STF, "RE-1001", true));
        repository.save(decisao(FONTE_STF, "RE-1002", false));
        repository.save(decisao(FONTE_STJ, "REsp-2000", true));
        repository.flush();

        assertThat(repository.countByIdFonteAndAtivoTrue(FONTE_STF)).isEqualTo(2);
    }

    @Test
    void maxIdIsZeroWithoutDecisoesAndGrowsWithEachNewOne() {
        assertThat(repository.findMaxId()).isZero();

        repository.saveAndFlush(decisao(FONTE_STF, "RE-1000", true));
        long primeiro = repository.findMaxId();
        DecisaoJudicial nova = repository.saveAndFlush(decisao(FONTE_STF, "RE-1001", true));

        assertThat(primeiro).isPositive();
        assertThat(repository.findMaxId()).isEqualTo(nova.getId()).isGreaterThan(primeiro);
    }

    @Test
    void classifiesResultadoFromDecisaoWhenSaving() {
        DecisaoJudicial semDecisao = repository.saveAndFlush(decisao(FONTE_STF, "RE-1000", true));
        DecisaoJudicial provida = decisao(FONTE_STF, "RE-1001", true);
        provida.setDecisao("Deram provimento ao recurso.");
        provida = repository.saveAndFlush(provida);

        assertThat(semDecisao.getResultado()).isEqualTo(ResultadoDecisao.INDEFINIDO);
        assertThat(provida.getResultado()).isEqualTo(ResultadoDecisao.PROVIDO);
    }

    @Test
    void reclassifiesResultadoWhenDecisaoChanges() {
        DecisaoJudicial decisao = decisao(FONTE_STF, "RE-1000", true);
        decisao.setDecisao("Recurso parcialmente provido.");
        Long id = repository.saveAndFlush(decisao).getId();

        DecisaoJudicial salva = repository.findById(id).orElseThrow();
        salva.setDecisao("Negaram provimento ao recurso.");
        repository.saveAndFlush(salva);
        entityManager.clear();

        assertThat(repository.findById(id).orElseThrow().getResultado()).isEqualTo(ResultadoDecisao.DESPROVIDO);
    }

    private DecisaoJudicial decisao(long fonte, String identificador, boolean ativo) {
        DecisaoJudicial decisao = new DecisaoJudicial();
        decisao.setIdFonte(fonte);
        decisao.setIdRegistroBruto(1L);
        decisao.setIdentificadorExterno(identificador);
        decisao.setTitulo("Decisão " + identificador);
        decisao.setAtualizadoEm(OffsetDateTime.now());
        decisao.setAtivo(ativo);
        return decisao;
    }
}
