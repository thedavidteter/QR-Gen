import { renderHelpPageHtml } from './platform-core/help/help-page.ts';

export const QR_HELP_HTML = renderHelpPageHtml({
  appName: 'QR Studio',
  tagline:
    'Free community QR code designer with custom logos, brand colors, print sheets, and optional editable dynamic shortlinks.',
  origin: 'https://qr.setandsignal.com',
  path: '/help',
  accentHex: '#9f1239',
  accentDarkHex: '#e11d48',
  homeHref: '/',
  appHref: '/',
  aboutHref: '/about',
  hubAttribution: 'subtle',
  applicationCategory: 'UtilitiesApplication',
  jsonLdFeatureList: [
    'Custom logos, gradients, rounded bars, dots, and WCAG contrast guard',
    'Vector SVG, 1024px PNG, 1-up cards, 8-up table tents, and batch label sheets',
    'Optional free editable dynamic shortlinks (/q/code and /r/code)',
    'Bot-filtered human scan counts and CSV analytics export',
  ],
  extraHeadHtml: '<link rel="icon" type="image/svg+xml" href="/icon.svg" />',
  steps: [
    {
      title: 'Design your QR code right in the browser',
      bodyHtml:
        'Open <a href="/">QR Studio</a>, pick Static QR (Website, Wi-Fi, text, email, phone, or SMS), customize colors, shapes, and logo badge, and verify the live scan-contrast check.',
    },
    {
      title: 'Download vector files or generate batch print sheets',
      bodyHtml:
        'Export crisp SVG or 1024px PNG files, print 1-up or 8-up cards, or switch to <strong>Batch Print Sheets</strong> to mint zone or rack label sheets with live progress tracking.',
    },
    {
      title: 'Optional: enable free dynamic links & scan analytics',
      bodyHtml:
        'Sign in with a free Set &amp; Signal account when you want editable destinations (<code>/q/code</code> &amp; <code>/r/code</code>), bot-filtered scan analytics, or event/reflink syncing.',
    },
  ],
  ecosystemFlows: [
    {
      name: 'Set & Signal Hub',
      href: 'https://setandsignal.com',
      role: 'Optional free OAuth 2.1 sign-in to unlock editable dynamic links and sync event catalogs.',
    },
    {
      name: 'OpenTix',
      href: 'https://tickets.setandsignal.com',
      role: 'Print table tents and door signage pointing straight to your event ticket checkout pages.',
    },
    {
      name: 'Partners',
      href: 'https://partners.setandsignal.com',
      role: 'Sync promoter referral links (ss_reflinks) into tracked QR cards and flyers.',
    },
    {
      name: 'OpenStudio',
      href: 'https://studio.setandsignal.com',
      role: 'Pair custom QR codes with printable show posters, flyers, and social cards.',
    },
  ],
  faqs: [
    {
      question: 'Are static QR codes really free forever with no watermarks?',
      answerHtml:
        'Yes. Static QR codes are generated directly in your browser with no account, no watermarks, and no expiration.',
    },
    {
      question: 'What is the difference between Static QR and Dynamic Links?',
      answerHtml:
        'Static codes encode your link or Wi-Fi credentials directly. Dynamic links encode a short redirect (<code>/q/code</code>) so you can change the destination URL after printing and view bot-filtered scan counts.',
    },
    {
      question: 'How does QR Studio keep custom-colored and logo QR codes scannable?',
      answerHtml:
        'QR Studio enforces Level H error correction, caps logo coverage safely, and runs a live contrast guard between foreground and background colors.',
    },
    {
      question: 'How do batch print sheets work?',
      answerHtml:
        'In <strong>Batch Print Sheets</strong>, add zones or racks and set labels per zone. Offline mode creates instant printable sheets; signed-in tracked mode mints unique dynamic <code>/q/code</code> links for each label.',
    },
  ],
});
