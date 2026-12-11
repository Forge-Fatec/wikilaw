package forge.wikilaw.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

// Falha proposital (SCRUM-305): prova que o check obrigatório bloqueia o merge. Será revertida.
class CiFalhaPropositalTest {

	@Test
	void falhaDePropositoParaValidarOsChecksObrigatorios() {
		assertEquals(2, 1 + 2, "Falha proposital da SCRUM-305 para validar os checks obrigatórios");
	}
}
