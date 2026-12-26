/**
 * Canonical sibling app pairings and audience-tuned workflow stacks.
 *
 * Replaces generic "Explore Set & Signal" upsell buttons with contextual
 * "Pairs well with ..." recommendations tuned to the buyer on each page,
 * pointing to dedicated blend pages at https://setandsignal.com/stacks/<slug>.
 *
 * Zero dependencies, ES2020 clean (no DOM globals).
 */

export interface StackAppRef {
  slug: string
  name: string
  role: string
  url: string
  aboutUrl: string
  optional?: boolean
}

export interface WorkflowStep {
  step: number
  title: string
  description: string
  appSlug: string
}

export interface WorkflowStack {
  slug: string
  eyebrow: string
  title: string
  audience: string
  headline: string
  subhead: string
  replaces: string[]
  apps: StackAppRef[]
  workflowSteps: WorkflowStep[]
  ecosystemNote: string
}

export interface SiblingRef {
  slug: string
  name: string
  summary: string
  url: string
  aboutUrl: string
}

export interface AppPairing {
  appSlug: string
  stackSlug: string
  kicker: string
  heading: string
  summary: string
  siblings: SiblingRef[]
  stackCtaLabel: string
}

export const STACKS_BASE_URL = 'https://setandsignal.com/stacks'

export const WORKFLOW_STACKS: readonly WorkflowStack[] = [
  {
    slug: 'small-producers',
    eyebrow: 'Small Producers & Promoters',
    title: 'Ticketing, Flyers & Promos',
    audience: 'Small Producers & Independent Promoters',
    headline: 'Sell out your next room without juggling five subscriptions.',
    subhead:
      'Design matching flyers once, publish all-in tickets with zero buyer junk fees, and keep show promos moving every week — starting with just the piece you need today.',
    replaces: [
      'High-fee third-party ticket links that surprise buyers at checkout',
      'Rebuilding every poster size and Instagram story by hand',
      'Scattered promo drafts, links, and local street-team spreadsheets',
    ],
    apps: [
      {
        slug: 'opentix',
        name: 'OpenTix',
        role: 'All-in ticket sales, mobile passes, waitlists, and offline-friendly door scanning.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        role: 'Print posters, 11×17 flyers, and social promo sizes built from one saved brand kit.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
      {
        slug: 'social-engine',
        name: 'Social Engine',
        role: 'Scheduled show posts, tagged ticket links, and calm audience updates in one queue.',
        url: 'https://social.setandsignal.com',
        aboutUrl: 'https://social.setandsignal.com/about',
      },
      {
        slug: 'partners',
        name: 'Partners',
        role: 'Co-branded referral links and simple settle-up scorecards for local sellers and hosts.',
        url: 'https://partners.setandsignal.com',
        aboutUrl: 'https://partners.setandsignal.com/about',
        optional: true,
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Build your promo kit once',
        description:
          'Drop your lineup and date into OpenStudio to export matching print posters and social formats in under a minute.',
        appSlug: 'openstudio',
      },
      {
        step: 2,
        title: 'Open fee-free ticket sales',
        description:
          'Publish your show in OpenTix with honest all-in pricing so guests pay the exact price shown on your flyer.',
        appSlug: 'opentix',
      },
      {
        step: 3,
        title: 'Keep promos & sellers rolling',
        description:
          'Schedule weekly countdown posts in Social Engine and optionally hand tracked partner links to local hosts.',
        appSlug: 'social-engine',
      },
    ],
    ecosystemNote:
      'Start with OpenTix, OpenStudio, or Social Engine on its own. Whenever you want one sign-in across flyers, tickets, door lists, and show-day tools, Set & Signal connects them cleanly.',
  },
  {
    slug: 'djs-and-nightlife',
    eyebrow: 'DJs, Karaoke & Live Bands',
    title: 'Requests & Stage Lighting',
    audience: 'Mobile DJs, Karaoke Hosts & Live Bands',
    headline: 'Keep the dance floor moving and the room lit to match.',
    subhead:
      'Let guests send live song requests straight from their phone while you run smooth stage scenes and blackout cues from the same booth — even on shaky club Wi-Fi.',
    replaces: [
      'Soggy paper request slips and shouting over the booth',
      'Cryptic 4-button fixture menus and heavy hardware lighting desks',
      'Disconnected laptops running separate song queues and room looks',
    ],
    apps: [
      {
        slug: 'song-appeal',
        name: 'Song Appeal',
        role: 'QR song requests, moderated DJ queues, BPM notes, and big-screen TV boards.',
        url: 'https://songappeal.setandsignal.com',
        aboutUrl: 'https://songappeal.setandsignal.com/about',
      },
      {
        slug: 'dmx-god',
        name: 'DMX-God',
        role: 'Browser stage lighting scenes, crossfades, blackout cues, and printable patch sheets.',
        url: 'https://dmx.setandsignal.com',
        aboutUrl: 'https://dmx.setandsignal.com/about',
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Put one QR code on the tables',
        description:
          'Guests scan and send requests from any phone browser in Song Appeal — no app download required.',
        appSlug: 'song-appeal',
      },
      {
        step: 2,
        title: 'Save your venue lighting looks',
        description:
          'Patch fixtures once in DMX-God for doors, main set, slow songs, and instant blackout cues that stay saved offline.',
        appSlug: 'dmx-god',
      },
      {
        step: 3,
        title: 'Sync the room mood from one booth',
        description:
          'Drive the TV request board and room lighting cues together so the dance floor feels cohesive all night.',
        appSlug: 'song-appeal',
      },
    ],
    ecosystemNote:
      'Both tools work great solo on Friday night. When you book bigger rooms or full live shows, Set & Signal lets you add cue sheets, signage, and ticketing under one account.',
  },
  {
    slug: 'booth-and-photo',
    eyebrow: 'Photo Booths & Photographers',
    title: 'Frames, Capture & Delivery',
    audience: 'Photo Booth Operators & Event Photographers',
    headline: 'From matching print strips to next-morning galleries — zero lost keepsakes.',
    subhead:
      'Style crisp booth overlays, capture offline-safe strips and portraits, and curate protected proof sheets without burying guests in messy shared-drive links.',
    replaces: [
      'Fragile tethering setups and hotspot dropouts during crowded events',
      'Rebuilding strip artwork in three different editors for every client',
      'Long email threads over scattered Dropbox folders and accidental deletions',
    ],
    apps: [
      {
        slug: 'photobooth',
        name: 'Together, Please',
        role: 'Browser photo booth with 2×6 strips, 4×6 prints, offline queueing, and instant QR galleries.',
        url: 'https://togetherplease.setandsignal.com',
        aboutUrl: 'https://togetherplease.setandsignal.com/about',
      },
      {
        slug: 'darkroom',
        name: 'Darkroom',
        role: 'Fast star ranking, protected client proof sheets, and safe archive review previews.',
        url: 'https://darkroom.setandsignal.com',
        aboutUrl: 'https://darkroom.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        role: 'Matching 2×6 strip templates, 4×6 frames, and event welcome art from one brand kit.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Style matching frames first',
        description:
          'Lock in the couple or sponsor brand colors in OpenStudio to export matching print frames and welcome signs.',
        appSlug: 'openstudio',
      },
      {
        step: 2,
        title: 'Run the booth with offline peace of mind',
        description:
          'Capture strips and roaming portraits in Together, Please with instant QR sharing and automatic local queueing.',
        appSlug: 'photobooth',
      },
      {
        step: 3,
        title: 'Deliver calm, protected galleries',
        description:
          'Sort top frames in Darkroom and ship clean proof sheets while keeping client keepsakes locked against accidental cleanup.',
        appSlug: 'darkroom',
      },
    ],
    ecosystemNote:
      'Use any single tool for your next wedding or corporate gig. Join Set & Signal whenever you want booth delivery, flyers, and live event tools sharing one workspace.',
  },
  {
    slug: 'live-venues',
    eyebrow: 'Live Venues & Stage Crews',
    title: 'Cue Sheets, TVs & Stage Looks',
    audience: 'Live Venues, Comedy Clubs & Stage Crews',
    headline: 'Keep doors, TVs, captions, and stage lights on the exact same cue.',
    subhead:
      'Give hosts, stage managers, and AV crews one calm run-of-show timeline paired with live lobby screens, accessible captions, and offline-ready lighting looks.',
    replaces: [
      'Outdated PDF schedules taped to the back wall',
      'Disconnected USB sticks for lobby signage and costly caption seats',
      'Unlabeled lighting patches and last-minute stage handoff confusion',
    ],
    apps: [
      {
        slug: 'run-of-show',
        name: 'Run of Show',
        role: 'Live cue sheets, set timers, and printable production, talent, and venue handouts.',
        url: 'https://runofshow.setandsignal.com',
        aboutUrl: 'https://runofshow.setandsignal.com/about',
      },
      {
        slug: 'ss-toolbox',
        name: 'S&S Toolbox',
        role: 'Live room captions, Roku/smart TV lobby slides, livestream overlays, and crowd games.',
        url: 'https://toolbox.setandsignal.com',
        aboutUrl: 'https://toolbox.setandsignal.com/about',
      },
      {
        slug: 'dmx-god',
        name: 'DMX-God',
        role: 'Offline-first stage lighting scenes, crossfades, and clear crew patch sheets.',
        url: 'https://dmx.setandsignal.com',
        aboutUrl: 'https://dmx.setandsignal.com/about',
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Lock tonight’s timeline',
        description:
          'Build doors, changeovers, and headliner slots in Run of Show and print clean handouts for talent and crew.',
        appSlug: 'run-of-show',
      },
      {
        step: 2,
        title: 'Put every house TV to work',
        description:
          'Pair lobby and stage screens in S&S Toolbox for live captions, welcome slides, and pre-show trivia.',
        appSlug: 'ss-toolbox',
      },
      {
        step: 3,
        title: 'Fire repeatable stage scenes',
        description:
          'Keep doors, main set, and intermission lighting ready in DMX-God — even if basement Wi-Fi drops.',
        appSlug: 'dmx-god',
      },
    ],
    ecosystemNote:
      'Every venue tool runs fine standalone on a single laptop or tablet. Connect the rest of Set & Signal whenever you want booking, tickets, and house ops sharing one roof.',
  },
  {
    slug: 'street-and-door',
    eyebrow: 'Markets, Box Office & Door',
    title: 'Maps, Local Counters & Sellers',
    audience: 'Local Markets, Box Office & Door Teams',
    headline: 'Map the room, stock local shops, and settle every ticket cleanly.',
    subhead:
      'Lay out booths and seating to scale, place physical ticket stubs with neighborhood shops, and track who sold what — without chasing paper receipts after load-out.',
    replaces: [
      'Hand-drawn booth sketches that change every time a vendor calls',
      'Lost consignment envelopes and missing ticket stub counts',
      'Manual commission spreadsheets after every weekend market or show',
    ],
    apps: [
      {
        slug: 'logistics',
        name: 'Layout & Logistics',
        role: 'To-scale floorplans, vendor booth claims, seating counts, and offline field phone maps.',
        url: 'https://layout.setandsignal.com',
        aboutUrl: 'https://layout.setandsignal.com/about',
      },
      {
        slug: 'box-office',
        name: 'Box Office',
        role: 'Local shop ticket counters, will-call pickups, poster drops, and nightly settle-ups.',
        url: 'https://boxoffice.setandsignal.com',
        aboutUrl: 'https://boxoffice.setandsignal.com/about',
      },
      {
        slug: 'partners',
        name: 'Partners',
        role: 'Co-branded referral links and transparent per-night scorecards for sellers and hosts.',
        url: 'https://partners.setandsignal.com',
        aboutUrl: 'https://partners.setandsignal.com/about',
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Draw the real floorplan once',
        description:
          'Measure booths, aisles, and seating sections in Layout & Logistics and share offline maps vendors can read on their phone.',
        appSlug: 'logistics',
      },
      {
        step: 2,
        title: 'Track neighborhood ticket drops',
        description:
          'Log consignment stubs, poster drops, and pickup names at partner counters in Box Office with clear nightly totals.',
        appSlug: 'box-office',
      },
      {
        step: 3,
        title: 'Credit every local seller fairly',
        description:
          'Pair online referral links and partner scorecards in Partners so payouts stay crystal clear after the event.',
        appSlug: 'partners',
      },
    ],
    ecosystemNote:
      'Start with a single floorplan or counter board. When you want online ticketing, flyers, and run-of-show tied in too, Set & Signal keeps everything under one sign-in.',
  },
  {
    slug: 'print-and-flyers',
    eyebrow: 'Flyers, Table Tents & QR',
    title: 'Print Pieces & Tracked Links',
    audience: 'Flyers, Table Tents & Tracked QR Campaigns',
    headline: 'Turn every printed flyer and table tent into measurable ticket scans.',
    subhead:
      'Design free branded QR codes that never break, drop them onto sharp print posters, and send guests straight to transparent checkout with zero surprise fees.',
    replaces: [
      'Paid QR generators that hold your printed flyers hostage behind trials',
      'Ugly pasted square codes that clash with your poster design',
      'Guessing which neighborhood coffee shop or poster drop actually drove sales',
    ],
    apps: [
      {
        slug: 'qr-gen',
        name: 'QR Studio',
        role: 'Free branded static QR codes plus optional editable links and privacy-first scan counts.',
        url: 'https://qr.setandsignal.com',
        aboutUrl: 'https://qr.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        role: 'Print posters, 11×17 flyers, table tents, and matching social formats in minutes.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
      {
        slug: 'opentix',
        name: 'OpenTix',
        role: 'Fast mobile ticket checkout with honest all-in pricing and instant QR passes.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
    ],
    workflowSteps: [
      {
        step: 1,
        title: 'Generate a clean, scannable code',
        description:
          'Style your colors and logo in QR Studio — free forever for static codes, with optional tracked links when you want counts.',
        appSlug: 'qr-gen',
      },
      {
        step: 2,
        title: 'Drop it onto print-ready flyers',
        description:
          'Build matching 11×17 posters, handbills, and table tents in OpenStudio so every size stays sharp and readable.',
        appSlug: 'openstudio',
      },
      {
        step: 3,
        title: 'Convert scans into seats',
        description:
          'Point every scan straight to fee-free checkout in OpenTix so buyers finish in seconds from their phone.',
        appSlug: 'opentix',
      },
    ],
    ecosystemNote:
      'QR Studio is free for the community with zero pressure to bundle. Whenever you are running live events and want flyers, tickets, and door lists together, Set & Signal is ready.',
  },
] as const

export const APP_PAIRINGS: Readonly<Record<string, AppPairing>> = {
  opentix: {
    appSlug: 'opentix',
    stackSlug: 'small-producers',
    kicker: 'Built for small producers',
    heading: 'Pairs well with OpenStudio & Social Engine',
    summary:
      'Turn one lineup into matching flyers, fee-free tickets, and scheduled show promos without bouncing between five tabs.',
    siblings: [
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Print posters, flyers, and social sizes that match your brand kit.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
      {
        slug: 'social-engine',
        name: 'Social Engine',
        summary: 'Schedule weekly countdown posts and tagged ticket links.',
        url: 'https://social.setandsignal.com',
        aboutUrl: 'https://social.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Small Producer Blend →',
  },
  openstudio: {
    appSlug: 'openstudio',
    stackSlug: 'small-producers',
    kicker: 'Built for small producers',
    heading: 'Pairs well with OpenTix & Social Engine',
    summary:
      'Once your flyer kit looks right, send guests straight to honest all-in ticket checkout and schedule promos without re-typing.',
    siblings: [
      {
        slug: 'opentix',
        name: 'OpenTix',
        summary: 'All-in tickets, waitlists, and offline-friendly door scanning.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
      {
        slug: 'social-engine',
        name: 'Social Engine',
        summary: 'Queue show promos and keep tagged ticket links organized.',
        url: 'https://social.setandsignal.com',
        aboutUrl: 'https://social.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Small Producer Blend →',
  },
  'social-engine': {
    appSlug: 'social-engine',
    stackSlug: 'small-producers',
    kicker: 'Built for small producers',
    heading: 'Pairs well with OpenStudio & OpenTix',
    summary:
      'Keep artwork, scheduled posts, and ticket links moving in the same loop for every show on your calendar.',
    siblings: [
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Matching posters and social sizes ready for your queue.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
      {
        slug: 'opentix',
        name: 'OpenTix',
        summary: 'Fee-free ticket checkout that converts clicks into seats.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Small Producer Blend →',
  },
  'song-appeal': {
    appSlug: 'song-appeal',
    stackSlug: 'djs-and-nightlife',
    kicker: 'Built for DJs & nightlife',
    heading: 'Pairs well with DMX-God',
    summary:
      'Match crowd song requests with smooth room lighting scenes and glow cues from the same booth — even on shaky Wi-Fi.',
    siblings: [
      {
        slug: 'dmx-god',
        name: 'DMX-God',
        summary: 'Browser stage scenes, crossfades, blackout cues, and patch sheets.',
        url: 'https://dmx.setandsignal.com',
        aboutUrl: 'https://dmx.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the DJ & Lighting Blend →',
  },
  'dmx-god': {
    appSlug: 'dmx-god',
    stackSlug: 'djs-and-nightlife',
    kicker: 'Built for live booths & rooms',
    heading: 'Pairs well with Song Appeal & Run of Show',
    summary:
      'Run stage looks alongside QR song requests for DJ nights or cue timelines for live comedy and music shows.',
    siblings: [
      {
        slug: 'song-appeal',
        name: 'Song Appeal',
        summary: 'QR song requests, moderated queues, and TV boards.',
        url: 'https://songappeal.setandsignal.com',
        aboutUrl: 'https://songappeal.setandsignal.com/about',
      },
      {
        slug: 'run-of-show',
        name: 'Run of Show',
        summary: 'Live cue sheets, set timers, and printable crew handouts.',
        url: 'https://runofshow.setandsignal.com',
        aboutUrl: 'https://runofshow.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the DJ & Lighting Blend →',
  },
  photobooth: {
    appSlug: 'photobooth',
    stackSlug: 'booth-and-photo',
    kicker: 'Built for booths & photographers',
    heading: 'Pairs well with Darkroom & OpenStudio',
    summary:
      'Design matching strips and frames before doors open, then cull and deliver protected keepsakes the morning after.',
    siblings: [
      {
        slug: 'darkroom',
        name: 'Darkroom',
        summary: 'Protected client proof sheets, star ranking, and safe archive review.',
        url: 'https://darkroom.setandsignal.com',
        aboutUrl: 'https://darkroom.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Matching 2×6 strips, 4×6 print frames, and welcome signs.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Photo Booth & Gallery Blend →',
  },
  darkroom: {
    appSlug: 'darkroom',
    stackSlug: 'booth-and-photo',
    kicker: 'Built for event photographers',
    heading: 'Pairs well with Together, Please & OpenStudio',
    summary:
      'Keep matching print frames, live booth captures, and next-morning proof sheets organized in one calm workflow.',
    siblings: [
      {
        slug: 'photobooth',
        name: 'Together, Please',
        summary: 'Offline-safe booth capture with instant QR and gallery drops.',
        url: 'https://togetherplease.setandsignal.com',
        aboutUrl: 'https://togetherplease.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Custom strip templates, frames, and event welcome art.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Photo Booth & Gallery Blend →',
  },
  'run-of-show': {
    appSlug: 'run-of-show',
    stackSlug: 'live-venues',
    kicker: 'Built for live venues & crews',
    heading: 'Pairs well with S&S Toolbox & DMX-God',
    summary:
      'Line up tonight’s cue sheet with live captions, lobby TV slides, and repeatable stage lighting looks.',
    siblings: [
      {
        slug: 'ss-toolbox',
        name: 'S&S Toolbox',
        summary: 'Stage captions, Roku/smart TV slides, and interactive crowd games.',
        url: 'https://toolbox.setandsignal.com',
        aboutUrl: 'https://toolbox.setandsignal.com/about',
      },
      {
        slug: 'dmx-god',
        name: 'DMX-God',
        summary: 'Offline-first stage lighting scenes and crew patch sheets.',
        url: 'https://dmx.setandsignal.com',
        aboutUrl: 'https://dmx.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Live Venue Blend →',
  },
  'ss-toolbox': {
    appSlug: 'ss-toolbox',
    stackSlug: 'live-venues',
    kicker: 'Built for live venues & crews',
    heading: 'Pairs well with Run of Show & DMX-God',
    summary:
      'Keep captions, house TVs, show timers, and stage scenes working calmly together from doors to encore.',
    siblings: [
      {
        slug: 'run-of-show',
        name: 'Run of Show',
        summary: 'Live cue sheets, timers, and printable talent handouts.',
        url: 'https://runofshow.setandsignal.com',
        aboutUrl: 'https://runofshow.setandsignal.com/about',
      },
      {
        slug: 'dmx-god',
        name: 'DMX-God',
        summary: 'Browser stage lighting scenes that keep running offline.',
        url: 'https://dmx.setandsignal.com',
        aboutUrl: 'https://dmx.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Live Venue Blend →',
  },
  logistics: {
    appSlug: 'logistics',
    stackSlug: 'street-and-door',
    kicker: 'Built for markets & door teams',
    heading: 'Pairs well with Box Office & Partners',
    summary:
      'Turn your floorplan into smooth load-in days, local shop ticket drops, and clean commission scorecards.',
    siblings: [
      {
        slug: 'box-office',
        name: 'Box Office',
        summary: 'Local shop ticket counters, will-call, and nightly settle-ups.',
        url: 'https://boxoffice.setandsignal.com',
        aboutUrl: 'https://boxoffice.setandsignal.com/about',
      },
      {
        slug: 'partners',
        name: 'Partners',
        summary: 'Co-branded referral links and transparent seller payouts.',
        url: 'https://partners.setandsignal.com',
        aboutUrl: 'https://partners.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Local Markets & Door Blend →',
  },
  'box-office': {
    appSlug: 'box-office',
    stackSlug: 'street-and-door',
    kicker: 'Built for markets & door teams',
    heading: 'Pairs well with Layout & Logistics & Partners',
    summary:
      'Pair physical ticket counters with to-scale booth maps and clear referral tracking for every seller.',
    siblings: [
      {
        slug: 'logistics',
        name: 'Layout & Logistics',
        summary: 'To-scale booth maps, seating counts, and offline vendor phone views.',
        url: 'https://layout.setandsignal.com',
        aboutUrl: 'https://layout.setandsignal.com/about',
      },
      {
        slug: 'partners',
        name: 'Partners',
        summary: 'Tracked partner links and fair per-night settle-ups.',
        url: 'https://partners.setandsignal.com',
        aboutUrl: 'https://partners.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Local Markets & Door Blend →',
  },
  partners: {
    appSlug: 'partners',
    stackSlug: 'small-producers',
    kicker: 'Built for local sellers & promoters',
    heading: 'Pairs well with OpenTix & Box Office',
    summary:
      'Credit online referral sales and neighborhood counter drops fairly without spreadsheet headaches after the show.',
    siblings: [
      {
        slug: 'opentix',
        name: 'OpenTix',
        summary: 'All-in online tickets tied cleanly to partner links.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
      {
        slug: 'box-office',
        name: 'Box Office',
        summary: 'Local shop ticket counters, pickups, and nightly totals.',
        url: 'https://boxoffice.setandsignal.com',
        aboutUrl: 'https://boxoffice.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Small Producer Blend →',
  },
  'qr-gen': {
    appSlug: 'qr-gen',
    stackSlug: 'print-and-flyers',
    kicker: 'For flyers & table tents',
    heading: 'Putting QR codes on show flyers or table tents?',
    summary:
      'QR Studio stays free forever on its own. If you are promoting a show or market, pair it with sharp print flyers and fee-free ticket checkout.',
    siblings: [
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Print posters, handbills, and table tents built from one brand kit.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
      {
        slug: 'opentix',
        name: 'OpenTix',
        summary: 'Fast mobile ticket checkout with honest all-in pricing.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'Pair with Flyers & Tickets →',
  },
  'comms-engine': {
    appSlug: 'comms-engine',
    stackSlug: 'small-producers',
    kicker: 'Built for small producers',
    heading: 'Pairs well with OpenTix & Run of Show',
    summary:
      'Send calm doors-open reminders and show updates with shared cooldowns and automatic STOP handling.',
    siblings: [
      {
        slug: 'opentix',
        name: 'OpenTix',
        summary: 'All-in tickets and mobile passes for every show night.',
        url: 'https://tickets.setandsignal.com',
        aboutUrl: 'https://tickets.setandsignal.com/about',
      },
      {
        slug: 'run-of-show',
        name: 'Run of Show',
        summary: 'Schedule changes and crew handouts kept in sync.',
        url: 'https://runofshow.setandsignal.com',
        aboutUrl: 'https://runofshow.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Small Producer Blend →',
  },
  'talent-crm': {
    appSlug: 'talent-crm',
    stackSlug: 'live-venues',
    kicker: 'Built for live venues & bookers',
    heading: 'Pairs well with Run of Show & OpenStudio',
    summary:
      'Keep approved performer names, bios, and call times aligned from confirmed booking to printed poster and green room.',
    siblings: [
      {
        slug: 'run-of-show',
        name: 'Run of Show',
        summary: 'Lineup slots, timers, and printable talent handouts.',
        url: 'https://runofshow.setandsignal.com',
        aboutUrl: 'https://runofshow.setandsignal.com/about',
      },
      {
        slug: 'openstudio',
        name: 'OpenStudio',
        summary: 'Turn confirmed lineups into matching flyers in under a minute.',
        url: 'https://studio.setandsignal.com',
        aboutUrl: 'https://studio.setandsignal.com/about',
      },
    ],
    stackCtaLabel: 'See the Live Venue Blend →',
  },
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function getWorkflowStack(slug: string): WorkflowStack | undefined {
  return WORKFLOW_STACKS.find((s) => s.slug === slug)
}

export function getAppPairing(appSlug: string): AppPairing | undefined {
  return APP_PAIRINGS[appSlug]
}

export interface RenderPairsWellOptions {
  /** Override base URL for stack blend pages (defaults to https://setandsignal.com/stacks). */
  stacksBaseUrl?: string
  /** Optional custom CSS class on the outer <section>. */
  sectionClass?: string
}

/**
 * Renders a semantic, accessible "Pairs well with ..." section linking to sibling
 * app(s) and the canonical audience-tuned blend page. Uses neutral theme CSS
 * variables with safe fallbacks so it fits both light and dark host pages.
 */
export function renderPairsWellHtml(appSlug: string, opts: RenderPairsWellOptions = {}): string {
  const pairing = getAppPairing(appSlug)
  if (!pairing) return ''

  const base = (opts.stacksBaseUrl || STACKS_BASE_URL).replace(/\/+$/, '')
  const stackUrl = `${base}/${encodeURIComponent(pairing.stackSlug)}`
  const cls = opts.sectionClass ? ` ${escapeHtml(opts.sectionClass)}` : ''

  const cards = pairing.siblings
    .map(
      (sib) =>
        `<a href="${escapeHtml(sib.aboutUrl)}" style="display:flex;flex-direction:column;gap:6px;padding:18px;border:1px solid var(--rule, rgba(127,127,127,0.28));border-radius:10px;background:var(--panel, transparent);color:inherit;text-decoration:none;min-width:0;min-height:44px">` +
        `<strong style="font-size:16px;overflow-wrap:anywhere">${escapeHtml(sib.name)} &rarr;</strong>` +
        `<span style="font-size:14px;line-height:1.5;opacity:0.82;overflow-wrap:anywhere">${escapeHtml(sib.summary)}</span>` +
        `</a>`
    )
    .join('\n      ')

  return `<section class="ss-pairs-well${cls}" aria-labelledby="ss-pairs-heading-${escapeHtml(pairing.appSlug)}" style="padding:36px 0">
  <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
    <p style="margin:0;font-size:12px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;opacity:0.75">${escapeHtml(pairing.kicker)}</p>
    <h2 id="ss-pairs-heading-${escapeHtml(pairing.appSlug)}" style="margin:0;font-size:clamp(22px,3vw,30px);line-height:1.15;overflow-wrap:anywhere">${escapeHtml(pairing.heading)}</h2>
    <p style="margin:0;max-width:62ch;font-size:15px;line-height:1.55;opacity:0.85;overflow-wrap:anywhere">${escapeHtml(pairing.summary)}</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px;margin-top:6px">
      ${cards}
    </div>
    <p style="margin:6px 0 0;font-size:14px">
      <a href="${escapeHtml(stackUrl)}" style="display:inline-flex;align-items:center;min-height:44px;font-weight:700;color:inherit;text-decoration:underline;text-underline-offset:3px">${escapeHtml(pairing.stackCtaLabel)}</a>
    </p>
  </div>
</section>`
}
