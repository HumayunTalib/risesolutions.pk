// Static blog generator for risesolution.pk
// Usage: node tools/blog/build.mjs   (run from the site root)
// Reads tools/blog/articles/*.mjs, writes blog/<slug>/index.html, blog/index.html,
// sitemap.xml and feed.xml. No dependencies.
import { readdirSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SITE = 'https://risesolution.pk';
const ORG = 'RISE Energy – Solar Solutions';
const PHONE = '+923236487214';
const WA = 'https://wa.me/923236487214?text=';

export const CATS = {
  basics: 'Solar basics',
  sizing: 'System sizing & cost',
  tech: 'Panels, inverters & batteries',
  ci: 'Commercial & industrial',
  agri: 'Agriculture',
  policy: 'Net metering & policy',
  care: 'Installation & maintenance',
  local: 'Local guides'
};

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const words = s => strip(s).split(' ').length;
const fmtDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// ---- load articles ----
const files = readdirSync(join(HERE, 'articles')).filter(f => f.endsWith('.mjs')).sort();
let A = [];
for (const f of files) A.push(...(await import(pathToFileURL(join(HERE, 'articles', f)).href)).default);
A.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
const bySlug = Object.fromEntries(A.map(a => [a.slug, a]));
for (const a of A) {
  for (const r of a.related || []) if (!bySlug[r]) throw new Error(`${a.slug}: unknown related "${r}"`);
  for (const m of a.body.matchAll(/href="\/blog\/([^/"]+)\/"/g)) if (!bySlug[m[1]]) throw new Error(`${a.slug}: broken link to /blog/${m[1]}/`);
  if (a.desc.length > 160) console.warn(`! ${a.slug}: description ${a.desc.length} chars (aim ≤ 160)`);
  if (a.title.length > 65) console.warn(`! ${a.slug}: title ${a.title.length} chars (aim ≤ 65)`);
}

// ---- table of contents from <h2 id> ----
function withToc(body) {
  const toc = [];
  const html = body.replace(/<h2>(.*?)<\/h2>/g, (_, t) => {
    const id = strip(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    toc.push([id, strip(t)]); return `<h2 id="${id}">${t}</h2>`;
  });
  return { html, toc };
}

const head = ({ title, desc, url, img, type = 'website', extra = '' }) => `<!DOCTYPE html>
<html lang="en-PK"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="RISE Energy"><meta property="og:locale" content="en_PK">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/assets/${img}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${SITE}/assets/${img}">
<meta name="theme-color" content="#0b3b2e">
<link rel="icon" type="image/png" href="/assets/favicon.png"><link rel="alternate" type="application/rss+xml" title="RISE Energy solar guides" href="/feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Manrope:wght@400;500;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/blog.css">
${extra}</head>`;

const header = `<header class="bh"><div class="w"><a class="lg" href="/"><img src="/assets/logo.png" alt="RISE Energy logo" width="40" height="40"><span>RISE Energy<small>Generate, Consume, Contribute</small></span></a>
<nav aria-label="Main"><a href="/#solutions">Solutions</a><a href="/#projects">Projects</a><a href="/blog/">Solar guides</a><a href="/#contact">Contact</a><a class="cta" href="tel:${PHONE}">Call ${PHONE.replace('+92', '0').replace(/(\d{4})(\d{7})/, '$1-$2')}</a></nav></div></header>`;

const footer = `<footer class="bf"><div class="w"><div><b>RISE Energy – Solar Solutions</b><p>Solar design and installation for homes, businesses, factories and farms across Pakistan. PEC-licensed and PPIB-certified installer.</p></div>
<div><b>Guides</b>${Object.entries(CATS).map(([k, v]) => `<a href="/blog/#${k}">${v}</a>`).join('')}</div>
<div><b>Contact</b><a href="tel:${PHONE}">+92 323 6487214</a><a href="${WA}${encodeURIComponent('Hello RISE Energy! I read your solar guide and would like advice.')}" rel="noopener" target="_blank">WhatsApp</a><span>Wapda Town Phase 1, Lahore</span><a href="/">risesolution.pk</a></div></div>
<p class="cp w">© ${new Date().getFullYear()} ${ORG}. Figures in our guides are indicative; ask us for a site-specific design and quotation.</p></footer>
<a class="waf" href="${WA}${encodeURIComponent('Hello RISE Energy! I would like a solar quotation.')}" target="_blank" rel="noopener" aria-label="Chat on WhatsApp"><svg viewBox="0 0 24 24" width="28" height="28"><path fill="#fff" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2s.2-1.1.1-1.2l-.5-.3z"/></svg></a>`;

const card = a => `<article class="card"><a href="/blog/${a.slug}/"><img src="/assets/${a.img}" alt="" loading="lazy" width="600" height="340"><div><span class="cat">${CATS[a.cat]}</span><h3>${esc(a.title)}</h3><p>${esc(a.desc)}</p><span class="meta">${Math.max(3, Math.round(words(a.body) / 220))} min read</span></div></a></article>`;

// ---- article pages ----
for (const a of A) {
  const url = `${SITE}/blog/${a.slug}/`, { html, toc } = withToc(a.body), mins = Math.max(3, Math.round(words(a.body) / 220));
  const rel = (a.related || []).map(s => bySlug[s]).concat(A.filter(x => x.cat === a.cat && x !== a)).filter((x, i, arr) => x && arr.indexOf(x) === i).slice(0, 3);
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: a.title, description: a.desc, image: `${SITE}/assets/${a.img}`, datePublished: a.date, dateModified: a.updated || a.date, inLanguage: 'en-PK', mainEntityOfPage: url, wordCount: words(a.body), keywords: a.kw.join(', '), articleSection: CATS[a.cat], author: { '@type': 'Organization', name: ORG, url: SITE }, publisher: { '@type': 'Organization', name: ORG, logo: { '@type': 'ImageObject', url: `${SITE}/assets/logo.png` } } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Solar guides', item: SITE + '/blog/' }, { '@type': 'ListItem', position: 3, name: a.title, item: url }] }
  ];
  if (a.faq?.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: a.faq.map(([q, ans]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: strip(ans) } })) });
  const page = head({ title: `${a.title} | RISE Energy`, desc: a.desc, url, img: a.img, type: 'article', extra: `<meta property="article:published_time" content="${a.date}"><meta property="article:section" content="${esc(CATS[a.cat])}">\n${ld.map(x => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('\n')}\n` }) + `
<body>${header}
<main class="w art">
<nav class="bc" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Solar guides</a> › <a href="/blog/#${a.cat}">${CATS[a.cat]}</a></nav>
<header class="ah"><span class="cat">${CATS[a.cat]}</span><h1>${esc(a.h1 || a.title)}</h1><p class="lede">${esc(a.desc)}</p>
<p class="meta">By the RISE Energy engineering team · <time datetime="${a.updated || a.date}">${fmtDate(a.updated || a.date)}</time> · ${mins} min read</p></header>
<img class="hero" src="/assets/${a.img}" alt="${esc(a.alt || a.title)}" width="1200" height="600" fetchpriority="high">
<div class="lay"><aside class="toc"><b>On this page</b>${toc.map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join('')}${a.faq?.length ? '<a href="#faq">FAQs</a>' : ''}</aside>
<div class="prose">${html}
${a.faq?.length ? `<h2 id="faq">Frequently asked questions</h2>${a.faq.map(([q, ans]) => `<details><summary>${esc(q)}</summary><p>${ans}</p></details>`).join('')}` : ''}
<div class="ctab"><div><b>Want numbers for your own roof or site?</b><p>Send us your last electricity bill and location. Our engineers will size the system and send a quotation with expected generation and payback.</p></div><div class="row"><a class="btn b1" href="${WA}${encodeURIComponent(`Hello RISE Energy! I read "${a.title}" and would like a quotation.`)}" target="_blank" rel="noopener">Get a free quote on WhatsApp</a><a class="btn b2" href="tel:${PHONE}">Call +92 323 6487214</a></div></div>
</div></div>
<section class="rel"><h2>Related guides</h2><div class="cards">${rel.map(card).join('')}</div></section>
</main>${footer}<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "88b0c4c60b184f7a9afdad5f29fdd2a4"}'></script></body></html>`;
  mkdirSync(join(ROOT, 'blog', a.slug), { recursive: true });
  writeFileSync(join(ROOT, 'blog', a.slug, 'index.html'), page);
}

// ---- blog hub ----
const hubLd = [
  { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Solar guides for Pakistan', url: `${SITE}/blog/`, hasPart: A.map(a => ({ '@type': 'BlogPosting', headline: a.title, url: `${SITE}/blog/${a.slug}/` })) },
  { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Solar guides', item: SITE + '/blog/' }] }
];
const hub = head({ title: 'Solar Guides for Pakistan: Costs, Sizing, Net Metering | RISE Energy', desc: 'Practical solar guides for Pakistani homes, factories and farms: system sizing, costs, net metering, inverters, batteries, tube wells and maintenance.', url: `${SITE}/blog/`, img: 'aerial.jpg', extra: hubLd.map(x => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('\n') + '\n' }) + `
<body>${header}
<main class="w hub"><nav class="bc" aria-label="Breadcrumb"><a href="/">Home</a> › Solar guides</nav>
<header class="ah"><h1>Solar guides for Pakistan</h1><p class="lede">Straight answers from the engineers who design and install systems across Punjab and beyond: what to buy, how big to go, what it costs to run and how to get connected to the grid.</p></header>
<nav class="chips" aria-label="Topics">${Object.entries(CATS).map(([k, v]) => `<a href="#${k}">${v}</a>`).join('')}</nav>
${Object.entries(CATS).map(([k, v]) => { const L = A.filter(a => a.cat === k); return L.length ? `<section id="${k}"><h2>${v}</h2><div class="cards">${L.map(card).join('')}</div></section>` : ''; }).join('')}
</main>${footer}<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "88b0c4c60b184f7a9afdad5f29fdd2a4"}'></script></body></html>`;
writeFileSync(join(ROOT, 'blog', 'index.html'), hub);

// ---- sitemap & feed ----
const today = new Date().toISOString().slice(0, 10);
const urls = [[SITE + '/', today, '1.0'], [SITE + '/blog/', today, '0.9'], ...A.map(a => [`${SITE}/blog/${a.slug}/`, a.updated || a.date, a.cat === 'local' ? '0.8' : '0.7'])];
writeFileSync(join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d, p]) => `<url><loc>${u}</loc><lastmod>${d}</lastmod><priority>${p}</priority></url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(ROOT, 'feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>RISE Energy solar guides</title><link>${SITE}/blog/</link><description>Solar guides for Pakistan</description>\n${A.map(a => `<item><title>${esc(a.title)}</title><link>${SITE}/blog/${a.slug}/</link><guid>${SITE}/blog/${a.slug}/</guid><pubDate>${new Date(a.date + 'T08:00:00Z').toUTCString()}</pubDate><description>${esc(a.desc)}</description></item>`).join('\n')}\n</channel></rss>\n`);

// latest-guides snippet for the homepage
writeFileSync(join(HERE, 'latest.html'), A.slice(0, 6).map(a => `<a class="gd" href="/blog/${a.slug}/"><span>${CATS[a.cat]}</span><b>${esc(a.title)}</b></a>`).join(''));
console.log(`Built ${A.length} articles, blog hub, sitemap (${urls.length} URLs) and feed.`);
