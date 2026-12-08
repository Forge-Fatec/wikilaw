import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dashboard, RecorteDashboard } from './useDashboard'

// O cache e as consultas em andamento ficam no módulo; cada teste importa uma cópia nova.
vi.mock('../../auth', () => ({ apiFetch: vi.fn() }))

const DADOS: Dashboard = {
  indicadores: { totalDecisoes: 2, classificadas: 2, favoraveis: 1, aderencia: 50 },
  distribuicaoMerito: [{ categoria: 'Provido', quantidade: 1 }],
  distribuicaoCamaraTurma: [],
  distribuicaoTribunal: [],
  evolucaoAnual: [],
}

const RECORTE: RecorteDashboard = {
  termo: 'dano moral', fontes: [], tribunal: null, dataDe: '', dataAte: '',
  resultado: null, orgaoJulgador: null,
}

const comData = (dataDe: string): RecorteDashboard => ({ ...RECORTE, dataDe })

async function carregar() {
  vi.resetModules()
  const { apiFetch } = await import('../../auth')
  const modulo = await import('./useDashboard')
  const fetchMock = vi.mocked(apiFetch)
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(DADOS), { status: 200 }))
  return { ...modulo, fetchMock }
}

// Avança o tempo e deixa as promessas da consulta terminarem.
async function esperar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('useDashboard', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sem recorte devolve o dashboard vazio e não consulta o back', async () => {
    const { useDashboard, DASHBOARD_VAZIO, fetchMock } = await carregar()
    const { result } = renderHook(() => useDashboard(null))
    await esperar(1000)
    expect(result.current).toMatchObject({ dados: DASHBOARD_VAZIO, carregando: false, erro: null })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('espera 250 ms sem mudanças antes de consultar e então mostra os dados', async () => {
    const { useDashboard, ESPERA_DASHBOARD_MS, fetchMock } = await carregar()
    const { result } = renderHook(() => useDashboard(RECORTE))
    expect(result.current.carregando).toBe(true)

    await esperar(ESPERA_DASHBOARD_MS - 1)
    expect(fetchMock).not.toHaveBeenCalled()

    await esperar(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/dashboard?termo=dano+moral')
    expect(result.current).toMatchObject({ dados: DADOS, carregando: false, erro: null })
  })

  it('mudanças seguidas no recorte geram uma consulta só, a do último valor', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const { rerender } = renderHook((recorte: RecorteDashboard) => useDashboard(recorte), {
      initialProps: comData('2020-01-01'),
    })
    for (const data of ['2021-01-01', '2022-01-01']) {
      await esperar(100)
      rerender(comData(data))
    }
    await esperar(1000)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('dataDe=2022-01-01')
  })

  it('voltar a um recorte já consultado usa a resposta guardada, sem nova consulta', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const { result, rerender } = renderHook((recorte: RecorteDashboard) => useDashboard(recorte), {
      initialProps: RECORTE,
    })
    await esperar(300)
    rerender(comData('2023-01-01'))
    await esperar(300)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    rerender(RECORTE)
    expect(result.current).toMatchObject({ dados: DADOS, carregando: false, erro: null })
    await esperar(1000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('consulta de novo um recorte guardado há mais de 5 minutos', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const primeiro = renderHook(() => useDashboard(RECORTE))
    await esperar(300)
    primeiro.unmount()

    await esperar(5 * 60 * 1000 + 1)
    renderHook(() => useDashboard(RECORTE))
    await esperar(300)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('dois componentes com o mesmo recorte compartilham uma consulta', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const a = renderHook(() => useDashboard(RECORTE))
    const b = renderHook(() => useDashboard(RECORTE))
    await esperar(300)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(a.result.current.dados).toEqual(DADOS)
    expect(b.result.current.dados).toEqual(DADOS)
  })

  it('usa a resposta que outro componente trouxe enquanto ainda esperava para consultar', async () => {
    const { useDashboard, fetchMock } = await carregar()
    renderHook(() => useDashboard(RECORTE))
    await esperar(100)
    const b = renderHook(() => useDashboard(RECORTE))
    await esperar(200) // a consulta do primeiro termina no meio da espera do segundo
    await esperar(300)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(b.result.current).toMatchObject({ dados: DADOS, carregando: false, erro: null })
  })

  it('trocar o recorte cancela a consulta que ainda não respondeu', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const sinais: AbortSignal[] = []
    fetchMock.mockImplementation((_url, init) => {
      sinais.push(init!.signal!)
      return new Promise(() => {}) // o back nunca responde
    })
    const { rerender } = renderHook((recorte: RecorteDashboard) => useDashboard(recorte), {
      initialProps: comData('2020-01-01'),
    })
    await esperar(300)
    expect(sinais[0].aborted).toBe(false)

    rerender(comData('2021-01-01'))
    expect(sinais[0].aborted).toBe(true)
  })

  it('só cancela a consulta compartilhada quando nenhum componente espera por ela', async () => {
    const { useDashboard, fetchMock } = await carregar()
    const sinais: AbortSignal[] = []
    fetchMock.mockImplementation((_url, init) => {
      sinais.push(init!.signal!)
      return new Promise(() => {})
    })
    const a = renderHook(() => useDashboard(RECORTE))
    const b = renderHook(() => useDashboard(RECORTE))
    await esperar(300)

    a.unmount()
    expect(sinais[0].aborted).toBe(false)
    b.unmount()
    expect(sinais[0].aborted).toBe(true)
  })

  it('mostra a mensagem de erro quando o back falha e não guarda a falha', async () => {
    const { useDashboard, fetchMock } = await carregar()
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    const primeiro = renderHook(() => useDashboard(RECORTE))
    await esperar(300)
    expect(primeiro.result.current).toMatchObject({
      dados: null, carregando: false, erro: 'Não foi possível carregar o dashboard da pesquisa.',
    })
    primeiro.unmount()

    const segundo = renderHook(() => useDashboard(RECORTE))
    await esperar(300)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(segundo.result.current.dados).toEqual(DADOS)
  })

  it('tenta novamente o mesmo recorte sem remontar o painel', async () => {
    const { useDashboard, ESPERA_DASHBOARD_MS, fetchMock } = await carregar()
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    const { result } = renderHook(() => useDashboard(comData('2023-01-01')))
    await esperar(ESPERA_DASHBOARD_MS)
    expect(result.current.erro).toBeTruthy()

    act(() => result.current.tentarNovamente())
    expect(result.current).toMatchObject({ dados: null, carregando: true, erro: null })
    await esperar(ESPERA_DASHBOARD_MS)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0])
    expect(result.current).toMatchObject({ dados: DADOS, carregando: false, erro: null })
  })

  it('com ids de decisões consulta /resultados por POST com a seleção dos gráficos', async () => {
    const { useDashboard, fetchMock } = await carregar()
    renderHook(() => useDashboard({ ...RECORTE, idsDecisoes: [3, 1], resultado: 'Provido' }))
    await esperar(300)

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('/api/dashboard/resultados')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ idsDecisoes: [3, 1], resultado: 'Provido', orgaoJulgador: null })
  })

  it('monta a URL com todos os filtros do recorte', async () => {
    const { useDashboard, fetchMock } = await carregar()
    renderHook(() => useDashboard({
      termo: '  plano de saúde ', fontes: ['STJ', 'TJDFT'], tribunal: 'TJSP',
      dataDe: '2020-01-01', dataAte: '2022-12-31', resultado: 'Desprovido', orgaoJulgador: '1ª Turma',
    }))
    await esperar(300)

    const params = new URL(String(fetchMock.mock.calls[0][0]), 'http://x').searchParams
    expect(params.get('termo')).toBe('plano de saúde')
    expect(params.getAll('fonte')).toEqual(['STJ', 'TJDFT'])
    expect(params.get('tribunal')).toBe('TJSP')
    expect(params.get('dataDe')).toBe('2020-01-01')
    expect(params.get('dataAte')).toBe('2022-12-31')
    expect(params.get('resultado')).toBe('Desprovido')
    expect(params.get('orgaoJulgador')).toBe('1ª Turma')
  })
})
