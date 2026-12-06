import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Field } from '../components/Field';
import { Card, FilterBar, Legend, Segmented } from '../components/ui';
import { ROLE_LABEL, type TeamSide } from '../domain/types';
import { averagePosition, fmt, type PlayerMetrics } from '../data/metrics';
import { useAllMetrics } from '../data/useMetrics';
import { useApp } from '../state';
import { teamColor, useViz } from '../theme/theme';
import { chartProps, tooltipStyle } from './chartStyle';

type Filter = 'all' | TeamSide;

const COLUMNS: { key: string; label: string; get: (m: PlayerMetrics) => number; f: (v: number) => string }[] = [
  { key: 'dist', label: 'Distância', get: (m) => m.distance, f: (v) => fmt.km(v) },
  { key: 'pace', label: 'm/min', get: (m) => m.distPerMin, f: (v) => fmt.dec(v, 0) },
  { key: 'vmax', label: 'Vel. máx', get: (m) => m.maxSpeedKmh, f: (v) => fmt.dec(v) },
  { key: 'hsr', label: 'HSR (m)', get: (m) => m.hsrDistance, f: (v) => fmt.dec(v, 0) },
  { key: 'spr', label: 'Sprints', get: (m) => m.sprints, f: String },
  { key: 'acc', label: 'Acel.', get: (m) => m.accels, f: String },
  { key: 'hr', label: 'FC méd.', get: (m) => m.physio?.hrAvg ?? -1, f: (v) => (v < 0 ? '—' : String(Math.round(v))) },
  { key: 'load', label: 'Load', get: (m) => m.physio?.playerLoad ?? -1, f: (v) => (v < 0 ? '—' : String(Math.round(v))) },
  { key: 'pass', label: 'Passes', get: (m) => m.passesOk, f: String },
  { key: 'pct', label: '% passe', get: (m) => m.passPct, f: fmt.pct },
  { key: 'xg', label: 'xG', get: (m) => m.xg, f: (v) => v.toFixed(2) },
  { key: 'def', label: 'Def.', get: (m) => m.tacklesWon + m.interceptions, f: String },
];

export function TeamView() {
  const { match, source, range, setPlayerId } = useApp();
  const theme = useViz();
  const rows = useAllMetrics();
  const [filter, setFilter] = useState<Filter>('all');
  const [sortKey, setSortKey] = useState('dist');
  const [desc, setDesc] = useState(true);
  const c = chartProps(theme);

  const visible = useMemo(() => {
    const col = COLUMNS.find((x) => x.key === sortKey)!;
    return rows
      .filter((r) => filter === 'all' || r.player.team === filter)
      .sort((a, b) => (desc ? -1 : 1) * (col.get(a.m) - col.get(b.m)));
  }, [rows, filter, sortKey, desc]);

  const bars = [...visible]
    .sort((a, b) => b.m.distance - a.m.distance)
    .map((r) => ({ name: `${r.player.number} ${r.player.name.split(' ')[0]}`, km: +(r.m.distance / 1000).toFixed(2), team: r.player.team, id: r.player.id }));

  const positions = useMemo(
    () => match.players.map((p) => ({ p, ...averagePosition(match, p.id, source, range) })),
    [match, source, range],
  );

  const totals = (side: TeamSide) => {
    const r = rows.filter((x) => x.player.team === side);
    return {
      km: r.reduce((a, x) => a + x.m.distance, 0) / 1000,
      passes: r.reduce((a, x) => a + x.m.passes, 0),
      ok: r.reduce((a, x) => a + x.m.passesOk, 0),
      shots: r.reduce((a, x) => a + x.m.shots, 0),
      xg: r.reduce((a, x) => a + x.m.xg, 0),
      goals: r.reduce((a, x) => a + x.m.goals, 0),
      sprints: r.reduce((a, x) => a + x.m.sprints, 0),
    };
  };
  const th = totals('home');
  const ta = totals('away');

  return (
    <>
      <FilterBar player={false} />
      <Card title="Resumo das equipes" subtitle="No período selecionado">
        <table className="table compact">
          <thead>
            <tr>
              <th />
              <th className="num">Gols</th>
              <th className="num">Finalizações</th>
              <th className="num">xG</th>
              <th className="num">Passes</th>
              <th className="num">Precisão</th>
              <th className="num">Distância total</th>
              <th className="num">Sprints</th>
            </tr>
          </thead>
          <tbody>
            {([['home', th], ['away', ta]] as const).map(([side, t]) => (
              <tr key={side}>
                <td>
                  <span className="swatch" style={{ background: teamColor(theme, side) }} /> {match.teams[side].name}
                </td>
                <td className="num">{t.goals}</td>
                <td className="num">{t.shots}</td>
                <td className="num">{t.xg.toFixed(2)}</td>
                <td className="num">{t.passes}</td>
                <td className="num">{fmt.pct(t.ok / Math.max(1, t.passes))}</td>
                <td className="num">{fmt.dec(t.km, 1)} km</td>
                <td className="num">{t.sprints}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="filterbar">
        <Segmented<Filter>
          label="Equipe"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Ambas' },
            { value: 'home', label: match.teams.home.name },
            { value: 'away', label: match.teams.away.name },
          ]}
        />
      </div>

      <div className="grid two">
        <Card title="Distância por atleta" subtitle="km no período — clique numa barra para abrir o atleta">
          <ResponsiveContainer width="100%" height={Math.max(220, bars.length * 22 + 30)}>
            <BarChart data={bars} layout="vertical" margin={{ top: 4, right: 40, left: 8, bottom: 0 }}>
              <CartesianGrid {...c.grid} horizontal={false} vertical />
              <XAxis type="number" {...c.axis} />
              <YAxis type="category" dataKey="name" {...c.axis} width={110} interval={0} />
              <Tooltip {...tooltipStyle(theme)} cursor={{ fill: theme.grid }} formatter={(v) => [`${v} km`, 'Distância']} />
              <Bar
                dataKey="km"
                radius={[0, 4, 4, 0]}
                maxBarSize={16}
                onClick={(d) => {
                  const id = (d as unknown as { payload?: { id?: string } }).payload?.id;
                  if (id) {
                    setPlayerId(id);
                    window.location.hash = 'jogador';
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                {bars.map((b) => (
                  <Cell key={b.id} fill={teamColor(theme, b.team)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <Legend
            items={[
              { label: match.teams.home.name, color: teamColor(theme, 'home'), shape: 'dot' },
              { label: match.teams.away.name, color: teamColor(theme, 'away'), shape: 'dot' },
            ]}
          />
        </Card>

        <Card title="Posicionamento médio" subtitle="Posição média de cada atleta no período — mostra o desenho tático real">
          <div className="map-wrap">
            <Field modality={match.modality}>
              {positions
                .filter((x) => filter === 'all' || x.p.team === filter)
                .map(({ p, x, y }) => (
                  <g key={p.id} transform={`translate(${x} ${y}) scale(${match.length / 105})`} className="dot" onClick={() => setPlayerId(p.id)}>
                    <title>{`${p.number} · ${p.name} (${ROLE_LABEL[p.role]})`}</title>
                    <circle r={2.2} fill={teamColor(theme, p.team)} stroke="var(--pitch-bg)" strokeWidth={0.3} />
                    <text y={0.75} textAnchor="middle" className="dot-num big">
                      {p.number}
                    </text>
                  </g>
                ))}
            </Field>
          </div>
        </Card>
      </div>

      <Card title="Tabela completa" subtitle="Clique no cabeçalho para ordenar · clique no nome para abrir o atleta">
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Atleta</th>
                <th>Pos.</th>
                {COLUMNS.map((col) => (
                  <th
                    key={col.key}
                    className={`num sortable ${sortKey === col.key ? 'sorted' : ''}`}
                    onClick={() => {
                      if (sortKey === col.key) setDesc(!desc);
                      else {
                        setSortKey(col.key);
                        setDesc(true);
                      }
                    }}
                  >
                    {col.label} {sortKey === col.key ? (desc ? '↓' : '↑') : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.player.id}>
                  <td>
                    <span className="swatch" style={{ background: teamColor(theme, r.player.team) }} />{' '}
                    <a
                      href="#jogador"
                      onClick={() => setPlayerId(r.player.id)}
                    >
                      {r.player.number} · {r.player.name}
                    </a>
                  </td>
                  <td>{r.player.role}</td>
                  {COLUMNS.map((col) => (
                    <td key={col.key} className="num">
                      {col.f(col.get(r.m))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
