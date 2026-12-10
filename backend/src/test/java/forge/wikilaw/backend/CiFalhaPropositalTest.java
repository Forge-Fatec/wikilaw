package forge.wikilaw.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

// Falha proposital (SCRUM-304): prova que o CI reprova o backend. Será revertida.
class CiFalhaPropositalTest {

	@Test
	void falhaDePropositoParaValidarOCi() {
		assertEquals(2, 1 + 2, "Falha proposital da SCRUM-304 para validar o CI");
	}
}
