import { useEffect, useMemo, useState } from 'react';
import { MatchMenu } from './components/MatchMenu';
import type { DataSource, Match } from './domain/types';
import { MatchFileError, parseMatchFile } from './data/matchFile';
import { formatMatchDate } from './data/metrics';
import { clearImportedMatch, loadImportedMatch, saveImportedMatch } from './data/matchStorage';
import { simulateMatch } from './data/simulator';
import { TeamContext, teamToSimOptions } from './data/teamContext';
import { useTeamStore } from './data/teamStore';
import { AppContext, periodRange, type PeriodKey } from './state';
import { THEMES, ThemeContext, type ThemeMode } from './theme/theme';
import { CompareView } from './views/CompareView';
import { IdentifyView } from './views/IdentifyView';
import { PlayerView } from './views/PlayerView';
import { ReplayView } from './views/ReplayView';
import { ReportView } from './views/ReportView';
import { RosterView } from './views/RosterView';
import { SourcesView } from './views/SourcesView';
import { TeamSetupView } from './views/TeamSetupView';
import { TeamView } from './views/TeamView';

const TABS = [
  { id: 'time', label: 'Time', view: TeamSetupView, hidden: false },
  { id: 'elenco', label: 'Elenco', view: RosterView, hidden: false },
  { id: 'partida', label: 'Partida', view: ReplayView, hidden: false },
  { id: 'jogador', label: 'Jogador', view: PlayerView, hidden: false },
  { id: 'comparar', label: 'Comparar', view: CompareView, hidden: false },
  { id: 'equipe', label: 'Equipe', view: TeamView, hidden: false },
  { id: 'fontes', label: 'Vídeo × Sensor', view: SourcesView, hidden: false },
  { id: 'relatorio', label: 'Relatório', view: ReportView, hidden: false },
  // aberta pelo menu "📂 Partida"; só aparece na barra enquanto está aberta
  { id: 'identificar', label: 'Identificar atletas', view: IdentifyView, hidden: true },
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
  const simulated = useMemo(() => {
    try {
      return simulateMatch(seed, JSON.parse(simKey));
    } catch (err) {
      // nunca deixa a tela em branco por causa de um esquema/elenco inesperado
      console.error('Falha ao simular com o time cadastrado; usando partida padrão.', err);
      return simulateMatch(seed);
    }
  }, [seed, simKey]);
  // partida real importada (vídeo/sensores); quando existe, substitui a simulada em todas as abas
  const [imported, setImported] = useState<{ match: Match; fileName: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const match = imported?.match ?? simulated;
  const [playerId, setPlayerId] = useState('home-10');
  const [source, setSource] = useState<DataSource>('fusion');

  // reabre a última partida importada
  useEffect(() => {
    loadImportedMatch()
      .then((s) => s && setImported({ match: parseMatchFile(JSON.parse(s.text)), fileName: s.fileName }))
      .catch((err) => console.warn('Partida importada salva não pôde ser reaberta', err));
  }, []);

  // fonte escolhida que a partida não tem (ex.: só vídeo) → usa a disponível
  useEffect(() => {
    if (source === 'sensor' && !match.sources.sensor) setSource(match.sources.video ? 'video' : 'fusion');
    if (source === 'video' && !match.sources.video) setSource('sensor');
  }, [match, source]);

  const importFile = async (file: File) => {
    setLoading(true);
    try {
      const text = await file.text();
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new MatchFileError('O arquivo não é um JSON válido.');
      }
      const m = parseMatchFile(raw);
      setImported({ match: m, fileName: file.name });
      setPlayerId(m.players.find((p) => p.team === 'home' && p.role !== 'GOL')?.id ?? m.players[0].id);
      setPeriod('all');
      await saveImportedMatch({ fileName: file.name, text, importedAt: new Date().toISOString() }).catch((err) =>
        console.warn('Não foi possível guardar a partida no navegador', err),
      );
      if (!/#(partida|jogador|equipe|comparar|fontes|relatorio)$/.test(window.location.hash)) window.location.hash = '#partida';
    } catch (err) {
      window.alert(err instanceof MatchFileError ? err.message : `Não foi possível importar: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  const backToSim = () => {
    setImported(null);
    void clearImportedMatch().catch(() => undefined);
  };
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
                  {match.kind === 'imported' && <span className="badge-real">partida real</span>}
                  {match.teams.home.name} × {match.teams.away.name} · {formatMatchDate(match.date)}
                </span>
              </div>
            </div>
            <nav className="tabs">
              {TABS.filter((t) => !t.hidden || t.id === tab).map((t) => (
                <a key={t.id} href={`#${t.id}`} className={t.id === tab ? 'active' : ''}>
                  {t.label}
                </a>
              ))}
            </nav>
            <div className="actions">
              <MatchMenu match={match} onImport={importFile} onBackToSim={backToSim} busy={loading} />
              {match.kind === 'simulated' && (
                <button className="btn" onClick={() => setSeed(Math.floor(Math.random() * 100000))} title="Gera outra partida simulada">
                  ↻ Nova partida
                </button>
              )}
              <button className="btn" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')} aria-label="Alternar tema">
                {mode === 'dark' ? '☀' : '☾'}
              </button>
            </div>
          </header>
          <main className="content">
            <View />
          </main>
          <footer className="foot no-print muted small">
            {match.kind === 'imported'
              ? `Partida importada (${imported?.fileName}) · fontes: ${[match.sources.video && 'vídeo', match.sources.sensor && 'sensor'].filter(Boolean).join(' + ')} · ${match.players.length} atletas · ${match.events.length} eventos`
              : `Dados simulados (seed ${match.seed}) · ${match.events.length} eventos · ${match.players.length} atletas × ${match.duration} amostras por fonte`}
          </footer>
        </div>
      </AppContext.Provider>
    </ThemeContext.Provider>
    </TeamContext.Provider>
  );
}
