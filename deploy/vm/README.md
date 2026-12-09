# Deploy do WikiLaw nas VMs

Veja o [teste no VirtualBox com capturas e falha proposital](TESTE.md).

O CI valida o commit da `main` e publica as três imagens no GHCR. O job de deploy
passa as referências por digest para `release.sh`. O script usa SSH para baixar
todas as imagens antes de trocar qualquer serviço. O Docker Compose sobe embeddings,
backend e frontend nessa ordem. Ao iniciar, o backend usa Flyway para aplicar as
migrations pendentes no PostgreSQL da VM do banco.

## Publicação no GHCR

Defina `WIKILAW_PUBLISH_IMAGES=true` nas variáveis do repositório. Depois de um
push na `main` com CI aprovado, o workflow publica as três imagens com a tag do
commit e consulta cada digest no GHCR. O resumo da execução registra as referências.

Para testar antes do merge, abra o workflow **CI** em **Actions**, escolha a
branch do PR em **Run workflow** e marque `publish_images`. A execução manual
publica as imagens dessa branch depois do CI. O job de atualização das VMs
é executado somente após um push na `main` com `WIKILAW_VM_DEPLOY=true`.

## Preparação

1. Na VM de back, coloque `back.compose.yml` em `/opt/wikilaw/back/`.
   No `.env` dessa pasta, configure `BACKEND_PRIVATE_IP` com o IPv4 privado
   da VM de back. Crie `backend.env` com as configurações da aplicação, incluindo
   `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`,
   `SPRING_DATASOURCE_PASSWORD`, `WIKILAW_VECTOR_ENABLED=true` e
   `WIKILAW_EMBEDDING_URL=http://embeddings:8000`.
   Use o endereço privado e o banco já configurado na VM do PostgreSQL.
   Defina as configurações de autenticação, importação e IA conforme o ambiente.
2. Na VM de front, coloque `front.compose.yml` em `/opt/wikilaw/front/`.
   No `.env` dessa pasta, defina o mesmo `BACKEND_PRIVATE_IP`. Se houver proxy
   HTTPS local, use o padrão `FRONTEND_BIND=127.0.0.1` e `FRONTEND_PORT=3000`
   ou ajuste esses valores para o endereço e a porta da implantação.
3. Nas VMs de aplicação, instale Docker Compose v2 e curl. O usuário de deploy
   precisa executar Docker e gravar o log na pasta de deploy. No GitHub Actions,
   o job usa um token temporário de leitura para baixar as imagens privadas.
   Para releases manuais fora do Actions, autentique o usuário de deploy no GHCR
   com uma credencial de leitura. Os limites de
   memória e CPU dos containers podem ser ajustados no `.env` por serviço com
   as variáveis `FRONTEND_MEMORY`, `FRONTEND_CPUS`, `BACKEND_MEMORY`,
   `BACKEND_CPUS`, `EMBEDDINGS_MEMORY` e `EMBEDDINGS_CPUS`.
4. Crie o environment `vm` no GitHub e configure:

   | Tipo | Nome | Conteúdo |
   | --- | --- | --- |
   | Variáveis | `FRONT_SSH`, `BACK_SSH` | Destinos no formato `usuario@host` |
   | Variáveis opcionais | `FRONT_SSH_PORT`, `BACK_SSH_PORT` | Porta SSH, padrão 22 |
   | Variáveis | `WIKILAW_URL`, `SMOKE_TERM` | Endereço acessível pelo runner e termo com resultados em uma base com dados indexados |
   | Secrets | `VM_SSH_KEY`, `VM_SSH_KNOWN_HOSTS` | Chave do usuário de deploy e chaves públicas verificadas dos hosts |
   | Secrets | `SMOKE_LOGIN`, `SMOKE_PASSWORD` | Credenciais de uma conta de validação |

   O runner precisa alcançar os dois destinos SSH e a URL da aplicação. O runner
   hospedado pelo GitHub é o padrão. Para VMs em rede privada, é possível definir
   `WIKILAW_DEPLOY_RUNNER` no repositório com o label de um runner Linux autorizado
   nessa rede, preparado com SSH, Python 3 e GitHub CLI. As portas encaminhadas
   pelo VirtualBox para `127.0.0.1` só estão acessíveis na máquina hospedeira.
5. Com o acesso e o environment preparados, defina também a variável do
   repositório `WIKILAW_VM_DEPLOY=true`. O próximo push na `main` atualiza as VMs
   depois que a publicação das imagens terminar com sucesso.

## Verificação e recuperação

O deploy verifica a resposta do backend e do frontend, depois carrega o JavaScript
da tela, faz login e executa uma busca textual e uma por similaridade. O resumo
do Actions registra os digests publicados e a validação bem-sucedida. As VMs
guardam o histórico de imagens aplicadas em `deployed-images.log`.

Se a troca falhar depois de um serviço já ter iniciado, o job para e sinaliza o
erro. Antes de voltar para a versão anterior, confirme que o backend antigo é
compatível com o esquema atual do PostgreSQL. Então, com o deploy em pausa,
execute `bash deploy/vm/release.sh` a partir de uma máquina com acesso às VMs.
Use os mesmos destinos e parâmetros de validação e exporte `FRONTEND_IMAGE`,
`BACKEND_IMAGE` e `EMBEDDINGS_IMAGE` com os três digests da versão anterior.
O rollback das imagens preserva as migrations já aplicadas pelo Flyway.
