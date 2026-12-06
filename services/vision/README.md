# Serviço de visão

Transforma o vídeo de um jogo em posições dos atletas, em metros e a 1 Hz.

```bash
python -m venv .venv && .venv/Scripts/activate      # Windows
pip install -r requirements.txt
python pipeline.py --video jogo.mp4 --calib calib.json --out tracking.json
```

| Etapa | Ferramenta | Observação |
|---|---|---|
| Detecção | YOLO (Ultralytics) | Use um modelo treinado em futebol: o modelo genérico do COCO erra a bola com frequência |
| Rastreamento | ByteTrack (`supervision`) | Mantém o `track_id` enquanto o atleta continua visível |
| Times | K-Means na cor do uniforme | O goleiro e o árbitro precisam ser tratados à parte |
| Metros | Homografia com 4 pontos ou mais (`calib.json`) | Câmera fixa: calibra uma vez só. Câmera móvel: precisa de detecção de linhas do campo por quadro |
| Identidade | Clique na interface ou OCR do número | **Sem reconhecimento facial** (LGPD) |

> ⚠️ Este é um esqueleto: compila, mas ainda não foi rodado com um vídeo real. O próximo passo é testá-lo com um vídeo gravado por câmera fixa.
