# Teste do deploy nas VMs

Teste feito em 4 de dezembro de 2026 nas três VMs Ubuntu do WikiLaw no VirtualBox.
O script `release.sh` rodou na VM de front e acionou o mesmo `deploy.sh`
que o job de deploy usa. Para o laboratório, cada VM de aplicação baixou imagens
de um registry local pelo digest. As duas revisões partiram das imagens do
benchmark. Para testar a troca, a segunda recebeu um rótulo diferente na
imagem, mantendo o código da aplicação.

| VM | Componentes verificados |
| --- | --- |
| Front | Nginx e site React, acesso ao backend por proxy e execução do teste de login e buscas |
| Back | Embeddings e Spring Boot iniciados pelo Compose, com Flyway na inicialização |
| Banco | PostgreSQL com pgvector, base de laboratório e histórico do Flyway |

## Como o teste funciona

1. Publicar as imagens de referência e as imagens atualizadas nos registries das VMs.
2. Aplicar a versão de referência. O script baixa as imagens, sobe os serviços
   e verifica a tela, o login e as buscas textual e por similaridade.
3. Aplicar a versão atualizada e conferir os digests nos containers em execução.
4. Simular uma imagem inexistente e conferir o estado dos containers.
5. Voltar para os digests de referência, repetir a validação e reaplicar a atualização.
6. Conferir o PostgreSQL pelo ID e pelo horário de início do container.

## Resultados

| Etapa | Resultado observado |
| --- | --- |
| Versão de referência | Site, login, busca textual e busca por similaridade passaram |
| Atualização | Os três containers passaram a usar os novos digests. As quatro verificações passaram |
| Imagem inexistente | O download do front falhou antes de qualquer troca. O ID do backend permaneceu igual |
| Rollback | Os digests de referência foram reaplicados. Site, login e buscas passaram novamente |
| Reaplicação | Os três digests da atualização voltaram a rodar. Site, login e buscas passaram pela quarta vez |

![Console da VM de front com as etapas do deploy e as verificações](evidencias/front.png)

## Falha proposital

Com a versão válida rodando, passe um digest inexistente para a imagem do front.
Os outros parâmetros continuam apontando para imagens válidas. O exemplo abaixo
usa o endereço do registry do laboratório.

```bash
bad_digest=$(printf '%064d' 0)
FRONTEND_IMAGE="127.0.0.1:5000/wikilaw-frontend@sha256:$bad_digest" \
  bash deploy/vm/release.sh
```

No teste, o registry respondeu `not found` durante o `docker compose pull`.
O script encerrou com erro antes de aplicar a versão. A leitura do ID do
container do backend antes e depois confirmou que ele continuou o mesmo.
A correção é usar o digest de uma imagem publicada e repetir o deploy.

![Console da VM de front com a falha de download e o deploy bloqueado](evidencias/falha-imagem.png)

## Banco e Flyway

O backend validou 15 migrations ao iniciar. O esquema já estava na versão 15.
O PostgreSQL manteve o mesmo ID de container e a mesma hora de início, com
1.000 decisões fictícias e 32 trechos indexados na base de teste.

![Console da VM de back com os digests e o resultado do Flyway](evidencias/back.png)

![Console da VM do banco com o container PostgreSQL e a contagem da base](evidencias/db.png)

## Escopo

O teste usa os scripts de deploy em Linux com a rede e o banco reais das VMs.
A publicação no GHCR e a conexão a partir do runner do GitHub são etapas
da configuração do ambiente `vm`. A base do teste contém dados fictícios.

O VirtualBox registrou pausas nos guests durante a partida de alguns serviços.
As VMs foram retomadas durante o teste. O script espera até cinco minutos pela
resposta do backend. Esta rodada verifica o funcionamento e a recuperação do
deploy. O tempo de indisponibilidade precisa de uma medição separada.
