import { BarChartDistribuicao } from './charts/BarChartDistribuicao'
import { IndicadoresDashboard } from './IndicadoresDashboard'
import { usePanoramaTribunal } from './hooks/usePanoramaTribunal'

// Panorama geral do tribunal selecionado nos filtros: todas as decisões dele,
// sem o termo da pesquisa, para comparar o caso com o comportamento do tribunal.
export function PanoramaTribunal({ tribunal }: { tribunal: string | null }) {
  const { dados, carregando, erro, tentarNovamente } = usePanoramaTribunal(tribunal)
  const merito = dados?.distribuicaoMerito ?? []
  const vazio = !merito.some((item) => item.quantidade > 0)

  return (
    <section className="panorama-tribunal" aria-label="Panorama geral do tribunal">
      <header className="panorama-tribunal-cabecalho">
        <span className="panorama-tribunal-rotulo">PANORAMA GERAL DO TRIBUNAL</span>
        {tribunal ? (
          <>
            <h2>{tribunal}</h2>
            <p>Todas as decisões do tribunal, sem o termo da pesquisa.</p>
          </>
        ) : (
          <p>Selecione um tribunal nos filtros para ver o panorama geral dele.</p>
        )}
      </header>

      {tribunal && (
        <IndicadoresDashboard
          rotulo="Indicadores do tribunal"
          indicadores={dados?.indicadores}
          carregando={carregando}
          erro={erro && 'Não foi possível carregar o panorama do tribunal.'}
          mensagemVazio="Nenhuma decisão encontrada neste tribunal."
          onTentarNovamente={tentarNovamente}
        />
      )}

      {tribunal && (
        <div className="chart-container">
          <h3>Decisões do tribunal por resultado</h3>
          {carregando ? (
            <p className="chart-loading">Carregando gráfico...</p>
          ) : erro ? (
            <p className="chart-error">Gráfico indisponível.</p>
          ) : vazio ? (
            <p className="chart-empty">Nenhuma decisão neste tribunal.</p>
          ) : (
            <BarChartDistribuicao data={merito} />
          )}
        </div>
      )}
    </section>
  )
}
