import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { EventMap, Heatmap } from '../components/PitchMaps';
import { Card, FilterBar, Kpi, Legend, Segmented } from '../components/ui';
import { ROLE_LABEL } from '../domain/types';
import { HR_ZONES, computeMetrics, fmt, minuteSeries } from '../data/metrics';
import { roleAverage, useAllMetrics } from '../data/useMetrics';
import { useApp } from '../state';
import { teamColor, useViz } from '../theme/theme';
import { chartProps, tooltipStyle } from './chartStyle';

export function PlayerView() {
  const { match, player, source, range } = useApp();
  const theme = useViz();
  const rows = useAllMetrics();
  const m = useMemo(() => computeMetrics(match, player, source, range), [match, player, source, range]);
  const [step, setStep] = useState<'1' | '5'>('5');
  const series = useMemo(() => minuteSeries(match, player, source, range, +step), [match, player, source, range, step]);
  const avg = (pick: Parameters<typeof roleAverage>[2]) => roleAverage(rows, player, pick);
  const rel = (v: number, a: number) => (a > 0 ? v / a - 1 : undefined);
  const noSensor = m.physio ? undefined : 'requer sensor';
  const color = teamColor(theme, player.team);
  const c = chartProps(theme);

  const zones = m.physio
    ? HR_ZONES.map((z, i) => ({ zone: `${z.label} (${z.name})`, min: +(m.physio!.hrZones[i] / 60).toFixed(1), i }))
    : [];

  return (
    <>
      <FilterBar />
      <div className="player-head">
        <span className="jersey" style={{ background: color }}>{player.number}</span>
        <div>
          <h2>{player.name}</h2>
          <p className="muted">
            {ROLE_LABEL[player.role]} · {match.teams[player.team].name} · FC máx. {player.hrMax} bpm
          </p>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Distância" value={fmt.dec(m.distance / 1000, 2)} unit="km" delta={rel(m.distance, avg((x) => x.distance))} />
        <Kpi label="Ritmo" value={fmt.dec(m.distPerMin, 0)} unit="m/min" delta={rel(m.distPerMin, avg((x) => x.distPerMin))} />
        <Kpi label="Vel. máxima" value={fmt.dec(m.maxSpeedKmh)} unit="km/h" delta={rel(m.maxSpeedKmh, avg((x) => x.maxSpeedKmh))} />
        <Kpi label="Sprints (>25,2 km/h)" value={String(m.sprints)} hint={`${Math.round(m.sprintDistance)} m em sprint`} delta={rel(m.sprints, avg((x) => x.sprints))} />
        <Kpi label="Alta intensidade" value={fmt.m(m.hsrDistance)} hint="Distância acima de 19,8 km/h" delta={rel(m.hsrDistance, avg((x) => x.hsrDistance))} />
        <Kpi label="Acel. / Desacel." value={`${m.accels} / ${m.decels}`} hint="|a| > 3 m/s²" />
        <Kpi label="FC média" value={m.physio ? String(Math.round(m.physio.hrAvg)) : ''} unit="bpm" disabled={noSensor} hint={m.physio ? `Pico ${Math.round(m.physio.hrMax)} bpm` : undefined} />
        <Kpi label="Player Load" value={m.physio ? String(Math.round(m.physio.playerLoad)) : ''} unit="UA" disabled={noSensor} delta={m.physio ? rel(m.physio.playerLoad, avg((x) => x.physio?.playerLoad)) : undefined} />
        <Kpi label="Passes" value={`${m.passesOk}/${m.passes}`} unit={m.passes ? fmt.pct(m.passPct) : ''} hint={`${m.progressivePasses} progressivos (≥10 m à frente)`} />
        <Kpi label="Finalizações" value={`${m.shots}`} unit={`xG ${m.xg.toFixed(2)}`} hint={`${m.goals} gol(s)`} />
        <Kpi label="Desarmes" value={`${m.tacklesWon}/${m.tackles}`} hint="ganhos / tentados" />
        <Kpi label="Interceptações" value={String(m.interceptions)} />
      </div>

      <div className="grid two">
        <Card title="Mapa de calor" subtitle="Onde o atleta passou o tempo — passe o mouse sobre o campo para ver a % de cada zona">
          <Heatmap player={player} source={source} range={range} />
        </Card>
        <Card title="Mapa de ações" subtitle="Passes, finalizações e ações defensivas (vêm do vídeo)">
          <EventMap player={player} range={range} />
        </Card>

        <Card
          title="Distância percorrida"
          subtitle={`metros por bloco de ${step} min`}
          actions={
            <Segmented label="Agrupamento" value={step} onChange={setStep} options={[{ value: '1', label: '1 min' }, { value: '5', label: '5 min' }]} />
          }
        >
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={series} {...c.margins}>
              <CartesianGrid {...c.grid} />
              <XAxis dataKey="minute" {...c.axis} tickFormatter={(v) => `${v}'`} />
              <YAxis {...c.axis} width={44} />
              <Tooltip {...tooltipStyle(theme)} cursor={{ fill: theme.grid }} labelFormatter={(v) => `A partir do minuto ${v}`} formatter={(v) => [`${v} m`, 'Distância']} />
              <ReferenceLine x={match.halfTime / 60} stroke={theme.axis} strokeDasharray="4 4" />
              <Bar dataKey="distance" fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card title="Velocidade" subtitle="km/h — média e pico de cada bloco">
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={series} {...c.margins}>
              <CartesianGrid {...c.grid} />
              <XAxis dataKey="minute" {...c.axis} tickFormatter={(v) => `${v}'`} />
              <YAxis {...c.axis} width={44} domain={[0, 36]} />
              <Tooltip {...tooltipStyle(theme)} labelFormatter={(v) => `Minuto ${v}`} formatter={(v, n) => [`${v} km/h`, n === 'maxKmh' ? 'Pico' : 'Média']} />
              <ReferenceLine y={25.2} stroke={theme.axis} strokeDasharray="4 4" label={{ value: 'sprint', fill: theme.text2, fontSize: 11, position: 'insideTopRight' }} />
              <Line dataKey="maxKmh" stroke={theme.series[0]} strokeWidth={2} dot={false} />
              <Line dataKey="avgKmh" stroke={theme.series[2]} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
          <Legend items={[{ label: 'Pico', color: theme.series[0] }, { label: 'Média', color: theme.series[2] }]} />
        </Card>

        <Card title="Frequência cardíaca" subtitle="bpm médio por bloco — só disponível com sensor">
          {m.physio ? (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={series} {...c.margins}>
                <CartesianGrid {...c.grid} />
                <XAxis dataKey="minute" {...c.axis} tickFormatter={(v) => `${v}'`} />
                <YAxis {...c.axis} width={44} domain={[90, Math.ceil(player.hrMax / 10) * 10]} />
                <Tooltip {...tooltipStyle(theme)} labelFormatter={(v) => `Minuto ${v}`} formatter={(v) => [`${v} bpm`, 'FC média']} />
                <ReferenceLine y={player.hrMax * 0.9} stroke={theme.axis} strokeDasharray="4 4" label={{ value: '90% FC máx.', fill: theme.text2, fontSize: 11, position: 'insideBottomRight' }} />
                <Line dataKey="hr" stroke={theme.series[7]} strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <NoSensor />
          )}
        </Card>

        <Card title="Tempo por zona de FC" subtitle="minutos em cada faixa de % da FC máxima">
          {m.physio ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={zones} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
                <CartesianGrid {...c.grid} horizontal={false} vertical />
                <XAxis type="number" {...c.axis} />
                <YAxis type="category" dataKey="zone" {...c.axis} width={96} />
                <Tooltip {...tooltipStyle(theme)} cursor={{ fill: theme.grid }} formatter={(v) => [`${v} min`, 'Tempo']} />
                <Bar dataKey="min" radius={[0, 4, 4, 0]} maxBarSize={22} label={{ position: 'right', fill: theme.text2, fontSize: 11 }}>
                  {zones.map((z) => (
                    <Cell key={z.i} fill={theme.ordinal[z.i]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <NoSensor />
          )}
        </Card>
      </div>
    </>
  );
}

function NoSensor() {
  return (
    <div className="empty">
      <b>Sem dados fisiológicos</b>
      <p className="muted">Câmera não mede frequência cardíaca nem carga. Troque a fonte para "Sensor" ou "Fusão".</p>
    </div>
  );
}
