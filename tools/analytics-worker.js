// Cloudflare Worker: serves aggregated Web Analytics for risesolution.pk to the admin panel.
// Secret (Worker Settings → Variables and Secrets): CF_API_TOKEN = API token with Account Analytics: Read only.
// Only aggregate counts are returned, and only to the site's own origins.
const ACCOUNT = '0908d75eb868019da4d902fca2f928ba';
const SITE = '482dfe4916324e2c8f18dd09b2f02b34';
const ORIGINS = ['https://risesolution.pk', 'https://www.risesolution.pk', 'http://localhost:8765'];

const Q = `query($a:String!,$f:AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!){viewer{accounts(filter:{accountTag:$a}){
 days:rumPageloadEventsAdaptiveGroups(limit:100,filter:$f,orderBy:[date_ASC]){count sum{visits} dimensions{date}}
 refs:rumPageloadEventsAdaptiveGroups(limit:25,filter:$f,orderBy:[sum_visits_DESC]){count sum{visits} dimensions{refererHost}}
 pages:rumPageloadEventsAdaptiveGroups(limit:25,filter:$f,orderBy:[count_DESC]){count sum{visits} dimensions{requestPath}}
 countries:rumPageloadEventsAdaptiveGroups(limit:15,filter:$f,orderBy:[sum_visits_DESC]){count sum{visits} dimensions{countryName}}
 devices:rumPageloadEventsAdaptiveGroups(limit:5,filter:$f,orderBy:[sum_visits_DESC]){count sum{visits} dimensions{deviceType}}
}}}`;

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'Access-Control-Allow-Headers': 'X-Panel-Key', 'Vary': 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });
    if (!env.CF_API_TOKEN) return Response.json({ error: 'CF_API_TOKEN secret is not set on the Worker yet' }, { status: 500, headers: cors });
    const days = Math.min(90, Math.max(1, +new URL(req.url).searchParams.get('days') || 30));
    const to = new Date(), from = new Date(Date.now() - (days - 1) * 864e5), d = x => x.toISOString().slice(0, 10);
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.CF_API_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: Q, variables: { a: ACCOUNT, f: { siteTag: SITE, date_geq: d(from), date_leq: d(to) } } })
    });
    const j = await r.json();
    if (j.errors) return Response.json({ error: j.errors.map(e => e.message).join('; ') }, { status: 502, headers: cors });
    const A = j.data.viewer.accounts[0], m = (rows, k) => rows.map(x => ({ key: x.dimensions[k] || '', views: x.count, visits: x.sum.visits }));
    return Response.json({ from: d(from), to: d(to), days: m(A.days, 'date'), refs: m(A.refs, 'refererHost'), pages: m(A.pages, 'requestPath'), countries: m(A.countries, 'countryName'), devices: m(A.devices, 'deviceType') }, { headers: { ...cors, 'Cache-Control': 'max-age=300' } });
  }
};
