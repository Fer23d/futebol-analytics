# Serviço de sensores

Lê o CSV exportado pelos coletes (GPS + IMU + cinta cardíaca) e converte para o sistema de coordenadas do campo.

```bash
pip install -r requirements.txt
python ingest.py --csv atleta10.csv --stadium stadium.json --player home-10 --kickoff 2026-11-08T19:00:00Z --out home-10.json
```

- **Calibração do estádio**: anote a latitude e longitude de 3 ou 4 cantos, uma única vez (`stadium.example.json`).
- **Taxa de amostragem**: os 10 Hz do colete viram 1 Hz (média por segundo).
- **Sincronia com o vídeo**: `estimate_offset()` correlaciona a velocidade do GPS com a velocidade calculada pelo vídeo e devolve o deslocamento de tempo em segundos.
