#!/usr/bin/env bash
set -u
cd /workspace/qiyas-build
python3 - <<'PY' > /tmp/live_gate.json
import base64, json
b = base64.b64encode(open('test/person.png','rb').read()).decode()
print(json.dumps({'imageBase64': b}))
PY
echo "== live gate (good photo) =="
curl -s -m 90 -X POST https://qiyas-exjc.onrender.com/api/gate -H 'content-type: application/json' --data @/tmp/live_gate.json
echo
python3 - <<'PY' > /tmp/live_gate_bad.json
from PIL import Image
import base64, io, json
im = Image.new('RGB', (300, 300), (240, 240, 240))
b = io.BytesIO(); im.save(b, 'JPEG')
print(json.dumps({'imageBase64': base64.b64encode(b.getvalue()).decode()}))
PY
echo "== live gate (square, blown out) =="
curl -s -m 90 -X POST https://qiyas-exjc.onrender.com/api/gate -H 'content-type: application/json' --data @/tmp/live_gate_bad.json
echo
echo "== live fit =="
curl -s -m 60 -X POST https://qiyas-exjc.onrender.com/api/fit -H 'content-type: application/json' -d '{"garmentId":"coat-1","measurements":{"height":166,"chest":93,"waist":76,"hips":100}}'
echo
