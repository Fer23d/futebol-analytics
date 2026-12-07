"""
Ingestão de dados de coletes GPS/IMU + cinta cardíaca.

Entrada: CSV exportado do fornecedor (um arquivo por atleta), com colunas
    timestamp (ISO 8601 ou epoch ms), lat, lon, speed_kmh, hr, accel   (accel opcional)
Saída: JSON no formato `docs/schema/tracking.schema.json`, com posição em METROS no
sistema de coordenadas do campo, 1 Hz.

Conversão lat/lon -> campo: o usuário registra a coordenada GPS de 3 ou 4 cantos do campo
uma única vez (arquivo de calibração do estádio). Ajustamos uma transformação afim por
mínimos quadrados, que é exata o bastante para um campo de 105 m.

Sincronização com o vídeo: `estimate_offset` cruza a velocidade do GPS com a velocidade
derivada do vídeo e encontra o deslocamento de tempo que maximiza a correlação.

Uso:
    python ingest.py --csv atleta10.csv --stadium estadio.json --player home-10 --out home-10.json
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd

PITCH_CORNERS_M = {
    "top_left": (0.0, 0.0),
    "top_right": (105.0, 0.0),
    "bottom_right": (105.0, 68.0),
    "bottom_left": (0.0, 68.0),
}
EARTH_R = 6_371_000.0


def latlon_to_local(lat: np.ndarray, lon: np.ndarray, lat0: float, lon0: float) -> np.ndarray:
    """Projeção equiretangular local (metros) em torno de (lat0, lon0)."""
    x = np.radians(lon - lon0) * EARTH_R * math.cos(math.radians(lat0))
    y = np.radians(lat - lat0) * EARTH_R
    return np.column_stack([x, y])


def fit_affine(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """Afim 2D (3x2) que leva src -> dst por mínimos quadrados."""
    a = np.hstack([src, np.ones((len(src), 1))])
    m, *_ = np.linalg.lstsq(a, dst, rcond=None)
    return m


def load_stadium(path: Path):
    data = json.loads(path.read_text(encoding="utf-8"))
    names = [k for k in PITCH_CORNERS_M if k in data["corners"]]
    if len(names) < 3:
        raise ValueError("informe pelo menos 3 cantos do campo")
    lat = np.array([data["corners"][k]["lat"] for k in names])
    lon = np.array([data["corners"][k]["lon"] for k in names])
    lat0, lon0 = float(lat.mean()), float(lon.mean())
    local = latlon_to_local(lat, lon, lat0, lon0)
    # campo/quadra com outras medidas (society, futsal): "length"/"width" em metros no JSON
    L, W = float(data.get("length", 105.0)), float(data.get("width", 68.0))
    pitch = np.array([PITCH_CORNERS_M[k] for k in names]) * np.array([L / 105.0, W / 68.0])
    return fit_affine(local, pitch), lat0, lon0


def ingest(csv: Path, stadium: Path, player_id: str, kickoff: pd.Timestamp | None) -> dict:
    df = pd.read_csv(csv)
    ts = df["timestamp"]
    df["ts"] = pd.to_datetime(ts, unit="ms", utc=True) if np.issubdtype(ts.dtype, np.number) else pd.to_datetime(ts, utc=True)
    df = df.set_index("ts").sort_index()

    # reamostra para 1 Hz (média) — o colete costuma gravar a 10 Hz
    cols = [c for c in ["lat", "lon", "speed_kmh", "hr", "accel"] if c in df.columns]
    df = df[cols].resample("1s").mean().interpolate(limit=3)

    affine, lat0, lon0 = load_stadium(stadium)
    local = latlon_to_local(df["lat"].to_numpy(), df["lon"].to_numpy(), lat0, lon0)
    xy = np.hstack([local, np.ones((len(local), 1))]) @ affine

    start = kickoff or df.index[0]
    t = ((df.index - start).total_seconds()).astype(int)

    samples = []
    for i, sec in enumerate(t):
        if sec < 0 or np.isnan(xy[i]).any():
            continue
        s = {"t": int(sec), "x": round(float(xy[i, 0]), 2), "y": round(float(xy[i, 1]), 2),
             "speed": round(float(df["speed_kmh"].iloc[i]) / 3.6, 3)}
        if "hr" in df and not np.isnan(df["hr"].iloc[i]):
            s["hr"] = round(float(df["hr"].iloc[i]), 1)
        if "accel" in df and not np.isnan(df["accel"].iloc[i]):
            s["accel"] = round(float(df["accel"].iloc[i]), 3)
        samples.append(s)

    return {"source": "sensor", "sample_hz": 1, "player_id": player_id, "samples": samples}


def estimate_offset(sensor_speed: np.ndarray, video_speed: np.ndarray, max_lag: int = 120) -> int:
    """Deslocamento (s) a somar no sensor para alinhar com o vídeo (correlação cruzada)."""
    a = (sensor_speed - sensor_speed.mean()) / (sensor_speed.std() + 1e-9)
    b = (video_speed - video_speed.mean()) / (video_speed.std() + 1e-9)
    best, best_lag = -np.inf, 0
    for lag in range(-max_lag, max_lag + 1):
        x, y = (a[lag:], b[: len(a) - lag]) if lag >= 0 else (a[: lag], b[-lag : len(a)])
        n = min(len(x), len(y))
        if n < 60:
            continue
        c = float(np.dot(x[:n], y[:n]) / n)
        if c > best:
            best, best_lag = c, lag
    return -best_lag


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", type=Path, required=True)
    ap.add_argument("--stadium", type=Path, required=True, help="JSON com lat/lon dos cantos do campo")
    ap.add_argument("--player", required=True, help="id do atleta, ex.: home-10")
    ap.add_argument("--kickoff", help="horário do apito inicial (ISO 8601)")
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    kickoff = pd.Timestamp(args.kickoff, tz="UTC") if args.kickoff else None
    result = ingest(args.csv, args.stadium, args.player, kickoff)
    args.out.write_text(json.dumps(result), encoding="utf-8")
    print(f"{len(result['samples'])} amostras -> {args.out}")
