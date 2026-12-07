import type { ReactNode } from 'react';
import { ROLE_LABEL, SOURCE_LABEL, type DataSource } from '../domain/types';
import { PERIOD_LABEL, useApp, type PeriodKey } from '../state';

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'active' : ''}
          title={o.title}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PlayerSelect({
  value,
  onChange,
  label = 'Atleta',
}: {
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const { match } = useApp();
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {(['home', 'away'] as const).map((side) => (
          <optgroup key={side} label={match.teams[side].name}>
            {match.players
              .filter((p) => p.team === side)
              .sort((a, b) => a.number - b.number)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.number} · {p.name} ({ROLE_LABEL[p.role]})
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

const SOURCE_HINT: Record<DataSource, string> = {
  video: 'Somente rastreamento por vídeo: sem FC e com lacunas quando o atleta some da imagem',
  sensor: 'Somente colete GPS + IMU + cinta cardíaca',
  fusion: 'Vídeo + sensor combinados (recomendado)',
};

/** Barra de filtros única, acima dos gráficos. */
export function FilterBar({ player = true, period = true }: { player?: boolean; period?: boolean }) {
  const app = useApp();
  return (
    <div className="filterbar">
      {player && <PlayerSelect value={app.player.id} onChange={app.setPlayerId} />}
      {period && (
        <Segmented<PeriodKey>
          label="Período"
          value={app.period}
          onChange={app.setPeriod}
          options={(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((k) => ({ value: k, label: PERIOD_LABEL[k] }))}
        />
      )}
      <Segmented<DataSource>
        label="Fonte de dados"
        value={app.source}
        onChange={app.setSource}
        options={(['fusion', 'sensor', 'video'] as DataSource[]).map((s) => {
          const missing = (s === 'video' && !app.match.sources.video) || (s === 'sensor' && !app.match.sources.sensor);
          return {
            value: s,
            label: SOURCE_LABEL[s],
            title: missing ? 'Esta partida não tem dados desta fonte' : SOURCE_HINT[s],
            disabled: missing,
          };
        })}
      />
    </div>
  );
}

export function Card({
  title,
  subtitle,
  children,
  actions,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Kpi({
  label,
  value,
  unit,
  hint,
  delta,
  disabled,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  /** variação relativa vs. média da posição */
  delta?: number;
  disabled?: string;
}) {
  return (
    <div className={`kpi ${disabled ? 'kpi-off' : ''}`} title={hint}>
      <span className="kpi-label">{label}</span>
      {disabled ? (
        <span className="kpi-off-msg">{disabled}</span>
      ) : (
        <>
          <span className="kpi-value">
            {value}
            {unit && <small> {unit}</small>}
          </span>
          {delta !== undefined && Number.isFinite(delta) && (
            <span className={`kpi-delta ${delta >= 0 ? 'up' : 'down'}`}>
              {delta >= 0 ? '▲' : '▼'} {Math.abs(Math.round(delta * 100))}% vs. média da posição
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean; shape?: 'line' | 'dot' }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label} className="legend-item">
          {i.shape === 'dot' ? (
            <svg width="12" height="12" aria-hidden>
              <circle cx="6" cy="6" r="5" fill={i.color} />
            </svg>
          ) : (
            <svg width="18" height="10" aria-hidden>
              <line x1="1" y1="5" x2="17" y2="5" stroke={i.color} strokeWidth="2" strokeDasharray={i.dashed ? '3 3' : undefined} />
            </svg>
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}
