import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { TeamData } from '../domain/team';
import { Card } from '../components/ui';
import {
  FOOT_LABEL, ageFrom, bmi, effectiveHrMax, validateProfile, DEFAULT_HR_REST,
  type AthleteProfile, type Foot, type ProfileErrors,
} from '../domain/profile';
import { ROLE_LABEL, type Role } from '../domain/types';
import { HR_ZONES } from '../data/metrics';
import { MODALITIES } from '../domain/modality';
import { useTeams } from '../data/teamContext';
import { newId } from '../data/teamStore';
import { useViz } from '../theme/theme';

/** Estado do formulário: tudo como texto, convertido ao salvar. */
interface Form {
  id: string | null;
  name: string;
  nickname: string;
  number: string;
  role: Role | '';
  foot: Foot | '';
  birthDate: string;
  heightCm: string;
  weightKg: string;
  hrMax: string;
  hrRest: string;
  sensorId: string;
  notes: string;
  consent: boolean;
  guardianName: string;
}

const EMPTY: Form = {
  id: null, name: '', nickname: '', number: '', role: '', foot: '', birthDate: '', heightCm: '',
  weightKg: '', hrMax: '', hrRest: '', sensorId: '', notes: '', consent: false, guardianName: '',
};

const num = (s: string) => (s.trim() === '' ? undefined : Number(s.replace(',', '.')));
const str = (s: string) => (s.trim() === '' ? undefined : s.trim());

function toProfile(f: Form, prev?: AthleteProfile): Partial<AthleteProfile> {
  const now = new Date().toISOString();
  return {
    id: f.id ?? undefined,
    name: f.name.trim(),
    nickname: str(f.nickname),
    number: num(f.number),
    role: f.role || undefined,
    foot: f.foot || undefined,
    birthDate: str(f.birthDate),
    heightCm: num(f.heightCm),
    weightKg: num(f.weightKg),
    hrMax: num(f.hrMax),
    hrRest: num(f.hrRest),
    sensorId: str(f.sensorId),
    notes: str(f.notes),
    consent: f.consent,
    guardianName: str(f.guardianName),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
}

function fromProfile(a: AthleteProfile): Form {
  const s = (v: number | string | undefined) => (v === undefined ? '' : String(v));
  return {
    id: a.id, name: a.name, nickname: s(a.nickname), number: s(a.number), role: a.role, foot: a.foot ?? '',
    birthDate: s(a.birthDate), heightCm: s(a.heightCm), weightKg: s(a.weightKg), hrMax: s(a.hrMax),
    hrRest: s(a.hrRest), sensorId: s(a.sensorId), notes: s(a.notes), consent: a.consent, guardianName: s(a.guardianName),
  };
}

function Field({ label, error, hint, required, children, wide }: { label: string; error?: string; hint?: string; required?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`ff ${error ? 'has-error' : ''} ${wide ? 'wide' : ''}`}>
      <span>
        {label}
        {required && <em aria-hidden> *</em>}
      </span>
      {children}
      {error ? <small className="err">{error}</small> : hint ? <small className="muted">{hint}</small> : null}
    </label>
  );
}

export function RosterView() {
  const store = useTeams();
  const { team } = store;
  if (!team) {
    return (
      <div className="empty tall">
        <b>Nenhum time cadastrado</b>
        <p className="muted">Os atletas pertencem a um time. Crie o time (e escolha a modalidade) primeiro.</p>
        <a className="btn primary" href="#time">Criar time</a>
      </div>
    );
  }
  return <RosterForTeam team={team} />;
}

function RosterForTeam({ team }: { team: TeamData }) {
  const store = useTeams();
  const roster = team;
  const theme = useViz();
  const [form, setForm] = useState<Form>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const prev = roster.athletes.find((a) => a.id === form.id);
  const draft = toProfile(form, prev);
  const errors: ProfileErrors = validateProfile(draft, roster.athletes);
  const shownErrors: ProfileErrors = touched ? errors : {};
  const age = ageFrom(draft.birthDate);
  const hr = effectiveHrMax(draft);
  const imc = bmi(draft);
  const minor = age !== null && age < 18;

  const set = <K extends keyof Form>(k: K) => (v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  };

  const save = () => {
    setTouched(true);
    if (Object.keys(errors).length) return;
    const profile = { ...draft, id: form.id ?? newId() } as AthleteProfile;
    store.upsertAthlete(profile);
    flash(form.id ? `${profile.name} atualizado` : `${profile.name} cadastrado`);
    setForm(EMPTY);
    setTouched(false);
  };

  const edit = (a: AthleteProfile) => {
    setForm(fromProfile(a));
    setTouched(false);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const remove = (a: AthleteProfile) => {
    if (!window.confirm(`Excluir o cadastro de ${a.name}? Esta ação não pode ser desfeita.`)) return;
    store.removeAthlete(a.id);
    if (form.id === a.id) setForm(EMPTY);
    flash(`${a.name} excluído`);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...roster.athletes]
      .filter((a) => !q || a.name.toLowerCase().includes(q) || String(a.number) === q || ROLE_LABEL[a.role].toLowerCase().includes(q))
      .sort((a, b) => a.number - b.number);
  }, [roster.athletes, query]);

  const spec = MODALITIES[team.modality];

  return (
    <>
      <div className="roster-intro">
        <div>
          <h2>Elenco · {team.name}</h2>
          <p className="muted">
            {spec.label}: {spec.players} titulares + até {spec.benchMax} reservas por jogo. Escalação e banco ficam em{' '}
            <a href="#time">Time</a>. O elenco pode ter quantos atletas quiser.
          </p>
        </div>
        <div className="privacy">
          🔒 Os cadastros ficam salvos <b>só neste navegador</b>, nada é enviado para servidor. Para backup, use Exportar
          na aba Time.
        </div>
      </div>

      <div className="grid roster-top">
        <Card title={form.id ? `Editar: ${prev?.name ?? ''}` : 'Novo atleta'} subtitle="* obrigatório">
          <form
            ref={formRef}
            className="pform"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <fieldset>
              <legend>Identificação</legend>
              <Field label="Nome completo" required error={shownErrors.name} wide>
                <input value={form.name} onChange={(e) => set('name')(e.target.value)} autoComplete="off" placeholder="Ex.: Lucas Pereira da Silva" />
              </Field>
              <Field label="Apelido" hint="Nome que aparece nos relatórios">
                <input value={form.nickname} onChange={(e) => set('nickname')(e.target.value)} autoComplete="off" placeholder="Ex.: Luquinhas" />
              </Field>
              <Field label="Número" required error={shownErrors.number}>
                <input value={form.number} onChange={(e) => set('number')(e.target.value)} inputMode="numeric" placeholder="1–99" />
              </Field>
              <Field label="Posição" required error={shownErrors.role}>
                <select value={form.role} onChange={(e) => set('role')(e.target.value as Role)}>
                  <option value="">Selecione…</option>
                  {spec.roles.map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Pé dominante">
                <div className="seg-inline">
                  {(Object.keys(FOOT_LABEL) as Foot[]).map((f) => (
                    <button type="button" key={f} className={form.foot === f ? 'active' : ''} onClick={() => set('foot')(form.foot === f ? '' : f)}>
                      {FOOT_LABEL[f]}
                    </button>
                  ))}
                </div>
              </Field>
            </fieldset>

            <fieldset>
              <legend>Físico</legend>
              <Field label="Data de nascimento" error={shownErrors.birthDate} hint={age !== null ? `${age} anos` : undefined}>
                <input type="date" value={form.birthDate} onChange={(e) => set('birthDate')(e.target.value)} />
              </Field>
              <Field label="Altura (cm)" error={shownErrors.heightCm}>
                <input value={form.heightCm} onChange={(e) => set('heightCm')(e.target.value)} inputMode="numeric" placeholder="Ex.: 178" />
              </Field>
              <Field label="Peso (kg)" error={shownErrors.weightKg}>
                <input value={form.weightKg} onChange={(e) => set('weightKg')(e.target.value)} inputMode="decimal" placeholder="Ex.: 72,5" />
              </Field>
            </fieldset>

            <fieldset>
              <legend>Fisiologia e sensor</legend>
              <Field label="FC máxima (bpm)" error={shownErrors.hrMax} hint={form.hrMax ? 'Do teste físico' : `Vazio = ${hr.value} (${hr.source})`}>
                <input value={form.hrMax} onChange={(e) => set('hrMax')(e.target.value)} inputMode="numeric" placeholder={String(hr.value)} />
              </Field>
              <Field label="FC de repouso (bpm)" error={shownErrors.hrRest}>
                <input value={form.hrRest} onChange={(e) => set('hrRest')(e.target.value)} inputMode="numeric" placeholder={String(DEFAULT_HR_REST)} />
              </Field>
              <Field label="ID do colete / cinta" hint="Para ligar os dados do sensor ao atleta">
                <input value={form.sensorId} onChange={(e) => set('sensorId')(e.target.value)} autoComplete="off" placeholder="Ex.: GPS-110" />
              </Field>
              <Field label="Observações" wide>
                <textarea value={form.notes} onChange={(e) => set('notes')(e.target.value)} rows={2} placeholder="Lesões, restrições, histórico…" />
              </Field>
            </fieldset>

            <fieldset>
              <legend>Consentimento (LGPD)</legend>
              {minor && (
                <Field label="Responsável legal" required error={shownErrors.guardianName} wide>
                  <input value={form.guardianName} onChange={(e) => set('guardianName')(e.target.value)} placeholder="Nome do pai, mãe ou responsável" />
                </Field>
              )}
              <label className={`consent wide ${shownErrors.consent ? 'has-error' : ''}`}>
                <input type="checkbox" checked={form.consent} onChange={(e) => set('consent')(e.target.checked)} />
                <span>
                  {minor ? 'O responsável' : 'O atleta'} autorizou a coleta e o uso de dados de desempenho e de saúde
                  (frequência cardíaca), exclusivamente para análise esportiva.
                  {shownErrors.consent && <small className="err">{shownErrors.consent}</small>}
                </span>
              </label>
            </fieldset>

            <div className="form-actions">
              <button type="submit" className="btn primary">{form.id ? 'Salvar alterações' : 'Cadastrar atleta'}</button>
              {(form.id || form !== EMPTY) && (
                <button type="button" className="btn" onClick={() => { setForm(EMPTY); setTouched(false); }}>
                  {form.id ? 'Cancelar edição' : 'Limpar'}
                </button>
              )}
              {touched && Object.keys(errors).length > 0 && (
                <span className="err">Corrija {Object.keys(errors).length} campo(s) destacado(s)</span>
              )}
            </div>
          </form>
        </Card>

        <Card title="Pré-visualização" subtitle="Atualiza enquanto você digita">
          <div className="preview">
            <span className="jersey" style={{ background: theme.series[0] }}>{draft.number ?? '?'}</span>
            <div>
              <h3>{form.nickname || form.name || 'Nome do atleta'}</h3>
              <p className="muted">
                {form.role ? ROLE_LABEL[form.role] : 'Posição'} · {team.name}
              </p>
            </div>
          </div>
          <dl className="dl">
            <dt>Idade</dt><dd>{age !== null ? `${age} anos` : '—'}</dd>
            <dt>Altura / Peso</dt><dd>{draft.heightCm ? `${draft.heightCm} cm` : '—'} / {draft.weightKg ? `${draft.weightKg.toLocaleString('pt-BR')} kg` : '—'}</dd>
            <dt>IMC</dt><dd>{imc ? imc.toFixed(1).replace('.', ',') : '—'}</dd>
            <dt>Pé dominante</dt><dd>{form.foot ? FOOT_LABEL[form.foot] : '—'}</dd>
            <dt>FC máxima</dt><dd>{hr.value} bpm <span className="muted small">({hr.source})</span></dd>
          </dl>
          <span className="kpi-label">Zonas de treino calculadas</span>
          <div className="zones">
            {HR_ZONES.map((z, i) => {
              const lo = Math.round(hr.value * z.min);
              const hi = z.max === Infinity ? hr.value : Math.round(hr.value * z.max) - 1;
              return (
                <div key={z.label} className="zone" style={{ background: theme.ordinal[i], color: i >= 3 && theme.mode === 'dark' ? '#0b0b0b' : '#fff' }}>
                  <b>{z.label}</b>
                  <span>{i === 0 ? `< ${Math.round(hr.value * 0.6)}` : `${lo}–${hi}`}</span>
                </div>
              );
            })}
          </div>
          <p className="muted small">
            As zonas usam a FC máxima. Sem teste físico, ela é estimada pela idade (208 − 0,7 × idade), o que pode errar
            em ±10 bpm. Vale fazer o teste.
          </p>
        </Card>
      </div>

      <Card
        title={`Atletas cadastrados (${roster.athletes.length})`}
      >
        <div className="filterbar">
          <label className="field grow">
            <span>Buscar</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome, número ou posição" />
          </label>
        </div>
        {roster.athletes.length === 0 ? (
          <div className="empty">
            <b>Nenhum atleta ainda</b>
            <p className="muted">Preencha o formulário acima. Para testar rápido, crie um time de exemplo na aba <a href="#time">Time</a>.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Nº</th>
                  <th>Atleta</th>
                  <th>Posição</th>
                  <th className="num">Idade</th>
                  <th className="num">Alt./Peso</th>
                  <th className="num">FC máx.</th>
                  <th>Sensor</th>
                  <th>Jogo</th>
                  <th>LGPD</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => {
                  const slot = roster.lineup.indexOf(a.id);
                  const benched = roster.bench.includes(a.id);
                  const h = effectiveHrMax(a);
                  return (
                    <tr key={a.id} className={form.id === a.id ? 'editing' : ''}>
                      <td className="num"><b>{a.number}</b></td>
                      <td>
                        {a.name}
                        {a.nickname && <span className="muted"> ({a.nickname})</span>}
                      </td>
                      <td>{ROLE_LABEL[a.role]}</td>
                      <td className="num">{ageFrom(a.birthDate) ?? '—'}</td>
                      <td className="num">{a.heightCm ?? '—'} / {a.weightKg?.toLocaleString('pt-BR') ?? '—'}</td>
                      <td className="num" title={h.source}>{h.value}{h.source !== 'informada' && '*'}</td>
                      <td>{a.sensorId ?? <span className="muted">—</span>}</td>
                      <td>{slot >= 0 ? <>Titular · {roster.formation.slots[slot].role}</> : benched ? 'Banco' : <span className="muted">não relacionado</span>}</td>
                      <td>{a.consent ? '✓' : <span className="err">pendente</span>}</td>
                      <td className="row-actions">
                        <button className="link" onClick={() => edit(a)}>Editar</button>
                        <button className="link danger" onClick={() => remove(a)}>Excluir</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small">* FC máxima estimada (sem teste físico informado).</p>
          </div>
        )}
      </Card>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
