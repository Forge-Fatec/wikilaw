import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import './index.css'
import { API_BASE } from './api'
import { apiFetch, type AuthUser } from './auth'
import { paginasVisiveis, RETICENCIAS } from './paginacao'
import { rolarSuavementeAte } from './rolagemSuave'
import { BarChartDistribuicao } from './components/charts/BarChartDistribuicao'
import { ExportPdfDialog } from './components/ExportPdfDialog'
import { AnaliseIaPanel } from './components/AnaliseIaPanel'
import { AcompanhamentosDialog } from './components/AcompanhamentosDialog'
import { useAcompanhamentos } from './components/hooks/useAcompanhamentos'
import { MAX_RESULTADOS_ANALISE, type PesquisaAtiva } from './analiseIa'
import { FiltroFontes } from './components/FiltroFontes'
import { PanoramaTribunal } from './components/PanoramaTribunal'
import { CaseDocumentUpload } from './components/CaseDocumentUpload'
import { ThemeToggle } from './components/ThemeToggle'
import { useCaseDocument } from './components/hooks/useCaseDocument'
import { prepareSearchContext } from './caseDocument'
import { buscarSimilares, type SimilaridadeStatus } from './similaridade'
import {
  useDashboard,
  NAO_INFORMADO,
  OUTROS,
  type DistribuicaoItem,
} from './components/hooks/useDashboard'
import { useFontes } from './components/hooks/useFontes'

type DocType = 'jurisprudencia' | 'precedente' | 'doutrina'
type Ordenacao = 'mais-recentes' | 'mais-antigos' | 'relevancia'
type EscopoPainel = 'pesquisa' | 'panorama'

// Categoria escolhida em cada gráfico do dashboard; null = sem filtro.
interface SelecaoGraficos {
  resultado: string | null
  orgaoJulgador: string | null
}

const SEM_SELECAO: SelecaoGraficos = { resultado: null, orgaoJulgador: null }

const TODOS_OS_TIPOS: Record<DocType, boolean> = {
  jurisprudencia: true,
  precedente: true,
  doutrina: true,
}

const ROTULO_POR_TIPO: Record<DocType, string> = {
  jurisprudencia: 'Jurisprudência',
  precedente: 'Precedente',
  doutrina: 'Doutrina',
}

// Onde está a busca: no hero, a caminho da barra fixa ou já dentro dela.
type FaseEncaixe = 'destaque' | 'transicao' | 'barra'

// Distância (px) do topo da tela em que a busca do hero começa a ir para a
// barra; o encaixe termina quando ela some pelo topo.
const INICIO_ENCAIXE = 160

interface FiltroAtivo {
  chave: string
  rotulo: string
  remover: () => void
}

const CATEGORIA_POR_TIPO: Record<DocType, string> = {
  jurisprudencia: 'decisoes',
  precedente: 'precedentes',
  doutrina: 'doutrina',
}

const BADGE_POR_TIPO: Record<DocType, string> = {
  jurisprudencia: 'JURISPRUDÊNCIA',
  precedente: 'PRECEDENTE',
  doutrina: 'DOUTRINA',
}

const ITENS_POR_PAGINA = 10
const ITENS_POR_PAGINA_API = 100
// Abaixo deste percentual o resultado aparece esmaecido, como pouco parecido com o caso.
const LIMITE_BAIXA_SIMILARIDADE = 50

// Seções dos trechos do acervo (LegalDocumentAssembler, no back).
const ROTULO_POR_SECAO: Record<string, string> = {
  EMENTA: 'Ementa',
  DECISAO: 'Decisão',
  INTEIRO_TEOR: 'Inteiro teor',
  QUESTAO_JURIDICA: 'Questão jurídica',
  TESE: 'Tese',
  RESUMO: 'Resumo',
  PALAVRAS_CHAVE: 'Palavras-chave',
  TITULO: 'Título',
}
const TODOS_OS_TRIBUNAIS = 'Todos os tribunais'

const ERRO_CARREGAMENTO =
  'Não foi possível carregar os resultados. Verifique se o back-end está rodando em ' +
  API_BASE +
  '.'

interface ApiSummary {
  id: number
  fonte: string
  categoria: string
  titulo: string
  tipoDocumento: string | null
  numeroProcessoOuTema: string | null
  autoresOuRelator: string | null
  resumoOuEmenta: string | null
  decisao: string | null
  // Rótulo do resultado do recurso, como no gráfico; só vem em decisões.
  resultado?: string | null
  tribunal: string | null
  orgaoJulgador: string | null
  dataJulgamento: string | null
  dataPublicacao: string | null
  dataOriginal: string | null
  urlOriginal: string | null
  idRegistroBruto: number | null
}

interface ApiResult {
  itens: ApiSummary[]
  pagina: number
  tamanho: number
  total: number
  totalPaginas: number
}

interface Documento {
  trechoSimilar?: string
  // Só nos resultados da busca por similaridade.
  similaridade?: { percentual: number; secao: string; justificativa: string }
  id: number
  type: DocType
  badge: string
  fonte: string
  title: string
  tipoDocumento: string | null
  numeroProcessoOuTema: string | null
  autoresOuRelator: string | null
  text: string
  decisao: string | null
  resultado: string | null
  tribunal: string | null
  orgaoJulgador: string | null
  dataJulgamento: string | null
  dataPublicacao: string | null
  dataOriginal: string | null
  urlOriginal: string | null
}

// Mesma normalização do back ao agrupar o gráfico de órgão julgador.
function orgaoDoGrafico(orgaoJulgador: string | null): string {
  return orgaoJulgador?.trim().replace(/\s+/g, ' ') || NAO_INFORMADO
}

function dataDoDocumento(documento: Documento): string | null {
  return documento.dataPublicacao ?? documento.dataJulgamento
}

function noRecorteBase(doc: Documento, filtros: Record<DocType, boolean>, fontes: string[], tribunal: string, dataDe: string, dataAte: string) {
  if (!filtros[doc.type] || (fontes.length > 0 && !fontes.includes(doc.fonte))
      || (tribunal !== TODOS_OS_TRIBUNAIS && doc.tribunal !== tribunal)) return false
  if (!dataDe && !dataAte) return true
  if (dataDe && dataAte && dataDe > dataAte) return false

  // O recorte de decisões usado pela API do dashboard filtra pelo julgamento.
  const data = doc.type === 'jurisprudencia' ? doc.dataJulgamento : dataDoDocumento(doc)
  if (!data) return doc.type !== 'jurisprudencia'
  return (!dataDe || data >= dataDe) && (!dataAte || data <= dataAte)
}

function formatarData(data: string | null): string {
  if (!data) return 'Data não informada'
  const d = new Date(data)
  if (Number.isNaN(d.getTime())) return data
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

// "2024-01-31" -> "31/01/2024", sem passar por Date para não sofrer com fuso.
function formatarDataCurta(data: string): string {
  const [ano, mes, dia] = data.split('-')
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : data
}

// Só links http(s) são aceitos: evita abrir esquemas como javascript: vindos da fonte.
function urlDeAcesso(url: string | null): string | null {
  if (!url?.trim()) return null
  try {
    const { protocol } = new URL(url.trim())
    return protocol === 'http:' || protocol === 'https:' ? url.trim() : null
  } catch {
    return null
  }
}

function AcessoFonte({
  url,
  className,
}: {
  url: string | null
  className: string
}) {
  if (!url) {
    return (
      <button
        type="button"
        className={`${className} indisponivel`}
        disabled
        title="Esta fonte não informou um link para o documento original."
      >
        FONTE INDISPONÍVEL
      </button>
    )
  }

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
      ACESSAR FONTE ORIGINAL ↗
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  )
}

function GraficoDashboard({
  titulo,
  dados,
  carregando,
  erro,
  horizontal = false,
  selecionada = null,
  onSelecionar,
  onLimparSelecao,
}: {
  titulo: string
  dados: DistribuicaoItem[] | undefined
  carregando: boolean
  erro: string | null
  horizontal?: boolean
  // Sem onSelecionar o gráfico é só de leitura: não filtra a lista.
  selecionada?: string | null
  onSelecionar?: (item: DistribuicaoItem) => void
  onLimparSelecao?: () => void
}) {
  const vazio = !dados?.some((item) => item.quantidade > 0)
  const exibeGrafico = !carregando && !erro && !vazio

  return (
    <div className="chart-container">
      <h3>{titulo}</h3>
      {/* Fica visível mesmo sem gráfico: o filtro continua valendo na lista. */}
      {selecionada ? (
        <button
          type="button"
          className="chart-selecao"
          aria-label={`Remover filtro ${selecionada}`}
          onClick={onLimparSelecao}
        >
          Filtrando: {selecionada}
          <span aria-hidden="true"> ×</span>
        </button>
      ) : (
        exibeGrafico && onSelecionar && (
          <p className="chart-hint">Clique em uma barra para filtrar os resultados.</p>
        )
      )}
      {carregando ? (
        <p className="chart-loading">Carregando gráfico...</p>
      ) : erro ? (
        <p className="chart-error">{erro}</p>
      ) : vazio ? (
        <p className="chart-loading">Nenhuma decisão na pesquisa atual.</p>
      ) : (
        <BarChartDistribuicao
          data={dados ?? []}
          horizontal={horizontal}
          selecionada={selecionada}
          onSelecionar={onSelecionar}
        />
      )}
    </div>
  )
}

function toDocumento(tipo: DocType, item: ApiSummary): Documento {
  return {
    id: item.id,
    type: tipo,
    badge: BADGE_POR_TIPO[tipo],
    fonte: item.fonte ?? 'Fonte não informada',
    title: item.titulo,
    tipoDocumento: item.tipoDocumento,
    numeroProcessoOuTema: item.numeroProcessoOuTema,
    autoresOuRelator: item.autoresOuRelator,
    text: item.resumoOuEmenta ?? 'Sem resumo disponível.',
    decisao: item.decisao,
    resultado: item.resultado ?? null,
    tribunal: item.tribunal,
    orgaoJulgador: item.orgaoJulgador,
    dataJulgamento: item.dataJulgamento,
    dataPublicacao: item.dataPublicacao,
    dataOriginal: item.dataOriginal,
    urlOriginal: urlDeAcesso(item.urlOriginal),
  }
}

// Fontes marcadas na pesquisa; lista vazia significa todas (sem parâmetro fonte).
async function carregarPagina(
  tipo: DocType,
  termo: string,
  fontes: string[],
  pagina: number,
  signal: AbortSignal,
): Promise<ApiResult> {
  const categoria = CATEGORIA_POR_TIPO[tipo]
  const params = new URLSearchParams({
    pagina: String(pagina),
    tamanho: String(ITENS_POR_PAGINA_API),
  })
  if (termo.trim()) params.set('termo', termo.trim())
  fontes.forEach((sigla) => params.append('fonte', sigla))

  const res = await apiFetch(`${API_BASE}/api/documentos/${categoria}?${params}`, { signal })
  if (!res.ok) {
    throw new Error(`Erro ao buscar ${categoria} (status ${res.status})`)
  }
  return res.json()
}

async function carregarCategoria(
  tipo: DocType,
  termo: string,
  fontes: string[],
  signal: AbortSignal,
): Promise<Documento[]> {
  const primeira = await carregarPagina(tipo, termo, fontes, 0, signal)
  const documentos = primeira.itens.map((item) => toDocumento(tipo, item))

  for (let pagina = 1; pagina < primeira.totalPaginas; pagina += 1) {
    const data = await carregarPagina(tipo, termo, fontes, pagina, signal)
    documentos.push(...data.itens.map((item) => toDocumento(tipo, item)))
  }

  return documentos
}

// O signal interrompe a carga quando outra pesquisa a substitui: sem isso, uma
// pesquisa ampla (milhares de documentos) seguiria ocupando a rede.
async function carregarDocumentos(
  termo: string,
  fontes: string[],
  signal: AbortSignal,
) {
  const tipos = Object.keys(CATEGORIA_POR_TIPO) as DocType[]
  const respostas = await Promise.allSettled(
    tipos.map((tipo) => carregarCategoria(tipo, termo, fontes, signal)),
  )

  const documentos = respostas.flatMap((resposta) =>
    resposta.status === 'fulfilled' ? resposta.value : [],
  )
  if (!documentos.length && respostas.some((resposta) => resposta.status === 'rejected')) {
    throw new Error('Nenhuma categoria pôde ser carregada')
  }

  return {
    documentos,
    jurisprudenciaDisponivel: respostas[tipos.indexOf('jurisprudencia')].status === 'fulfilled',
  }
}

function App({
  user,
  onLogout,
  onOpenAdmin,
}: {
  user: AuthUser
  onLogout: () => void
  onOpenAdmin: () => void
}) {
  const [query, setQuery] = useState('')
  // The dashboard and PDF describe the last submitted search, not the current input.
  const [termoPesquisado, setTermoPesquisado] = useState('')
  const [consultaPesquisada, setConsultaPesquisada] = useState('')
  const [documentoUsado, setDocumentoUsado] = useState<string | null>(null)
  const contexto = useCaseDocument()
  const [similaridadeStatus, setSimilaridadeStatus] = useState<SimilaridadeStatus | null>(null)
  const [buscaSimilar, setBuscaSimilar] = useState(false)
  const [resultadoSimilar, setResultadoSimilar] = useState(false)
  // Texto do documento usado na última pesquisa por similaridade, para acompanhá-la depois.
  const [textoDocumentoPesquisado, setTextoDocumentoPesquisado] = useState<string | null>(null)
  const acompanhamentos = useAcompanhamentos(user.login)
  const [acompanhamentosAbertos, setAcompanhamentosAbertos] = useState(false)
  const [erroAcompanhamento, setErroAcompanhamento] = useState<string | null>(null)
  const [notaSimilar, setNotaSimilar] = useState<string | null>(null)
  const [pesquisou, setPesquisou] = useState(false)
  const [exportando, setExportando] = useState(false)
  const [modalExportacao, setModalExportacao] = useState(false)
  const botaoExportar = useRef<HTMLButtonElement>(null)
  const [erroExportacao, setErroExportacao] = useState<string | null>(null)
  const [exportacaoConcluida, setExportacaoConcluida] = useState(false)
  const [erroValidacao, setErroValidacao] = useState<string | null>(null)
  const [filtros, setFiltros] = useState<Record<DocType, boolean>>(TODOS_OS_TIPOS)
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const faixaRef = useRef<HTMLDivElement>(null)
  const buscaDestaqueRef = useRef<HTMLDivElement>(null)
  const cargaRef = useRef<AbortController | null>(null)
  const resultadosRef = useRef<HTMLElement>(null)
  // Conta as pesquisas que terminaram (com ou sem erro): cada uma leva a tela
  // até a lista. Filtros, ordenação e paginação não mexem na rolagem.
  const [pesquisasConcluidas, setPesquisasConcluidas] = useState(0)
  const [encaixe, setEncaixe] = useState<FaseEncaixe>('destaque')

  // A busca do hero "desce" para a barra fixa conforme a página rola e volta
  // ao subir. O progresso (0 a 1) vai para a variável CSS --encaixe, que
  // anima as duas buscas acompanhando a rolagem; o estado React só muda
  // nas fronteiras, para não renderizar a cada quadro.
  useEffect(() => {
    const raiz = document.documentElement
    let quadro = 0
    let ponteiroPressionado = false

    const atualizar = () => {
      quadro = 0
      // Docking changes the toolbar height. Keep click targets still between
      // pointerdown and click, including when WebKit scrolls them into view.
      if (ponteiroPressionado) return
      const busca = buscaDestaqueRef.current
      const faixa = faixaRef.current
      if (!busca || !faixa) return

      const { bottom } = busca.getBoundingClientRect()
      const progresso = Math.min(1, Math.max(0, (INICIO_ENCAIXE - bottom) / INICIO_ENCAIXE))
      raiz.style.setProperty('--encaixe', progresso.toFixed(3))
      setEncaixe(progresso === 0 ? 'destaque' : progresso === 1 ? 'barra' : 'transicao')
      // Só pinta o fundo da faixa quando ela está presa: antes disso ela fica
      // sobre o hero e o fundo apareceria como uma tarja.
      faixa.toggleAttribute('data-presa', faixa.getBoundingClientRect().top <= 0)
    }
    const agendar = () => {
      if (!quadro) quadro = requestAnimationFrame(atualizar)
    }
    const pressionar = () => { ponteiroPressionado = true }
    const soltar = () => { ponteiroPressionado = false; agendar() }

    agendar()
    document.addEventListener('pointerdown', pressionar, true)
    document.addEventListener('pointerup', soltar, true)
    document.addEventListener('pointercancel', soltar, true)
    window.addEventListener('scroll', agendar, { passive: true })
    window.addEventListener('resize', agendar)
    return () => {
      cancelAnimationFrame(quadro)
      document.removeEventListener('pointerdown', pressionar, true)
      document.removeEventListener('pointerup', soltar, true)
      document.removeEventListener('pointercancel', soltar, true)
      window.removeEventListener('scroll', agendar)
      window.removeEventListener('resize', agendar)
      raiz.style.removeProperty('--encaixe')
    }
  }, [])

  // O panorama (também fixo) precisa começar abaixo da faixa; a altura muda
  // quando o painel de filtros abre, a busca entra ou os chips quebram linha.
  useEffect(() => {
    const faixa = faixaRef.current
    if (!faixa) return

    const raiz = document.documentElement
    const observador = new ResizeObserver(() => {
      raiz.style.setProperty('--altura-barra', `${faixa.offsetHeight}px`)
    })
    observador.observe(faixa)
    return () => {
      observador.disconnect()
      raiz.style.removeProperty('--altura-barra')
    }
  }, [])
  const [tribunal, setTribunal] = useState(TODOS_OS_TRIBUNAIS)
  const fontesCadastradas = useFontes()
  // Guarda as desmarcadas para que toda fonte comece marcada assim que a lista chega.
  const [fontesDesmarcadas, setFontesDesmarcadas] = useState<string[]>([])
  // Fontes aplicadas na última pesquisa (vazio = todas); mudar os checkboxes
  // só vale a partir da próxima pesquisa.
  const [fontesPesquisadas, setFontesPesquisadas] = useState<string[]>([])
  const [dataDe, setDataDe] = useState('')
  const [dataAte, setDataAte] = useState('')
  const [ordenacao, setOrdenacao] = useState<Ordenacao>('mais-recentes')
  const [selecao, setSelecao] = useState<SelecaoGraficos>(SEM_SELECAO)
  const [escopo, setEscopo] = useState<EscopoPainel>('pesquisa')

  const [documentos, setDocumentos] = useState<Documento[]>([])
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [jurisprudenciaDisponivel, setJurisprudenciaDisponivel] = useState(true)
  const [paginaAtual, setPaginaAtual] = useState(1)
  const [documentoSelecionado, setDocumentoSelecionado] =
    useState<Documento | null>(null)

  // O dashboard é calculado no back com o mesmo recorte da lista. Só
  // jurisprudência entra na conta, então sem ela não há o que consultar.
  const periodoInvalido = Boolean(dataDe && dataAte && dataDe > dataAte)
  const podeConsultarDashboard = pesquisou && !carregando && !erro && jurisprudenciaDisponivel
    && filtros.jurisprudencia && !periodoInvalido
  const dadosDashboard = useDashboard(
    podeConsultarDashboard
      ? {
          termo: consultaPesquisada,
          fontes: fontesPesquisadas,
          tribunal: tribunal === TODOS_OS_TRIBUNAIS ? null : tribunal,
          dataDe,
          dataAte,
          ...selecao,
          ...(resultadoSimilar ? { idsDecisoes: documentos
            .filter(doc => doc.type === 'jurisprudencia' && noRecorteBase(doc, filtros, fontesPesquisadas, tribunal, dataDe, dataAte))
            .map(doc => doc.id) } : {}),
        }
      : null,
  )
  const dashboard = {
    ...dadosDashboard,
    carregando: carregando || dadosDashboard.carregando,
    erro: filtros.jurisprudencia && (erro || !jurisprudenciaDisponivel)
      ? 'Não foi possível carregar as decisões da pesquisa para montar o dashboard.'
      : dadosDashboard.erro,
    dados: filtros.jurisprudencia && !jurisprudenciaDisponivel ? null : dadosDashboard.dados,
  }
  const indicadores = dashboard.dados?.indicadores

  const buscar = useCallback(async () => {
    if (contexto.processando) return
    if (!query.trim() && !contexto.documento?.texto.trim()) {
      setErroValidacao('Informe a descrição do caso ou anexe um documento para realizar a pesquisa.')
      return
    }

    // Pesquisar não espera a carga em andamento: ela é cancelada e só o
    // resultado desta pesquisa chega à tela.
    cargaRef.current?.abort()
    const carga = new AbortController()
    cargaRef.current = carga

    // Com todas marcadas (ou sem a lista de fontes) não há o que filtrar.
    const marcadas = fontesCadastradas.fontes
      .map((fonte) => fonte.sigla)
      .filter((sigla) => !fontesDesmarcadas.includes(sigla))
    const fontes = marcadas.length < fontesCadastradas.fontes.length ? marcadas : []

    setErroValidacao(null)
    setPesquisou(true)
    setErroExportacao(null)
    setExportacaoConcluida(false)
    setCarregando(true)
    setErro(null)
    setPaginaAtual(1)
    setDocumentoSelecionado(null)
    try {
      if (buscaSimilar) {
        const response = await buscarSimilares<ApiSummary>(query.trim(), contexto.documento?.texto, carga.signal)
        if (carga.signal.aborted) return
        const tipos: Record<string, DocType> = { decisoes: 'jurisprudencia', precedentes: 'precedente', doutrina: 'doutrina' }
        setDocumentos(response.itens.map(item => ({ ...toDocumento(tipos[item.documento.categoria], item.documento), trechoSimilar: item.trecho, similaridade: { percentual: item.percentual, secao: item.secao, justificativa: item.justificativa } })))
        setTermoPesquisado(query.trim())
        setFontesPesquisadas(fontes)
        setJurisprudenciaDisponivel(true)
        setConsultaPesquisada('')
        setDocumentoUsado(contexto.documento?.nome ?? null)
        setTextoDocumentoPesquisado(contexto.documento?.texto ?? null)
        setResultadoSimilar(true)
        setOrdenacao('relevancia')
        setNotaSimilar(`Até ${response.limite} documentos mais semelhantes. Os filtros se aplicam a esse conjunto.${response.pendentes > 0 ? ' O acervo continua sendo preparado; novos resultados podem aparecer nas próximas pesquisas.' : ''}`)
        return
      }
      const consulta = contexto.documento
        ? await prepareSearchContext(query.trim(), contexto.documento.texto, carga.signal)
        : query.trim()
      if (carga.signal.aborted) return
      const resultados = await carregarDocumentos(consulta, fontes, carga.signal)
      if (carga.signal.aborted) return
      setTermoPesquisado(query.trim())
      setFontesPesquisadas(fontes)
      setConsultaPesquisada(consulta)
      setDocumentoUsado(contexto.documento?.nome ?? null)
      setResultadoSimilar(false)
      setNotaSimilar(null)
      setOrdenacao(current => current === 'relevancia' ? 'mais-recentes' : current)
      setDocumentos(resultados.documentos)
      setJurisprudenciaDisponivel(resultados.jurisprudenciaDisponivel)
    } catch (error) {
      if (!carga.signal.aborted) {
        setErro((contexto.documento || buscaSimilar) && error instanceof Error
          ? error instanceof TypeError ? 'Não foi possível preparar a pesquisa com o documento. Verifique a conexão e tente novamente.' : error.message
          : ERRO_CARREGAMENTO)
        setDocumentos([])
      }
    } finally {
      if (!carga.signal.aborted) {
        setCarregando(false)
        setPesquisasConcluidas((total) => total + 1)
      }
    }
  }, [query, contexto.documento, contexto.processando, buscaSimilar, fontesCadastradas.fontes, fontesDesmarcadas])

  // Depois de cada pesquisa, desce com suavidade até o título "Resultados da
  // pesquisa" (que também aparece com lista vazia ou erro), logo abaixo da barra fixa.
  useEffect(() => {
    if (!pesquisasConcluidas) return
    const alvo = resultadosRef.current?.querySelector<HTMLElement>('.results-header')
    if (!alvo) return

    return rolarSuavementeAte(() => {
      const alturaBarra = faixaRef.current?.offsetHeight ?? 0
      return window.scrollY + alvo.getBoundingClientRect().top - alturaBarra - 16
    })
  }, [pesquisasConcluidas])

  // Desmarcar a última fonte marcada é ignorado (o checkbox dela também fica travado).
  function alternarFonte(sigla: string) {
    setFontesDesmarcadas((desmarcadas) => {
      if (desmarcadas.includes(sigla)) {
        return desmarcadas.filter((item) => item !== sigla)
      }
      const restantes = fontesCadastradas.fontes.filter(
        (fonte) => fonte.sigla !== sigla && !desmarcadas.includes(fonte.sigla),
      )
      return restantes.length ? [...desmarcadas, sigla] : desmarcadas
    })
  }

  // Ao sair da página, não deixa uma carga em andamento ocupando a rede.
  useEffect(() => () => cargaRef.current?.abort(), [])

  // Load only the search capability; documents are fetched after submission.
  useEffect(() => {
    const controller = new AbortController()
    apiFetch(`${API_BASE}/api/pesquisas/similaridade/status`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Similarity status unavailable')
        return await response.json() as SimilaridadeStatus
      })
      .then(status => {
        if (!controller.signal.aborted) {
          setSimilaridadeStatus(status)
          setBuscaSimilar(status.habilitada)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSimilaridadeStatus({ habilitada: false, indexados: 0, pendentes: 0 })
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!documentoSelecionado) return

    const overflowAnterior = document.body.style.overflow
    const fecharComEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDocumentoSelecionado(null)
    }

    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', fecharComEscape)

    return () => {
      document.body.style.overflow = overflowAnterior
      document.removeEventListener('keydown', fecharComEscape)
    }
  }, [documentoSelecionado])

  const tribunaisDisponiveis = useMemo(() => {
    const siglas = new Set(
      documentos.map((d) => d.tribunal).filter((t): t is string => Boolean(t)),
    )
    return Array.from(siglas).sort()
  }, [documentos])

  const resultados = useMemo(() => {
    const filtrados = documentos.filter((doc) => {
      if (!noRecorteBase(doc, filtros, fontesPesquisadas, tribunal, dataDe, dataAte)) return false

      // Resultado e órgão julgador só existem em decisões: com uma barra
      // selecionada, precedentes e doutrina saem da lista.
      if (selecao.resultado || selecao.orgaoJulgador) {
        if (doc.type !== 'jurisprudencia') return false
        if (selecao.resultado && doc.resultado !== selecao.resultado) return false
        if (
          selecao.orgaoJulgador &&
          orgaoDoGrafico(doc.orgaoJulgador) !== selecao.orgaoJulgador
        ) {
          return false
        }
      }

      return true
    })

    if (ordenacao === 'relevancia') return filtrados
    return filtrados.sort((a, b) => {
      const dataAValor = dataDoDocumento(a)
      const dataBValor = dataDoDocumento(b)
      const dataA = dataAValor ? new Date(dataAValor).getTime() : NaN
      const dataB = dataBValor ? new Date(dataBValor).getTime() : NaN
      const aSemData = Number.isNaN(dataA)
      const bSemData = Number.isNaN(dataB)

      if (aSemData || bSemData) {
        return Number(aSemData) - Number(bSemData)
      }

      return ordenacao === 'mais-recentes' ? dataB - dataA : dataA - dataB
    })
  }, [documentos, filtros, fontesPesquisadas, tribunal, dataDe, dataAte, selecao, ordenacao])

  async function exportarPdf(paginaDe: number, paginaAte: number) {
    if (carregando || exportando || erro || !resultados.length) return
    setErroExportacao(null)
    setExportacaoConcluida(false)
    const selecionados = resultados.slice((paginaDe - 1) * ITENS_POR_PAGINA, paginaAte * ITENS_POR_PAGINA)
    if (!Number.isInteger(paginaDe) || !Number.isInteger(paginaAte) || paginaDe < 1 || paginaDe > paginaAte || paginaAte > totalPaginas || !selecionados.length) return
    if (selecionados.length > 5000) {
      setErroExportacao('Selecione um intervalo com até 5.000 documentos por PDF.')
      return
    }
    setExportando(true)
    try {
      const response = await apiFetch(`${API_BASE}/api/pesquisas/exportacoes/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          termo: termoPesquisado,
          modoPesquisa: resultadoSimilar ? 'similaridade' : 'textual',
          ...(documentoUsado ? { documentoContexto: documentoUsado, consultaContextual: consultaPesquisada } : {}),
          categorias: (Object.keys(filtros) as DocType[])
            .filter((tipo) => filtros[tipo]).map((tipo) => CATEGORIA_POR_TIPO[tipo]),
          fonte: fontesPesquisadas.length ? fontesPesquisadas.join(', ') : null,
          tribunal: tribunal === TODOS_OS_TRIBUNAIS ? null : tribunal,
          dataDe: dataDe || null,
          dataAte: dataAte || null,
          ordenacao,
          intervaloPaginas: { de: paginaDe, ate: paginaAte, totalResultados: resultados.length, itensPorPagina: ITENS_POR_PAGINA },
          resultados: selecionados.map((documento) => ({
            categoria: CATEGORIA_POR_TIPO[documento.type], id: documento.id,
          })),
        }),
      })
      if (!response.ok) {
        if (response.status === 409) throw new Error('Um resultado não está mais disponível. Atualize a pesquisa e tente novamente.')
        if (response.status === 413) throw new Error('O relatório é muito grande. Refine os filtros e tente novamente.')
        if (response.status === 400) throw new Error('Confira os filtros e o período da pesquisa antes de exportar.')
        throw new Error('Não foi possível gerar o PDF. Tente novamente.')
      }
      const pdf = await response.blob()
      const signature = await pdf.slice(0, 5).text()
      if (!response.headers.get('Content-Type')?.includes('application/pdf') || signature !== '%PDF-') {
        throw new Error('O arquivo recebido não é um PDF válido. Tente novamente.')
      }
      const filename = response.headers.get('Content-Disposition')?.match(/filename="?(wikilaw-[\w.-]+\.pdf)"?/i)?.[1]
        ?? `wikilaw-pesquisa-${new Date().toISOString().slice(0, 10)}.pdf`
      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setModalExportacao(false)
      setExportacaoConcluida(true)
    } catch (error) {
      setErroExportacao(error instanceof Error ? error.message : 'Não foi possível baixar o PDF. Tente novamente.')
    } finally {
      setExportando(false)
    }
  }

  const totalPaginas = Math.max(
    1,
    Math.ceil(resultados.length / ITENS_POR_PAGINA),
  )
  const paginaExibida = Math.min(paginaAtual, totalPaginas)
  const resultadosPaginados = resultados.slice(
    (paginaExibida - 1) * ITENS_POR_PAGINA,
    paginaExibida * ITENS_POR_PAGINA,
  )
  // A análise com IA fica vinculada à pesquisa ativa: vão os resultados na ordem exibida e
  // a descrição da pesquisa (modo, filtros, ordenação e recorte dos gráficos). Mudar
  // qualquer um deles muda a pesquisa ativa e descarta a análise anterior.
  const referenciasAnalise = useMemo(
    () => resultados.slice(0, MAX_RESULTADOS_ANALISE)
      .map((doc) => ({ categoria: CATEGORIA_POR_TIPO[doc.type], id: doc.id })),
    [resultados],
  )
  const pesquisaAnalise = useMemo<PesquisaAtiva>(() => ({
    modo: resultadoSimilar ? 'similaridade' : 'textual',
    consultaContextual: documentoUsado ? consultaPesquisada || null : null,
    documentoContexto: documentoUsado,
    categorias: (Object.keys(filtros) as DocType[])
      .filter((tipo) => filtros[tipo]).map((tipo) => CATEGORIA_POR_TIPO[tipo]),
    fontes: fontesPesquisadas,
    tribunal: tribunal === TODOS_OS_TRIBUNAIS ? null : tribunal,
    dataDe: dataDe || null,
    dataAte: dataAte || null,
    ordenacao,
    resultadoDecisao: selecao.resultado,
    orgaoJulgador: selecao.orgaoJulgador,
    totalResultados: resultados.length,
  }), [resultadoSimilar, documentoUsado, consultaPesquisada, filtros, fontesPesquisadas, tribunal, dataDe, dataAte,
    ordenacao, selecao, resultados.length])
  const chaveAnalise = `${termoPesquisado}|${JSON.stringify(pesquisaAnalise)}|`
    + referenciasAnalise.map((ref) => `${ref.categoria}:${ref.id}`).join(',')

  function voltarParaPrimeiraPagina() {
    setPaginaAtual(1)
    setDocumentoSelecionado(null)
    setErroExportacao(null)
    setExportacaoConcluida(false)
  }

  function toggleFiltro(type: DocType) {
    // Sem jurisprudência os gráficos ficam vazios, então a seleção neles perde o sentido.
    if (type === 'jurisprudencia' && filtros.jurisprudencia) {
      setSelecao(SEM_SELECAO)
    }
    setFiltros((prev) => ({ ...prev, [type]: !prev[type] }))
    voltarParaPrimeiraPagina()
  }

  // Clicar na barra selecionada desfaz o filtro. "Outros" agrupa vários órgãos
  // e barra vazia não traria resultado, então nenhuma das duas é selecionável.
  function alternarSelecao(grafico: keyof SelecaoGraficos, item: DistribuicaoItem) {
    if (selecao[grafico] === item.categoria) {
      limparSelecao(grafico)
    } else if (item.categoria !== OUTROS && item.quantidade > 0) {
      setSelecao((prev) => ({ ...prev, [grafico]: item.categoria }))
      voltarParaPrimeiraPagina()
    }
  }

  function limparSelecao(grafico: keyof SelecaoGraficos) {
    setSelecao((prev) => ({ ...prev, [grafico]: null }))
    voltarParaPrimeiraPagina()
  }

  async function restaurarFontes() {
    setFontesDesmarcadas([])
    if (!fontesPesquisadas.length) return
    if (resultadoSimilar) {
      // A busca semântica já carregou os candidatos de todas as fontes.
      setFontesPesquisadas([])
      return
    }

    cargaRef.current?.abort()
    const carga = new AbortController()
    cargaRef.current = carga
    setCarregando(true)
    setErro(null)
    try {
      const resultados = await carregarDocumentos(consultaPesquisada, [], carga.signal)
      if (carga.signal.aborted) return
      setDocumentos(resultados.documentos)
      setJurisprudenciaDisponivel(resultados.jurisprudenciaDisponivel)
      setFontesPesquisadas([])
    } catch {
      if (!carga.signal.aborted) {
        setDocumentos([])
        setErro(ERRO_CARREGAMENTO)
      }
    } finally {
      if (!carga.signal.aborted) setCarregando(false)
    }
  }

  function limparFiltros() {
    setFiltros(TODOS_OS_TIPOS)
    setTribunal(TODOS_OS_TRIBUNAIS)
    setDataDe('')
    setDataAte('')
    setSelecao(SEM_SELECAO)
    void restaurarFontes()
    voltarParaPrimeiraPagina()
  }

  // Resumo do que está filtrando a lista, visível mesmo com o painel fechado.
  const filtrosAtivos: FiltroAtivo[] = []
  const tiposMarcados = (Object.keys(filtros) as DocType[]).filter((tipo) => filtros[tipo])
  // Só a pesquisa por similaridade pode ser acompanhada: as novidades vêm da busca com IA.
  const pesquisaAtual = {
    descricao: termoPesquisado,
    fatos: textoDocumentoPesquisado,
    documento: documentoUsado,
    categorias: tiposMarcados.map((tipo) => CATEGORIA_POR_TIPO[tipo]),
  }
  const acompanhandoPesquisaAtual = acompanhamentos.estaAcompanhando(pesquisaAtual)

  async function acompanharPesquisaAtual() {
    setErroAcompanhamento(null)
    try {
      await acompanhamentos.acompanhar(pesquisaAtual)
    } catch (falha) {
      setErroAcompanhamento(falha instanceof Error ? falha.message : 'Não foi possível acompanhar a pesquisa.')
    }
  }
  if (tiposMarcados.length < Object.keys(filtros).length) {
    filtrosAtivos.push({
      chave: 'tipos',
      rotulo: tiposMarcados.length
        ? `Tipo: ${tiposMarcados.map((tipo) => ROTULO_POR_TIPO[tipo]).join(', ')}`
        : 'Nenhum tipo',
      remover: () => setFiltros(TODOS_OS_TIPOS),
    })
  }
  if (tribunal !== TODOS_OS_TRIBUNAIS) {
    filtrosAtivos.push({
      chave: 'tribunal',
      rotulo: `Tribunal: ${tribunal}`,
      remover: () => setTribunal(TODOS_OS_TRIBUNAIS),
    })
  }
  if (dataDe) {
    filtrosAtivos.push({ chave: 'dataDe', rotulo: `De ${formatarDataCurta(dataDe)}`, remover: () => setDataDe('') })
  }
  if (dataAte) {
    filtrosAtivos.push({ chave: 'dataAte', rotulo: `Até ${formatarDataCurta(dataAte)}`, remover: () => setDataAte('') })
  }
  if (fontesPesquisadas.length > 0) {
    filtrosAtivos.push({
      chave: 'fontes',
      rotulo: `Fontes: ${fontesPesquisadas.join(', ')}`,
      remover: () => { void restaurarFontes() },
    })
  }
  if (selecao.resultado) {
    filtrosAtivos.push({
      chave: 'resultado',
      rotulo: `Resultado: ${selecao.resultado}`,
      remover: () => setSelecao((prev) => ({ ...prev, resultado: null })),
    })
  }
  if (selecao.orgaoJulgador) {
    filtrosAtivos.push({
      chave: 'orgaoJulgador',
      rotulo: `Órgão: ${selecao.orgaoJulgador}`,
      remover: () => setSelecao((prev) => ({ ...prev, orgaoJulgador: null })),
    })
  }

  // Sobe com suavidade até a busca do hero, com o painel de filtros aberto logo abaixo.
  function abrirFiltrosNoHero() {
    setFiltrosAbertos(true)
    rolarSuavementeAte(() => {
      const busca = buscaDestaqueRef.current
      if (!busca) return 0
      return Math.max(0, window.scrollY + busca.getBoundingClientRect().top - 24)
    })
  }

  // As fontes editadas no formulário só entram no recorte ao pesquisar.
  const fontesPendentes = fontesDesmarcadas.length > 0 && fontesPesquisadas.length === 0
  const totalFiltros = filtrosAtivos.length + Number(fontesPendentes)

  // A mesma busca aparece no hero e na barra fixa (as duas compartilham o
  // texto digitado); os ids mudam para não repetir no DOM durante a transição.
  const formularioBusca = (origem: 'destaque' | 'barra') => (
    <form
      className="search-form"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        void buscar()
      }}
    >
      <div className="search-box">
        <input
          type="text"
          maxLength={300}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            if (erroValidacao) setErroValidacao(null)
          }}
          aria-label="Descrição do caso"
          aria-invalid={Boolean(erroValidacao && !contexto.documento?.texto.trim())}
          aria-describedby={erroValidacao && !contexto.documento?.texto.trim() ? `search-error-${origem}` : undefined}
          placeholder="Ex.: dano moral por negativação indevida do nome do consumidor..."
        />
        {/* Fica habilitado durante a carga: uma nova pesquisa substitui a anterior. */}
        <button type="submit" aria-busy={carregando} disabled={contexto.processando}>
          {carregando ? 'PESQUISANDO...' : 'PESQUISAR'}
        </button>
      </div>
      {erroValidacao && !contexto.documento?.texto.trim() && (
        <p id={`search-error-${origem}`} className="search-error" role="alert">
          {erroValidacao}
        </p>
      )}
      <CaseDocumentUpload context={contexto} compact={origem === 'barra'} onInspect={() => {
        const preview = buscaDestaqueRef.current?.querySelector<HTMLDetailsElement>('.case-document-preview')
        if (preview) preview.open = true
        window.scrollTo({ top: 0 })
      }} />
      {similaridadeStatus?.habilitada && <div className="search-mode" role="group" aria-label="Tipo de pesquisa">
        <label><input type="radio" name={`search-mode-${origem}`} checked={buscaSimilar} onChange={() => setBuscaSimilar(true)} /> Similaridade</label>
        <label><input type="radio" name={`search-mode-${origem}`} checked={!buscaSimilar} onChange={() => setBuscaSimilar(false)} /> Palavras-chave</label>
      </div>}
    </form>
  )

  return (
    <>
      {/* Cabeçalho e hero ocupam a primeira tela inteira: ao entrar só se vê a busca. */}
      <div className="abertura">
        <header className="header">
          <div className="brand">
            <div className="brand-mark">W</div>
            <div className="brand-text">
              <div className="name">Wikilaw</div>
              <div className="tag">PESQUISA JURÍDICA</div>
            </div>
          </div>
          <div className="account-actions">
            <ThemeToggle />
            <div className="account-name">
              <strong>{user.login}</strong>
              <span>{user.perfil === 'ADMIN' ? 'Administrador' : 'Usuário'}</span>
            </div>
            {user.perfil === 'ADMIN' && (
              <button
                type="button"
                className="settings-button"
                onClick={onOpenAdmin}
                aria-label="Abrir gestão de usuários"
                title="Gestão de usuários"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" />
                  <path d="m19.4 15 .1.1 1.2 2.1-2.5 2.5-2.1-1.2-.1-.1c-.6.3-1.2.6-1.9.8V21h-3.5v-2.4c-.7-.2-1.3-.5-1.9-.8l-.1.1-2.1 1.2-2.5-2.5 1.2-2.1.1-.1a8 8 0 0 1-.8-1.9H3V9h2.4c.2-.7.5-1.3.8-1.9l-.1-.1-1.2-2.1 2.5-2.5 2.1 1.2.1.1c.6-.3 1.2-.6 1.9-.8V1h3.5v2.4c.7.2 1.3.5 1.9.8l.1-.1 2.1-1.2 2.5 2.5-1.2 2.1-.1.1c.3.6.6 1.2.8 1.9H23V13h-2.4c-.2.7-.5 1.4-.8 2Z" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className="logout-button acompanhamentos-botao"
              onClick={() => setAcompanhamentosAbertos(true)}
              aria-haspopup="dialog"
            >
              Acompanhamentos
              {acompanhamentos.totalNovidades > 0 && (
                <span className="acompanhamentos-badge" aria-label={`${acompanhamentos.totalNovidades} novidades`}>
                  {acompanhamentos.totalNovidades}
                </span>
              )}
            </button>
            <button type="button" className="logout-button" onClick={onLogout}>Sair</button>
          </div>
        </header>

        <section className={'hero' + (filtrosAbertos ? ' filtros-abertos' : '')}>
          <div className="hero-rule" />
          <h1>
            Descreva o seu caso.{' '}
            <em>
              Nós
              <br />
              encontramos o direito.
            </em>
          </h1>
          <p>
            Pesquisa em linguagem natural entre jurisprudências, precedentes e
            doutrinas dos principais tribunais do país.
          </p>
          {/* Já encaixada na barra, esta cópia está fora da tela: sai do foco e
              dos leitores de tela para não haver duas buscas ativas. */}
          <div
            className="busca-destaque"
            ref={buscaDestaqueRef}
            inert={encaixe === 'barra'}
          >
            {formularioBusca('destaque')}
            <div className="filtros-hero">
              <button
                type="button"
                className="filters-toggle"
                aria-expanded={filtrosAbertos}
                aria-controls="painel-filtros"
                onClick={() => setFiltrosAbertos((aberto) => !aberto)}
              >
                <span aria-hidden="true">▤</span> <span className="rotulo-filtros">Filtros</span>
                {totalFiltros > 0 && <span className="filters-count">{totalFiltros}</span>}
                <span className="chevron" aria-hidden="true">▾</span>
              </button>
            </div>
            {/* Sempre montado para a altura animar de 0 até o conteúdo; fechado,
                sai do foco e dos leitores de tela. */}
            <div id="painel-filtros" className="painel-filtros" data-aberto={filtrosAbertos || undefined}>
              <div className="painel-filtros-conteudo" inert={!filtrosAbertos}>
                <div className="filters">
                  <FiltroFontes
                    fontes={fontesCadastradas.fontes}
                    desmarcadas={fontesDesmarcadas}
                    carregando={fontesCadastradas.carregando}
                    erro={fontesCadastradas.erro}
                    onAlternar={alternarFonte}
                  />

                  <fieldset className="group doc-types">
                    <legend className="group-label">TIPO DE DOCUMENTO</legend>
                    <div className="check-row">
                      {(Object.keys(ROTULO_POR_TIPO) as DocType[]).map((tipo) => (
                        <label className="check" key={tipo}>
                          <input
                            type="checkbox"
                            checked={filtros[tipo]}
                            onChange={() => toggleFiltro(tipo)}
                          />
                          {ROTULO_POR_TIPO[tipo]}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <div className="group">
                    <label className="group-label" htmlFor="filtro-tribunal">TRIBUNAL</label>
                    <select
                      id="filtro-tribunal"
                      value={tribunal}
                      onChange={(e) => {
                        setTribunal(e.target.value)
                        voltarParaPrimeiraPagina()
                      }}
                    >
                      <option>{TODOS_OS_TRIBUNAIS}</option>
                      {tribunaisDisponiveis.map((sigla) => (
                        <option key={sigla}>{sigla}</option>
                      ))}
                    </select>
                  </div>

                  <fieldset className="group">
                    <legend className="group-label">PERÍODO</legend>
                    <div className="date-row">
                      <div>
                        <label htmlFor="filtro-data-de">De</label>
                        <input
                          id="filtro-data-de"
                          className="date-input"
                          type="date"
                          value={dataDe}
                          onChange={(e) => {
                            setDataDe(e.target.value)
                            voltarParaPrimeiraPagina()
                          }}
                        />
                      </div>
                      <div>
                        <label htmlFor="filtro-data-ate">Até</label>
                        <input
                          id="filtro-data-ate"
                          className="date-input"
                          type="date"
                          value={dataAte}
                          onChange={(e) => {
                            setDataAte(e.target.value)
                            voltarParaPrimeiraPagina()
                          }}
                        />
                      </div>
                    </div>
                  </fieldset>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Montada desde o início (os efeitos de rolagem dependem dela), mas só
          aparece quando a primeira pesquisa termina: enquanto ela roda, a
          tela inicial continua limpa. Nas seguintes, a lista anterior fica
          espiando abaixo do hero e convida a rolar. */}
      <div className="layout" hidden={!pesquisasConcluidas} data-similarity-enabled={similaridadeStatus?.habilitada ? 'true' : undefined}>
        <div className="barra-fixa" ref={faixaRef}>
          <section className="toolbar" aria-label="Busca e filtros">
            <div className="toolbar-row">
              {encaixe !== 'destaque' && (
                <div className="busca-encaixe" data-fase={encaixe}>
                  {formularioBusca('barra')}
                </div>
              )}
              {filtrosAtivos.length > 0 && (
                <ul className="active-filters" aria-label="Filtros ativos">
                  {filtrosAtivos.map((filtro) => (
                    <li key={filtro.chave}>
                      <button
                        type="button"
                        className="chip"
                        disabled={filtro.chave === 'fontes' && carregando}
                        aria-label={`Remover filtro ${filtro.rotulo}`}
                        onClick={() => {
                          filtro.remover()
                          voltarParaPrimeiraPagina()
                        }}
                      >
                        {filtro.rotulo}
                        <span aria-hidden="true"> ×</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {/* Fontes desmarcadas não viram chip, mas também são limpas por aqui. */}
              {totalFiltros > 0 && (
                <button type="button" className="clear-link" disabled={carregando} onClick={limparFiltros}>
                  Limpar filtros
                </button>
              )}

              {/* O painel fica no hero: este botão sobe até ele e o abre. */}
              <button
                type="button"
                className="filters-toggle"
                aria-label="Filtros: abrir o painel no topo da página"
                onClick={abrirFiltrosNoHero}
              >
                <span aria-hidden="true">▤</span> <span className="rotulo-filtros">Filtros</span>
                {totalFiltros > 0 && (
                  <span className="filters-count">{totalFiltros}</span>
                )}
                <span className="chevron" aria-hidden="true">▴</span>
              </button>
            </div>
          </section>
        </div>

        <div className="content">
          {/* Fica ao lado da lista (e acima dela em telas estreitas): clicar
              numa barra mostra o efeito na lista sem precisar rolar. */}
                    <aside className="panorama" aria-label="Panorama da pesquisa">
            <div className="sort-options escopo-painel" role="group" aria-label="O que o painel mostra">
              <button
                type="button"
                aria-pressed={escopo === 'pesquisa'}
                onClick={() => setEscopo('pesquisa')}
              >
                Pesquisa
              </button>
              <button
                type="button"
                aria-pressed={escopo === 'panorama'}
                onClick={() => setEscopo('panorama')}
              >
                Panorama do tribunal
              </button>
            </div>
                        <p className="escopo-atual" aria-live="polite">
              <span className="escopo-atual-rotulo">ESCOPO</span>
              <strong>
                {escopo === 'pesquisa'
                  ? termoPesquisado
                    ? `Pesquisa: “${termoPesquisado}”`
                    : 'Pesquisa: todos os documentos'
                  : tribunal !== TODOS_OS_TRIBUNAIS
                    ? `Panorama geral do ${tribunal}`
                    : 'Panorama geral: nenhum tribunal selecionado'}
              </strong>
            </p>
            {escopo === 'pesquisa' ? (
              <>
                {!erro && !carregando && indicadores && (
                  <section className="indicadores" aria-label="Indicadores da pesquisa">
                    <div className="indicador">
                      <span className="indicador-label">ADERÊNCIA</span>
                      <strong className="indicador-valor">
                        {indicadores.aderencia === null
                          ? '—'
                          : `${indicadores.aderencia}%`}
                      </strong>
                      <span className="indicador-detalhe">
                        {indicadores.classificadas
                          ? `${indicadores.favoraveis} de ${indicadores.classificadas} decisões favoráveis ao recurso`
                          : 'Nenhuma decisão com resultado identificado'}
                      </span>
                    </div>
                    <div className="indicador">
                      <span className="indicador-label">DECISÕES ANALISADAS</span>
                      <strong className="indicador-valor">
                        {indicadores.totalDecisoes}
                      </strong>
                      <span className="indicador-detalhe">
                        {indicadores.classificadas} com resultado identificado
                      </span>
                    </div>
                  </section>
                )}
                <GraficoDashboard
                  titulo="Resultado dos recursos"
                  dados={dashboard.dados?.distribuicaoMerito}
                  carregando={dashboard.carregando}
                  erro={dashboard.erro}
                  selecionada={selecao.resultado}
                  onSelecionar={(item) => alternarSelecao('resultado', item)}
                  onLimparSelecao={() => limparSelecao('resultado')}
                />
                <GraficoDashboard
                  titulo="Decisões por órgão julgador"
                  dados={dashboard.dados?.distribuicaoCamaraTurma}
                  carregando={dashboard.carregando}
                  erro={dashboard.erro}
                  horizontal
                  selecionada={selecao.orgaoJulgador}
                  onSelecionar={(item) => alternarSelecao('orgaoJulgador', item)}
                  onLimparSelecao={() => limparSelecao('orgaoJulgador')}
                />
                <GraficoDashboard
                  titulo="Evolução Temporal da Tese"
                  dados={dashboard.dados?.evolucaoAnual}
                  carregando={dashboard.carregando}
                  erro={dashboard.erro}
                />
              </>
            ) : (
              <PanoramaTribunal
                tribunal={tribunal === TODOS_OS_TRIBUNAIS ? null : tribunal}
              />
            )}
          </aside>

          <main className="results" ref={resultadosRef}>
            <div className="results-header">
              <div className="results-summary">
                <h2>Resultados da pesquisa</h2>
                <span className="results-count">
                  {carregando
                    ? 'Buscando...'
                    : `${resultados.length} documentos encontrados · Página ${paginaExibida} de ${totalPaginas}`}
                </span>
              </div>
              <div className="results-actions" role="group" aria-label="Ações dos resultados">
                <div className="sort-control" role="group" aria-label={resultadoSimilar ? 'Ordenar resultados' : 'Ordenar resultados por data de publicação'}>
                  <span className="sort-label">{resultadoSimilar ? 'ORDENAR RESULTADOS' : 'ORDENAR POR DATA'}</span>
                  <div className="sort-options">
                    {resultadoSimilar && <button type="button" aria-pressed={ordenacao === 'relevancia'}
                      onClick={() => { setOrdenacao('relevancia'); voltarParaPrimeiraPagina() }}>Mais semelhantes</button>}
                    <button
                      type="button"
                      aria-pressed={ordenacao === 'mais-recentes'}
                      onClick={() => {
                        setOrdenacao('mais-recentes')
                        voltarParaPrimeiraPagina()
                      }}
                    >
                      Mais recentes
                    </button>
                    <button
                      type="button"
                      aria-pressed={ordenacao === 'mais-antigos'}
                      onClick={() => {
                        setOrdenacao('mais-antigos')
                        voltarParaPrimeiraPagina()
                      }}
                    >
                      Mais antigos
                    </button>
                  </div>
                </div>
                {resultadoSimilar && (
                  <button
                    type="button"
                    className="acompanhar-btn"
                    disabled={carregando || Boolean(erro) || acompanhandoPesquisaAtual}
                    onClick={() => void acompanharPesquisaAtual()}
                  >
                    {acompanhandoPesquisaAtual ? 'Acompanhando ✓' : 'Acompanhar esta pesquisa'}
                  </button>
                )}
                <button
                  type="button"
                  className="export-pdf-btn"
                  ref={botaoExportar}
                  disabled={carregando || exportando || Boolean(erro) || resultados.length === 0}
                  onClick={() => { setErroExportacao(null); setExportacaoConcluida(false); setModalExportacao(true) }}
                  aria-haspopup="dialog"
                >
                  Exportar PDF
                </button>
              </div>
            </div>

            {erroExportacao && !modalExportacao && <p className="export-message export-error" role="alert">{erroExportacao}</p>}
            {exportacaoConcluida && <p className="export-message" role="status">PDF gerado. O download foi iniciado.</p>}
            {erroAcompanhamento && <p className="export-message export-error" role="alert">{erroAcompanhamento}</p>}

            {erro && <div className="empty">{erro}</div>}
            {notaSimilar && !erro && !carregando && <p className="similarity-notice" role="status">{notaSimilar}</p>}

            {documentoUsado && !carregando && !erro && <p className="case-document-applied">Contexto utilizado: <strong>{documentoUsado}</strong></p>}
            {pesquisou && !erro && !carregando && resultados.length > 0 && (
              <AnaliseIaPanel
                key={chaveAnalise}
                resultados={referenciasAnalise}
                pesquisa={pesquisaAnalise}
                termo={termoPesquisado || consultaPesquisada}
                onAbrirDocumento={(ref) => {
                  const doc = resultados.find((d) => d.id === ref.id && CATEGORIA_POR_TIPO[d.type] === ref.categoria)
                  if (doc) setDocumentoSelecionado(doc)
                }}
              />
            )}
            {!erro && !carregando && resultados.length === 0 && (
              <div className="empty">
                {similaridadeStatus?.habilitada && !pesquisou
                  ? 'Descreva seu caso ou anexe um documento para encontrar conteúdos semelhantes.'
                  : 'Nenhum documento encontrado com os filtros selecionados.'}
              </div>
            )}

            {!erro &&
              resultadosPaginados.map((doc) => {
                const chave = `${doc.type}-${doc.id}`
                const similaridade = doc.similaridade
                const baixaSimilaridade =
                  similaridade !== undefined && similaridade.percentual < LIMITE_BAIXA_SIMILARIDADE

                return (
                  <article
                    className={'card' + (baixaSimilaridade ? ' baixa-similaridade' : '')}
                    key={chave}
                  >
                    <div className="card-top">
                      <span
                        className={
                          'badge' +
                          (doc.type === 'precedente' ? ' precedente' : '') +
                          (doc.type === 'doutrina' ? ' doutrina' : '')
                        }
                      >
                        {doc.badge}
                      </span>
                      <span className="proc-num">{doc.fonte}</span>
                      {similaridade && (
                        <span className="similaridade-selo">{similaridade.percentual}% similar</span>
                      )}
                    </div>
                    {baixaSimilaridade && (
                      <p className="aviso-baixa-similaridade">Baixa similaridade com o caso descrito</p>
                    )}
                    <h3>{doc.title}</h3>
                    {doc.trechoSimilar && (
                      <div className="trecho-similar">
                        {similaridade && (
                          <>
                            <span className="trecho-similar-secao">
                              {ROTULO_POR_SECAO[similaridade.secao] ?? 'Conteúdo'}
                            </span>
                            <p className="trecho-similar-justificativa">{similaridade.justificativa}</p>
                          </>
                        )}
                        <blockquote>{doc.trechoSimilar}</blockquote>
                      </div>
                    )}
                    {doc.type === 'jurisprudencia' && (
                      <div className="decision-highlight">
                        <span className="decision-label">DECISÃO</span>
                        <strong>
                          {doc.decisao ?? 'Decisão não informada pela fonte.'}
                        </strong>
                      </div>
                    )}
                    <div className="document-content">
                      <h4>Ementa</h4>
                      <p className="ementa">{doc.text}</p>
                    </div>
                    <button
                      type="button"
                      className="details-toggle"
                      aria-haspopup="dialog"
                      onClick={() => setDocumentoSelecionado(doc)}
                    >
                      VER DETALHES
                    </button>
                    <div className="card-bottom">
                      <div className="card-meta">
                        <span>
                          ⚖{' '}
                          {[doc.tribunal, doc.orgaoJulgador]
                            .filter(Boolean)
                            .join(' — ') || doc.fonte}
                        </span>
                        <span>🗓 {formatarData(dataDoDocumento(doc))}</span>
                      </div>
                      <AcessoFonte url={doc.urlOriginal} className="source-link" />
                    </div>
                  </article>
                )
              })}

            {!erro && !carregando && totalPaginas > 1 && (
              <div
                className="pagination"
                role="navigation"
                aria-label="Páginas de resultados"
              >
                <button
                  type="button"
                  disabled={paginaExibida === 1}
                  onClick={() => {
                    setPaginaAtual((pagina) => Math.max(1, pagina - 1))
                    setDocumentoSelecionado(null)
                  }}
                >
                  ANTERIOR
                </button>
                {paginasVisiveis(paginaExibida, totalPaginas).map((pagina, index) =>
                  pagina === RETICENCIAS ? (
                    <span
                      className="pagination-ellipsis"
                      aria-hidden="true"
                      key={`reticencias-${index}`}
                    >
                      {RETICENCIAS}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={pagina === paginaExibida ? 'active' : ''}
                      aria-current={pagina === paginaExibida ? 'page' : undefined}
                      key={pagina}
                      onClick={() => {
                        setPaginaAtual(pagina)
                        setDocumentoSelecionado(null)
                      }}
                    >
                      {pagina}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={paginaExibida === totalPaginas}
                  onClick={() => {
                    setPaginaAtual((pagina) =>
                      Math.min(totalPaginas, pagina + 1),
                    )
                    setDocumentoSelecionado(null)
                  }}
                >
                  PRÓXIMA
                </button>
              </div>
            )}
          </main>
        </div>
      </div>

      {acompanhamentosAbertos && (
        <AcompanhamentosDialog
          lista={acompanhamentos.lista}
          verificando={acompanhamentos.verificando}
          onVerificar={() => void acompanhamentos.verificar()}
          onMarcarComoVistas={acompanhamentos.marcarComoVistas}
          onDeixarDeAcompanhar={acompanhamentos.deixarDeAcompanhar}
          onClose={() => setAcompanhamentosAbertos(false)}
        />
      )}

      {modalExportacao && (
        <ExportPdfDialog
          totalResults={resultados.length}
          pageSize={ITENS_POR_PAGINA}
          pending={exportando}
          error={erroExportacao}
          returnFocusTo={botaoExportar}
          onClose={() => setModalExportacao(false)}
          onExport={(de, ate) => void exportarPdf(de, ate)}
        />
      )}

      {documentoSelecionado && (
        <div
          className="modal-overlay"
          role="presentation"
          onMouseDown={() => setDocumentoSelecionado(null)}
        >
          <section
            className="details-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              aria-label="Fechar detalhes"
              autoFocus
              onClick={() => setDocumentoSelecionado(null)}
            >
              ×
            </button>

            <div className="modal-heading">
              <span
                className={
                  'badge' +
                  (documentoSelecionado.type === 'precedente'
                    ? ' precedente'
                    : '') +
                  (documentoSelecionado.type === 'doutrina' ? ' doutrina' : '')
                }
              >
                {documentoSelecionado.badge}
              </span>
              <span className="proc-num">{documentoSelecionado.fonte}</span>
              <h2 id="modal-title">{documentoSelecionado.title}</h2>
            </div>

            <dl className="details-grid">
              {documentoSelecionado.tipoDocumento && (
                <div>
                  <dt>Tipo</dt>
                  <dd>{documentoSelecionado.tipoDocumento}</dd>
                </div>
              )}
              {documentoSelecionado.numeroProcessoOuTema && (
                <div>
                  <dt>
                    {documentoSelecionado.type === 'precedente'
                      ? 'Tema'
                      : 'Processo'}
                  </dt>
                  <dd>{documentoSelecionado.numeroProcessoOuTema}</dd>
                </div>
              )}
              <div>
                <dt>Fonte</dt>
                <dd>{documentoSelecionado.fonte}</dd>
              </div>
              {documentoSelecionado.tribunal && (
                <div>
                  <dt>Tribunal</dt>
                  <dd>{documentoSelecionado.tribunal}</dd>
                </div>
              )}
              {documentoSelecionado.orgaoJulgador && (
                <div>
                  <dt>Órgão julgador</dt>
                  <dd>{documentoSelecionado.orgaoJulgador}</dd>
                </div>
              )}
              {documentoSelecionado.autoresOuRelator && (
                <div>
                  <dt>
                    {documentoSelecionado.type === 'doutrina'
                      ? 'Autores'
                      : 'Relator'}
                  </dt>
                  <dd>{documentoSelecionado.autoresOuRelator}</dd>
                </div>
              )}
              {documentoSelecionado.dataJulgamento && (
                <div>
                  <dt>Data do julgamento</dt>
                  <dd>{formatarData(documentoSelecionado.dataJulgamento)}</dd>
                </div>
              )}
              <div>
                <dt>Data da publicação</dt>
                <dd>{formatarData(documentoSelecionado.dataPublicacao)}</dd>
              </div>
              {documentoSelecionado.dataOriginal && (
                <div>
                  <dt>Data informada pela fonte</dt>
                  <dd>{documentoSelecionado.dataOriginal}</dd>
                </div>
              )}
            </dl>

            {documentoSelecionado.type === 'jurisprudencia' && (
              <div className="modal-decision">
                <span className="decision-label">DECISÃO</span>
                <p>
                  {documentoSelecionado.decisao ??
                    'Decisão não informada pela fonte.'}
                </p>
              </div>
            )}

            <div className="modal-summary">
              <h3>Ementa</h3>
              <p>{documentoSelecionado.text}</p>
            </div>

            <footer className="modal-footer">
              <AcessoFonte
                url={documentoSelecionado.urlOriginal}
                className="source-button"
              />
            </footer>
          </section>
        </div>
      )}
    </>
  )
}

export default App
