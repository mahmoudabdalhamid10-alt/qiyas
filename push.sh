#!/usr/bin/env bash
set -u
cd /workspace/qiyas-build
printf 'node_modules/\n.env\ndata/cache.json\ndata/stats.json\ndata/results.json\n' > .gitignore
git add -A
git -c user.email=agent@qiyas.local -c user.name="Qiyas build agent" commit -q -m "Qiyas: photo gate, try-on route, Arabic shopper page, fit engine, seller dashboard

Built for HackTheFashion Global'26. The Clothsy key stays server-side.
- /api/gate measures the real pixels (format, size, aspect, brightness, focus) and rejects with a specific reason
- /api/tryon: gate, upload, sync try-on, cache by photo hash + garment, shareable result token
- /api/fit: deterministic size recommendation from the seller's own chart
- Arabic RTL shopper page and a seller dashboard with the numbers that matter
- The repo skeleton and Render service predate this commit; everything above is new work"
git log --oneline | head -3
echo "== push =="
GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=no" git push origin HEAD:main 2>&1 | tail -6
