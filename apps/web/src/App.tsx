import { useEffect, useMemo, useState } from 'react';
import type { DataSource } from './domain/types';
import { simulateMatch } from './data/simulator';
import { TeamContext, teamToSimOptions } from './data/teamContext';
import { useTeamStore } from './data/teamStore';
import { AppContext, periodRange, type PeriodKey } from './state';
import { THEMES, ThemeContext, type ThemeMode } from './theme/theme';
import { CompareView } from './views/CompareView';
import { PlayerView } from './views/PlayerView';
import { ReplayView } from './views/ReplayView';
import { ReportView } from './views/ReportView';
import { RosterView } from './views/RosterView';
import { SourcesView } from './views/SourcesView';
import { TeamSetupView } from './views/TeamSetupView';
import { TeamView } from './views/TeamView';

const TABS = [
  { id: 'time', label: 'Time', view: TeamSetupView },
  { id: 'elenco', label: 'Elenco', view: RosterView },
  { id: 'partida', label: 'Partida', view: ReplayView },
  { id: 'jogador', label: 'Jogador', view: PlayerView },
  { id: 'comparar', label: 'Comparar', view: CompareView },
  { id: 'equipe', label: 'Equipe', view: TeamView },
  { id: 'fontes', label: 'Vídeo × Sensor', view: SourcesView },
  { id: 'relatorio', label: 'Relatório', view: ReportView },
] as const;

type TabId = (typeof TABS)[number]['id'];

function useHashTab(): TabId {
  const read = () => {
    const h = window.location.hash.replace('#', '');
    return (TABS.find((t) => t.id === h)?.id ?? 'partida') as TabId;
  };
  const [tab, setTab] = useState<TabId>(read);
  useEffect(() => {
    const on = () => setTab(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return tab;
}

export function App() {
  const [seed, setSeed] = useState(7);
  const teamStore = useTeamStore();
  // a partida só é recalculada quando o que o simulador usa muda (não a cada tecla no formulário)
  const simKey = JSON.stringify(teamToSimOptions(teamStore.team));
  const match = useMemo(() => {
    try {
      return simulateMatch(seed, JSON.parse(simKey));
    } catch (err) {
      // nunca deixa a tela em branco por causa de um esquema/elenco inesperado
      console.error('Falha ao simular com o time cadastrado; usando partida padrão.', err);
      return simulateMatch(seed);
    }
  }, [seed, simKey]);
  const [playerId, setPlayerId] = useState('home-10');
  const [source, setSource] = useState<DataSource>('fusion');
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [mode, setMode] = useState<ThemeMode>(
    () => (localStorage.getItem('theme') as ThemeMode) ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  );
  const tab = useHashTab();

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem('theme', mode);
  }, [mode]);

  const range = useMemo(() => periodRange(match, period), [match, period]);
  const player =
    match.players.find((p) => p.id === playerId) ??
    match.players.find((p) => p.team === 'home' && p.role !== 'GOL') ??
    match.players[0];
  const View = TABS.find((t) => t.id === tab)!.view;

  return (
    <TeamContext.Provider value={teamStore}>
    <ThemeContext.Provider value={THEMES[mode]}>
      <AppContext.Provider value={{ match, player, setPlayerId, source, setSource, period, setPeriod, range }}>
        <div className="app">
          <header className="topbar no-print">
            <div className="brand">
              <span className="logo" aria-hidden>
                ◉
              </span>
              <div>
                <b>Futebol Analytics</b>
                <span className="muted small">
                  {match.teams.home.name} × {match.teams.away.name} · {new Date(match.date).toLocaleDateString('pt-BR')}
                </span>
              </div>
            </div>
            <nav className="tabs">
              {TABS.map((t) => (
                <a key={t.id} href={`#${t.id}`} className={t.id === tab ? 'active' : ''}>
                  {t.label}
                </a>
              ))}
            </nav>
            <div className="actions">
              <button className="btn" onClick={() => setSeed(Math.floor(Math.random() * 100000))} title="Gera outra partida simulada">
                ↻ Nova partida
              </button>
              <button className="btn" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label="Alternar tema">
                {mode === 'dark' ? '☀' : '☾'}
              </button>
            </div>
          </header>
          <main className="content">
            <View />
          </main>
          <footer className="foot no-print muted small">
            Dados simulados (seed {match.seed}) · {match.events.length} eventos · {match.players.length} atletas × {match.duration} amostras por fonte
          </footer>
        </div>
      </AppContext.Provider>
    </ThemeContext.Provider>
    </TeamContext.Provider>
  );
}
