/**
 * Dream Company OWASP 2025 Edge Security, Paywall Guard & Fail-Open CRO Slot SSR Middleware (HERO — Division 4)
 * - Blocks direct public access to paid vault PDFs, retired GAS configs, dotfiles, lockfiles, and retired legacy APIs.
 * - For GET / only: applies Sanctuary-safe text-only (html:false) Edge HTMLRewriter slots from R2 with Fail-Open timeout.
 */
const BLOCKED_EXACT = new Set([
  '/hq-mailing-endpoint.json',
  '/jp/hq-mailing-endpoint.json',
  '/assets/downloads/kfg_cdc_growth_guide.pdf',
  '/assets/downloads/tom_master_workbook_2000_2025_14p.pdf',
  '/jp/downloads/gba_jp_nisa_workbook_full.pdf',
  '/assets/downloads/kfk_tier1_masterbook.pdf',
  '/assets/downloads/kfk_tier2_fullpackage.pdf',
  '/samples/kidsfit_master_guide_17p.pdf',
  '/package.json',
  '/package-lock.json',
  '/pnpm-lock.yaml',
  '/yarn.lock',
  '/docker-compose.yml',
  '/.env',
  '/.npmrc',
  '/.yarnrc.yml',
  '/data/hero_telegraph_account.json',
  '/data/baek_woon_ho_suno_3songs_pack.json',
  '/data/hero_promotion_status.json',
]);

const BLOCKED_PREFIXES = [
  '/.git',
  '/api/lemonsqueezy',
  '/api/cloud-sync',
  '/api/auth/',
  '/products/',
];

const R2_CRO_BASE = 'https://pub-c1592ad8d860431c9bf3d4dd12c228ef.r2.dev/cro';
const ALLOWED_DENSITY = new Set(['cro-pad-compact', 'cro-pad-airy']);
const HERO_FORBIDDEN_RE = /(?:<|>|javascript:|on(?:click|error|load|submit|input)\s*=|황영웅|임영웅|나훈아|suno|골드\s*vip|lemonsqueezy|\bclinical\b|\b1:1\b|beable9489|trycloudflare\.com)/i;
const SLOT_SELECTORS_HERO = [
  ['hero_h1', '#hero-main-heading'],
  ['cta_primary', '#btn-hero-radio-now'],
  ['club_h2', '#hero-club-heading'],
  ['club_cta', '#hero-club-submit'],
];

async function fetchCroSlotConfig(div, previewId, bypassCache) {
  const ctrl = new AbortController();
  const timeoutMs = (previewId || bypassCache) ? 2500 : 1200;
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const targetUrl = previewId
      ? `${R2_CRO_BASE}/${div}_staging_${previewId}.json?nc=${Date.now()}`
      : (bypassCache
          ? `${R2_CRO_BASE}/${div}_active.json?nc=${Date.now()}`
          : `${R2_CRO_BASE}/${div}_active.json`);
    const opts = {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    };
    if (previewId || bypassCache) {
      opts.cf = { cacheTtl: 0 };
    } else {
      opts.cf = { cacheTtl: 30, cacheEverything: true };
    }
    const r = await fetch(targetUrl, opts);
    if (!r || !r.ok) return null;
    const j = await r.json();
    if (!j || typeof j !== 'object') return null;
    return j;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const HERO_DUP_REDIRECTS = new Map([
  ['/story/hero-s2-proof-2026-11-23', 'https://paradise-hero.com/story/hero-s2-proof-2026-11-26'],
  ['/story/hero-s2-proof-2026-11-23.html', 'https://paradise-hero.com/story/hero-s2-proof-2026-11-26'],
  ['/story/hero-s2-proof-2026-11-25', 'https://paradise-hero.com/story/hero-s2-proof-2026-11-26'],
  ['/story/hero-s2-proof-2026-11-25.html', 'https://paradise-hero.com/story/hero-s2-proof-2026-11-26'],
  ['/photobooth', 'https://paradise-hero.com/booth'],
  ['/photobooth.html', 'https://paradise-hero.com/booth'],
  ['/lounge', 'https://paradise-hero.com/community'],
  ['/lounge/', 'https://paradise-hero.com/community'],
  ['/lounge.html', 'https://paradise-hero.com/community'],
]);

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname.toLowerCase() === 'www.paradise-hero.com') {
    return Response.redirect('https://paradise-hero.com' + url.pathname + url.search, 301);
  }
  const p = url.pathname.toLowerCase();

  const dupTarget = HERO_DUP_REDIRECTS.get(p);
  if (dupTarget) {
    return Response.redirect(dupTarget, 301);
  }

  const isBlockedDotfile = p.startsWith('/.') && !p.startsWith('/.well-known/');
  const isBlockedPrefix = BLOCKED_PREFIXES.some((pre) => p === pre || p.startsWith(pre));
  if (BLOCKED_EXACT.has(p) || isBlockedDotfile || isBlockedPrefix) {
    return new Response('410 Gone', {
      status: 410,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  const resp = await context.next();

  // Fail-Open Edge CRO Slot SSR — strictly GET / or /index.html returning 200 text/html only
  if (context.request.method !== 'GET' || (p !== '/' && p !== '/index.html')) {
    return resp;
  }
  const ct = String(resp.headers.get('Content-Type') || '').toLowerCase();
  if (resp.status !== 200 || !ct.includes('text/html')) {
    return resp;
  }

  const rawPreview = String(url.searchParams.get('cro_preview') || '').trim();
  const previewId = /^[A-Za-z0-9_\-]{4,64}$/.test(rawPreview) ? rawPreview : '';
  const bypassCache = Boolean(
    previewId ||
    url.searchParams.has('nocache') ||
    String(context.request.headers.get('Cache-Control') || '').toLowerCase().includes('no-cache')
  );

  const cfg = await fetchCroSlotConfig('HERO', previewId, bypassCache);
  if (!cfg) return resp;

  const slots = (cfg.slots && typeof cfg.slots === 'object') ? cfg.slots : {};
  const density = ALLOWED_DENSITY.has(String(cfg.density || '')) ? String(cfg.density) : '';
  const expId = String(cfg.active_exp_id || '').replace(/[^A-Za-z0-9_,\-]/g, '').slice(0, 100);
  const hasAnySlot = SLOT_SELECTORS_HERO.some(([k]) => typeof slots[k] === 'string' && slots[k].trim().length >= 3);

  if (!hasAnySlot && !density) {
    return resp;
  }

  try {
    let rewriter = new HTMLRewriter();
    if (expId) {
      rewriter = rewriter.on('head', {
        element(el) {
          el.append(`<meta name="dc-cro-exp" content="${expId}">`, { html: true });
        },
      });
    }
    if (density) {
      rewriter = rewriter.on('body', {
        element(el) {
          el.setAttribute('data-cro-density', density);
        },
      });
    }
    for (const [slotKey, selector] of SLOT_SELECTORS_HERO) {
      const val = typeof slots[slotKey] === 'string' ? slots[slotKey].trim() : '';
      if (val && val.length <= 220 && !HERO_FORBIDDEN_RE.test(val)) {
        rewriter = rewriter.on(selector, {
          element(el) {
            if (!previewId && el.getAttribute('data-kaizen-lock') === '1') return;
            el.setInnerContent(val, { html: false });
          },
        });
      }
    }
    const transformed = rewriter.transform(resp);
    const outHeaders = new Headers(transformed.headers);
    if (expId) outHeaders.set('X-DC-CRO-Exp', expId);
    if (previewId) outHeaders.set('Cache-Control', 'no-store, max-age=0');
    return new Response(transformed.body, {
      status: transformed.status,
      statusText: transformed.statusText,
      headers: outHeaders,
    });
  } catch (_) {
    return resp;
  }
}
