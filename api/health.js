// Qiyas — health check. Proves the serverless half of the deploy works.
// The Clothsy key lives only here, as an environment variable, never in the browser.
export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    service: 'qiyas',
    hasKey: Boolean(process.env.CLOTHSY_API_KEY),
    time: new Date().toISOString()
  });
}
