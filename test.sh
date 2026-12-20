#!/usr/bin/env bash
set -u
cd /workspace/qiyas-build
pkill -f "node server.js" 2>/dev/null
sleep 1
PORT=8099 nohup node server.js > /tmp/srv.log 2>&1 &
sleep 3
echo "== health =="
curl -s -m 10 localhost:8099/api/health; echo
echo "== catalogue =="
curl -s -m 10 localhost:8099/api/catalogue | head -c 160; echo
echo "== gate good =="
python3 - <<'PY' > /tmp/payload.json
import base64, json
b = base64.b64encode(open('test/person.png','rb').read()).decode()
print(json.dumps({'imageBase64': b}))
PY
curl -s -m 60 -X POST localhost:8099/api/gate -H 'content-type: application/json' --data @/tmp/payload.json; echo
echo "== gate bad =="
python3 - <<'PY' > /tmp/payload2.json
from PIL import Image
import base64, io, json
im = Image.new('RGB', (200, 200), (10, 10, 10))
b = io.BytesIO(); im.save(b, 'PNG')
print(json.dumps({'imageBase64': base64.b64encode(b.getvalue()).decode()}))
PY
curl -s -m 30 -X POST localhost:8099/api/gate -H 'content-type: application/json' --data @/tmp/payload2.json; echo
echo "== static =="
curl -s -m 10 -o /dev/null -w 'index %{http_code}\n' localhost:8099/
curl -s -m 10 -o /dev/null -w 'garment %{http_code}\n' localhost:8099/garments/coat-1.png
curl -s -m 10 -o /dev/null -w 'seller %{http_code}\n' localhost:8099/seller
echo "== log =="
tail -8 /tmp/srv.log
