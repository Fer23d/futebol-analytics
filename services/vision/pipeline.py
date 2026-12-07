"""
Pipeline de visão computacional: vídeo -> rastreamento dos atletas em metros (1 Hz).

Etapas
  1. Detecção (YOLO) de jogadores, goleiros, árbitro e bola, quadro a quadro.
  2. Rastreamento multi-objeto (ByteTrack) -> cada pessoa ganha um track_id.
  3. Times: K-Means (k=2) na cor média do tronco de cada jogador.
  4. Homografia: 4+ pontos do campo marcados na calibração -> pixels viram metros.
  5. Reamostragem para 1 Hz e exportação no formato `docs/schema/tracking.schema.json`.

A identidade (track_id -> atleta) é resolvida depois, na interface, com um clique
("este é o camisa 10") ou por OCR do número. Nada de reconhecimento facial: ver docs/ARQUITETURA.md (LGPD).

Uso:
    python pipeline.py --video jogo.mp4 --calib calib.json --out tracking.json
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import supervision as sv
from sklearn.cluster import KMeans
from ultralytics import YOLO

PITCH_L, PITCH_W = 105.0, 68.0
# classes do COCO usadas por um YOLO genérico; com um modelo treinado em futebol,
# troque por {"player": 0, "goalkeeper": 1, "referee": 2, "ball": 3}
PERSON, SPORTS_BALL = 0, 32


@dataclass
class Calibration:
    """Pontos do vídeo (px) e seus correspondentes no campo (m). Mínimo 4."""

    image_points: np.ndarray
    pitch_points: np.ndarray

    @classmethod
    def load(cls, path: Path) -> "Calibration":
        data = json.loads(path.read_text(encoding="utf-8"))
        return cls(
            image_points=np.array(data["image_points"], dtype=np.float32),
            pitch_points=np.array(data["pitch_points"], dtype=np.float32),
        )

    def homography(self) -> np.ndarray:
        h, _ = cv2.findHomography(self.image_points, self.pitch_points, cv2.RANSAC)
        return h


def to_pitch(h: np.ndarray, points_px: np.ndarray) -> np.ndarray:
    """Converte pontos (N, 2) em pixels para metros no campo."""
    if len(points_px) == 0:
        return points_px
    pts = points_px.reshape(-1, 1, 2).astype(np.float32)
    return cv2.perspectiveTransform(pts, h).reshape(-1, 2)


def torso_color(frame: np.ndarray, box: np.ndarray) -> np.ndarray:
    """Cor média (Lab) da parte superior do bounding box — o uniforme."""
    x1, y1, x2, y2 = box.astype(int)
    h = y2 - y1
    crop = frame[y1 + int(h * 0.15) : y1 + int(h * 0.5), x1:x2]
    if crop.size == 0:
        return np.zeros(3)
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    return lab.reshape(-1, 3).mean(axis=0)


def run(video: Path, calib: Path, out: Path, model_path: str, sample_hz: float, length: float = PITCH_L, width: float = PITCH_W) -> None:
    model = YOLO(model_path)
    tracker = sv.ByteTrack()
    h = Calibration.load(calib).homography()

    info = sv.VideoInfo.from_video_path(str(video))
    step = max(1, round(info.fps / sample_hz))

    positions: dict[int, dict[int, tuple[float, float]]] = defaultdict(dict)
    colors: dict[int, list[np.ndarray]] = defaultdict(list)
    ball: dict[int, tuple[float, float]] = {}

    for idx, frame in enumerate(sv.get_video_frames_generator(str(video))):
        result = model(frame, verbose=False)[0]
        det = sv.Detections.from_ultralytics(result)

        balls = det[det.class_id == SPORTS_BALL]
        people = tracker.update_with_detections(det[det.class_id == PERSON])

        if idx % step:
            continue
        second = int(idx / info.fps)

        # ponto de contato com o chão = centro da base do bounding box
        feet = people.get_anchors_coordinates(sv.Position.BOTTOM_CENTER)
        for tid, xy, box in zip(people.tracker_id, to_pitch(h, feet), people.xyxy):
            if 0 <= xy[0] <= length and 0 <= xy[1] <= width:
                positions[int(tid)][second] = (float(xy[0]), float(xy[1]))
                if len(colors[int(tid)]) < 30:
                    colors[int(tid)].append(torso_color(frame, box))

        if len(balls):
            b = to_pitch(h, balls.get_anchors_coordinates(sv.Position.CENTER))[0]
            ball[second] = (float(b[0]), float(b[1]))

    # separação dos times pela cor do uniforme
    ids = [tid for tid in colors if len(positions[tid]) > 30]
    feats = np.array([np.median(colors[tid], axis=0) for tid in ids])
    labels = KMeans(n_clusters=2, n_init=10, random_state=0).fit_predict(feats) if len(ids) >= 2 else [0] * len(ids)

    payload = {
        "source": "video",
        "sample_hz": sample_hz,
        "video": video.name,
        "tracks": [
            {
                "track_id": tid,
                "team_cluster": int(lbl),
                "samples": [{"t": t, "x": x, "y": y} for t, (x, y) in sorted(positions[tid].items())],
            }
            for tid, lbl in zip(ids, labels)
        ],
        "ball": [{"t": t, "x": x, "y": y} for t, (x, y) in sorted(ball.items())],
    }
    out.write_text(json.dumps(payload), encoding="utf-8")
    print(f"{len(ids)} tracks exportados para {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", type=Path, required=True)
    ap.add_argument("--calib", type=Path, required=True, help="JSON com image_points e pitch_points")
    ap.add_argument("--out", type=Path, default=Path("tracking.json"))
    ap.add_argument("--model", default="yolo11m.pt", help="pesos YOLO (ideal: modelo treinado em futebol)")
    ap.add_argument("--hz", type=float, default=1.0, help="taxa de amostragem da saída")
    ap.add_argument("--length", type=float, default=PITCH_L, help="comprimento do campo/quadra (m) — society ~50, futsal ~40")
    ap.add_argument("--width", type=float, default=PITCH_W, help="largura do campo/quadra (m) — society ~30, futsal ~20")
    args = ap.parse_args()
    run(args.video, args.calib, args.out, args.model, args.hz, args.length, args.width)
