// Master update script - updates all pages from data/content.json
import { writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync, statSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const DATA_FILE = resolve(ROOT, 'data', 'content.json');

// Load dynamic content
let content = {};
try {
    content = JSON.parse(readFileSync(DATA_FILE, 'utf-8'));
} catch (e) {
    console.error('Error loading content.json:', e);
    process.exit(1);
}

const s = content.settings || {};
const d = content.design || { colors: {}, fonts: {} };

// Helper to escape HTML
const esc = (str) => (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const SITE_URL = `https://${s.domain || 'massage-london-bereza.vercel.app'}`;
const areas = content.areas || [];
const cleanName = (name) => (name || '').replace('✦ ', '');
const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

// Make a small WebP copy of an image and return its URL. The content hash in the
// name means a replaced photo is never hidden by the one-year image cache.
const OPT_DIR = resolve(ROOT, 'public', 'images', 'opt');
mkdirSync(OPT_DIR, { recursive: true });
async function optimise(url, width) {
    if (!url || !url.startsWith('/')) return url;
    const source = resolve(ROOT, 'public', url.slice(1));
    if (!existsSync(source)) {
        console.warn(`WARNING: image not found: ${url}`);
        return url;
    }
    try {
        const input = readFileSync(source);
        const name = `${createHash('sha256').update(input).digest('hex').slice(0, 12)}-${width}.webp`;
        const target = resolve(OPT_DIR, name);
        if (!existsSync(target)) {
            await sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toFile(target);
        }
        return `/images/opt/${name}`;
    } catch (e) {
        console.warn(`WARNING: could not shrink ${url}, using the original: ${e.message}`);
        return url;
    }
}

const HERO_SOURCE = '/images/hero-massage-animated.png';
const heroImage = await optimise(HERO_SOURCE, 1600);
const showcaseImage = await optimise(content.sections?.showcaseImg || '/images/hero-massage-3d.png', 1200);
const portraitImage = await optimise(content.about?.portraitImage, 900);
const areaImage = await optimise('/images/iryna-working.jpg', 900);
const serviceImages = {};
for (const svc of content.services || []) serviceImages[svc.slug] = await optimise(svc.image, 800);

// Structured data: only facts that are also shown on the site.
const hoursMatch = (s.hours || '').match(/(\d{1,2})am\D+(\d{1,2})pm/);
const clinicSchema = (area) => ({
    '@type': 'HealthAndBeautyBusiness',
    '@id': `${SITE_URL}/areas/${area.slug}/#clinic`,
    name: `${s.siteName} – ${area.name}`,
    url: `${SITE_URL}/areas/${area.slug}/`,
    image: `${SITE_URL}${heroImage}`,
    telephone: s.phone,
    email: s.email,
    address: {
        '@type': 'PostalAddress',
        streetAddress: (area.address || '').split(',')[0],
        addressLocality: 'London',
        postalCode: area.postcode,
        addressCountry: 'GB'
    },
    ...(hoursMatch ? { openingHours: `Mo-Su ${hoursMatch[1].padStart(2, '0')}:00-${Number(hoursMatch[2]) + 12}:00` } : {}),
    parentOrganization: { '@id': `${SITE_URL}/#organization` }
});
const organizationSchema = { '@type': 'Organization', '@id': `${SITE_URL}/#organization`, name: s.siteName, url: `${SITE_URL}/`, telephone: s.phone, email: s.email };
const breadcrumbSchema = (crumbs) => ({
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE_URL}${path}` }))
});
const graph = (...items) => jsonLd({ '@context': 'https://schema.org', '@graph': items });

// Global Styles Injection (Colors & Fonts)
const themeStyles = `
<style>
  :root {
    --color-gold: ${d.colors?.gold || '#c6a96c'};
    --color-gold-dark: ${d.colors?.gold2 || '#a88b50'};
    --color-bg: ${d.colors?.bg || '#09070f'};
    --color-text: ${d.colors?.text || '#faf6f0'};
    --font-heading: ${d.fonts?.heading || "'Playfair Display', serif"};
    --font-body: ${d.fonts?.body || "'Inter', sans-serif"};
  }
  body { font-family: var(--font-body); background-color: var(--color-bg); color: var(--color-text); }
  h1, h2, h3, h4, .subtitle { font-family: var(--font-heading); }
  .btn--primary { background: linear-gradient(135deg, var(--color-gold), var(--color-gold-dark)); color: var(--color-bg); }
  @keyframes heroPan {
    0%   { background-position: 30% 40%; background-size: 115%; }
    25%  { background-position: 60% 30%; background-size: 110%; }
    50%  { background-position: 70% 60%; background-size: 120%; }
    75%  { background-position: 40% 70%; background-size: 112%; }
    100% { background-position: 30% 40%; background-size: 115%; }
  }
</style>`;

// Shared components
const header = `<header class="header" id="header"><div class="header__inner"><a href="/" class="header__logo">${s.siteName?.split(' ')[0] || 'The'} <span>${s.siteName?.split(' ')[1] || 'Bereza'}</span></a><button class="nav-toggle" aria-label="Toggle navigation"><span></span><span></span><span></span></button><nav class="nav" id="nav"><a href="/about/" class="nav__link">About</a><a href="/services/" class="nav__link">Services</a><a href="/pricing/" class="nav__link">Pricing</a><a href="/areas/massage-therapist-kensington/" class="nav__link">Areas</a><a href="/blog/" class="nav__link">Blog</a><a href="/contact/" class="nav__link">Contact</a><a href="/book/" class="nav__cta">Book Now</a></nav></div></header>`;

const footerContent = content.footer || { desc: "Clinical-grade massage therapy in our private London clinics." };
const footer = `<footer class="footer"><div class="container"><div class="footer__grid"><div><div class="footer__brand-name">${s.siteName?.split(' ')[0] || 'The'} <span>${s.siteName?.split(' ')[1] || 'Bereza'}</span></div><p class="footer__desc">${esc(footerContent.desc)}</p><p style="margin-top:var(--space-md);"><a href="tel:+${s.whatsapp}" style="color:var(--color-gold);">${s.phone}</a><br><a href="mailto:${s.email}" style="color:var(--color-gold);">${s.email}</a></p></div><div><h4 class="footer__heading">Services</h4><ul class="footer__links">
    ${(content.services || []).map(svc => `<li><a href="/services/${svc.slug}/">${svc.name.replace('✦ ','')}</a></li>`).join('')}
</ul></div><div><h4 class="footer__heading">Quick Links</h4><ul class="footer__links"><li><a href="/about/">About</a></li><li><a href="/pricing/">Pricing</a></li><li><a href="/book/">Book Online</a></li><li><a href="/faq/">FAQ</a></li><li><a href="/reviews/">Reviews</a></li><li><a href="/gift-vouchers/">Gift Vouchers</a></li><li><a href="/quiz/">Free Quiz</a></li><li><a href="/contact/">Contact</a></li></ul></div><div><h4 class="footer__heading">Areas</h4><ul class="footer__links">${areas.map(ar => `<li><a href="/areas/${ar.slug}/">${esc(ar.name)}</a></li>`).join('')}<li><a href="/areas/massage-therapist-kensington/">Kensington</a></li><li><a href="/areas/massage-therapist-chelsea/">Chelsea</a></li><li><a href="/areas/massage-therapist-mayfair/">Mayfair</a></li><li><a href="/areas/massage-therapist-paddington/">Paddington</a></li><li><a href="/areas/massage-therapist-canary-wharf/">Canary Wharf</a></li><li><a href="/areas/massage-therapist-knightsbridge/">Knightsbridge</a></li><li><a href="/areas/massage-therapist-notting-hill/">Notting Hill</a></li><li><a href="/areas/massage-therapist-soho/">Soho</a></li></ul></div></div><div class="footer__bottom"><p>&copy; 2026 ${s.siteName}. All rights reserved. <a href="/terms/">Terms</a> · <a href="/privacy/">Privacy</a></p><p><a href="tel:+${s.whatsapp}">${s.phone}</a> · <a href="mailto:${s.email}">${s.email}</a></p></div></div></footer>`;

const trustItems = content.trustbar?.items || ["10+ Years Experience", "Clinical Background", "Same-Day Available", "Licensed & Insured"];
const trustBar = `<div class="trust-bar"><div class="trust-bar__inner">
    ${trustItems.map(item => `<div class="trust-bar__item"><span>✓</span> ${esc(item)}</div>`).join('')}
</div></div>`;

function page(title, desc, canonical, body, schema = '', image = heroImage) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="google-site-verification" content="Fs_vG7RFaIJAYnpDSwORNoDyPrCesBpURTRRvDI3Z_s" />
  <title>${title}</title>
  <meta name="description" content="${desc}">
  <link rel="canonical" href="${SITE_URL}${canonical}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(s.siteName)}">
  <meta property="og:locale" content="en_GB">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${desc}">
  <meta property="og:url" content="${SITE_URL}${canonical}">
  <meta property="og:image" content="${SITE_URL}${image}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="/css/global.css">
  ${themeStyles}
  ${schema}
</head>
<body>
  ${header}
  ${body}
  ${footer}

  <!-- Dynamic Popup -->
  ${content.popup ? `
  <div id="promo-popup" style="display:none;position:fixed;bottom:20px;right:20px;width:300px;background:linear-gradient(145deg,var(--color-bg),#1a1425);border:1px solid var(--color-gold);border-radius:15px;padding:1.5rem;box-shadow:0 10px 40px rgba(0,0,0,0.8);z-index:10000;color:var(--color-text);">
    <button onclick="closePopup()" style="position:absolute;top:10px;right:10px;background:none;border:none;color:var(--color-gold);cursor:pointer;font-size:1.2rem;">&times;</button>
    <div style="background:rgba(198,169,108,0.1);color:var(--color-gold);padding:4px 10px;border-radius:20px;font-size:0.65rem;display:inline-block;letter-spacing:0.1em;border:1px solid rgba(198,169,108,0.3);margin-bottom:1rem;">${esc(content.popup.badge)}</div>
    <h3 style="margin:0 0 0.5rem 0;font-size:1.1rem;color:var(--color-text);">${esc(content.popup.title)}</h3>
    <p style="font-size:0.8rem;opacity:0.8;line-height:1.5;margin-bottom:1rem;">${esc(content.popup.text)}</p>
    <a href="${content.popup.link}" class="btn btn--primary" style="display:block;text-align:center;padding:10px;font-size:0.85rem;text-decoration:none;border-radius:6px;font-weight:700;">${esc(content.popup.cta)}</a>
  </div>
  <script>
    function closePopup() {
        document.getElementById('promo-popup').style.display = 'none';
        setTimeout(() => {
            document.getElementById('promo-popup').style.display = 'block';
        }, ${content.popup.reappearAfter * 1000});
    }
    setTimeout(() => {
        document.getElementById('promo-popup').style.display = 'block';
    }, ${content.popup.showAfter * 1000});
  </script>
  ` : ''}

  <script src="/js/main.js"></script>
</body>
</html>`;
}

// ============ HOMEPAGE ============
console.log('Building homepage...');
const hp = content.homepage || {};
const ts = content.sections || {};
const homepageBody = `
  <section class="hero" style="background-image: linear-gradient(rgba(9,7,15,0.55), rgba(9,7,15,0.55)), url('${heroImage}'); background-size: 115%; background-position: 30% 40%; animation: heroPan 20s ease-in-out infinite alternate;">
    <div class="container">
      <p class="subtitle">✦ ${esc(hp.heroSubtitle)}</p>
      <h1>${hp.heroTitle}</h1>
      <p class="hero__desc">${esc(hp.heroDesc)}</p>
      <div class="hero__cta">
        <a href="/book/" class="btn btn--primary btn--lg">Book Session</a>
        <a href="/services/" class="btn btn--outline btn--lg">Explore Services</a>
      </div>
      <p style="margin-top:var(--space-lg);opacity:0.7;font-size:var(--fs-small);">Or WhatsApp: <a href="https://wa.me/${s.whatsapp}" style="color:var(--color-gold);">${s.phone}</a></p>
    </div>
  </section>

  <div class="trust-bar"><div class="trust-bar__inner">
    ${(hp.stats || []).map(st => `
    <div class="trust-bar__item"><div class="trust-bar__number">${esc(st.number)}</div><div class="trust-bar__label">${esc(st.label)}</div></div>
    `).join('')}
  </div></div>

  <section class="section section--white">
    <div class="container">
      <div class="section-header fade-in"><p class="subtitle">${esc(ts.svcSubtitle||'Our Services')}</p><h2>${esc(ts.svcTitle||'Specialist Treatments')}</h2><p>Personalised therapeutic massage in our private London clinics.</p></div>
      <div class="grid grid--3">
        ${(content.services || []).map(svc => `
        <a href="/services/${svc.slug}/" class="card fade-in">
            <img src="${serviceImages[svc.slug]}" alt="${esc(cleanName(svc.name))} at The Bereza Method, London" class="card__image" loading="lazy">
            <h3 class="card__title">${svc.name.replace('\u2726 ','')}</h3>
            <p class="card__text">${esc(svc.shortDesc)}</p>
        </a>`).join('')}
      </div>
    </div>
  </section>

  <!-- 3D Professional Massage Showcase -->
  <section class="section section--cream" style="padding:0;">
    <div style="position:relative;width:100%;max-height:520px;overflow:hidden;display:flex;align-items:center;justify-content:center;">
      <img src="${showcaseImage}" loading="lazy" alt="Professional body massage therapy by Iryna Bereza London" style="width:100%;max-height:520px;object-fit:cover;object-position:center;">
      <div style="position:absolute;inset:0;background:linear-gradient(to right,rgba(9,7,15,0.8) 0%,rgba(9,7,15,0.4) 55%,rgba(9,7,15,0) 100%);display:flex;align-items:center;">
        <div class="container">
          <p class="subtitle" style="color:var(--color-gold);">${esc(ts.showcaseSubtitle||'✦ Clinical-Grade Therapy')}</p>
          <h2 style="max-width:500px;font-size:clamp(1.6rem,4vw,2.5rem);color:var(--color-text);">${esc(ts.showcaseTitle||'Professional Body Massage in Private London Clinics')}</h2>
          <p style="max-width:420px;opacity:0.85;margin-top:1rem;color:rgba(250,246,240,0.85);">${esc(ts.showcaseDesc||'10+ years of clinical experience. Same-day availability at our Shoreditch and Marylebone clinics.')}</p>
          <a href="/book/" class="btn btn--primary btn--lg" style="margin-top:1.5rem;display:inline-block;">Book Your Session</a>
        </div>
      </div>
    </div>
  </section>

  <section class="section section--cream">
    <div class="container">
      <div class="section-header fade-in"><p class="subtitle">${esc(ts.hiwSubtitle||'How It Works')}</p><h2>${esc(ts.hiwTitle||'Your Session in 4 Steps')}</h2></div>
      <div class="grid grid--4">
        <div class="card fade-in" style="text-align:center;"><div class="card__icon">📱</div><h4 class="card__title">1. Book</h4><p class="card__text">${esc(ts.hiw1||'WhatsApp +44 7704 503507 or book online.')}</p></div>
        <div class="card fade-in" style="text-align:center;"><div class="card__icon">📍</div><h4 class="card__title">2. Visit Us</h4><p class="card__text">${esc(ts.hiw2||'Come to our Shoreditch or Marylebone clinic.')}</p></div>
        <div class="card fade-in" style="text-align:center;"><div class="card__icon">💆</div><h4 class="card__title">3. Treatment</h4><p class="card__text">${esc(ts.hiw3||'Focus on your specific tension areas.')}</p></div>
        <div class="card fade-in" style="text-align:center;"><div class="card__icon">✨</div><h4 class="card__title">4. Relief</h4><p class="card__text">${esc(ts.hiw4||'Feel immediate physical and mental reset.')}</p></div>
      </div>
    </div>
  </section>

  <section class="section section--white">
    <div class="container">
      <div class="section-header fade-in"><p class="subtitle">${esc(ts.revSubtitle||'Testimonials')}</p><h2>${esc(ts.revTitle||'Client Experiences')}</h2></div>
      <div class="grid grid--3">
        ${(content.reviews || []).slice(0, 3).map(rev => `
        <div class="testimonial fade-in"><div class="testimonial__stars">★★★★★</div><p class="testimonial__text">"${esc(rev.text)}"</p><div class="testimonial__author"><div class="testimonial__avatar">${rev.name.substring(0,1)}</div><div><div class="testimonial__name">${esc(rev.name)}</div><div class="testimonial__location">${esc(rev.location)}</div></div></div></div>
        `).join('')}
      </div>
    </div>
  </section>

  <section class="cta-section">
    <div class="container">
      <p class="subtitle">${esc(ts.ctaSubtitle||'Ready to Begin?')}</p>
      <h2>${esc(ts.ctaTitle||'Book Your Session Today')}</h2>
      <p>Clinical massage in Shoreditch and Marylebone. Open ${s.hours}.</p>
      <div style="display:flex;gap:var(--space-md);justify-content:center;flex-wrap:wrap;">
        <a href="/book/" class="btn btn--primary btn--lg">Book Now</a>
        <a href="tel:+${s.whatsapp}" class="btn btn--outline btn--lg" style="border-color:var(--color-cream);color:var(--color-cream);">Call ${s.phone}</a>
      </div>
    </div>
  </section>`;

writeFileSync('index.html', page(
    `Massage in Shoreditch &amp; Marylebone | ${esc(s.siteName)}`,
    `Deep tissue, Swedish, hot stone and sports massage at private clinics in Shoreditch and Marylebone, London. 10+ years' experience. Same-day booking.`,
    '/', homepageBody,
    `<link rel="preload" as="image" href="${heroImage}">
  ${graph(organizationSchema, ...areas.map(clinicSchema))}`
));
console.log('✓ Homepage');

// ============ ABOUT ============
const a = content.about || {};
writeFileSync('about/index.html', page(
    `About Iryna Bereza, Massage Therapist | ${s.siteName}`,
    `Meet Iryna Bereza, founder of The Bereza Method. 10+ years of clinical massage experience, DBS-checked and fully insured, in Shoreditch and Marylebone.`,
    '/about/', `
  <section class="page-hero"><div class="container"><p class="subtitle">About</p><h1>${esc(a.title)}</h1></div></section>
  <section class="section section--white"><div class="container"><div class="grid grid--2" style="align-items:center;gap:var(--space-4xl);"><div class="fade-in-left"><img src="${portraitImage}" alt="${esc(a.title)}" style="width:100%;border-radius:var(--radius-lg);box-shadow:var(--shadow-lg);"></div><div class="fade-in-right"><p class="subtitle">The Founder</p><h2>Iryna Bereza</h2><p style="font-size:var(--fs-body-lg);line-height:var(--lh-relaxed);">${esc(a.bio)}</p><p>${esc(a.bio2)}</p><h3 style="margin-top:var(--space-xl);">Qualifications</h3><ul style="list-style:none;">
    ${(a.credentials || []).map(c => `<li style="padding:var(--space-xs) 0;">✦ ${esc(c)}</li>`).join('')}
  </ul></div></div></div></section>`
));
console.log('✓ About');

// ============ SERVICES OVERVIEW ============
mkdirSync('services', { recursive: true });
writeFileSync('services/index.html', page(
    `Massage Services in London | ${s.siteName}`,
    `Compare our London massage treatments: deep tissue, Swedish, hot stone, aromatherapy, sports, couples and lymphatic drainage. See prices and book online.`,
    '/services/', `
  <section class="page-hero"><div class="container"><p class="subtitle">Our Services</p><h1>Specialist Treatments</h1></div></section>
  ${trustBar}
  <section class="section section--white"><div class="container"><div class="grid grid--3">
    ${(content.services || []).map(svc => `
    <a href="/services/${svc.slug}/" class="card fade-in">
        <img src="${serviceImages[svc.slug]}" alt="${esc(cleanName(svc.name))} at The Bereza Method, London" class="card__image" loading="lazy">
        <h3 class="card__title">${svc.name.replace('✦ ','')}</h3>
        <p class="card__text">${esc(svc.shortDesc)}</p>
        <span class="card__link">Book Now →</span>
    </a>`).join('')}
  </div></div></section>`
));
console.log('✓ Services Overview');

// Generate individual service pages
(content.services || []).forEach(svc => {
    const dir = resolve(ROOT, 'services', svc.slug);
    const name = cleanName(svc.name);
    const places = areas.map(ar => ar.name).join(' &amp; ');
    const localTitle = `${esc(name)} London | ${places}`;
    const title = localTitle.replace(/&amp;/g, '&').length <= 60 ? localTitle : `${esc(name)} London | ${esc(s.siteName)}`;
    const priceText = svc.fixedPrice || svc.price60 === '—' ? `${svc.fixedPrice || svc.price120}, no fixed time limit` : `From ${svc.price60} per hour`;
    const path = `/services/${svc.slug}/`;
    const schema = graph(
        { '@type': 'Service', name: `${name} in London`, serviceType: name, description: svc.shortDesc, url: `${SITE_URL}${path}`, provider: organizationSchema, areaServed: 'London' },
        breadcrumbSchema([['Home', '/'], ['Services', '/services/'], [name, path]])
    );
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, 'index.html'), page(
        title,
        `${esc(name)} at our private London clinics in ${places}. ${priceText}. Same-day appointments available, 7 days a week.`,
        path,
        `<section class="page-hero"><div class="container"><p class="subtitle">Massage Service</p><h1>${esc(name)} in London</h1><p>${esc(svc.shortDesc)}</p></div></section>
        <section class="section section--white"><div class="container"><div class="grid grid--2" style="align-items:center;"><div class="fade-in-left"><img src="${serviceImages[svc.slug]}" alt="${esc(name)} at The Bereza Method, London" style="width:100%;border-radius:var(--radius-lg);"></div><div class="fade-in-right"><h2>Treatment Details</h2><p style="font-size:var(--fs-body-lg);line-height:var(--lh-relaxed);">${esc(svc.longDesc || svc.shortDesc)}</p><div style="background:var(--color-bg);padding:1.5rem;border-radius:12px;border:1px solid var(--color-gold);margin-top:2rem;color:var(--color-text);"><h3 style="color:var(--color-gold);margin-top:0;">Pricing</h3><p style="color:var(--color-text);">${svc.fixedPrice ? `✦ Fixed Price: <b>${svc.fixedPrice}</b><br><span style="font-size:0.9em;opacity:0.8;color:rgba(250,246,240,0.85);">Immersive relaxation session — No fixed time limit.<br>Duration guided by your body's needs.</span>` : (svc.price60 === '—' ? `✦ Price: <b>${svc.price120}</b><br><span style="font-size:0.9em;opacity:0.8;color:rgba(250,246,240,0.85);">No fixed time limit — your body leads.</span>` : `✦ 1 Hour: <b>${svc.price60}</b><br>✦ 1.5 Hours: <b>${svc.price90 || svc.price120}</b><br>✦ 2 Hours: <b>${svc.price120}</b>`)}</p><a href="/book/" class="btn btn--primary" style="margin-top:1rem;display:inline-block;">Book This Session</a></div><p style="margin-top:1.5rem;">Available at our ${areas.map(ar => `<a href="/areas/${ar.slug}/" style="color:var(--color-gold-dark);text-decoration:underline;">${esc(ar.name)} clinic</a>`).join(' and ')}.</p></div></div></div></section>`,
        schema, serviceImages[svc.slug]
    ));
});

console.log('✓ Individual Services');

const whatsappButton = `<a href="https://wa.me/${s.whatsapp}?text=${encodeURIComponent(s.whatsappMessage || '')}" target="_blank" rel="noopener" class="whatsapp-float" aria-label="Chat on WhatsApp"><svg viewBox="0 0 32 32" width="32" height="32" fill="#fff"><path d="M16.004 0h-.008C7.174 0 0 7.176 0 16.004c0 3.5 1.132 6.744 3.06 9.372L1.06 31.14l5.964-1.964A15.91 15.91 0 0016.004 32C24.826 32 32 24.826 32 16.004S24.826 0 16.004 0zm9.31 22.602c-.388 1.094-2.278 2.094-3.14 2.168-.786.066-1.746.094-2.82-.178a25.86 25.86 0 01-2.554-.944c-4.494-1.94-7.428-6.47-7.654-6.774-.218-.304-1.788-2.38-1.788-4.538s1.132-3.22 1.534-3.66c.402-.44.876-.55 1.168-.55.146 0 .276.008.394.014.402.018.604.042.87.672.33.786 1.142 2.78 1.242 2.98.1.2.166.432.032.694-.126.27-.19.432-.38.666-.19.234-.4.52-.57.696-.19.196-.39.408-.166.802.224.394.992 1.636 2.13 2.652 1.464 1.306 2.696 1.71 3.078 1.902.382.192.604.16.826-.098.228-.258.974-1.134 1.232-1.524.258-.39.516-.324.87-.194.358.13 2.268 1.068 2.656 1.264.388.196.648.294.744.458.094.16.094.944-.294 2.038z"/></svg></a>`;

// ============ CLINIC PAGES (Shoreditch, Marylebone) ============
areas.forEach(ar => {
    const dir = resolve(ROOT, 'areas', ar.slug);
    mkdirSync(dir, { recursive: true });
    const path = `/areas/${ar.slug}/`;
    const outcode = (ar.postcode || '').split(' ')[0];
    const others = areas.filter(o => o.slug !== ar.slug);
    writeFileSync(resolve(dir, 'index.html'), page(
        `Massage ${esc(ar.name)} ${outcode} | ${esc(s.siteName)}`,
        `Private massage clinic in ${esc(ar.name)}, ${outcode}. Deep tissue, sports, Swedish and hot stone massage with Iryna Bereza. Same-day appointments available.`,
        path, `
  <section class="page-hero"><div class="container"><p class="subtitle">${esc(ar.name)} ${outcode}</p><h1>Massage in ${esc(ar.name)}</h1><p>Our private ${esc(ar.name)} clinic. Open ${esc(s.hours)}, by appointment.</p></div></section>
  ${trustBar}
  <section class="section section--white"><div class="container"><div class="grid grid--2" style="align-items:center;gap:var(--space-4xl);"><div class="fade-in-left"><p class="subtitle">Your ${esc(ar.name)} Clinic</p><h2>Visit Iryna Bereza in ${esc(ar.name)}</h2><p>Iryna has 10+ years of clinical experience. You are treated in a private therapy room with a professional massage table, fresh linens and organic oils.</p><h3>Where to find us</h3><p>${esc(ar.address)}<br><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(ar.address || '')}" target="_blank" rel="noopener" style="color:var(--color-gold-dark);text-decoration:underline;">Open in Google Maps</a></p><p>Near ${esc(ar.nearby)}.</p>${others.length ? `<p>Is another clinic closer? ${others.map(o => `<a href="/areas/${o.slug}/" style="color:var(--color-gold-dark);text-decoration:underline;">Massage in ${esc(o.name)}</a>`).join(', ')}.</p>` : ''}</div><div class="fade-in-right"><img src="${areaImage}" alt="Iryna Bereza giving a massage" loading="lazy" style="width:100%;border-radius:var(--radius-lg);box-shadow:var(--shadow-lg);"></div></div></div></section>
  <section class="section section--cream"><div class="container"><div class="section-header fade-in"><h2>Treatments and Prices in ${esc(ar.name)}</h2></div><div class="grid grid--3">${(content.services || []).map(svc => `<a href="/services/${svc.slug}/" class="card fade-in"><h3 class="card__title">${esc(cleanName(svc.name))}</h3><p class="card__text">${svc.fixedPrice || svc.price60 === '—' ? `${svc.fixedPrice || svc.price120}, no fixed time` : `${svc.price60} for 1 hour`}</p></a>`).join('')}</div></div></section>
  <section class="cta-section"><div class="container"><h2>Book a Massage in ${esc(ar.name)}</h2><p>Same-day appointments available.</p><div style="display:flex;gap:var(--space-md);justify-content:center;flex-wrap:wrap;"><a href="/book/" class="btn btn--primary btn--lg">Book Now</a><a href="tel:+${s.whatsapp}" class="btn btn--outline btn--lg" style="border-color:var(--color-cream);color:var(--color-cream);">Call ${s.phone}</a></div></div></section>
  ${whatsappButton}`,
        graph(organizationSchema, clinicSchema(ar), breadcrumbSchema([['Home', '/'], [ar.name, path]]))
    ));
});
console.log('✓ Clinic pages');

// ============ FAQ ============
const faqs = content.faq || [];
if (faqs.length) {
    mkdirSync('faq', { recursive: true });
    writeFileSync('faq/index.html', page(
        `Massage FAQ London | ${esc(s.siteName)}`,
        `Prices, clinic addresses, what to wear, cancellations and same-day booking: answers to common questions about massage at The Bereza Method in London.`,
        '/faq/', `
  <section class="page-hero"><div class="container"><p class="subtitle">FAQ</p><h1>Frequently Asked Questions</h1><p>Everything you need to know before your massage in London.</p></div></section>
  <section class="section section--white"><div class="container" style="max-width:800px;">${faqs.map(f => `<div class="faq-item fade-in"><button class="faq-question"><span>${esc(f.q)}</span><span class="faq-icon">+</span></button><div class="faq-answer"><p>${esc(f.a).replace(/\n/g, '<br>')}</p></div></div>`).join('')}</div></section>
  <section class="cta-section"><div class="container"><p class="subtitle">Still Have Questions?</p><h2>Get in Touch</h2><p>Call <a href="tel:+${s.whatsapp}" style="color:var(--color-gold);">${s.phone}</a> or email <a href="mailto:${s.email}" style="color:var(--color-gold);">${s.email}</a></p><a href="/book/" class="btn btn--primary btn--lg">Book Now</a></div></section>
  ${whatsappButton}`,
        jsonLd({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) })
    ));
    console.log('✓ FAQ');
}

// ============ SITEMAP GENERATION ============
console.log('Generating sitemap.xml...');
function getHtmlRoutes(dir, base = '') {
    let routes = [];
    const EXCLUDE = ['node_modules', 'admin', 'dist', '.git', '.vite', 'public'];
    try {
        const items = readdirSync(dir);
        for (const item of items) {
            if (EXCLUDE.includes(item)) continue;
            const fullPath = resolve(dir, item);
            const relPath = base ? `${base}/${item}` : item;
            if (statSync(fullPath).isDirectory()) {
                routes = routes.concat(getHtmlRoutes(fullPath, relPath));
            } else if (item === 'index.html') {
                routes.push(base ? `/${base}/` : '/');
            } else if (item.endsWith('.html')) {
                routes.push(`/${relPath.replace(/\.html$/, '')}/`);
            }
        }
    } catch (e) { }
    return routes;
}

const allRoutes = getHtmlRoutes(ROOT);

if (allRoutes.length === 0) {
    console.error('ERROR: No HTML routes found! Sitemap generation aborted to prevent empty XML.');
    process.exit(1);
}

if (!existsSync(resolve(ROOT, 'public'))) {
    mkdirSync(resolve(ROOT, 'public'), { recursive: true });
}

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allRoutes.map(route => `  <url>
    <loc>${SITE_URL}${route}</loc>
  </url>`).join('\n')}
</urlset>`.trim();

writeFileSync(resolve(ROOT, 'public', 'sitemap.xml'), sitemapXml);
writeFileSync(resolve(ROOT, 'public', 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\nSitemap: ${SITE_URL}/sitemap.xml\n`);
console.log('✓ Sitemap generated at public/sitemap.xml');

console.log('Build complete - site updated from content.json');

