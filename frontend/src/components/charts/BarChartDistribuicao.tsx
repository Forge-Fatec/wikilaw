import { useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Rectangle,
  Text,
  type BarShapeProps,
} from "recharts";

interface DistribuicaoItem {
  categoria: string;
  quantidade: number;
}

interface BarChartDistribuicaoProps {
  data: DistribuicaoItem[];
  // Barras deitadas, com a categoria no eixo Y: nomes longos cabem melhor.
  horizontal?: boolean;
  temporal?: boolean;
  // Categoria usada como filtro; as demais barras ficam esmaecidas.
  selecionada?: string | null;
  onSelecionar?: (item: DistribuicaoItem) => void;
}

const FONTE_ROTULO = { fontSize: 12 };
const TICK = { fill: "var(--secondary)", ...FONTE_ROTULO };
const SERIE = "Decisões judiciais";
const LARGURA_EIXO_NUMERICO = 48;
const MARGEM_DIREITA = 12;
const numero = new Intl.NumberFormat("pt-BR");
const numeroCompacto = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

function TickCategoria({
  x, y, payload, largura, horizontal,
}: {
  x?: number; y?: number; payload?: { value: string }; largura: number; horizontal: boolean;
}) {
  const rotulo = payload?.value ?? "";
  return (
    <g>
      <title>{rotulo}</title>
      <Text
        aria-label={rotulo}
        x={x}
        y={y}
        width={largura}
        maxLines={3}
        lineHeight="1.2em"
        textAnchor={horizontal ? "end" : "middle"}
        verticalAnchor={horizontal ? "middle" : "start"}
        style={FONTE_ROTULO}
        fill={TICK.fill}
      >
        {rotulo}
      </Text>
    </g>
  );
}

export function BarChartDistribuicao({
  data,
  horizontal = false,
  temporal = false,
  selecionada = null,
  onSelecionar,
}: BarChartDistribuicaoProps) {
  const [largura, setLargura] = useState(0);
  const deitado = horizontal || (!temporal && largura > 0 && largura < 400);
  const larguraCategoria = Math.min(200, Math.max(96, Math.round(largura * 0.52)));
  const larguraPlotagem = largura - LARGURA_EIXO_NUMERICO - MARGEM_DIREITA;
  const larguraRotuloX = Math.max(40, Math.floor(larguraPlotagem / Math.max(data.length, 1)) - 8);

  return (
    <div className="dashboard-chart" data-orientacao={deitado ? "horizontal" : "vertical"}>
      <div className="dashboard-chart-legend">
        <span className="dashboard-chart-swatch" aria-hidden="true" />
        {SERIE}
      </div>
      <ResponsiveContainer
        width="100%"
        minWidth={0}
        height={deitado ? Math.max(175, data.length * 52 + 32) : 230}
        onResize={(width) => setLargura(Math.round(width))}
      >
        <BarChart
          data={data}
          layout={deitado ? "vertical" : "horizontal"}
          margin={{ top: 4, right: MARGEM_DIREITA, bottom: 0, left: 0 }}
          style={onSelecionar ? { cursor: "pointer" } : undefined}
          // O clique vale para toda a faixa da categoria, não só a barra: barras
          // baixas seriam difíceis de acertar.
          onClick={(estado) => {
            const item = data.find((d) => d.categoria === estado.activeLabel);
            if (item) onSelecionar?.(item);
          }}
        >
          <CartesianGrid
            horizontal={!deitado}
            vertical={deitado}
            strokeDasharray="3 3"
            stroke="var(--line)"
          />
          {deitado ? (
            <>
              <XAxis
                type="number"
                allowDecimals={false}
                tick={TICK}
                tickFormatter={(valor: number) => numeroCompacto.format(valor)}
                minTickGap={12}
              />
              <YAxis
                type="category"
                dataKey="categoria"
                tick={<TickCategoria horizontal largura={larguraCategoria - 12} />}
                interval={0}
                width={larguraCategoria}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey="categoria"
                tick={temporal ? TICK : <TickCategoria horizontal={false} largura={larguraRotuloX} />}
                interval={temporal ? "preserveStartEnd" : 0}
                minTickGap={12}
                padding={temporal ? { left: 12, right: 12 } : undefined}
                height={temporal ? 30 : 52}
              />
              <YAxis
                allowDecimals={false}
                tick={TICK}
                width={LARGURA_EIXO_NUMERICO}
                tickFormatter={(valor: number) => numeroCompacto.format(valor)}
              />
            </>
          )}
          <Tooltip
            cursor={{ fill: "var(--surface-muted)" }}
            formatter={(valor) => typeof valor === "number" ? numero.format(valor) : valor}
            itemStyle={{ color: "var(--ink)" }}
            contentStyle={{
              background: "var(--surface)",
              color: "var(--ink)",
              border: "1px solid var(--line)",
              borderRadius: 8,
              fontSize: 13,
              maxWidth: 230,
              whiteSpace: "normal",
              overflowWrap: "anywhere",
            }}
          />
          <Bar
            dataKey="quantidade"
            name={SERIE}
            fill="var(--terracotta-dark)"
            maxBarSize={36}
            radius={deitado ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            shape={(props: BarShapeProps) => (
              <Rectangle
                {...props}
                fillOpacity={selecionada && props.payload?.categoria !== selecionada ? 0.3 : 1}
              />
            )}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
