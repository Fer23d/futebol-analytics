import { SIM_CONFIG } from '../data/simulator';
import { useRef, useState } from 'react';
import { TacticsBoard } from '../components/TacticsBoard';
import { Card } from '../components/ui';
import {
  MODALITIES, PRESETS, cloneFormation, detectShape,
  type Formation, type Modality,
} from '../domain/modality';
import { ROLE_LABEL, type Role } from '../domain/types';
import { exampleTeam } from '../data/exampleTeams';
import { useTeams } from '../data/teamContext';
import { parseTeam } from '../data/teamStore';

const MODALITY_ICON: Record<Modality, string> = { campo: '🏟️', society: '⚽', futsal: '🏐' };

function ModalityPicker({ value, onChange }: { value: Modality; onChange: (m: Modality) => void }) {
  return (
    <div className="modality-picker" role="radiogroup" aria-label="Modalidade">
      {(Object.keys(MODALITIES) as Modality[]).map((m) => {
        const spec = MODALITIES[m];
        return (
          <button
            type="button"
            key={m}
            role="radio"
            aria-checked={value === m}
            className={`modality ${value === m ? 'active' : ''}`}
            onClick={() => onChange(m)}
          >
            <span className="modality-icon" aria-hidden>{MODALITY_ICON[m]}</span>
            <b>{spec.label}</b>
            <span className="modality-count">
              {spec.players} em campo · até {spec.benchMax} reservas
            </span>
          </button>
        );
      })}
    </div>
  );
}

function NewTeamForm({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const store = useTeams();
  const [name, setName] = useState('');
  const [short, setShort] = useState('');
  const [modality, setModality] = useState<Modality>('campo');
  const [tried, setTried] = useState(false);
  const nameErr = name.trim().length < 2 ? 'Informe o nome do time' : null;

  return (
    <form
      className="new-team"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (nameErr) return;
        const sigla = (short.trim() || name.trim().slice(0, 3)).toUpperCase();
        store.createTeam(name.trim(), sigla, modality);
        onDone();
      }}
    >
      <div className="filterbar">
        <label className={`ff grow ${tried && nameErr ? 'has-error' : ''}`}>
          <span>Nome do time <em>*</em></span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Grêmio Recreativo Vila Nova" autoFocus />
          {tried && nameErr && <small className="err">{nameErr}</small>}
        </label>
        <label className="ff">
          <span>Sigla</span>
          <input value={short} maxLength={4} onChange={(e) => setShort(e.target.value.toUpperCase())} placeholder="GRV" style={{ width: 90 }} />
        </label>
      </div>
      <span className="kpi-label">Modalidade</span>
      <ModalityPicker value={modality} onChange={setModality} />
      <ul className="bullets small muted">
        {MODALITIES[modality].rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="submit" className="btn primary">Criar time</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}

export function TeamSetupView() {
  const store = useTeams();
  const { team, state } = store;
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [saveName, setSaveName] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  };

  const loadExample = (m: Modality) => {
    store.addTeam(exampleTeam(m));
    setCreating(false);
    flash(`Time de exemplo de ${MODALITIES[m].short.toLowerCase()} criado`);
  };

  const importTeam = async (file: File) => {
    try {
      store.addTeam(parseTeam(JSON.parse(await file.text())));
      flash('Time importado');
    } catch (e) {
      window.alert((e as Error).message);
    }
  };

  const clearAll = () => {
    const athletes = state.teams.reduce((n, t) => n + t.athletes.length, 0);
    const msg =
      `Apagar TODOS os dados salvos neste navegador?

` +
      `• ${state.teams.length} ${state.teams.length === 1 ? 'time' : 'times'}
` +
      `• ${athletes} ${athletes === 1 ? 'atleta' : 'atletas'}
` +
      `• escalações, bancos e esquemas gravados

` +
      `Esta ação não pode ser desfeita. Se quiser guardar algum time, use "Exportar" antes.`;
    if (!window.confirm(msg)) return;
    store.clearAll();
    setSelected(null);
    setCreating(false);
    flash('Dados apagados');
  };

  const teamBar = (
    <div className="team-bar">
      {state.teams.map((t) => (
        <button key={t.id} className={`team-pill ${t.id === team?.id ? 'active' : ''}`} onClick={() => { store.setActive(t.id); setSelected(null); setCreating(false); }}>
          <span aria-hidden>{MODALITY_ICON[t.modality]}</span>
          <b>{t.short || t.name}</b>
          <span className="muted small">{MODALITIES[t.modality].short} · {t.athletes.length} atl.</span>
        </button>
      ))}
      <button className="btn" onClick={() => setCreating(true)}>+ Novo time</button>
      <button className="btn" onClick={() => fileRef.current?.click()}>Importar time</button>
      {state.teams.length > 0 && (
        <button className="btn danger push-right" onClick={clearAll} title="Apaga todos os times, atletas e esquemas gravados neste navegador">
          Limpar dados
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importTeam(f);
          e.target.value = '';
        }}
      />
    </div>
  );

  if (!team || creating) {
    return (
      <>
        <div className="roster-intro">
          <div>
            <h2>Times</h2>
            <p className="muted">Cadastre o time, escolha a modalidade e monte o esquema tático arrastando os jogadores na prancheta.</p>
          </div>
        </div>
        {state.teams.length > 0 && teamBar}
        <div className="grid roster-top">
          <Card title="Novo time">
            <NewTeamForm onDone={() => { setCreating(false); setSelected(null); }} onCancel={state.teams.length ? () => setCreating(false) : undefined} />
          </Card>
          <Card title="Quer só testar?" subtitle="Cria um time fictício completo, com elenco e escalação">
            <div className="stack">
              {(Object.keys(MODALITIES) as Modality[]).map((m) => (
                <button key={m} className="btn" onClick={() => loadExample(m)}>
                  {MODALITY_ICON[m]} Exemplo de {MODALITIES[m].label.toLowerCase()}
                </button>
              ))}
            </div>
          </Card>
        </div>
        {toast && <div className="toast" role="status">{toast}</div>}
      </>
    );
  }

  const spec = MODALITIES[team.modality];
  const byId = new Map(team.athletes.map((a) => [a.id, a]));
  const starters = team.lineup.filter(Boolean).length;
  const reserves = team.athletes.filter((a) => !team.lineup.includes(a.id));
  const shape = detectShape(team.formation.slots);
  const sel = selected !== null ? team.formation.slots[selected] : null;
  const selAthlete = selected !== null && team.lineup[selected] ? byId.get(team.lineup[selected]!) : undefined;
  const isPresetMatch = (f: Formation) => f.slots.every((s, i) => Math.abs(s.x - team.formation.slots[i].x) < 1e-6 && Math.abs(s.y - team.formation.slots[i].y) < 1e-6);
  const complete = starters === spec.players;

  const exportTeam = () => {
    const blob = new Blob([JSON.stringify(team, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `time-${(team.short || 'time').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const mirror = () => {
    store.applyFormation(cloneFormation(team.formation, { slots: team.formation.slots.map((s) => ({ ...s, y: 1 - s.y })) }));
  };

  const save = () => {
    const name = saveName.trim() || shape;
    const exists = team.customFormations.some((f) => f.name === name);
    if (exists && !window.confirm(`Já existe um esquema "${name}". Substituir?`)) return;
    store.saveFormation(name);
    setSaveName('');
    flash(`Esquema "${name}" gravado`);
  };

  return (
    <>
      {teamBar}

      <Card>
        <div className="team-head">
          <span className="jersey">{MODALITY_ICON[team.modality]}</span>
          <label className="ff grow">
            <span>Nome do time</span>
            <input value={team.name} onChange={(e) => store.updateTeam({ name: e.target.value })} />
          </label>
          <label className="ff">
            <span>Sigla</span>
            <input value={team.short} maxLength={4} style={{ width: 90 }} onChange={(e) => store.updateTeam({ short: e.target.value.toUpperCase() })} />
          </label>
          <label className="ff">
            <span>Modalidade</span>
            <select
              value={team.modality}
              onChange={(e) => {
                const m = e.target.value as Modality;
                if (!window.confirm(`Mudar para ${MODALITIES[m].label}? A escalação, o banco e os esquemas gravados deste time serão apagados (os atletas continuam).`)) return;
                store.changeModality(m);
                setSelected(null);
              }}
            >
              {(Object.keys(MODALITIES) as Modality[]).map((m) => (
                <option key={m} value={m}>{MODALITIES[m].label}</option>
              ))}
            </select>
          </label>
          <div className="toolbar">
            <button className="btn" onClick={exportTeam}>Exportar</button>
            <button
              className="btn danger"
              onClick={() => {
                if (window.confirm(`Excluir o time ${team.name} e os ${team.athletes.length} atletas dele? Esta ação não pode ser desfeita (exporte antes se quiser guardar).`)) {
                  store.deleteTeam(team.id);
                  setSelected(null);
                }
              }}
            >
              Excluir time
            </button>
          </div>
        </div>
        <ul className="rules">
          {spec.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </Card>

      <div className="grid tactics">
        <Card
          title="Prancheta tática"
          subtitle="Arraste para posicionar · solte um jogador sobre outro para trocar · clique para escalar · setas movem o selecionado"
          actions={<span className="shape-badge" title="Desenho lido das posições atuais">{shape}</span>}
        >
          <div className="preset-row">
            <span className="kpi-label">Pré-definidos</span>
            <div className="chips">
              {PRESETS[team.modality].map((f) => (
                <button key={f.id} className={`chip ${isPresetMatch(f) ? 'active' : ''}`} onClick={() => { store.applyFormation(f); flash(`Esquema ${f.name} aplicado`); }}>
                  {f.name}
                </button>
              ))}
            </div>
          </div>
          {team.customFormations.length > 0 && (
            <div className="preset-row">
              <span className="kpi-label">Meus esquemas</span>
              <div className="chips">
                {team.customFormations.map((f) => (
                  <span key={f.id} className={`chip saved ${isPresetMatch(f) ? 'active' : ''}`}>
                    <button onClick={() => { store.applyFormation(f); flash(`Esquema "${f.name}" aplicado`); }}>{f.name}</button>
                    <button
                      className="chip-x"
                      aria-label={`Apagar esquema ${f.name}`}
                      onClick={() => window.confirm(`Apagar o esquema "${f.name}"?`) && store.deleteFormation(f.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          <TacticsBoard team={team} selected={selected} onSelect={setSelected} onMove={store.moveSlot} onSwap={store.swapSlots} />

          <div className="toolbar">
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder={`Nome do esquema (ex.: ${shape} ofensivo)`}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              style={{ flex: 1, minWidth: 180 }}
              aria-label="Nome do esquema"
            />
            <button className="btn primary" onClick={save}>💾 Gravar esquema</button>
            <button className="btn" onClick={mirror} title="Inverte esquerda/direita">⇅ Espelhar</button>
          </div>
        </Card>

        <div className="stack">
          <Card title={sel ? `Vaga ${selected! + 1}: ${ROLE_LABEL[sel.role]}` : 'Escalação'} subtitle={sel ? 'Escolha o atleta e a função desta vaga' : 'Clique num jogador da prancheta para editar a vaga'}>
            {sel ? (
              <div className="stack">
                <label className="ff">
                  <span>Atleta</span>
                  <select value={team.lineup[selected!] ?? ''} onChange={(e) => store.setSlot(selected!, e.target.value || null)}>
                    <option value="">— vaga livre —</option>
                    {[...team.athletes]
                      .sort((a, b) => Number(b.role === sel.role) - Number(a.role === sel.role) || a.number - b.number)
                      .map((a) => {
                        const at = team.lineup.indexOf(a.id);
                        return (
                          <option key={a.id} value={a.id}>
                            {a.number} · {a.nickname || a.name} ({ROLE_LABEL[a.role]}){at >= 0 && at !== selected ? ' — titular em outra vaga' : team.bench.includes(a.id) ? ' — no banco' : ''}
                          </option>
                        );
                      })}
                  </select>
                </label>
                {selected !== 0 && (
                  <label className="ff">
                    <span>Função nesta vaga</span>
                    <select value={sel.role} onChange={(e) => store.setSlotRole(selected!, e.target.value as Role)}>
                      {spec.roles.filter((r) => r !== 'GOL').map((r) => (
                        <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                      ))}
                    </select>
                  </label>
                )}
                {selAthlete && selAthlete.role !== sel.role && (
                  <p className="warn small">⚠ {selAthlete.name} é {ROLE_LABEL[selAthlete.role].toLowerCase()} e está jogando de {ROLE_LABEL[sel.role].toLowerCase()}.</p>
                )}
                <button className="btn" onClick={() => setSelected(null)}>Fechar</button>
              </div>
            ) : (
              <>
                <div className={`count ${complete ? 'ok' : ''}`}>
                  <b>{starters}/{spec.players}</b> titulares
                  {complete ? ' ✓ escalação completa' : ` · faltam ${spec.players - starters}`}
                </div>
                <ol className="lineup-list">
                  {team.formation.slots.map((sl, i) => {
                    const a = team.lineup[i] ? byId.get(team.lineup[i]!) : undefined;
                    return (
                      <li key={i}>
                        <button className="link-row" onClick={() => setSelected(i)}>
                          <span className="role-tag">{sl.role}</span>
                          {a ? <span>{a.number} · {a.nickname || a.name}</span> : <span className="muted">vaga livre</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <button className="btn" onClick={store.autoLineup} disabled={!team.athletes.length}>Escalar automaticamente</button>
                {team.athletes.length === 0 && (
                  <p className="muted small">Nenhum atleta ainda. Cadastre em <a href="#elenco">Elenco</a>.</p>
                )}
              </>
            )}
          </Card>

          <Card title={`Banco de reservas (${team.bench.length}/${spec.benchMax})`} subtitle="Relacionados para o jogo, conforme a regra da modalidade">
            {reserves.length === 0 ? (
              <p className="muted small">Todos os atletas cadastrados estão escalados.</p>
            ) : (
              <ul className="bench">
                {reserves.map((a) => {
                  const on = team.bench.includes(a.id);
                  const full = !on && team.bench.length >= spec.benchMax;
                  return (
                    <li key={a.id}>
                      <label className={`check ${full ? 'disabled' : ''}`} title={full ? `Limite de ${spec.benchMax} reservas atingido` : undefined}>
                        <input type="checkbox" checked={on} disabled={full} onChange={() => store.toggleBench(a.id)} />
                        <span className="role-tag">{a.role}</span>
                        {a.number} · {a.nickname || a.name}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {team.bench.length >= spec.benchMax && <p className="muted small">Limite atingido: {spec.benchMax} reservas no {spec.short.toLowerCase()}.</p>}
          </Card>

          <Card title="Usar na partida">
            <label className={`switch ${team.useInMatch ? 'on' : ''}`}>
              <input type="checkbox" checked={team.useInMatch} disabled={!starters} onChange={(e) => store.setUseInMatch(e.target.checked)} />
              <span className="knob" aria-hidden />
              Usar este time e esquema na partida simulada
            </label>
            <p className="muted small">
              A partida simulada é sempre de <b>{spec.label.toLowerCase()}</b> ({spec.players} × {spec.players}, {spec.length} × {spec.width} m, {SIM_CONFIG[team.modality].duration / 120} + {SIM_CONFIG[team.modality].duration / 120} min). Ligado, o replay e os
              relatórios usam seus atletas <b>e o desenho da prancheta</b>; vagas livres ficam com jogadores simulados.
            </p>
          </Card>
        </div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
