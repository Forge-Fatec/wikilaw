import type { Dashboard } from './hooks/useDashboard'

interface Props {
  rotulo: string
  indicadores: Dashboard['indicadores'] | undefined
  carregando: boolean
  erro: string | null
  mensagemVazio: string
  onTentarNovamente?: () => void
}

export function IndicadoresDashboard({
  rotulo, indicadores, carregando, erro, mensagemVazio, onTentarNovamente,
}: Props) {
  return (
    <section className="indicadores" aria-label={rotulo}>
      {carregando ? (
        <p className="dashboard-estado" role="status">Carregando indicadores...</p>
      ) : erro ? (
        <div className="dashboard-estado dashboard-estado-erro">
          <p role="alert">{erro}</p>
          {onTentarNovamente && (
            <button type="button" onClick={onTentarNovamente}>Tentar novamente</button>
          )}
        </div>
      ) : indicadores && (
        <>
          {indicadores.totalDecisoes === 0 && (
            <p className="dashboard-estado" role="status">{mensagemVazio}</p>
          )}
          <div className="indicador">
            <span className="indicador-label">ADERÊNCIA</span>
            <strong className="indicador-valor">
              {indicadores.aderencia === null ? '—' : `${indicadores.aderencia}%`}
            </strong>
            <span className="indicador-detalhe">
              {indicadores.classificadas
                ? `${indicadores.favoraveis} de ${indicadores.classificadas} decisões favoráveis ao recurso`
                : 'Nenhuma decisão com resultado identificado'}
            </span>
          </div>
          <div className="indicador">
            <span className="indicador-label">DECISÕES ANALISADAS</span>
            <strong className="indicador-valor">{indicadores.totalDecisoes}</strong>
            <span className="indicador-detalhe">
              {indicadores.classificadas} com resultado identificado
            </span>
          </div>
        </>
      )}
    </section>
  )
}
