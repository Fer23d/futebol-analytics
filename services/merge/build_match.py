"""
Junta o rastreamento do vídeo e os arquivos dos sensores num ARQUIVO DE PARTIDA que o site importa
(botão "Importar partida"). Formato: docs/schema/partida.schema.json.

Etapas
  1. Lê a configuração da partida (times, atletas, modalidade, lado de ataque).
  2. Lê os sensores (saída de services/sensors/ingest.py) — o colete já diz quem é o atleta.
  3. Lê o vídeo (saída de services/vision/pipeline.py) — pedaços de trajetória sem identidade.
  4. Costura os pedaços: quando um some e outro aparece perto, logo depois e do mesmo time, é a mesma pessoa.
  5. Identifica as trajetórias:
       a) pelo que você escreveu em "video.assign" na configuração (track_id -> atleta), e
       b) automaticamente, comparando com a posição do sensor de cada atleta.
  6. (opcional, --auto-sync) acerta o relógio de cada sensor com o vídeo pela velocidade.
  7. Gira o campo onde for preciso para que a casa sempre ataque para a direita (os times trocam de
     lado no intervalo) e grava o arquivo.

As trajetórias que não deu para identificar aparecem num relatório (e em --report, se pedido):
olhe início, fim e posição média, e escreva em "video.assign" a qual atleta cada uma pertence.

Uso:
    python build_match.py --config partida.json --video tracking.json \\
        --sensor home-10.json home-7.json --out partida-completa.json --report pendentes.csv
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

FORMAT = "futebol-analytics/partida"
VERSION = 1
FIELD = {"campo": (105.0, 68.0), "society": (50.0, 30.0), "futsal": (40.0, 20.0)}

# costura de pedaços do vídeo
STITCH_MAX_GAP_S = 8
STITCH_MAX_SPEED = 8.0  # m/s — mais rápido que isso não é a mesma pessoa
STITCH_SLACK_M = 3.0
# identificação automática pelo sensor
MATCH_MIN_OVERLAP_S = 20
MATCH_MAX_MEAN_DIST_M = 6.0  # no campo de 105 m; diminui em quadra menor (ver build)


@dataclass
class Fragment:
    track_id: int
    cluster: int
    t: np.ndarray
    x: np.ndarray
    y: np.ndarray

    @property
    def start(self) -> int:
        return int(self.t[0])

    @property
    def end(self) -> int:
        return int(self.t[-1])


@dataclass
class Chain:
    id: str
    cluster: int
    fragments: list[Fragment] = field(default_factory=list)
    player_id: str | None = None
    how: str = ""

    @property
    def start(self) -> int:
        return min(f.start for f in self.fragments)

    @property
    def end(self) -> int:
        return max(f.end for f in self.fragments)

    def samples(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        t = np.concatenate([f.t for f in self.fragments])
        x = np.concatenate([f.x for f in self.fragments])
        y = np.concatenate([f.y for f in self.fragments])
        order = np.argsort(t, kind="stable")
        return t[order], x[order], y[order]


def load_json(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def to_series(samples: list[dict], key: str, n: int, offset: int = 0) -> np.ndarray:
    out = np.full(n, np.nan)
    for s in samples:
        t = int(s["t"]) + offset
        if 0 <= t < n and s.get(key) is not None:
            out[t] = float(s[key])
    return out


def load_fragments(video: dict) -> list[Fragment]:
    frags = []
    for tr in video.get("tracks", []):
        ss = sorted(tr.get("samples", []), key=lambda s: s["t"])
        if len(ss) < 2:
            continue
        frags.append(
            Fragment(
                track_id=int(tr["track_id"]),
                cluster=int(tr.get("team_cluster", 0)),
                t=np.array([s["t"] for s in ss], dtype=int),
                x=np.array([s["x"] for s in ss], dtype=float),
                y=np.array([s["y"] for s in ss], dtype=float),
            )
        )
    return frags


def stitch(frags: list[Fragment], half: int | None = None, start_id: int = 1) -> list[Chain]:
    """
    Liga, em ordem de início, cada pedaço ao fim de trajetória mais plausível do mesmo time.
    Conservador: se houver duas opções parecidas (jogadores próximos), não liga — é melhor deixar
    dois pedaços para você identificar do que misturar dois atletas. Nunca atravessa o intervalo.
    """
    chains: list[Chain] = []
    for f in sorted(frags, key=lambda f: f.start):
        cands = []
        for c in chains:
            if c.cluster != f.cluster:
                continue
            last = max(c.fragments, key=lambda g: g.end)
            gap = f.start - last.end
            if gap <= 0 or gap > STITCH_MAX_GAP_S:
                continue
            if half is not None and last.end < half <= f.start:
                continue
            d = float(np.hypot(f.x[0] - last.x[-1], f.y[0] - last.y[-1]))
            if d <= STITCH_MAX_SPEED * gap + STITCH_SLACK_M:
                cands.append((d, c))
        cands.sort(key=lambda z: z[0])
        ambiguous = len(cands) > 1 and cands[1][0] < cands[0][0] * 2 + 1.5
        if cands and not ambiguous:
            cands[0][1].fragments.append(f)
        else:
            chains.append(Chain(id=f"c{start_id + len(chains)}", cluster=f.cluster, fragments=[f]))
    return chains


def overlaps(a: Chain, b: Chain) -> bool:
    return a.start <= b.end and b.start <= a.end


def auto_assign(chains: list[Chain], sensors: dict[str, tuple[np.ndarray, np.ndarray]], taken: dict[str, list[Chain]], max_dist: float = MATCH_MAX_MEAN_DIST_M) -> None:
    """Dá a cada trajetória livre o atleta cujo sensor anda junto dela (menor distância média)."""
    cands = []
    for c in chains:
        if c.player_id:
            continue
        t, x, y = c.samples()
        for pid, (sx, sy) in sensors.items():
            ok = (t >= 0) & (t < len(sx))
            tt = t[ok]
            if not len(tt):
                continue
            px, py = sx[tt], sy[tt]
            valid = ~np.isnan(px)
            if valid.sum() < MATCH_MIN_OVERLAP_S:
                continue
            d = float(np.mean(np.hypot(x[ok][valid] - px[valid], y[ok][valid] - py[valid])))
            if d <= max_dist:
                cands.append((d, c, pid))
    for d, c, pid in sorted(cands, key=lambda z: z[0]):
        if c.player_id:
            continue
        if any(overlaps(c, o) for o in taken.get(pid, [])):
            continue  # o atleta já tem uma trajetória neste intervalo
        c.player_id, c.how = pid, f"sensor ({d:.1f} m)"
        taken.setdefault(pid, []).append(c)


def estimate_offset(sensor_speed: np.ndarray, video_speed: np.ndarray, max_lag: int = 120) -> tuple[int, float]:
    """Deslocamento (s) a somar no sensor para alinhar com o vídeo, e a correlação obtida."""
    ok = ~np.isnan(sensor_speed) & ~np.isnan(video_speed)
    if ok.sum() < 120:
        return 0, 0.0
    a = np.where(np.isnan(sensor_speed), np.nanmean(sensor_speed), sensor_speed)
    b = np.where(np.isnan(video_speed), np.nanmean(video_speed), video_speed)
    a = (a - a.mean()) / (a.std() + 1e-9)
    b = (b - b.mean()) / (b.std() + 1e-9)
    best, best_c = 0, -np.inf
    n = len(a)
    for lag in range(-max_lag, max_lag + 1):
        if lag >= 0:
            c = float(np.mean(a[: n - lag] * b[lag:])) if n - lag > 60 else -np.inf
        else:
            c = float(np.mean(a[-lag:] * b[: n + lag])) if n + lag > 60 else -np.inf
        if c > best_c:
            best, best_c = lag, c
    return best, best_c


def speed_of(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    v = np.full(len(x), np.nan)
    v[1:] = np.hypot(np.diff(x), np.diff(y))
    return v


def rnd(a: np.ndarray, digits: int = 2) -> list:
    return [None if np.isnan(v) else round(float(v), digits) for v in a]


def build(config: dict, video: dict | None, sensor_files: list[dict], auto_sync: bool = False):
    modality = config.get("modality", "campo")
    if modality not in FIELD:
        raise SystemExit('"modality" precisa ser "campo", "society" ou "futsal"')
    L = float(config.get("length", FIELD[modality][0]))
    W = float(config.get("width", FIELD[modality][1]))
    roster = {p["id"]: p for p in config["players"]}
    offsets = {k: int(v) for k, v in config.get("sensor_offsets", {}).items()}
    log: list[str] = []

    # duração: o que a configuração disser, ou o último segundo com dado
    last_t = 0
    for sf in sensor_files:
        if sf.get("samples"):
            last_t = max(last_t, max(int(s["t"]) for s in sf["samples"]) + offsets.get(sf.get("player_id", ""), 0))
    frags = load_fragments(video) if video else []
    for f in frags:
        last_t = max(last_t, f.end)
    n = int(config.get("duration", last_t + 1))
    half = int(config.get("half_time", n // 2))

    # sensores
    sensors: dict[str, dict[str, np.ndarray]] = {}
    for sf in sensor_files:
        pid = sf.get("player_id")
        if pid not in roster:
            log.append(f"aviso: sensor de '{pid}' ignorado (atleta não está em players da configuração)")
            continue
        off = offsets.get(pid, 0)
        ss = sf.get("samples", [])
        sensors[pid] = {k: to_series(ss, k, n, off) for k in ("x", "y", "speed", "accel", "hr")}

    # vídeo: atribuições manuais primeiro, depois costura e identificação automática
    assign = {int(k): v for k, v in (config.get("video", {}).get("assign", {}) or {}).items()}
    for k, v in assign.items():
        if v not in roster and v != "ignorar":
            raise SystemExit(f'video.assign: o track {k} aponta para "{v}", que não está em players')
    # um item por pedaço: assim o intervalo ocupado do atleta é só onde o pedaço existe (um único
    # bloco do 1º ao último pedaço impediria o sensor de reconhecer os pedaços do meio)
    manual: list[Chain] = []
    free: list[Fragment] = []
    for f in frags:
        pid = assign.get(f.track_id)
        if pid == "ignorar":
            continue  # árbitro, gandula, torcedor...
        if pid:
            manual.append(Chain(id=f"manual-{f.track_id}", cluster=f.cluster, fragments=[f], player_id=pid, how="manual"))
        else:
            free.append(f)
    taken: dict[str, list[Chain]] = {}
    for c in manual:
        taken.setdefault(c.player_id, []).append(c)
    sensor_xy = {pid: (s["x"], s["y"]) for pid, s in sensors.items()}
    max_dist = min(MATCH_MAX_MEAN_DIST_M, max(2.5, MATCH_MAX_MEAN_DIST_M * L / 105.0))
    # 1) cada pedaço comprido é comparado sozinho com os sensores (mais seguro que costurar antes)
    singles = [Chain(id=f"p{f.track_id}", cluster=f.cluster, fragments=[f]) for f in free]
    auto_assign(singles, sensor_xy, taken, max_dist)
    named_singles = [c for c in singles if c.player_id]
    # 2) o que sobrou é costurado e comparado de novo (pedaços curtos juntos ficam comparáveis)
    chains = stitch([c.fragments[0] for c in singles if not c.player_id], half)
    auto_assign(chains, sensor_xy, taken, max_dist)
    chains = named_singles + chains

    # time de cada cor de uniforme (informativo, para o relatório)
    cluster_side: dict[int, str] = {int(k): v for k, v in config.get("video", {}).get("team_cluster", {}).items()}
    if not cluster_side:
        votes: dict[int, dict[str, int]] = {}
        for pid, cs in taken.items():
            for c in cs:
                side = roster[pid]["team"]
                votes.setdefault(c.cluster, {}).setdefault(side, 0)
                votes[c.cluster][side] += 1
        for cl, v in votes.items():
            cluster_side[cl] = max(v, key=v.get)
        # só uma cor reconhecida (ex.: só um time usa colete): a outra é o adversário
        if len(cluster_side) == 1:
            (cl, side), = cluster_side.items()
            cluster_side[1 - cl] = "away" if side == "home" else "home"

    # séries do vídeo por atleta
    video_xy: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    for pid, cs in taken.items():
        vx, vy = np.full(n, np.nan), np.full(n, np.nan)
        for c in cs:
            t, x, y = c.samples()
            ok = (t >= 0) & (t < n)
            vx[t[ok]], vy[t[ok]] = x[ok], y[ok]
        video_xy[pid] = (vx, vy)

    # sincronia automática do relógio dos sensores com o vídeo
    if auto_sync:
        for pid, s in sensors.items():
            if pid not in video_xy or pid in offsets:
                continue
            lag, corr = estimate_offset(s["speed"], speed_of(*video_xy[pid]))
            if lag and corr > 0.5:
                for k in s:
                    s[k] = np.roll(s[k], lag)
                    if lag > 0:
                        s[k][:lag] = np.nan
                    else:
                        s[k][lag:] = np.nan
                log.append(f"{pid}: sensor deslocado {lag:+d} s para alinhar com o vídeo (correlação {corr:.2f})")

    # a casa sempre ataca para a direita: gira o campo nos períodos em que ela atacou para a esquerda
    first = config.get("home_attacks_first_half", "right")
    if first not in ("right", "left"):
        raise SystemExit('"home_attacks_first_half" precisa ser "right" ou "left"')
    flip = np.zeros(n, dtype=bool)
    if first == "left":
        flip[:half] = True
    else:
        flip[half:] = True

    def orient(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        x, y = x.copy(), y.copy()
        x[flip], y[flip] = L - x[flip], W - y[flip]
        return x, y

    players_out = []
    for pid, p in roster.items():
        item = {k: p[k] for k in ("id", "name", "number", "team", "role") if k in p}
        for k in ("hr_max", "hr_rest"):
            if k in p:
                item[k] = p[k]
        has = False
        if pid in video_xy:
            vx, vy = orient(*video_xy[pid])
            item["video"] = {"x": rnd(vx), "y": rnd(vy)}
            has = True
        if pid in sensors:
            s = sensors[pid]
            sx, sy = orient(s["x"], s["y"])
            item["sensor"] = {"x": rnd(sx), "y": rnd(sy), "speed": rnd(s["speed"], 3), "accel": rnd(s["accel"], 3)}
            if not np.all(np.isnan(s["hr"])):
                item["sensor"]["hr"] = rnd(s["hr"], 0)
            has = True
        if has:
            players_out.append(item)
        else:
            log.append(f"aviso: {pid} ({p.get('name', '')}) ficou sem dados — fora do arquivo")

    out = {
        "format": FORMAT,
        "version": VERSION,
        "date": config.get("date", ""),
        "venue": config.get("venue", ""),
        "modality": modality,
        "length": L,
        "width": W,
        "duration": n,
        "half_time": half,
        "teams": config["teams"],
        "players": players_out,
    }
    if video and video.get("ball"):
        bx, by = orient(to_series(video["ball"], "x", n), to_series(video["ball"], "y", n))
        out["ball"] = {"x": rnd(bx), "y": rnd(by)}
    if config.get("events"):
        out["events"] = config["events"]

    pending = [c for c in chains if not c.player_id]
    return out, chains + manual, pending, cluster_side, log


def write_report(path: Path, pending: list[Chain], cluster_side: dict[int, str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["trajetoria", "time_provavel", "inicio_s", "fim_s", "duracao_s", "x_medio", "y_medio", "track_ids"])
        for c in sorted(pending, key=lambda c: -(c.end - c.start)):
            _, x, y = c.samples()
            w.writerow([c.id, cluster_side.get(c.cluster, f"cor {c.cluster}"), c.start, c.end, c.end - c.start,
                        f"{x.mean():.1f}", f"{y.mean():.1f}", " ".join(str(f.track_id) for f in c.fragments)])


def main() -> None:
    # console do Windows: garante acentos certos
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, required=True, help="partida.json (veja partida.example.json)")
    ap.add_argument("--video", type=Path, help="saída de services/vision/pipeline.py")
    ap.add_argument("--sensor", type=Path, nargs="*", default=[], help="saídas de services/sensors/ingest.py")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--report", type=Path, help="CSV com as trajetórias do vídeo ainda sem atleta")
    ap.add_argument("--auto-sync", action="store_true", help="acerta o relógio de cada sensor pelo vídeo")
    args = ap.parse_args()
    if not args.video and not args.sensor:
        raise SystemExit("Informe --video e/ou --sensor")

    out, chains, pending, cluster_side, log = build(
        load_json(args.config),
        load_json(args.video) if args.video else None,
        [load_json(p) for p in args.sensor],
        auto_sync=args.auto_sync,
    )
    args.out.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    named = [c for c in chains if c.player_id]
    print(f"Partida: {out['teams']['home']['name']} x {out['teams']['away']['name']} · {out['duration']} s · {len(out['players'])} atletas")
    print(f"Vídeo: {len(chains)} trajetórias ({sum(len(c.fragments) for c in chains)} pedaços) · {len(named)} identificadas · {len(pending)} pendentes")
    for c in sorted(named, key=lambda c: c.player_id or ""):
        print(f"  {c.player_id:<12} {c.start:>5}-{c.end:<5} s  via {c.how}")
    for line in log:
        print(line)
    if pending:
        print("Trajetórias sem atleta (as mais longas primeiro) — escreva em video.assign da configuração:")
        for c in sorted(pending, key=lambda c: -(c.end - c.start))[:15]:
            _, x, y = c.samples()
            ids = ",".join(str(f.track_id) for f in c.fragments)
            print(f"  {c.id:<6} {cluster_side.get(c.cluster, f'cor {c.cluster}'):<5} {c.start:>5}-{c.end:<5} s  posição média ({x.mean():.0f}, {y.mean():.0f}) m  tracks {ids}")
        if args.report:
            write_report(args.report, pending, cluster_side)
            print(f"Relatório completo em {args.report}")
    print(f"Arquivo gerado: {args.out} — no site, use \"Importar partida\".")


if __name__ == "__main__":
    main()
