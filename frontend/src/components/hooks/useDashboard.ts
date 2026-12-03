import { useEffect, useMemo, useState } from 'react'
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

const DASHBOARD_VAZIO: Dashboard = {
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
  consulta: { url: string; body: string | null; tentativa: number }
  dados: Dashboard | null
  erro: string | null
}

// Recorte null significa que nenhuma decisão entra na pesquisa (jurisprudência
// desmarcada), então não há o que consultar.
export function useDashboard(recorte: RecorteDashboard | null) {
  const url = recorte ? urlDoRecorte(recorte) : null
  const body = recorte?.idsDecisoes !== undefined ? JSON.stringify({
    idsDecisoes: recorte.idsDecisoes, resultado: recorte.resultado, orgaoJulgador: recorte.orgaoJulgador,
  }) : null
  const [tentativa, setTentativa] = useState(0)
  const consulta = useMemo(() => url ? { url, body, tentativa } : null, [url, body, tentativa])
  const [resposta, setResposta] = useState<Resposta | null>(null)
  const tentarNovamente = () => setTentativa((atual) => atual + 1)

  useEffect(() => {
    if (!consulta) return

    const { url, body } = consulta
    const controller = new AbortController()
    const { signal } = controller
    apiFetch(body ? `${API_BASE}/api/dashboard/resultados` : url, {
      signal,
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body } : {}),
    })
      .then((res) => {
        if (!res.ok) throw new Error(`Erro ao carregar o dashboard (status ${res.status})`)
        return res.json() as Promise<Dashboard>
      })
      .then((dados) => {
        if (!signal.aborted) setResposta({ consulta, dados, erro: null })
      })
      .catch(() => {
        if (!signal.aborted) setResposta({ consulta, dados: null, erro: ERRO_DASHBOARD })
      })

    return () => controller.abort()
  }, [consulta])

  if (!consulta) return { dados: DASHBOARD_VAZIO, carregando: false, erro: null, tentarNovamente }

  // Enquanto a resposta do recorte atual não chega, não reaproveita a anterior.
  const atual = resposta?.consulta === consulta ? resposta : null
  return {
    dados: atual?.dados ?? null,
    carregando: atual === null,
    erro: atual?.erro ?? null,
    tentarNovamente,
  }
}
