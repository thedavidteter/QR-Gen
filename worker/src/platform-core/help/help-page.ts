/**
 * help/help-page.ts — Accessible /help quickstart, FAQ, ecosystem connection guide,
 * and standardized support footer generators (MIT).
 * Zero runtime dependencies, ES2020-safe, no DOM globals.
 */

import {
  buildFaqPageJsonLd,
  buildSoftwareAppJsonLd,
  canonicalUrl,
  renderSeoHeadTags,
} from '../seo/head.ts'
import { UI_RESILIENCE_CSS } from '../ui/resilience.ts'

export interface HelpStep {
  title: string
  bodyHtml: string
}

export interface HelpFaqItem {
  question: string
  answerHtml: string
}

export interface EcosystemLink {
  name: string
  href: string
  role: string
}

export type HubAttributionMode = 'full' | 'subtle' | 'none'

export interface SupportFooterOptions {
  appName: string
  supportEmail?: string
  helpHref?: string
  aboutHref?: string
  homeHref?: string
  hubAttribution?: HubAttributionMode
  extraLinks?: ReadonlyArray<{ label: string; href: string }>
  noteHtml?: string
}

export interface HelpPageOptions {
  appName: string
  tagline: string
  origin: string
  path?: string
  accentHex: string
  accentDarkHex?: string
  homeHref?: string
  appHref?: string
  aboutHref?: string
  steps: ReadonlyArray<HelpStep>
  faqs: ReadonlyArray<HelpFaqItem>
  ecosystemFlows?: ReadonlyArray<EcosystemLink>
  supportEmail?: string
  hubAttribution?: HubAttributionMode
  extraHeadHtml?: string
  footerNoteHtml?: string
  applicationCategory?: string
  jsonLdFeatureList?: ReadonlyArray<string>
  ogImagePath?: string
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function stripTags(value: string): string {
  return String(value || '')
    .replace(/<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|section|article|header|footer)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Render an accessible standardized <footer> containing support contact
 * (mailto:hello@setandsignal.com), /help link, optional navigation links,
 * and configurable Set & Signal hub attribution ('full' | 'subtle' | 'none').
 */
export function renderSupportFooterHtml(opts: SupportFooterOptions): string {
  const email = opts.supportEmail || 'hello@setandsignal.com'
  const helpHref = opts.helpHref || '/help'
  const attribution = opts.hubAttribution || 'full'

  const navLinks: string[] = []
  if (opts.homeHref) {
    navLinks.push(`<a href="${escapeHtml(opts.homeHref)}">Home</a>`)
  }
  if (opts.aboutHref) {
    navLinks.push(`<a href="${escapeHtml(opts.aboutHref)}">About</a>`)
  }
  navLinks.push(`<a href="${escapeHtml(helpHref)}">Help &amp; Quickstart</a>`)
  if (opts.extraLinks && opts.extraLinks.length > 0) {
    for (let i = 0; i < opts.extraLinks.length; i++) {
      const link = opts.extraLinks[i]
      if (!link || !link.href || !link.label) continue
      navLinks.push(`<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`)
    }
  }
  navLinks.push(`<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`)

  let attributionHtml = ''
  if (opts.noteHtml) {
    attributionHtml = `<span class="ss-wrap-anywhere">${opts.noteHtml}</span>`
  } else if (attribution === 'full') {
    attributionHtml = `<span class="ss-wrap-anywhere">${escapeHtml(opts.appName)} · Part of <a href="https://setandsignal.com/apps">Set &amp; Signal</a></span>`
  } else if (attribution === 'subtle') {
    attributionHtml = `<span class="ss-wrap-anywhere">${escapeHtml(opts.appName)} · Provided free to the community by <a href="https://setandsignal.com/apps">Set &amp; Signal</a></span>`
  } else {
    attributionHtml = `<span class="ss-wrap-anywhere">${escapeHtml(opts.appName)}</span>`
  }

  return (
    `<footer class="ss-support-footer" role="contentinfo">` +
    attributionHtml +
    `<nav class="ss-support-links" aria-label="Support and footer links">${navLinks.join('')}</nav>` +
    `</footer>`
  )
}

/**
 * Render an accessible, responsive light/dark /help quickstart + FAQ + ecosystem
 * connection page with SoftwareApplication + FAQPage JSON-LD and support footer.
 */
export function renderHelpPageHtml(opts: HelpPageOptions): string {
  const path = opts.path || '/help'
  const homeHref = opts.homeHref || '/'
  const aboutHref = opts.aboutHref || '/about'
  const appHref = opts.appHref || '/'
  const supportEmail = opts.supportEmail || 'hello@setandsignal.com'
  const accentLight = opts.accentHex || '#ff6600'
  const accentDark = opts.accentDarkHex || accentLight
  const attribution = opts.hubAttribution || 'full'

  const faqJsonLdItems = opts.faqs.map((item) => ({
    question: stripTags(item.question),
    answer: stripTags(item.answerHtml),
  }))

  const jsonLd: Array<Record<string, unknown>> = [
    buildSoftwareAppJsonLd({
      name: opts.appName,
      description: opts.tagline,
      url: canonicalUrl(opts.origin, '/'),
      applicationCategory: opts.applicationCategory || 'BusinessApplication',
      publisherName: attribution === 'none' ? opts.appName : 'Set & Signal',
      publisherUrl: attribution === 'none' ? canonicalUrl(opts.origin, '/') : 'https://setandsignal.com',
      featureList: opts.jsonLdFeatureList,
    }),
  ]
  if (faqJsonLdItems.length > 0) {
    jsonLd.push(buildFaqPageJsonLd(faqJsonLdItems))
  }

  const headTags = renderSeoHeadTags({
    title: `${opts.appName} — Help & Quickstart`,
    description: opts.tagline,
    origin: opts.origin,
    path,
    siteName: opts.appName,
    ogImagePath: opts.ogImagePath || '/og-card.png',
    themeColorLight: '#faf9f6',
    themeColorDark: '#111110',
    jsonLd,
  })

  const stepsHtml = opts.steps
    .map((step, idx) => {
      return (
        `<li class="ss-help-step ss-min-0">` +
        `<div class="ss-help-step-head">` +
        `<span class="ss-help-step-num" aria-hidden="true">${idx + 1}</span>` +
        `<h3 class="ss-wrap-anywhere">${escapeHtml(step.title)}</h3>` +
        `</div>` +
        `<div class="ss-help-step-body ss-wrap-anywhere">${step.bodyHtml}</div>` +
        `</li>`
      )
    })
    .join('\n')

  const ecosystemHtml =
    opts.ecosystemFlows && opts.ecosystemFlows.length > 0
      ? `<section class="ss-help-section" aria-labelledby="ecosystem-heading">` +
        `<h2 id="ecosystem-heading">How this connects across the ecosystem</h2>` +
        `<p class="ss-help-lead ss-wrap-anywhere">Connect ${escapeHtml(opts.appName)} with companion tools when you are ready. Each connection is optional and keyboard-accessible.</p>` +
        `<ul class="ss-help-eco-list">` +
        opts.ecosystemFlows
          .map((eco) => {
            return (
              `<li class="ss-help-eco-item ss-min-0">` +
              `<h3 class="ss-wrap-anywhere"><a href="${escapeHtml(eco.href)}">${escapeHtml(eco.name)}</a></h3>` +
              `<p class="ss-wrap-anywhere">${escapeHtml(eco.role)}</p>` +
              `</li>`
            )
          })
          .join('\n') +
        `</ul></section>`
      : ''

  const faqHtml =
    opts.faqs.length > 0
      ? `<section class="ss-help-section" aria-labelledby="faq-heading">` +
        `<h2 id="faq-heading">Frequently asked questions</h2>` +
        `<div class="ss-help-faq-list">` +
        opts.faqs
          .map((faq) => {
            return (
              `<details class="ss-help-faq">` +
              `<summary class="ss-wrap-anywhere">${escapeHtml(faq.question)}</summary>` +
              `<div class="ss-help-faq-body ss-wrap-anywhere">${faq.answerHtml}</div>` +
              `</details>`
            )
          })
          .join('\n') +
        `</div></section>`
      : ''

  const footerHtml = renderSupportFooterHtml({
    appName: opts.appName,
    supportEmail,
    helpHref: path,
    aboutHref,
    homeHref,
    hubAttribution: attribution,
    noteHtml: opts.footerNoteHtml,
  })

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${headTags}
<style>
${UI_RESILIENCE_CSS}
:root {
  --ss-ui-accent: ${escapeHtml(accentLight)};
}
@media (prefers-color-scheme: dark) {
  :root {
    --ss-ui-accent: ${escapeHtml(accentDark)};
  }
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--ss-ui-bg);
  color: var(--ss-ui-ink);
  line-height: 1.55;
}
.ss-help-wrap {
  max-width: 920px;
  margin: 0 auto;
  padding: 20px 20px 40px;
}
.ss-help-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--ss-ui-border);
}
.ss-help-brand {
  font-weight: 800;
  font-size: 1.05rem;
  color: var(--ss-ui-ink);
  text-decoration: none;
}
.ss-help-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.ss-help-nav a {
  color: var(--ss-ui-ink);
  text-decoration: none;
  font-weight: 600;
  font-size: 0.925rem;
  padding: 6px 10px;
  border-radius: 8px;
}
.ss-help-nav a[aria-current="page"] {
  background: var(--ss-ui-surface-alt);
  border: 1px solid var(--ss-ui-border);
}
.ss-help-nav a.ss-help-cta {
  background: var(--ss-ui-accent);
  color: var(--ss-ui-accent-ink);
}
.ss-help-hero {
  padding: 28px 0 12px;
}
.ss-help-hero h1 {
  margin: 0 0 8px;
  font-size: clamp(1.65rem, 3vw, 2.25rem);
  line-height: 1.18;
}
.ss-help-lead {
  margin: 0;
  color: var(--ss-ui-muted);
  font-size: 1.02rem;
}
.ss-help-section {
  margin-top: 28px;
}
.ss-help-section h2 {
  margin: 0 0 12px;
  font-size: 1.25rem;
  line-height: 1.3;
}
.ss-help-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}
.ss-help-step {
  padding: 16px 18px;
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border);
  background: var(--ss-ui-surface);
}
.ss-help-step-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 6px;
}
.ss-help-step-num {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: var(--ss-ui-accent);
  color: var(--ss-ui-accent-ink);
  font-weight: 800;
  font-size: 0.875rem;
}
.ss-help-step-head h3 {
  margin: 0;
  font-size: 1.05rem;
}
.ss-help-step-body {
  margin: 0;
  color: var(--ss-ui-muted);
}
.ss-help-step-body a {
  color: var(--ss-ui-ink);
  font-weight: 600;
}
.ss-help-eco-list {
  list-style: none;
  padding: 0;
  margin: 12px 0 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 12px;
}
.ss-help-eco-item {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border);
  background: var(--ss-ui-surface);
}
.ss-help-eco-item h3 {
  margin: 0 0 6px;
  font-size: 1rem;
}
.ss-help-eco-item h3 a {
  color: var(--ss-ui-ink);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.ss-help-eco-item p {
  margin: 0;
  color: var(--ss-ui-muted);
  font-size: 0.92rem;
}
.ss-help-faq-list {
  display: grid;
  gap: 10px;
}
.ss-help-faq {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border);
  background: var(--ss-ui-surface);
}
.ss-help-faq summary {
  cursor: pointer;
  font-weight: 700;
  list-style: revert;
}
.ss-help-faq-body {
  margin-top: 8px;
  color: var(--ss-ui-muted);
}
.ss-help-support-box {
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--ss-ui-border);
  background: var(--ss-ui-surface-alt);
}
.ss-help-support-box a {
  color: var(--ss-ui-ink);
  font-weight: 700;
}
</style>
${opts.extraHeadHtml || ''}
</head>
<body>
<a class="ss-skip-link" href="#main-content">Skip to main content</a>
<div class="ss-help-wrap">
  <header class="ss-help-header">
    <a class="ss-help-brand ss-wrap-anywhere" href="${escapeHtml(homeHref)}">${escapeHtml(opts.appName)}</a>
    <nav class="ss-help-nav" aria-label="Primary">
      <a href="${escapeHtml(homeHref)}">Home</a>
      <a href="${escapeHtml(aboutHref)}">About</a>
      <a href="${escapeHtml(path)}" aria-current="page">Help</a>
      <a class="ss-help-cta" href="${escapeHtml(appHref)}">Open app</a>
    </nav>
  </header>
  <main id="main-content">
    <div class="ss-help-hero">
      <h1 class="ss-wrap-anywhere">${escapeHtml(opts.appName)} — Help &amp; Quickstart</h1>
      <p class="ss-help-lead ss-wrap-anywhere">${escapeHtml(opts.tagline)}</p>
    </div>
    <section class="ss-help-section" aria-labelledby="quickstart-heading">
      <h2 id="quickstart-heading">Quickstart: Your first 3 minutes</h2>
      <ol class="ss-help-steps">
${stepsHtml}
      </ol>
    </section>
${ecosystemHtml}
${faqHtml}
    <section class="ss-help-section" aria-labelledby="support-heading">
      <div class="ss-help-support-box">
        <h2 id="support-heading">Need a hand?</h2>
        <p class="ss-wrap-anywhere" style="margin:0">Email <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a> with your workspace link or event name and we will get you unstuck quickly.</p>
      </div>
    </section>
  </main>
  ${footerHtml}
</div>
</body>
</html>
`
}
