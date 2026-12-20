#!/usr/bin/env bash
set -u
cd /workspace/qiyas-build
echo "== health =="
curl -s -m 90 https://qiyas-exjc.onrender.com/api/health; echo
python3 - <<'PY' > /tmp/tryon_req.json
import base64, json
b = base64.b64encode(open('test/person.png','rb').read()).decode()
print(json.dumps({'imageBase64': b, 'garmentId': 'coat-1', 'consent': True,
                  'measurements': {'height': 166, 'chest': 93, 'waist': 76, 'hips': 100}}))
PY
echo "== try-on (real, spends one credit) =="
curl -s -m 115 -X POST https://qiyas-exjc.onrender.com/api/tryon \
  -H 'content-type: application/json' --data @/tmp/tryon_req.json > /tmp/tryon_res.json
python3 - <<'PY'
import json
d = json.load(open('/tmp/tryon_res.json'))
print('cached:', d.get('cached'))
print('gate:', (d.get('gate') or {}).get('score'), (d.get('gate') or {}).get('ok'))
print('resultUrl:', (d.get('resultUrl') or '')[:120])
print('token:', d.get('token'))
print('fit:', (d.get('fit') or {}).get('size'), (d.get('fit') or {}).get('confidence'))
print('fitText:', (d.get('fit') or {}).get('text'))
print('error:', d.get('error'), d.get('detail'))
PY
