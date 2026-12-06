import { useMemo } from 'react';
import { Heatmap } from '../components/PitchMaps';
import { Card, FilterBar } from '../components/ui';
import { ROLE_LABEL, SOURCE_LABEL } from '../domain/types';
import { HR_ZONES, computeMetrics, fmt } from '../data/metrics';
import { RADAR_AXES, percentile, roleAverage, useAllMetrics } from '../data/useMetrics';
import { PERIOD_LABEL, useApp } from '../state';
import { teamColor, useViz } from '../theme/theme';

/** Relatório individual pronto para imprimir / salvar em PDF. */
export function ReportView() {
  const { match, player, source, range, period } = useApp();
  const theme = useViz();
  const rows = useAllMetrics();
  const m = useMemo(() => computeMetrics(match, player, source, range), [match, player, source, range]);

  const highlights: string[] = [];
  const cmp = (label: string, v: number, a: number, unit = '%') => {
    if (a <= 0) return;
    const d = v / a - 1;
    if (Math.abs(d) >= 0.12) {
      highlights.push(`${label} ${d > 0 ? 'acima' : 'abaixo'} da média da posição (${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) * 100)}${unit}).`);
    }
  };
  cmp('Distância percorrida', m.distance, roleAverage(rows, player, (x) => x.distance));
  cmp('Corrida de alta intensidade', m.hsrDistance, roleAverage(rows, player, (x) => x.hsrDistance));
  cmp('Número de sprints', m.sprints, roleAverage(rows, player, (x) => x.sprints));
  cmp('Passes certos', m.passesOk, roleAverage(rows, player, (x) => x.passesOk));
  cmp('Ações defensivas', m.tacklesWon + m.interceptions, roleAverage(rows, player, (x) => x.tacklesWon + x.interceptions));
  if (m.physio) {
    const z45 = (m.physio.hrZones[3] + m.physio.hrZones[4]) / Math.max(1, range.to - range.from);
    highlights.push(`${fmt.pct(z45)} do tempo acima de 80% da FC máxima${z45 > 0.35 ? ' — carga interna alta, monitorar recuperação.' : '.'}`);
  }
  const fade = computeMetrics(match, player, source, { from: match.halfTime, to: match.duration }).distance /
    Math.max(1, computeMetrics(match, player, source, { from: 0, to: match.halfTime }).distance) - 1;
  if (period === 'all' && fade < -0.05) highlights.push(`Queda de ${Math.round(-fade * 100)}% na distância do 2º tempo em relação ao 1º.`);
  if (highlights.length === 0) highlights.push('Desempenho em linha com a média da posição.');

  return (
    <>
      <div className="no-print">
        <FilterBar />
      </div>
      <article className="report">
        <header className="report-head">
          <span className="jersey" style={{ background: teamColor(theme, player.team) }}>{player.number}</span>
          <div>
            <h2>{player.name}</h2>
            <p className="muted">
              {ROLE_LABEL[player.role]} · {match.teams[player.team].name} — {match.teams.home.short} × {match.teams.away.short},{' '}
              {new Date(match.date).toLocaleDateString('pt-BR')} · {PERIOD_LABEL[period]} · dados: {SOURCE_LABEL[source]}
            </p>
          </div>
          <button className="btn primary no-print" onClick={() => window.print()}>
            Imprimir / PDF
          </button>
        </header>

        <div className="report-grid">
          <Card title="Físico">
            <dl className="dl">
              <dt>Distância</dt><dd>{fmt.km(m.distance)}</dd>
              <dt>Ritmo</dt><dd>{fmt.dec(m.distPerMin, 0)} m/min</dd>
              <dt>Velocidade máxima</dt><dd>{fmt.dec(m.maxSpeedKmh)} km/h</dd>
              <dt>Alta intensidade (&gt;19,8)</dt><dd>{fmt.m(m.hsrDistance)}</dd>
              <dt>Sprints (&gt;25,2)</dt><dd>{m.sprints} · {fmt.m(m.sprintDistance)}</dd>
              <dt>Acel. / Desacel.</dt><dd>{m.accels} / {m.decels}</dd>
            </dl>
          </Card>
          <Card title="Fisiológico">
            {m.physio ? (
              <dl className="dl">
                <dt>FC média / pico</dt><dd>{Math.round(m.physio.hrAvg)} / {Math.round(m.physio.hrMax)} bpm</dd>
                <dt>Player Load</dt><dd>{Math.round(m.physio.playerLoad)} UA</dd>
                {HR_ZONES.map((z, i) => (
                  <div key={z.label} className="dl-row">
                    <dt>{z.label} ({z.name})</dt>
                    <dd>{(m.physio!.hrZones[i] / 60).toFixed(1)} min</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="muted">Indisponível com fonte "Vídeo".</p>
            )}
          </Card>
          <Card title="Técnico">
            <dl className="dl">
              <dt>Passes</dt><dd>{m.passesOk}/{m.passes} ({fmt.pct(m.passPct)})</dd>
              <dt>Progressivos</dt><dd>{m.progressivePasses}</dd>
              <dt>Finalizações / Gols</dt><dd>{m.shots} / {m.goals}</dd>
              <dt>xG</dt><dd>{m.xg.toFixed(2)}</dd>
              <dt>Desarmes</dt><dd>{m.tacklesWon}/{m.tackles}</dd>
              <dt>Interceptações</dt><dd>{m.interceptions}</dd>
            </dl>
          </Card>
        </div>

        <div className="report-grid two">
          <Card title="Mapa de calor">
            <Heatmap player={player} source={source} range={range} />
          </Card>
          <Card title="Percentis na partida" subtitle="entre os jogadores de linha">
            <div className="pbars">
              {RADAR_AXES.map((ax) => {
                const p = percentile(rows, ax.get(m), ax.get);
                return (
                  <div key={ax.key} className="pbar">
                    <span>{ax.label}</span>
                    <div className="pbar-track">
                      <div className="pbar-fill" style={{ width: `${p}%`, background: theme.series[0] }} />
                    </div>
                    <span className="num">P{p}</span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        <Card title="Destaques automáticos">
          <ul className="bullets">
            {highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </Card>
      </article>
    </>
  );
}
