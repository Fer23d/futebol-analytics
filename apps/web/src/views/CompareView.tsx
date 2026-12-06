import { useState } from 'react';
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Card, FilterBar, Legend, PlayerSelect } from '../components/ui';
import { ROLE_LABEL } from '../domain/types';
import { RADAR_AXES, percentile, useAllMetrics } from '../data/useMetrics';
import { fmt } from '../data/metrics';
import { useApp } from '../state';
import { useViz } from '../theme/theme';
import { tooltipStyle } from './chartStyle';

export function CompareView() {
  const { match, player } = useApp();
  const theme = useViz();
  const rows = useAllMetrics();
  const [aId, setA] = useState(player.id);
  const [bId, setB] = useState(player.team === 'home' ? 'away-9' : 'home-9');
  // o elenco pode mudar e o atleta escolhido deixar de existir: cai para um padrão válido
  const a = rows.find((r) => r.player.id === aId) ?? rows.find((r) => r.player.id === player.id)!;
  const b = rows.find((r) => r.player.id === bId) ?? rows.find((r) => r.player.team !== a.player.team && r.player.role === 'ATA')!;
  // comparação é entre atletas, não times: slots 1 e 3 para não confundir com a cor dos times
  const ca = theme.series[0];
  const cb = theme.series[2];

  const data = RADAR_AXES.map((ax) => ({
    axis: ax.label,
    a: percentile(rows, ax.get(a.m), ax.get),
    b: percentile(rows, ax.get(b.m), ax.get),
    rawA: ax.fmt(ax.get(a.m)),
    rawB: ax.fmt(ax.get(b.m)),
  }));

  const table: [string, (m: typeof a.m) => number, (v: number) => string][] = [
    ['Distância', (m) => m.distance, (v) => fmt.km(v)],
    ['Ritmo (m/min)', (m) => m.distPerMin, (v) => fmt.dec(v, 0)],
    ['Vel. máxima (km/h)', (m) => m.maxSpeedKmh, (v) => fmt.dec(v)],
    ['Alta intensidade', (m) => m.hsrDistance, (v) => fmt.m(v)],
    ['Sprints', (m) => m.sprints, String],
    ['Acelerações', (m) => m.accels, String],
    ['FC média (bpm)', (m) => m.physio?.hrAvg ?? NaN, (v) => (Number.isNaN(v) ? '—' : String(Math.round(v)))],
    ['Player Load', (m) => m.physio?.playerLoad ?? NaN, (v) => (Number.isNaN(v) ? '—' : String(Math.round(v)))],
    ['Passes certos', (m) => m.passesOk, String],
    ['Precisão de passe', (m) => m.passPct, fmt.pct],
    ['Passes progressivos', (m) => m.progressivePasses, String],
    ['Finalizações', (m) => m.shots, String],
    ['xG', (m) => m.xg, (v) => v.toFixed(2)],
    ['Desarmes ganhos', (m) => m.tacklesWon, String],
    ['Interceptações', (m) => m.interceptions, String],
  ];

  return (
    <>
      <FilterBar player={false} />
      <div className="filterbar">
        <PlayerSelect label="Atleta A" value={aId} onChange={setA} />
        <PlayerSelect label="Atleta B" value={bId} onChange={setB} />
      </div>
      <div className="grid two">
        <Card title="Perfil comparado" subtitle="Percentil entre os 20 jogadores de linha da partida (0–100)">
          <ResponsiveContainer width="100%" height={380}>
            <RadarChart data={data} outerRadius="72%">
              <PolarGrid stroke={theme.grid} />
              <PolarAngleAxis dataKey="axis" tick={{ fill: theme.text2, fontSize: 11 }} />
              <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
              <Radar name={a.player.name} dataKey="a" stroke={ca} fill={ca} fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
              <Radar name={b.player.name} dataKey="b" stroke={cb} fill={cb} fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
              <Tooltip
                {...tooltipStyle(theme)}
                formatter={(v, n, item) => {
                  const isA = item.dataKey === 'a';
                  const raw = isA ? item.payload.rawA : item.payload.rawB;
                  return [`P${v} · ${raw}`, n];
                }}
              />
            </RadarChart>
          </ResponsiveContainer>
          <Legend
            items={[
              { label: `${a.player.number} · ${a.player.name} (${match.teams[a.player.team].short})`, color: ca },
              { label: `${b.player.number} · ${b.player.name} (${match.teams[b.player.team].short})`, color: cb },
            ]}
          />
        </Card>
        <Card title="Lado a lado" subtitle="Em destaque: quem leva vantagem em cada métrica">
          <table className="table">
            <thead>
              <tr>
                <th>Métrica</th>
                <th className="num">
                  <span className="swatch" style={{ background: ca }} /> {a.player.name}
                  <div className="muted small">{ROLE_LABEL[a.player.role]}</div>
                </th>
                <th className="num">
                  <span className="swatch" style={{ background: cb }} /> {b.player.name}
                  <div className="muted small">{ROLE_LABEL[b.player.role]}</div>
                </th>
              </tr>
            </thead>
            <tbody>
              {table.map(([label, get, f]) => {
                const va = get(a.m);
                const vb = get(b.m);
                return (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className={`num ${va > vb ? 'win' : ''}`}>{f(va)}</td>
                    <td className={`num ${vb > va ? 'win' : ''}`}>{f(vb)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
