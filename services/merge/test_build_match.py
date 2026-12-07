"""Teste com dados sintéticos: python -m unittest test_build_match.py (dentro de services/merge)."""
import unittest

import numpy as np

from build_match import FORMAT, build

N = 600
HALF = 300
L, W = 105.0, 68.0


def path(seed: int):
    """Trajetória suave (m) de um atleta, em coordenadas de câmera fixa."""
    t = np.arange(N)
    r = np.random.default_rng(seed)
    cx, cy = 20 + seed * 15, 15 + seed * 9
    x = cx + 8 * np.sin(t / (25 + seed)) + 3 * np.sin(t / 7 + seed)
    y = cy + 6 * np.cos(t / (31 + seed)) + 2 * np.cos(t / 5 + seed)
    return x + r.normal(0, 0.1, N), y + r.normal(0, 0.1, N)


def fragments(x, y, first_id, cluster, cuts=(150, 400)):
    """Divide a trajetória em pedaços com 3 s de buraco, cada um com um track_id novo."""
    out, start, tid = [], 0, first_id
    for c in list(cuts) + [N]:
        ss = [{"t": int(t), "x": float(x[t]), "y": float(y[t])} for t in range(start, c - 3 if c < N else N)]
        out.append({"track_id": tid, "team_cluster": cluster, "samples": ss})
        start, tid = c, tid + 1
    return out


class BuildMatchTest(unittest.TestCase):
    def setUp(self):
        self.paths = {pid: path(i) for i, pid in enumerate(["home-10", "home-7", "home-5", "away-9"])}
        tracks = []
        tracks += fragments(*self.paths["home-10"], 100, 0)
        tracks += fragments(*self.paths["home-7"], 200, 0)
        tracks += fragments(*self.paths["home-5"], 300, 0)  # sem sensor -> fica pendente
        tracks += fragments(*self.paths["away-9"], 400, 1)  # visitante -> atribuído à mão
        tracks.append({"track_id": 999, "team_cluster": 1, "samples": [{"t": t, "x": 52.0, "y": 1.0} for t in range(0, 500)]})
        self.video = {"source": "video", "sample_hz": 1, "tracks": tracks, "ball": [{"t": t, "x": 50.0, "y": 30.0} for t in range(N)]}

        r = np.random.default_rng(42)

        def sensor(pid, lag=0):
            x, y = self.paths[pid]
            sp = np.hypot(np.diff(x, prepend=x[0]), np.diff(y, prepend=y[0]))
            ss = []
            for t in range(N):
                src = t + lag  # o relógio do colete está atrasado `lag` segundos
                if 0 <= src < N:
                    ss.append({"t": t, "x": float(x[src] + r.normal(0, 0.5)), "y": float(y[src] + r.normal(0, 0.5)),
                               "speed": float(sp[src]), "hr": 150.0})
            return {"source": "sensor", "sample_hz": 1, "player_id": pid, "samples": ss}

        self.sensors = [sensor("home-10"), sensor("home-7", lag=0)]
        self.config = {
            "date": "2026-12-06",
            "modality": "campo",
            "duration": N,
            "half_time": HALF,
            "home_attacks_first_half": "right",
            "teams": {"home": {"name": "Casa", "short": "CAS"}, "away": {"name": "Fora", "short": "FOR"}},
            "players": [
                {"id": "home-10", "name": "Dez", "number": 10, "team": "home", "role": "MEI"},
                {"id": "home-7", "name": "Sete", "number": 7, "team": "home", "role": "PON"},
                {"id": "home-5", "name": "Cinco", "number": 5, "team": "home", "role": "VOL"},
                {"id": "away-9", "name": "Nove", "number": 9, "team": "away", "role": "ATA"},
            ],
            "video": {"assign": {"400": "away-9", "999": "ignorar"}},
        }

    def test_costura_e_identifica_pelo_sensor(self):
        out, chains, pending, sides, log = build(self.config, self.video, self.sensors)
        self.assertEqual(out["format"], FORMAT)
        by = {p["id"]: p for p in out["players"]}
        # todos os pedaços de cada atleta com sensor foram identificados
        for pid in ("home-10", "home-7"):
            named = [f for c in chains if c.player_id == pid for f in c.fragments]
            self.assertEqual(len(named), 3, pid)  # os 3 pedaços foram reconhecidos pelo sensor
            vx = np.array([np.nan if v is None else v for v in by[pid]["video"]["x"]])
            self.assertGreater(np.sum(~np.isnan(vx)), N * 0.9)
        # só o primeiro pedaço do visitante foi atribuído à mão; o resto ficou pendente
        self.assertIn("away-9", by)
        # home-5 não tem sensor nem atribuição: fica pendente e fora do arquivo
        self.assertNotIn("home-5", by)
        self.assertTrue(any(c.cluster == 0 for c in pending))
        # o track "ignorar" (árbitro) não aparece em lugar nenhum
        self.assertFalse(any(f.track_id == 999 for c in chains for f in c.fragments))
        self.assertEqual(sides.get(0), "home")
        self.assertEqual(sides.get(1), "away")  # deduzido: a outra cor é o outro time
        self.assertEqual(len(out["ball"]["x"]), N)

    def test_casa_sempre_ataca_para_a_direita(self):
        out, *_ = build(self.config, self.video, self.sensors)
        x_raw, y_raw = self.paths["home-10"]
        p = next(p for p in out["players"] if p["id"] == "home-10")
        t1, t2 = 100, 450
        self.assertAlmostEqual(p["video"]["x"][t1], round(x_raw[t1], 2), places=1)
        # 2º tempo: campo girado 180°
        self.assertAlmostEqual(p["video"]["x"][t2], round(L - x_raw[t2], 2), places=1)
        self.assertAlmostEqual(p["video"]["y"][t2], round(W - y_raw[t2], 2), places=1)
        self.assertAlmostEqual(out["ball"]["x"][t2], L - 50.0, places=1)

    def test_atribuicao_manual_nao_bloqueia_o_sensor_no_meio(self):
        # 1º e 3º pedaços do home-10 marcados à mão: o do meio ainda é reconhecido pelo sensor
        cfg = dict(self.config, video={"assign": {"100": "home-10", "102": "home-10", "999": "ignorar"}})
        out, chains, pending, *_ = build(cfg, self.video, self.sensors)
        meio = [c for c in chains for f in c.fragments if f.track_id == 101]
        self.assertEqual(meio[0].player_id, "home-10")
        self.assertTrue(meio[0].how.startswith("sensor"))

    def test_sincroniza_relogio_do_sensor(self):
        sensors = [self.sensors[0]]
        # refaz o sensor do home-7 com relógio 4 s atrasado
        x, y = self.paths["home-7"]
        sp = np.hypot(np.diff(x, prepend=x[0]), np.diff(y, prepend=y[0]))
        sensors.append({"source": "sensor", "player_id": "home-7",
                        "samples": [{"t": t, "x": float(x[t + 4]), "y": float(y[t + 4]), "speed": float(sp[t + 4])} for t in range(N - 4)]})
        _, _, _, _, log = build(self.config, self.video, sensors, auto_sync=True)
        self.assertTrue(any("home-7" in line and "+4 s" in line for line in log), log)


if __name__ == "__main__":
    unittest.main()
