import { useEffect, useState } from 'react'
import { API_BASE } from '../../api'
import { apiFetch } from '../../auth'

export interface DistribuicaoItem {
  categoria: string
  quantidade: number
}

export interface Dashboard {
  indicadores: {
    totalDecisoes: number
    classificadas: number
    favoraveis: number
    // Percentual de 0 a 100; null quando nenhuma decisão tem resultado identificável.
    aderencia: number | null
  }
  distribuicaoMerito: DistribuicaoItem[]
  distribuicaoCamaraTurma: DistribuicaoItem[]
  distribuicaoTribunal: DistribuicaoItem[]
  evolucaoAnual: DistribuicaoItem[]
}

export interface RecorteDashboard {
  termo: string
  // Siglas das fontes pesquisadas; vazio = todas.
  fontes: string[]
  tribunal: string | null
  dataDe: string
  dataAte: string
  // Categorias selecionadas nos gráficos (rótulo da barra).
  resultado: string | null
  orgaoJulgador: string | null
  idsDecisoes?: number[]
}

// Mesmos rótulos que o back usa nas distribuições (DashboardService).
export const NAO_INFORMADO = 'Não informado'
export const OUTROS = 'Outros'

export const DASHBOARD_VAZIO: Dashboard = {
  indicadores: { totalDecisoes: 0, classificadas: 0, favoraveis: 0, aderencia: null },
  distribuicaoMerito: [],
  distribuicaoCamaraTurma: [],
  distribuicaoTribunal: [],
  evolucaoAnual: [],
}

const ERRO_DASHBOARD = 'Não foi possível carregar o dashboard da pesquisa.'

function urlDoRecorte(recorte: RecorteDashboard): string {
  const params = new URLSearchParams()
  if (recorte.termo.trim()) params.set('termo', recorte.termo.trim())
  recorte.fontes.forEach((sigla) => params.append('fonte', sigla))
  if (recorte.tribunal) params.set('tribunal', recorte.tribunal)
  if (recorte.dataDe) params.set('dataDe', recorte.dataDe)
  if (recorte.dataAte) params.set('dataAte', recorte.dataAte)
  if (recorte.resultado) params.set('resultado', recorte.resultado)
  if (recorte.orgaoJulgador) params.set('orgaoJulgador', recorte.orgaoJulgador)
  return `${API_BASE}/api/dashboard?${params}`
}

interface Resposta {
  chaveTentativa: string
  dados: Dashboard | null
  erro: string | null
}

// Tempo sem mudanças no recorte antes de consultar o back. Digitar o ano de uma
// data ou clicar em várias barras seguidas gera um recorte por passo; só o
// último é consultado.
export const ESPERA_DASHBOARD_MS = 250
// Respostas reaproveitadas ao voltar para um recorte já visto (desfazer o
// clique numa barra, alternar o panorama). O acervo muda no máximo uma vez ao
// dia, então alguns minutos não mostram dado desatualizado na prática.
const VALIDADE_CACHE_MS = 5 * 60 * 1000
const MAX_RECORTES_EM_CACHE = 30

interface Consulta {
  promessa: Promise<Dashboard>
  controle: AbortController
  // Quantos componentes aguardam esta consulta. Sem ninguém, ela é cancelada.
  interessados: number
}

const respostas = new Map<string, { dados: Dashboard; expiraEm: number }>()
const emAndamento = new Map<string, Consulta>()

function emCache(chave: string): Dashboard | null {
  const guardada = respostas.get(chave)
  if (!guardada) return null
  if (guardada.expiraEm < Date.now()) {
    respostas.delete(chave)
    return null
  }
  return guardada.dados
}

function guardar(chave: string, dados: Dashboard) {
  respostas.delete(chave)
  respostas.set(chave, { dados, expiraEm: Date.now() + VALIDADE_CACHE_MS })
  // Map mantém a ordem de inserção: o primeiro é o mais antigo.
  while (respostas.size > MAX_RECORTES_EM_CACHE) {
    respostas.delete(respostas.keys().next().value!)
  }
}

// O mesmo recorte pedido por dois componentes ao mesmo tempo (o dashboard e o
// panorama do tribunal, por exemplo) vira uma requisição só.
function consultar(chave: string, url: string, body: string | null) {
  let consulta = emAndamento.get(chave)
  if (!consulta) {
    const controle = new AbortController()
    const promessa = apiFetch(body ? `${API_BASE}/api/dashboard/resultados` : url, {
      signal: controle.signal,
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body } : {}),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`Erro ao carregar o dashboard (status ${res.status})`)
        return res.json() as Promise<Dashboard>
      })
      .then((dados) => {
        guardar(chave, dados)
        return dados
      })
      .finally(() => emAndamento.delete(chave))
    consulta = { promessa, controle, interessados: 0 }
    emAndamento.set(chave, consulta)
  }
  consulta.interessados++
  const atual = consulta
  return {
    promessa: atual.promessa,
    desistir() {
      atual.interessados--
      if (atual.interessados === 0) atual.controle.abort()
    },
  }
}

// Recorte null significa que nenhuma decisão entra na pesquisa (jurisprudência
// desmarcada), então não há o que consultar.
export function useDashboard(recorte: RecorteDashboard | null) {
  const url = recorte ? urlDoRecorte(recorte) : null
  const body = recorte?.idsDecisoes !== undefined ? JSON.stringify({
    idsDecisoes: recorte.idsDecisoes, resultado: recorte.resultado, orgaoJulgador: recorte.orgaoJulgador,
  }) : null
  const key = url && `${url}:${body ?? ''}`
  const [tentativa, setTentativa] = useState(0)
  // Uma nova tentativa invalida o erro local sem mudar a chave do cache compartilhado.
  const chaveTentativa = key && `${key}:${tentativa}`
  const [resposta, setResposta] = useState<Resposta | null>(null)
  const tentarNovamente = () => setTentativa((atual) => atual + 1)

  useEffect(() => {
    if (!url || !key || !chaveTentativa) return

    // Recorte já consultado: a renderização usa o cache, sem ir ao back.
    if (emCache(key)) return

    // Descarta respostas de um recorte que já mudou (filtro trocado no meio da consulta).
    let ativo = true
    let desistir: (() => void) | null = null
    const espera = setTimeout(() => {
      // Outro componente pode ter trazido este recorte durante a espera.
      const guardada = emCache(key)
      if (guardada) {
        setResposta({ chaveTentativa, dados: guardada, erro: null })
        return
      }
      const consulta = consultar(key, url, body)
      desistir = consulta.desistir
      consulta.promessa
        .then((dados) => {
          if (ativo) setResposta({ chaveTentativa, dados, erro: null })
        })
        .catch(() => {
          if (ativo) setResposta({ chaveTentativa, dados: null, erro: ERRO_DASHBOARD })
        })
    }, ESPERA_DASHBOARD_MS)

    return () => {
      ativo = false
      clearTimeout(espera)
      desistir?.()
    }
  }, [url, body, key, chaveTentativa])

  if (!key) return { dados: DASHBOARD_VAZIO, carregando: false, erro: null, tentarNovamente }

  // Enquanto a resposta do recorte atual não chega, não reaproveita a anterior.
  const atual = resposta?.chaveTentativa === chaveTentativa ? resposta : null
  const guardada = atual ? null : emCache(key)
  return {
    dados: atual?.dados ?? guardada,
    carregando: atual === null && guardada === null,
    erro: atual?.erro ?? null,
    tentarNovamente,
  }
}
