import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, FilterBar, Legend } from '../components/ui';
import { SOURCE_LABEL, type DataSource } from '../domain/types';
import { computeMetrics, fmt, formatClock } from '../data/metrics';
import { getSeries, videoCoverage } from '../data/sources';
import { useApp } from '../state';
import { useViz } from '../theme/theme';
import { chartProps, tooltipStyle } from './chartStyle';

const WINDOW = 180;

/** Explica, com os dados do próprio atleta, o que cada fonte entrega e por que fundir. */
export function SourcesView() {
  const { match, player, range } = useApp();
  const theme = useViz();
  const c = chartProps(theme);
  const [start, setStart] = useState(() => findInterestingWindow());
  const color: Record<DataSource, string> = { video: theme.series[0], sensor: theme.series[1], fusion: theme.series[2] };
  // a "referência" (posição verdadeira) só existe na simulação
  const hasRef = match.kind === 'simulated';

  function findInterestingWindow() {
    // começa numa janela que tenha oclusão de vídeo, para o efeito aparecer
    const v = getSeries(match, player.id, 'video');
    for (let t = 300; t < match.duration - WINDOW; t++) if (!v.observed[t]) return Math.max(0, t - 60);
    return 600;
  }

  const data = useMemo(() => {
    const v = getSeries(match, player.id, 'video');
    const s = getSeries(match, player.id, 'sensor');
    const f = getSeries(match, player.id, 'fusion');
    const tr = match.tracks[player.id];
    const out = [];
    for (let t = start; t < Math.min(match.duration, start + WINDOW); t++) {
      out.push({
        t,
        ref: hasRef ? +(tr.trueSpeed[t] * 3.6).toFixed(1) : null,
        video: v.observed[t] ? +(v.speed[t] * 3.6).toFixed(1) : null,
        sensor: +(s.speed[t] * 3.6).toFixed(1),
        fusion: +(f.speed[t] * 3.6).toFixed(1),
      });
    }
    return out;
  }, [match, player.id, start, hasRef]);

  const gaps = useMemo(() => {
    const res: [number, number][] = [];
    let open: number | null = null;
    for (const d of data) {
      if (d.video === null && open === null) open = d.t;
      if (d.video !== null && open !== null) {
        res.push([open, d.t]);
        open = null;
      }
    }
    if (open !== null) res.push([open, data[data.length - 1].t]);
    return res;
  }, [data]);

  const truth = useMemo(() => {
    const tr = match.tracks[player.id];
    let d = 0;
    for (let t = range.from; t < range.to; t++) d += tr.trueSpeed[t];
    return d;
  }, [match, player.id, range]);

  const bySource = (['video', 'sensor', 'fusion'] as DataSource[]).map((src) => ({
    src,
    m: computeMetrics(match, player, src, range),
  }));
  const coverage = videoCoverage(match, player.id, range.from, range.to);

  return (
    <>
      <FilterBar />
      <div className="grid three">
        <Card title="📹 Vídeo (visão computacional)">
          <ul className="bullets">
            <li><b>Mede:</b> posição de todos (inclusive adversários e bola), passes, finalizações, desarmes, contexto tático.</li>
            <li><b>Não mede:</b> frequência cardíaca, carga interna, impactos.</li>
            <li><b>Falha quando:</b> o atleta é encoberto, sai do quadro ou a câmera corta.</li>
            <li><b>Custo:</b> câmera + GPU; nada vestido no atleta.</li>
          </ul>
        </Card>
        <Card title="📡 Sensor (GPS + IMU + cinta)">
          <ul className="bullets">
            <li><b>Mede:</b> velocidade precisa (Doppler), acelerações, impactos, FC, carga — 10 Hz ou mais.</li>
            <li><b>Não mede:</b> bola, adversários sem colete, eventos técnicos.</li>
            <li><b>Falha quando:</b> estádio coberto (GPS); posição absoluta tem viés de ~0,5 m.</li>
            <li><b>Custo:</b> colete por atleta (alto) — e só vale para o próprio time.</li>
          </ul>
        </Card>
        <Card title="🔗 Fusão">
          <ul className="bullets">
            <li>Vídeo corrige o viés de posição do GPS.</li>
            <li>Sensor cobre as lacunas do vídeo e adiciona fisiologia.</li>
            <li>Sincronização pelo relógio + correlação dos picos de aceleração.</li>
            <li>Resultado: físico confiável <b>e</b> técnico/tático no mesmo relatório.</li>
          </ul>
        </Card>
      </div>

      <Card
        title={`Velocidade de ${player.name} — janela de 3 minutos`}
        subtitle={
          hasRef
            ? 'Faixas sombreadas = vídeo perdeu o atleta. A linha tracejada é a referência simulada (o valor real).'
            : 'Faixas sombreadas = vídeo perdeu o atleta. Partida real: não existe "valor verdadeiro" para comparar, só as fontes.'
        }
      >
        <div className="window-control">
          <span className="mono">{formatClock(start)}</span>
          <input
            type="range"
            min={0}
            max={match.duration - WINDOW}
            step={10}
            value={start}
            onChange={(e) => setStart(+e.target.value)}
            aria-label="Início da janela"
          />
          <span className="mono">{formatClock(start + WINDOW)}</span>
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data} {...c.margins}>
            <CartesianGrid {...c.grid} />
            <XAxis dataKey="t" {...c.axis} tickFormatter={formatClock} minTickGap={40} />
            <YAxis {...c.axis} width={44} unit="" domain={[0, 36]} />
            {gaps.map(([a, b]) => (
              <ReferenceArea key={a} x1={a} x2={b} fill={theme.text2} fillOpacity={0.12} strokeOpacity={0} />
            ))}
            <Tooltip
              {...tooltipStyle(theme)}
              labelFormatter={(v) => formatClock(Number(v))}
              formatter={(v, n) => [v === null ? 'sem imagem' : `${v} km/h`, n === 'ref' ? 'Referência' : SOURCE_LABEL[n as DataSource]]}
            />
            {hasRef && <Line dataKey="ref" stroke={theme.text2} strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
            <Line dataKey="video" stroke={color.video} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
            <Line dataKey="sensor" stroke={color.sensor} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="fusion" stroke={color.fusion} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        <Legend
          items={[
            { label: 'Vídeo', color: color.video },
            { label: 'Sensor', color: color.sensor },
            { label: 'Fusão', color: color.fusion },
            ...(hasRef ? [{ label: 'Referência (simulação)', color: theme.text2, dashed: true }] : []),
          ]}
        />
      </Card>

      <Card title="O que cada fonte entrega no período" subtitle={`Vídeo enxergou o atleta ${fmt.pct(coverage)} do tempo`}>
        <table className="table">
          <thead>
            <tr>
              <th>Fonte</th>
              <th className="num">Distância</th>
              {hasRef && <th className="num">Erro vs. referência</th>}
              <th className="num">Vel. máx</th>
              <th className="num">Sprints</th>
              <th className="num">Acelerações</th>
              <th className="num">FC / Carga</th>
              <th className="num">Eventos técnicos</th>
            </tr>
          </thead>
          <tbody>
            {bySource.map(({ src, m }) => {
              const err = (m.distance - truth) / truth;
              return (
                <tr key={src}>
                  <td>
                    <span className="swatch" style={{ background: color[src] }} /> {SOURCE_LABEL[src]}
                  </td>
                  <td className="num">{fmt.km(m.distance)}</td>
                  {hasRef && <td className="num">{err >= 0 ? '+' : '−'}{fmt.dec(Math.abs(err) * 100)}%</td>}
                  <td className="num">{fmt.dec(m.maxSpeedKmh)} km/h</td>
                  <td className="num">{m.sprints}</td>
                  <td className="num">{m.accels}</td>
                  <td className="num">{m.physio ? '✓' : '—'}</td>
                  <td className="num">{src === 'sensor' ? '—' : '✓'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">
          {hasRef ? `Referência: ${fmt.km(truth)}. ` : ''}Eventos técnicos (passes, finalizações) sempre vêm do vídeo; com "Sensor" eles só
          aparecem porque, na prática, o relatório cruza as duas bases.
        </p>
      </Card>
    </>
  );
}
