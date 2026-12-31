import {
  ADMIN_BOOTSTRAP_EMAILS,
  checkIsAdmin,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirebase,
  handleFirestoreError,
  limit,
  onAuthStateChanged,
  OperationType,
  orderBy,
  query,
  sendEmailVerification,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateDoc,
  uploadCmsImage
} from './firebase-client.js';
import {
  DEFAULT_CASES,
  DEFAULT_CONTACT,
  DEFAULT_HERO,
  DEFAULT_LISTINGS,
  DEFAULT_LOTS,
  DEFAULT_ROLES,
  DEFAULT_SECTIONS,
  DEFAULT_SERVICES,
  DEFAULT_STAGES,
  DEFAULT_TEAM,
  sanitizeId,
  sanitizeImageUrl,
  sanitizeLink,
  sanitizeRichHtml,
  sanitizeWhatsapp,
  stripRichHtml
} from './cms-defaults.js';
import {
  enhanceAllWysiwyg,
  syncAllWysiwygToTextareas,
  syncWysiwyg
} from './wysiwyg.js';

const BUILTIN_MEDIA = [
  { id: 'builtin-hero', title: 'Hillside Hero Artwork', url: 'assets/hero.png', category: 'Hero', alt: 'Caribbean hillside development concept', builtin: true },
  { id: 'builtin-ref', title: 'Homepage Concept Reference', url: 'assets/homepage-reference.png', category: 'Architecture', alt: 'Lerone homepage concept illustration', builtin: true },
  { id: 'builtin-logo', title: 'Lerone Brand Logo', url: 'assets/lerone-logo.webp', category: 'General', alt: 'Lerone Enterprises N.V. logo', builtin: true }
];

const BUILTIN_IMAGES = {
  hillside: 'assets/hero.png',
  land: 'assets/homepage-reference.png',
  home: 'assets/homepage-reference.png',
  rental: 'assets/homepage-reference.png',
  plan: 'assets/hero.png'
};

const PAGE_DEFS = [
  { id: 'hero', title: 'Hero & Value Strip', url: 'index.html', previewUrl: 'index.html' },
  { id: 'services', title: 'Expertise & 4 Services', url: 'index.html#services', previewUrl: 'index.html#services' },
  { id: 'sections', title: 'Homepage Sections & About', url: 'index.html#about', previewUrl: 'index.html#about' },
  { id: 'stages', title: 'Land Transformation Stages (0–4)', url: 'index.html#transformation', previewUrl: 'index.html#transformation' },
  { id: 'team', title: 'Our People & Managing Director', url: 'team.html', previewUrl: 'team.html' },
  { id: 'contact', title: 'Contact & Footer', url: 'index.html#contact', previewUrl: 'index.html#contact' }
];

const state = {
  db: null,
  auth: null,
  googleProvider: null,
  user: null,
  activeTab: 'dashboard',
  activePageId: null,
  previewOpen: false,
  listingFilterTab: 'all',
  selectedListingIds: new Set(),
  activeRevision: null,
  mediaPickerTarget: null,
  inlineUploadTarget: null,
  caseGallery: [],
  contact: { ...DEFAULT_CONTACT },
  hero: { ...DEFAULT_HERO },
  services: { ...DEFAULT_SERVICES },
  sections: { ...DEFAULT_SECTIONS },
  team: { ...DEFAULT_TEAM },
  stages: [],
  listings: [],
  lots: [],
  cases: [],
  roles: [],
  media: [],
  revisions: [],
  admins: [],
  meta: {}
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function money(val) {
  if (val === null || val === undefined || val === '' || !Number.isFinite(Number(val))) return 'Price on request';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(val));
}

function formatDate(ts) {
  if (!ts) return '—';
  let d = null;
  if (typeof ts.toDate === 'function') d = ts.toDate();
  else if (typeof ts.seconds === 'number') d = new Date(ts.seconds * 1000);
  else if (ts instanceof Date) d = ts;
  else if (typeof ts === 'string' || typeof ts === 'number') d = new Date(ts);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function tsMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function uniqueId(prefix, existingIds) {
  const base = sanitizeId(prefix) || 'item';
  if (!existingIds.has(base)) return base;
  const suffix = Math.random().toString(36).slice(2, 6);
  const candidate = `${base.slice(0, 56)}-${suffix}`;
  return existingIds.has(candidate) ? `${base.slice(0, 48)}-${Date.now().toString(36)}` : candidate;
}

function showBanner(message, tone = 'info') {
  const banner = $('#status-banner');
  const text = $('#status-text');
  if (!banner || !text) return;
  text.textContent = message;
  banner.dataset.tone = tone;
  banner.hidden = false;
  clearTimeout(showBanner._t);
  if (tone !== 'error') {
    showBanner._t = setTimeout(() => { banner.hidden = true; }, 4500);
  }
}

function setSaveIndicator(text) {
  const el = $('#save-indicator');
  if (!el) return;
  el.textContent = text;
  clearTimeout(setSaveIndicator._t);
  if (text && text !== 'Saving…') {
    setSaveIndicator._t = setTimeout(() => { el.textContent = ''; }, 3000);
  }
}

function showAuthError(id, message) {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

function formatAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. Make sure the account exists in Firebase Console → Authentication.';
  }
  if (code === 'auth/invalid-email') return 'Enter a valid email address.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a moment and try again.';
  if (code === 'auth/popup-closed-by-user') return 'Sign-in window was closed before completing.';
  if (code === 'auth/unauthorized-domain') return 'This domain is not yet authorized in Firebase Authentication settings.';
  return err?.message || 'Sign-in failed. Please try again.';
}

function confirmAction(title, copy) {
  const dlg = $('#confirm-dialog');
  $('#confirm-title').textContent = title;
  $('#confirm-copy').textContent = copy;
  dlg.showModal();
  return new Promise((resolve) => {
    const yes = $('#confirm-yes');
    const no = $('#confirm-no');
    const cleanup = (result) => {
      yes.removeEventListener('click', onYes);
      no.removeEventListener('click', onNo);
      dlg.removeEventListener('cancel', onCancel);
      if (dlg.open) dlg.close();
      resolve(result);
    };
    const onYes = () => cleanup(true);
    const onNo = () => cleanup(false);
    const onCancel = (e) => { e.preventDefault(); cleanup(false); };
    yes.addEventListener('click', onYes);
    no.addEventListener('click', onNo);
    dlg.addEventListener('cancel', onCancel);
  });
}

function switchTab(tab) {
  state.activeTab = tab;
  $$('.wp-nav-btn[data-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', btn.dataset.tab === tab ? 'true' : 'false');
  });
  $$('.admin-panel[data-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tab;
  });
  $('#admin-app')?.classList.remove('mobile-open');
  if (tab === 'pages' && !state.activePageId) {
    renderPagesList();
  }
}

function updateNavBadges() {
  const lc = $('#nav-count-listings');
  const cc = $('#nav-count-cases');
  const mc = $('#nav-count-media');
  if (lc) lc.textContent = String(state.listings.length);
  if (cc) cc.textContent = String(state.cases.length);
  if (mc) mc.textContent = String(state.media.length + BUILTIN_MEDIA.length);
}

// --- Firestore Helpers ---
function stripAuditFields(data) {
  const out = {};
  Object.entries(data || {}).forEach(([k, v]) => {
    if (k === 'updatedBy' || k === 'updatedAt' || k === 'createdAt' || k === 'id') return;
    if (v === undefined) return;
    out[k] = v;
  });
  return out;
}

async function readSiteDoc(docId, fallback) {
  const path = `siteContent/${docId}`;
  try {
    const snap = await getDoc(doc(state.db, 'siteContent', docId));
    if (snap.exists()) {
      const raw = snap.data();
      state.meta[`siteContent/${docId}`] = raw.updatedAt || null;
      return { ...fallback, ...stripAuditFields(raw) };
    }
    return { ...fallback };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return { ...fallback };
  }
}

async function readCollection(name, qOverride = null) {
  try {
    const q = qOverride || query(collection(state.db, name), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, name);
    return [];
  }
}

async function writeRevision(targetType, targetId, summary, payloadData) {
  if (!state.user || !state.user.email) return;
  const revId = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cleanId = sanitizeId(targetId) || 'doc';
  const cleanPayload = stripAuditFields(payloadData);
  const limitedPayload = {};
  Object.keys(cleanPayload).slice(0, 75).forEach((k) => {
    const val = cleanPayload[k];
    if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      limitedPayload[k] = val;
    } else if (Array.isArray(val)) {
      limitedPayload[k] = val.slice(0, 20).map((item) => String(item));
    }
  });
  const docData = {
    targetType,
    targetId: cleanId,
    summary: String(summary || `Updated ${targetType} ${cleanId}`).slice(0, 140),
    authorEmail: String(state.user.email).slice(0, 254),
    payload: limitedPayload,
    updatedBy: state.user.uid,
    createdAt: serverTimestamp()
  };
  try {
    await setDoc(doc(state.db, 'revisions', revId), docData);
    state.revisions.unshift({ id: revId, ...docData, createdAt: new Date() });
    state.revisions = state.revisions.slice(0, 50);
    renderDashboardActivity();
    renderRevisionsTable();
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.CREATE, `revisions/${revId}`);
    } catch {
      // Do not block the primary save UI if revision logging fails.
    }
  }
}

async function saveSiteDoc(docId, data, summary) {
  const path = `siteContent/${docId}`;
  setSaveIndicator('Saving…');
  const payload = {
    ...data,
    updatedBy: state.user.uid,
    updatedAt: serverTimestamp()
  };
  try {
    await setDoc(doc(state.db, 'siteContent', docId), payload);
    state[docId] = { ...data };
    state.meta[path] = new Date();
    await writeRevision(docId, docId, summary || `Updated ${docId}`, data);
    setSaveIndicator('Saved');
  } catch (err) {
    setSaveIndicator('Error');
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function loadAllData() {
  try {
    setSaveIndicator('Loading…');
    const [
      contact,
      hero,
      services,
      sections,
      team,
      listings,
      lots,
      cases,
      stages,
      roles,
      media,
      revisions,
      admins
    ] = await Promise.all([
      readSiteDoc('contact', DEFAULT_CONTACT),
      readSiteDoc('hero', DEFAULT_HERO),
      readSiteDoc('services', DEFAULT_SERVICES),
      readSiteDoc('sections', DEFAULT_SECTIONS),
      readSiteDoc('team', DEFAULT_TEAM),
      readCollection('listings'),
      readCollection('masterplanLots'),
      readCollection('caseStudies'),
      readCollection('transformationStages'),
      readCollection('teamRoles'),
      readCollection('media'),
      readCollection('revisions', query(collection(state.db, 'revisions'), orderBy('createdAt', 'desc'), limit(50))),
      readCollection('admins')
    ]);

    state.contact = contact;
    state.hero = hero;
    state.services = services;
    state.sections = sections;
    state.team = team;
    state.listings = listings.sort((a, b) => tsMillis(b.updatedAt || b.createdAt) - tsMillis(a.updatedAt || a.createdAt));

    const lotMap = new Map(lots.map((l) => [l.id, l]));
    state.lots = DEFAULT_LOTS.map((d) => ({ ...d, ...(lotMap.get(d.id) || {}) }));

    state.cases = cases.length
      ? cases.sort((a, b) => String(a.title || a.id).localeCompare(String(b.title || b.id)))
      : DEFAULT_CASES.map((c) => ({ ...c, _seeded: false }));

    const stageMap = new Map(stages.map((s) => [String(s.id), s]));
    state.stages = DEFAULT_STAGES.map((d) => ({ ...d, ...(stageMap.get(String(d.id)) || {}) }))
      .sort((a, b) => Number(a.order ?? a.id) - Number(b.order ?? b.id));

    state.roles = roles.length
      ? roles.sort((a, b) => Number(a.order ?? 99) - Number(b.order ?? 99))
      : DEFAULT_ROLES.map((r) => ({ ...r, _seeded: false }));

    state.media = media.sort((a, b) => tsMillis(b.updatedAt || b.createdAt) - tsMillis(a.updatedAt || a.createdAt));
    state.revisions = revisions.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
    state.admins = admins.sort((a, b) => String(a.email || '').localeCompare(String(b.email || '')));

    renderAll();
    setSaveIndicator('');
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(`Could not load CMS data: ${err?.message || 'Permission or network error.'}`, 'error');
  }
}

function renderAll() {
  updateNavBadges();
  renderDashboard();
  renderPagesList();
  if (state.activePageId) renderPageEditor(state.activePageId);
  renderListingsTable();
  renderLotsGrid();
  renderCasesTable();
  renderRolesTable();
  renderMediaGrid();
  renderRevisionsTable();
  renderUsersPanel();
  renderSettingsContact();
}

// --- 1. DASHBOARD ---
function renderDashboard() {
  const pubCount = state.listings.filter((l) => l.visibility === 'shown').length;
  const draftCount = state.listings.filter((l) => l.visibility === 'hidden').length;
  const items = [
    { label: 'Published properties', count: pubCount, tab: 'properties', filter: 'shown' },
    { label: 'Draft properties', count: draftCount, tab: 'properties', filter: 'hidden' },
    { label: 'Masterplan lots', count: state.lots.length, tab: 'masterplan' },
    { label: 'Projects', count: state.cases.length, tab: 'cases' },
    { label: 'Team roles', count: state.roles.length, tab: 'team' },
    { label: 'Media items', count: state.media.length + BUILTIN_MEDIA.length, tab: 'media' },
    { label: 'Saved revisions', count: state.revisions.length, tab: 'revisions' },
    { label: 'Total admins', count: ADMIN_BOOTSTRAP_EMAILS.length + state.admins.length, tab: 'users' }
  ];
  const grid = $('#dashboard-glance');
  if (grid) {
    grid.innerHTML = items.map((it) => `
      <button type="button" class="wp-glance-item" data-glance-tab="${esc(it.tab)}" data-glance-filter="${esc(it.filter || '')}">
        <span>${esc(it.label)}</span>
        <strong>${esc(it.count)}</strong>
      </button>
    `).join('');
    $$('[data-glance-tab]', grid).forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.glanceFilter) state.listingFilterTab = btn.dataset.glanceFilter;
        switchTab(btn.dataset.glanceTab);
        if (btn.dataset.glanceTab === 'properties') renderListingsTable();
      });
    });
  }
  renderDashboardActivity();
}

function renderDashboardActivity() {
  const ul = $('#dashboard-activity');
  if (!ul) return;
  const latest = state.revisions.slice(0, 6);
  if (!latest.length) {
    ul.innerHTML = '<li><span>No revisions recorded yet. Save any page or listing to start tracking history.</span></li>';
    return;
  }
  ul.innerHTML = latest.map((rev) => `
    <li>
      <button type="button" class="wp-row-title" data-open-rev="${esc(rev.id)}">${esc(rev.summary || `${rev.targetType} / ${rev.targetId}`)}</button>
      <small>${esc(formatDate(rev.createdAt))}</small>
    </li>
  `).join('');
  $$('[data-open-rev]', ul).forEach((btn) => {
    btn.addEventListener('click', () => openRevisionDialog(btn.dataset.openRev));
  });
}

// --- 2. PAGES (List + Split-Screen Editor) ---
const PAGE_SCHEMAS = {
  hero: [
    { group: 'Hero Banner', fields: [
      { name: 'heroKicker', label: 'Kicker / eyebrow', max: 120 },
      { name: 'heroTitleLine1', label: 'Headline line 1', max: 80, required: true },
      { name: 'heroTitleAccent', label: 'Headline accent line', max: 80 },
      { name: 'heroCopy', label: 'Hero intro paragraph', type: 'textarea', max: 400 },
      { name: 'heroCtaPrimary', label: 'Primary CTA button', max: 50, required: true },
      { name: 'heroCtaSecondary', label: 'Secondary CTA button', max: 50, required: true },
      { name: 'heroCtaTertiary', label: 'Tertiary CTA button', max: 50, required: true },
      { name: 'heroBottomLink', label: 'Bottom scroll link', max: 80 },
      { name: 'heroBottomNote', label: 'Bottom caption note', max: 80 },
      { name: 'heroPhotoUrl', label: 'Hero background photo', type: 'photo', category: 'Hero', max: 500 }
    ]},
    { group: 'Value Strip (3 Pillars)', fields: [
      { name: 'value1Label', label: 'Pillar 1 label', max: 60 },
      { name: 'value1Title', label: 'Pillar 1 title', max: 80 },
      { name: 'value2Label', label: 'Pillar 2 label', max: 60 },
      { name: 'value2Title', label: 'Pillar 2 title', max: 80 },
      { name: 'value2Cta', label: 'Pillar 2 link label', max: 80 },
      { name: 'value3Label', label: 'Pillar 3 label', max: 60 },
      { name: 'value3Title', label: 'Pillar 3 title', max: 80 }
    ]}
  ],
  services: [
    { group: 'Section Intro', fields: [
      { name: 'expertiseEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'expertiseHeading', label: 'Heading (supports line breaks)', type: 'textarea', rows: 2, max: 120, required: true },
      { name: 'expertiseCopy', label: 'Intro copy', type: 'textarea', max: 400 }
    ]},
    ...[1, 2, 3, 4].map((n) => ({
      group: `Service ${n}`,
      fields: [
        { name: `service${n}Type`, label: 'Audience label', max: 60 },
        { name: `service${n}Title`, label: 'Service title', max: 80, required: true },
        { name: `service${n}Copy`, label: 'Description', type: 'textarea', max: 300 },
        { name: `service${n}Cta`, label: 'Button label', max: 50 }
      ]
    }))
  ],
  sections: [
    { group: 'Land Transformation Section', fields: [
      { name: 'transformEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'transformHeading', label: 'Heading', max: 120, required: true },
      { name: 'transformCopy', label: 'Copy', type: 'textarea', max: 400 },
      { name: 'transformNote', label: 'Caption note', max: 260 }
    ]},
    { group: 'Masterplan Section', fields: [
      { name: 'masterplanEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'masterplanHeading', label: 'Heading (supports line breaks)', type: 'textarea', rows: 2, max: 120, required: true },
      { name: 'masterplanCopy', label: 'Copy', type: 'textarea', max: 400 }
    ]},
    { group: 'Marketplace Section', fields: [
      { name: 'marketEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'marketHeadingLine1', label: 'Heading line 1', max: 80, required: true },
      { name: 'marketHeadingAccent', label: 'Heading accent', max: 80 },
      { name: 'marketCopy', label: 'Copy', type: 'textarea', max: 400 },
      { name: 'marketNote', label: 'Disclaimer note', max: 300 },
      { name: 'marketStripHeading', label: 'Owner strip heading', max: 100 },
      { name: 'marketStripCopy', label: 'Owner strip copy', max: 260 },
      { name: 'marketStripCta', label: 'Owner strip CTA', max: 60 }
    ]},
    { group: 'Land + Home & Projects', fields: [
      { name: 'landHomeEyebrow', label: 'Land + Home eyebrow', max: 60 },
      { name: 'landHomeHeading', label: 'Land + Home heading', max: 120, required: true },
      { name: 'landHomeCopy', label: 'Land + Home copy', type: 'textarea', max: 400 },
      { name: 'projectsEyebrow', label: 'Projects eyebrow', max: 60 },
      { name: 'projectsHeading', label: 'Projects heading', type: 'textarea', rows: 2, max: 120, required: true },
      { name: 'projectsCopy', label: 'Projects copy', type: 'textarea', max: 400 }
    ]},
    { group: 'About Section', fields: [
      { name: 'aboutEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'aboutHeading', label: 'Heading', type: 'textarea', rows: 2, max: 120, required: true },
      { name: 'aboutCopy', label: 'About copy', type: 'textarea', max: 800 },
      { name: 'aboutCta', label: 'Button label', max: 60 },
      { name: 'aboutStep1Title', label: 'Step 1 title', max: 80 },
      { name: 'aboutStep1Copy', label: 'Step 1 copy', max: 260 },
      { name: 'aboutStep2Title', label: 'Step 2 title', max: 80 },
      { name: 'aboutStep2Copy', label: 'Step 2 copy', max: 260 },
      { name: 'aboutStep3Title', label: 'Step 3 title', max: 80 },
      { name: 'aboutStep3Copy', label: 'Step 3 copy', max: 260 }
    ]},
    { group: 'Contact CTA Section', fields: [
      { name: 'contactEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'contactHeading', label: 'Heading', type: 'textarea', rows: 2, max: 120, required: true },
      { name: 'contactCopy', label: 'Copy', type: 'textarea', max: 300 },
      { name: 'contactCta', label: 'Button label', max: 60 }
    ]}
  ],
  team: [
    { group: 'Team Page Header', fields: [
      { name: 'heroEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'heroHeadingLine1', label: 'Heading line 1', max: 80, required: true },
      { name: 'heroHeadingAccent', label: 'Heading accent', max: 80 },
      { name: 'heroCopy', label: 'Intro copy', type: 'textarea', max: 400 }
    ]},
    { group: 'Managing Director', fields: [
      { name: 'directorInitials', label: 'Initials (max 4)', max: 4 },
      { name: 'directorName', label: 'Full name', max: 80, required: true },
      { name: 'directorRole', label: 'Title / role', max: 80, required: true },
      { name: 'directorBio', label: 'Biography', type: 'textarea', max: 600 },
      { name: 'directorFocus', label: 'Focus area', max: 160 },
      { name: 'directorCredentials', label: 'Credentials note', max: 160 },
      { name: 'directorEmail', label: 'Email address', type: 'email', max: 254, required: true },
      { name: 'staffNote', label: 'Transparency / staff note', type: 'textarea', max: 360 },
      { name: 'directorPhotoUrl', label: 'Managing Director portrait photo', type: 'photo', category: 'Team', max: 500 }
    ]},
    { group: 'Bottom Call-to-Action', fields: [
      { name: 'ctaEyebrow', label: 'Eyebrow', max: 60 },
      { name: 'ctaHeading', label: 'Heading', type: 'textarea', rows: 2, max: 120 },
      { name: 'ctaCopy', label: 'Copy', type: 'textarea', max: 300 },
      { name: 'ctaButton', label: 'Button label', max: 60 }
    ]}
  ],
  contact: [
    { group: 'Brand Identity', fields: [
      { name: 'companyName', label: 'Company name', max: 100, required: true },
      { name: 'wordmarkSub', label: 'Header wordmark subtext', max: 60 },
      { name: 'tagline', label: 'Tagline', max: 160 }
    ]},
    { group: 'Contact Details', fields: [
      { name: 'addressLine1', label: 'Address line 1', max: 140 },
      { name: 'addressLine2', label: 'Address line 2', max: 140 },
      { name: 'phoneDisplay', label: 'Display phone', max: 40 },
      { name: 'whatsappNumber', label: 'WhatsApp digits (7–18)', max: 18, required: true },
      { name: 'email', label: 'Contact email', type: 'email', max: 254, required: true }
    ]},
    { group: 'Footer', fields: [
      { name: 'copyrightText', label: 'Copyright line', max: 120 },
      { name: 'footerNote', label: 'Footer note', max: 120 }
    ]}
  ]
};

function renderFieldHtml(f, val) {
  const safeVal = esc(val ?? '');
  if (f.type === 'photo') {
    const cleanUrl = sanitizeImageUrl(val);
    const targetId = `page-${f.name}`;
    return `
      <label style="grid-column:1 / -1;">
        <span>${esc(f.label)}</span>
        <div class="photo-input-row">
          <input type="text" name="${esc(f.name)}" maxlength="${Number(f.max || 500)}" value="${safeVal}" placeholder="https:// or assets/... (optional; upload or pick from Library)">
          <button type="button" class="wp-btn wp-btn-sm wp-btn-primary" data-upload-target="${esc(targetId)}">Upload</button>
          <button type="button" class="wp-btn wp-btn-sm" data-pick-target="${esc(targetId)}">Library</button>
        </div>
        <div class="photo-preview-strip" id="${esc(targetId)}-preview"${cleanUrl ? '' : ' hidden'}>
          <img src="${esc(cleanUrl)}" alt="${esc(f.label)} preview">
          <span>${esc(cleanUrl)}</span>
          <button type="button" class="wp-btn wp-btn-sm" data-clear-target="${esc(targetId)}">Clear</button>
        </div>
      </label>
    `;
  }
  if (f.type === 'textarea') {
    const isCompact = Number(f.rows || 3) <= 2 || /heading/i.test(f.name);
    return `
      <label style="grid-column:1 / -1;">
        <span>${esc(f.label)}</span>
        <textarea name="${esc(f.name)}" rows="${Number(f.rows || 3)}" maxlength="${Number(f.max || 400)}" data-wysiwyg-init="${isCompact ? 'compact' : 'full'}"${f.required ? ' required' : ''}>${safeVal}</textarea>
      </label>
    `;
  }
  return `
    <label>${esc(f.label)}
      <input type="${esc(f.type || 'text')}" name="${esc(f.name)}" maxlength="${Number(f.max || 140)}" value="${safeVal}"${f.required ? ' required' : ''}>
    </label>
  `;
}

function renderPagesList() {
  const listView = $('#pages-list-view');
  const editView = $('#pages-editor-view');
  if (listView) listView.hidden = false;
  if (editView) editView.hidden = true;
  state.activePageId = null;
  const tbody = $('#pages-tbody');
  if (!tbody) return;
  tbody.innerHTML = PAGE_DEFS.map((p) => {
    const rev = state.revisions.find((r) => r.targetType === p.id);
    const metaTs = p.id === 'stages'
      ? (state.stages[0]?.updatedAt || rev?.createdAt)
      : (state.meta[`siteContent/${p.id}`] || rev?.createdAt);
    return `
      <tr>
        <td>
          <button type="button" class="wp-row-title" data-edit-page="${esc(p.id)}">${esc(p.title)}</button>
          <div class="wp-row-actions">
            <button type="button" data-edit-page="${esc(p.id)}">Edit</button>
            <span>|</span>
            <a href="${esc(p.url)}" target="_blank" rel="noopener">View ↗</a>
          </div>
        </td>
        <td><code>${esc(p.url)}</code></td>
        <td><span class="wp-status-tag">Published</span></td>
        <td>${esc(formatDate(metaTs))}</td>
      </tr>
    `;
  }).join('');
  $$('[data-edit-page]', tbody).forEach((btn) => {
    btn.addEventListener('click', () => openPageEditor(btn.dataset.editPage));
  });
}

function openPageEditor(pageId) {
  state.activePageId = pageId;
  const listView = $('#pages-list-view');
  const editView = $('#pages-editor-view');
  if (listView) listView.hidden = true;
  if (editView) editView.hidden = false;
  renderPageEditor(pageId);
}

function renderPageEditor(pageId) {
  const def = PAGE_DEFS.find((p) => p.id === pageId);
  if (!def) return;
  $('#page-editor-title').textContent = `Edit: ${def.title}`;
  $('#page-editor-box-title').textContent = def.title;
  $('#page-editor-live-link').href = def.url;
  const rev = state.revisions.find((r) => r.targetType === pageId);
  const ts = pageId === 'stages' ? (state.stages[0]?.updatedAt || rev?.createdAt) : (state.meta[`siteContent/${pageId}`] || rev?.createdAt);
  const metaEl = $('#page-meta-updated');
  if (metaEl) metaEl.innerHTML = `Last saved: <strong>${esc(formatDate(ts))}</strong>`;

  const form = $('#form-page-editor');
  if (!form) return;

  if (pageId === 'stages') {
    form.innerHTML = state.stages.map((s) => `
      <div class="cms-subbox">
        <h4>Stage ${esc(s.id)}</h4>
        <div class="cms-grid-2">
          <label>Stage tab label<input name="stage_${esc(s.id)}_label" maxlength="60" value="${esc(s.label)}" required></label>
          <label>Stage title<input name="stage_${esc(s.id)}_title" maxlength="100" value="${esc(s.title)}" required></label>
        </div>
        <label><span>Description</span><textarea name="stage_${esc(s.id)}_description" rows="2" maxlength="400" data-wysiwyg-init="compact" required>${esc(s.description)}</textarea></label>
      </div>
    `).join('') + `<div style="display:flex;gap:10px;padding-top:6px;"><button class="wp-btn wp-btn-primary" type="submit">Update &amp; Publish</button></div>`;
  } else {
    const schema = PAGE_SCHEMAS[pageId] || [];
    const current = state[pageId] || {};
    form.innerHTML = schema.map((sec) => `
      <div class="cms-subbox">
        <h4>${esc(sec.group)}</h4>
        <div class="cms-subgrid">
          ${sec.fields.map((f) => renderFieldHtml(f, current[f.name])).join('')}
        </div>
      </div>
    `).join('') + `<div style="display:flex;gap:10px;padding-top:6px;"><button class="wp-btn wp-btn-primary" type="submit">Update &amp; Publish</button></div>`;
  }

  enhanceAllWysiwyg(form);
  updatePreviewPane();
}

function updatePreviewPane() {
  const layout = $('#wp-editor-layout');
  const pane = $('#wp-preview-pane');
  const pubSidebar = $('#wp-publish-sidebar');
  const btn = $('#btn-toggle-preview');
  const iframe = $('#live-preview-iframe');
  const def = PAGE_DEFS.find((p) => p.id === state.activePageId);

  if (layout) layout.classList.toggle('preview-open', state.previewOpen);
  if (pane) pane.hidden = !state.previewOpen;
  if (pubSidebar) pubSidebar.hidden = state.previewOpen;
  if (btn) btn.textContent = state.previewOpen ? 'Hide live preview' : 'Show live preview';
  if (state.previewOpen && iframe && def) {
    const [base, hash] = def.previewUrl.split('#');
    iframe.src = `${base}?preview=${Date.now()}${hash ? `#${hash}` : ''}`;
  }
}

async function saveActivePage() {
  const pageId = state.activePageId;
  const form = $('#form-page-editor');
  if (!pageId || !form) return;
  syncAllWysiwygToTextareas(form);
  if (!form.reportValidity()) return;

  const fd = new FormData(form);
  try {
    if (pageId === 'stages') {
      const stageUpdates = [];
      for (const s of DEFAULT_STAGES) {
        const label = String(fd.get(`stage_${s.id}_label`) || '').trim();
        const title = String(fd.get(`stage_${s.id}_title`) || '').trim();
        const description = sanitizeRichHtml(String(fd.get(`stage_${s.id}_description`) || ''));
        if (!stripRichHtml(description)) {
          throw new Error(`Stage ${s.id} description is required.`);
        }
        if (description.length > 400) {
          throw new Error(`Stage ${s.id} description exceeds 400 characters including HTML formatting (${description.length}/400).`);
        }
        stageUpdates.push({ s, label, title, description });
      }
      setSaveIndicator('Saving…');
      for (const { s, label, title, description } of stageUpdates) {
        const data = { order: s.order, label, title, description };
        await setDoc(doc(state.db, 'transformationStages', String(s.id)), {
          ...data,
          updatedBy: state.user.uid,
          updatedAt: serverTimestamp()
        });
        const idx = state.stages.findIndex((st) => String(st.id) === String(s.id));
        if (idx >= 0) state.stages[idx] = { ...state.stages[idx], ...data, updatedAt: new Date() };
      }
      await writeRevision('stage', '0', 'Updated Land Transformation Stages (0–4)', {
        stagesCount: 5,
        stage0Title: String(fd.get('stage_0_title') || '').trim(),
        stage4Title: String(fd.get('stage_4_title') || '').trim()
      });
      setSaveIndicator('Saved');
      showBanner('Land transformation stages updated and published.', 'success');
    } else {
      const schema = PAGE_SCHEMAS[pageId] || [];
      const data = {};
      schema.forEach((sec) => {
        sec.fields.forEach((f) => {
          let val = String(fd.get(f.name) ?? '').trim();
          if (f.type === 'textarea') {
            val = sanitizeRichHtml(val);
            if (f.required && !stripRichHtml(val)) {
              throw new Error(`${f.label} is required.`);
            }
            const max = Number(f.max || 400);
            if (val.length > max) {
              throw new Error(`${f.label} exceeds ${max} characters including HTML formatting (${val.length}/${max}).`);
            }
          }
          if (f.name === 'whatsappNumber') val = sanitizeWhatsapp(val);
          if (f.type === 'photo') {
            if (val && !sanitizeImageUrl(val)) {
              throw new Error(`${f.label} must start with https:// or assets/.`);
            }
            val = sanitizeImageUrl(val);
          }
          data[f.name] = val;
        });
      });
      const def = PAGE_DEFS.find((p) => p.id === pageId);
      await saveSiteDoc(pageId, data, `Updated page: ${def?.title || pageId}`);
      if (pageId === 'contact') renderSettingsContact();
      showBanner(`${def?.title || 'Page'} saved and published live.`, 'success');
    }
    renderPageEditor(pageId);
    renderDashboard();
    if (state.previewOpen) updatePreviewPane();
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(`Save failed: ${err?.message || 'Check your field values and permissions.'}`, 'error');
  }
}

async function resetActivePageDefaults() {
  const pageId = state.activePageId;
  if (!pageId) return;
  const ok = await confirmAction('Restore default copy?', 'This fills the editor with the original starter copy. Click "Update & Publish" to save it live.');
  if (!ok) return;
  if (pageId === 'stages') {
    state.stages = DEFAULT_STAGES.map((s) => ({ ...s }));
  } else {
    const map = { hero: DEFAULT_HERO, services: DEFAULT_SERVICES, sections: DEFAULT_SECTIONS, team: DEFAULT_TEAM, contact: DEFAULT_CONTACT };
    state[pageId] = { ...(map[pageId] || {}) };
  }
  renderPageEditor(pageId);
  showBanner('Defaults loaded into the form. Click "Update & Publish" to save live.', 'info');
}

// --- 3. PROPERTIES ---
function getFilteredListings() {
  const cat = $('#listings-category-filter')?.value || 'all';
  const search = ($('#listing-search')?.value || '').trim().toLowerCase();
  return state.listings.filter((l) => {
    if (state.listingFilterTab === 'shown' && l.visibility !== 'shown') return false;
    if (state.listingFilterTab === 'hidden' && l.visibility !== 'hidden') return false;
    if (state.listingFilterTab === 'featured' && !l.featured) return false;
    if (cat !== 'all' && l.category !== cat) return false;
    if (search) {
      const hay = `${l.title} ${l.location} ${l.category} ${l.description}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function renderListingsStatusTabs() {
  const wrap = $('#listings-status-tabs');
  if (!wrap) return;
  const all = state.listings.length;
  const shown = state.listings.filter((l) => l.visibility === 'shown').length;
  const hidden = state.listings.filter((l) => l.visibility === 'hidden').length;
  const featured = state.listings.filter((l) => l.featured).length;
  const tabs = [
    { key: 'all', label: 'All', count: all },
    { key: 'shown', label: 'Published', count: shown },
    { key: 'hidden', label: 'Draft', count: hidden },
    { key: 'featured', label: 'Featured', count: featured }
  ];
  wrap.innerHTML = tabs.map((t, i) => `${i ? '<span class="sep">|</span>' : ''}<button type="button" data-lfilter="${esc(t.key)}" aria-pressed="${state.listingFilterTab === t.key ? 'true' : 'false'}">${esc(t.label)} (${esc(t.count)})</button>`).join('');
  $$('[data-lfilter]', wrap).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.listingFilterTab = btn.dataset.lfilter;
      state.selectedListingIds.clear();
      renderListingsTable();
    });
  });
}

function renderListingsTable() {
  renderListingsStatusTabs();
  const tbody = $('#listings-tbody');
  if (!tbody) return;
  const rows = getFilteredListings();
  const selectAll = $('#listings-select-all');
  if (selectAll) {
    selectAll.checked = rows.length > 0 && rows.every((r) => state.selectedListingIds.has(r.id));
  }
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:var(--wp-muted);">No matching properties found. Click "Add New" or "Load sample listings".</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((l) => {
    const thumb = sanitizeImageUrl(l.photoUrl) || BUILTIN_IMAGES[l.image] || 'assets/hero.png';
    const isShown = l.visibility === 'shown';
    const checked = state.selectedListingIds.has(l.id) ? ' checked' : '';
    return `
      <tr>
        <td class="check-col"><input type="checkbox" class="listing-row-check" data-id="${esc(l.id)}" aria-label="Select ${esc(l.title)}"${checked}></td>
        <td>
          <div style="display:flex;gap:12px;align-items:flex-start;">
            <img class="wp-thumb" src="${esc(thumb)}" alt="">
            <div>
              <button type="button" class="wp-row-title" data-edit-listing="${esc(l.id)}">${esc(l.title)}</button>
              <div style="font-size:0.78rem;color:var(--wp-muted);">${esc(l.location)}</div>
              <div class="wp-row-actions">
                <button type="button" data-edit-listing="${esc(l.id)}">Edit</button>
                <span>|</span>
                <button type="button" data-dup-listing="${esc(l.id)}">Duplicate</button>
                <span>|</span>
                <button type="button" data-toggle-vis="${esc(l.id)}">${isShown ? 'Move to Draft' : 'Publish'}</button>
                ${isShown ? `<span>|</span><a href="property.html?id=${encodeURIComponent(l.id)}" target="_blank" rel="noopener">View ↗</a>` : ''}
                <span>|</span>
                <button type="button" class="danger" data-del-listing="${esc(l.id)}">Delete</button>
              </div>
            </div>
          </div>
        </td>
        <td>${esc(l.category)}</td>
        <td>
          <div><strong>${esc(money(l.price))}</strong></div>
          <div style="font-size:0.78rem;color:var(--wp-muted);">${l.area ? `${esc(l.area)} m²` : '—'}</div>
        </td>
        <td>${esc(l.status)}</td>
        <td>
          <span class="wp-status-tag${isShown ? '' : ' draft'}">${isShown ? 'Published' : 'Draft'}</span>
          ${l.featured ? '<span class="wp-status-tag featured">Featured</span>' : ''}
        </td>
      </tr>
    `;
  }).join('');

  $$('.listing-row-check', tbody).forEach((cb) => {
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedListingIds.add(cb.dataset.id);
      else state.selectedListingIds.delete(cb.dataset.id);
      if (selectAll) {
        selectAll.checked = rows.length > 0 && rows.every((r) => state.selectedListingIds.has(r.id));
      }
    });
  });
  $$('[data-edit-listing]', tbody).forEach((btn) => btn.addEventListener('click', () => openListingDialog(btn.dataset.editListing)));
  $$('[data-dup-listing]', tbody).forEach((btn) => btn.addEventListener('click', () => duplicateListing(btn.dataset.dupListing)));
  $$('[data-toggle-vis]', tbody).forEach((btn) => btn.addEventListener('click', () => toggleListingVisibility(btn.dataset.toggleVis)));
  $$('[data-del-listing]', tbody).forEach((btn) => btn.addEventListener('click', () => deleteListing(btn.dataset.delListing)));
}

function openListingDialog(id = '') {
  const dlg = $('#listing-dialog');
  const form = $('#form-listing');
  const errEl = $('#listing-form-error');
  errEl.textContent = '';
  form.reset();

  const existing = id ? state.listings.find((l) => l.id === id) : null;
  $('#listing-dialog-title').textContent = existing ? 'Edit Property Listing' : 'Add Property Listing';
  form.elements.id.value = existing ? existing.id : '';
  form.elements.title.value = existing?.title || '';
  form.elements.category.value = existing?.category || 'Residential land';
  form.elements.location.value = existing?.location || '';
  form.elements.price.value = existing?.price ?? '';
  form.elements.area.value = existing?.area ?? '';
  form.elements.status.value = existing?.status || 'Available';
  form.elements.visibility.value = existing?.visibility || 'shown';
  form.elements.description.value = existing?.description || '';
  form.elements.features.value = Array.isArray(existing?.features) ? existing.features.join(', ') : '';
  form.elements.image.value = existing?.image || 'hillside';
  form.elements.photoUrl.value = existing?.photoUrl || '';
  form.elements.featured.checked = Boolean(existing?.featured);
  syncWysiwyg(form.elements.description);
  syncPhotoPreview('listing-photo');
  dlg.showModal();
}

async function saveListingForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('#listing-form-error');
  errEl.textContent = '';
  syncAllWysiwygToTextareas(form);
  const fd = new FormData(form);
  const rawPhoto = String(fd.get('photoUrl') || '').trim();
  const photoUrl = sanitizeImageUrl(rawPhoto);
  if (rawPhoto && !photoUrl) {
    errEl.textContent = 'Custom image URL must start with https:// or assets/.';
    return;
  }

  const description = sanitizeRichHtml(String(fd.get('description') || ''));
  if (!stripRichHtml(description)) {
    errEl.textContent = 'Description is required.';
    return;
  }
  if (description.length > 1000) {
    errEl.textContent = `Description exceeds 1000 characters including HTML formatting (${description.length}/1000).`;
    return;
  }

  const priceRaw = String(fd.get('price') ?? '').trim();
  const areaRaw = String(fd.get('area') ?? '').trim();
  const features = String(fd.get('features') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 15);

  const data = {
    title: String(fd.get('title') || '').trim().slice(0, 90),
    category: String(fd.get('category') || 'Residential land'),
    location: String(fd.get('location') || '').trim().slice(0, 90),
    price: priceRaw === '' ? null : Number(priceRaw),
    area: areaRaw === '' ? null : Number(areaRaw),
    status: String(fd.get('status') || 'Available'),
    visibility: String(fd.get('visibility') || 'shown'),
    featured: Boolean(form.elements.featured.checked),
    description,
    features,
    image: String(fd.get('image') || 'hillside'),
    photoUrl
  };

  const existingId = String(fd.get('id') || '').trim();
  const isNew = !existingId;
  const id = isNew ? uniqueId(data.title, new Set(state.listings.map((l) => l.id))) : existingId;
  const ref = doc(state.db, 'listings', id);

  try {
    setSaveIndicator('Saving…');
    if (isNew) {
      await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      state.listings.unshift({ id, ...data, createdAt: new Date(), updatedAt: new Date() });
    } else {
      await updateDoc(ref, { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      const idx = state.listings.findIndex((l) => l.id === id);
      if (idx >= 0) state.listings[idx] = { ...state.listings[idx], ...data, updatedAt: new Date() };
    }
    await writeRevision('listing', id, `${isNew ? 'Created' : 'Updated'} property: ${data.title}`, data);
    $('#listing-dialog').close();
    updateNavBadges();
    renderDashboard();
    renderListingsTable();
    setSaveIndicator('Saved');
    showBanner(`Property "${data.title}" saved.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    errEl.textContent = err?.message || 'Could not save property listing.';
  }
}

async function duplicateListing(id) {
  const src = state.listings.find((l) => l.id === id);
  if (!src) return;
  const newId = uniqueId(`${src.title}-copy`, new Set(state.listings.map((l) => l.id)));
  const data = {
    title: `${src.title} (Copy)`.slice(0, 90),
    category: src.category,
    location: src.location,
    price: src.price ?? null,
    area: src.area ?? null,
    status: src.status,
    visibility: 'hidden',
    featured: false,
    description: src.description,
    features: Array.isArray(src.features) ? src.features.slice(0, 15) : [],
    image: src.image || 'hillside',
    photoUrl: sanitizeImageUrl(src.photoUrl)
  };
  try {
    await setDoc(doc(state.db, 'listings', newId), { ...data, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
    state.listings.unshift({ id: newId, ...data, createdAt: new Date(), updatedAt: new Date() });
    await writeRevision('listing', newId, `Duplicated property as draft: ${data.title}`, data);
    updateNavBadges();
    renderDashboard();
    renderListingsTable();
    showBanner(`Duplicated "${src.title}" as a private draft.`, 'success');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `listings/${newId}`);
  }
}

async function toggleListingVisibility(id) {
  const l = state.listings.find((item) => item.id === id);
  if (!l) return;
  const nextVis = l.visibility === 'shown' ? 'hidden' : 'shown';
  try {
    await updateDoc(doc(state.db, 'listings', id), {
      visibility: nextVis,
      updatedBy: state.user.uid,
      updatedAt: serverTimestamp()
    });
    l.visibility = nextVis;
    l.updatedAt = new Date();
    await writeRevision('listing', id, `${nextVis === 'shown' ? 'Published' : 'Moved to Draft'}: ${l.title}`, { ...stripAuditFields(l), visibility: nextVis });
    renderDashboard();
    renderListingsTable();
    showBanner(`"${l.title}" is now ${nextVis === 'shown' ? 'Published' : 'Draft'}.`, 'success');
  } catch (err) {
    showBanner(`Could not update visibility: ${err?.message}`, 'error');
  }
}

async function deleteListing(id) {
  const l = state.listings.find((item) => item.id === id);
  if (!l) return;
  const ok = await confirmAction('Delete property listing?', `Permanently delete "${l.title}"?`);
  if (!ok) return;
  try {
    await deleteDoc(doc(state.db, 'listings', id));
    state.listings = state.listings.filter((item) => item.id !== id);
    state.selectedListingIds.delete(id);
    updateNavBadges();
    renderDashboard();
    renderListingsTable();
    showBanner(`Deleted "${l.title}".`, 'success');
  } catch (err) {
    showBanner(`Could not delete listing: ${err?.message}`, 'error');
  }
}

async function applyBulkListingAction() {
  const action = $('#listings-bulk-action')?.value || '';
  const ids = Array.from(state.selectedListingIds);
  if (!action) {
    showBanner('Choose a bulk action first.', 'info');
    return;
  }
  if (!ids.length) {
    showBanner('Select one or more property checkboxes first.', 'info');
    return;
  }
  if (action === 'delete') {
    const ok = await confirmAction('Delete selected properties?', `Permanently delete ${ids.length} selected listing(s)?`);
    if (!ok) return;
  }
  setSaveIndicator('Updating…');
  try {
    for (const id of ids) {
      const ref = doc(state.db, 'listings', id);
      const item = state.listings.find((l) => l.id === id);
      if (!item) continue;
      if (action === 'delete') {
        await deleteDoc(ref);
      } else if (action === 'publish') {
        await updateDoc(ref, { visibility: 'shown', updatedBy: state.user.uid, updatedAt: serverTimestamp() });
        item.visibility = 'shown';
      } else if (action === 'draft') {
        await updateDoc(ref, { visibility: 'hidden', updatedBy: state.user.uid, updatedAt: serverTimestamp() });
        item.visibility = 'hidden';
      } else if (action === 'feature') {
        await updateDoc(ref, { featured: true, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
        item.featured = true;
      } else if (action === 'unfeature') {
        await updateDoc(ref, { featured: false, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
        item.featured = false;
      }
    }
    if (action === 'delete') {
      state.listings = state.listings.filter((l) => !state.selectedListingIds.has(l.id));
    }
    state.selectedListingIds.clear();
    $('#listings-bulk-action').value = '';
    updateNavBadges();
    renderDashboard();
    renderListingsTable();
    setSaveIndicator('Saved');
    showBanner(`Bulk action "${action}" applied to ${ids.length} listing(s).`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(`Bulk update failed: ${err?.message}`, 'error');
  }
}

async function seedSampleListings() {
  const existingIds = new Set(state.listings.map((l) => l.id));
  let added = 0;
  try {
    for (const d of DEFAULT_LISTINGS) {
      if (existingIds.has(d.id)) continue;
      const { id, ...rest } = d;
      await setDoc(doc(state.db, 'listings', id), { ...rest, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      state.listings.push({ ...d, createdAt: new Date(), updatedAt: new Date() });
      added += 1;
    }
    updateNavBadges();
    renderDashboard();
    renderListingsTable();
    showBanner(added ? `Loaded ${added} sample listing(s).` : 'All sample listings already exist.', 'success');
  } catch (err) {
    showBanner(`Could not load sample listings: ${err?.message}`, 'error');
  }
}

// --- 4. MASTERPLAN LOTS ---
function renderLotsGrid() {
  const grid = $('#lots-admin-grid');
  if (!grid) return;
  grid.innerHTML = state.lots.map((lot) => {
    const dotClass = String(lot.status || 'Available').toLowerCase();
    return `
      <form class="wp-box lot-form" data-lot-id="${esc(lot.id)}" style="margin:0;">
        <div class="wp-box-head">
          <h3><span class="lot-status-dot ${esc(dotClass)}"></span>Parcel Lot ${esc(lot.id)}</h3>
          <span class="wp-status-tag">${esc(lot.status)}</span>
        </div>
        <div class="wp-box-body cms-form">
          <div class="cms-grid-3">
            <label>Area (m²)<input name="area" type="number" min="1" max="1000000" value="${esc(lot.area)}" required></label>
            <label>Price (USD)<input name="price" type="number" min="0" max="100000000" value="${esc(lot.price ?? '')}"></label>
            <label>Status
              <select name="status">
                ${['Available', 'Reserved', 'Sold'].map((s) => `<option${lot.status === s ? ' selected' : ''}>${s}</option>`).join('')}
              </select>
            </label>
          </div>
          <label><span>Description</span><textarea name="description" rows="2" maxlength="400" data-wysiwyg-init="compact">${esc(lot.description || '')}</textarea></label>
          <div><button class="wp-btn wp-btn-primary" type="submit">Save Lot ${esc(lot.id)}</button></div>
        </div>
      </form>
    `;
  }).join('');

  enhanceAllWysiwyg(grid);

  $$('.lot-form', grid).forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = form.dataset.lotId;
      syncAllWysiwygToTextareas(form);
      const fd = new FormData(form);
      const priceRaw = String(fd.get('price') ?? '').trim();
      const description = sanitizeRichHtml(String(fd.get('description') || ''));
      if (description.length > 400) {
        showBanner(`Lot ${id} description exceeds 400 characters including HTML formatting (${description.length}/400).`, 'error');
        return;
      }
      const data = {
        area: Number(fd.get('area')),
        price: priceRaw === '' ? null : Number(priceRaw),
        status: String(fd.get('status') || 'Available'),
        description
      };
      try {
        setSaveIndicator('Saving…');
        await setDoc(doc(state.db, 'masterplanLots', id), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
        const idx = state.lots.findIndex((l) => l.id === id);
        if (idx >= 0) state.lots[idx] = { id, ...data, updatedAt: new Date() };
        await writeRevision('lot', id, `Updated Masterplan Lot ${id} (${data.status})`, data);
        renderLotsGrid();
        setSaveIndicator('Saved');
        showBanner(`Masterplan Lot ${id} saved.`, 'success');
      } catch (err) {
        setSaveIndicator('Error');
        showBanner(`Could not save Lot ${id}: ${err?.message}`, 'error');
      }
    });
  });
}

// --- 5. PROJECTS ---
function renderCasesTable() {
  const tbody = $('#cases-tbody');
  if (!tbody) return;
  if (!state.cases.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="color:var(--wp-muted);">No projects yet. Click "Add New".</td></tr>';
    return;
  }
  tbody.innerHTML = state.cases.map((c) => `
    <tr>
      <td>
        <button type="button" class="wp-row-title" data-edit-case="${esc(c.id)}">${esc(c.title)}</button>
        <div class="wp-row-actions">
          <button type="button" data-edit-case="${esc(c.id)}">Edit</button>
          <span>|</span>
          <button type="button" data-dup-case="${esc(c.id)}">Duplicate</button>
          <span>|</span>
          <a href="case-study.html?id=${encodeURIComponent(c.id)}" target="_blank" rel="noopener">View ↗</a>
          <span>|</span>
          <button type="button" class="danger" data-del-case="${esc(c.id)}">Delete</button>
        </div>
      </td>
      <td>${esc(c.category)}</td>
      <td>${esc(c.type)}</td>
      <td style="color:var(--wp-muted);font-size:0.82rem;">${esc(extractExcerpt(c.summary || c.intro || c.body, 160))}${Array.isArray(c.gallery) && c.gallery.length ? `<div style="margin-top:4px;"><span class="wp-status-tag draft">${c.gallery.length} ${c.gallery.length === 1 ? 'photo' : 'photos'} · ${esc(c.galleryMode || 'grid')}</span></div>` : ''}</td>
    </tr>
  `).join('');
  $$('[data-edit-case]', tbody).forEach((btn) => btn.addEventListener('click', () => openCaseDialog(btn.dataset.editCase)));
  $$('[data-dup-case]', tbody).forEach((btn) => btn.addEventListener('click', () => duplicateCase(btn.dataset.dupCase)));
  $$('[data-del-case]', tbody).forEach((btn) => btn.addEventListener('click', () => deleteCase(btn.dataset.delCase)));
}

const MAX_GALLERY_ITEMS = 12;

function normalizeGallery(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => {
      if (typeof item === 'string') {
        const url = sanitizeImageUrl(item);
        return url ? { url, caption: '' } : null;
      }
      const url = sanitizeImageUrl(item?.url || '');
      if (!url) return null;
      return { url, caption: String(item?.caption || '').trim().slice(0, 140) };
    })
    .filter(Boolean)
    .slice(0, MAX_GALLERY_ITEMS);
}

function setCaseGalleryMode(mode) {
  const valid = ['grid', 'carousel', 'slideshow'].includes(mode) ? mode : 'grid';
  const form = $('#form-case');
  if (form?.elements?.galleryMode) form.elements.galleryMode.value = valid;
  $$('[data-gallery-mode]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.galleryMode === valid ? 'true' : 'false');
  });
}

function renderCaseGallery() {
  const listEl = $('#case-gallery-list');
  const countEl = $('#case-gallery-count');
  const items = state.caseGallery;
  if (countEl) countEl.textContent = `${items.length} / ${MAX_GALLERY_ITEMS}`;
  if (!listEl) return;
  if (!items.length) {
    listEl.innerHTML = '<div class="wp-gallery-empty">No gallery photos yet. Upload multiple images or choose from the Media Library, then pick Grid, Carousel, or Slideshow.</div>';
    return;
  }
  listEl.innerHTML = items.map((item, idx) => `
    <div class="wp-gallery-card" data-gallery-idx="${idx}">
      <div class="wp-gallery-thumb"><img src="${esc(item.url)}" alt="${esc(item.caption || `Gallery photo ${idx + 1}`)}"></div>
      <input type="text" maxlength="140" data-gallery-caption="${idx}" value="${esc(item.caption)}" placeholder="Optional caption…">
      <div class="wp-gallery-card-actions">
        <div style="display:flex;gap:3px;">
          <button type="button" data-gallery-move="-1" data-idx="${idx}" title="Move left"${idx === 0 ? ' disabled' : ''}>←</button>
          <button type="button" data-gallery-move="1" data-idx="${idx}" title="Move right"${idx === items.length - 1 ? ' disabled' : ''}>→</button>
        </div>
        <button type="button" class="danger" data-gallery-remove="${idx}" title="Remove photo">Remove</button>
      </div>
    </div>
  `).join('');

  $$('[data-gallery-caption]', listEl).forEach((input) => {
    input.addEventListener('input', () => {
      const i = Number(input.dataset.galleryCaption);
      if (state.caseGallery[i]) {
        state.caseGallery[i].caption = input.value.slice(0, 140);
      }
    });
  });
  $$('[data-gallery-move]', listEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.idx);
      const next = i + Number(btn.dataset.galleryMove);
      if (next < 0 || next >= state.caseGallery.length) return;
      const tmp = state.caseGallery[i];
      state.caseGallery[i] = state.caseGallery[next];
      state.caseGallery[next] = tmp;
      renderCaseGallery();
    });
  });
  $$('[data-gallery-remove]', listEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.galleryRemove);
      state.caseGallery.splice(i, 1);
      renderCaseGallery();
    });
  });
}

async function handleCaseGalleryUpload(fileList) {
  const statusEl = $('#case-gallery-status');
  const inputEl = $('#case-gallery-upload-input');
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  const remaining = MAX_GALLERY_ITEMS - state.caseGallery.length;
  if (remaining <= 0) {
    showBanner(`Gallery limit reached (${MAX_GALLERY_ITEMS} photos max).`, 'error');
    if (inputEl) inputEl.value = '';
    return;
  }
  const batch = files.slice(0, remaining);
  let added = 0;
  try {
    setSaveIndicator('Uploading…');
    for (let i = 0; i < batch.length; i += 1) {
      const f = batch[i];
      if (statusEl) statusEl.textContent = `Uploading ${i + 1}/${batch.length}…`;
      const saved = await uploadAndRegisterMedia(f, 'Architecture');
      state.caseGallery.push({ url: saved.url, caption: '' });
      renderCaseGallery();
      added += 1;
    }
    setSaveIndicator('Uploaded');
    if (statusEl) statusEl.textContent = `Added ${added} ${added === 1 ? 'photo' : 'photos'}`;
    if (files.length > batch.length) {
      showBanner(`Added ${added} photos (limit of ${MAX_GALLERY_ITEMS} reached).`, 'info');
    }
  } catch (err) {
    setSaveIndicator('Error');
    if (statusEl) statusEl.textContent = '';
    showBanner(err?.message || 'Gallery upload failed.', 'error');
  } finally {
    if (inputEl) inputEl.value = '';
  }
}

function extractExcerpt(raw, maxLen = 220) {
  const plain = stripRichHtml(raw || '').trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1).trimEnd()}…`;
}

function composeCaseBodyFromLegacy(c) {
  if (!c) return '';
  if (c.body && String(c.body).trim()) return String(c.body);
  const parts = [];
  if (c.intro) parts.push(`<p>${esc(stripRichHtml(c.intro))}</p>`);
  if (c.challenge) parts.push(`<h2>The challenge</h2><p>${esc(stripRichHtml(c.challenge))}</p>`);
  if (c.approach) parts.push(`<h2>Our approach</h2><p>${esc(stripRichHtml(c.approach))}</p>`);
  if (c.outcome) parts.push(`<h2>Intended outcome</h2><p>${esc(stripRichHtml(c.outcome))}</p>`);
  const steps = [
    [c.step1Title, c.step1Copy],
    [c.step2Title, c.step2Copy],
    [c.step3Title, c.step3Copy]
  ].filter(([t, d]) => t || d);
  if (steps.length) {
    parts.push(
      `<h2>Concept delivery process</h2><ul>${steps
        .map(([t, d]) => `<li><strong>${esc(t || 'Step')}</strong>${d ? `: ${esc(d)}` : ''}</li>`)
        .join('')}</ul>`
    );
  }
  return parts.join('');
}

function openCaseDialog(id = '') {
  const dlg = $('#case-dialog');
  const form = $('#form-case');
  $('#case-form-error').textContent = '';
  const statusEl = $('#case-gallery-status');
  if (statusEl) statusEl.textContent = '';
  form.reset();
  const c = id ? state.cases.find((item) => item.id === id) : null;
  $('#case-dialog-title').textContent = c ? 'Edit Project' : 'New Project';
  form.elements.id.value = c ? c.id : '';
  form.elements.title.value = c?.title || '';
  form.elements.photoUrl.value = c?.photoUrl || '';
  form.elements.body.value = c ? sanitizeRichHtml(composeCaseBodyFromLegacy(c)) : '';
  state.caseGallery = normalizeGallery(c?.gallery);
  setCaseGalleryMode(c?.galleryMode || 'grid');
  renderCaseGallery();
  syncWysiwyg(form.elements.body);
  syncPhotoPreview('case-photo');
  dlg.showModal();
}

async function saveCaseForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('#case-form-error');
  errEl.textContent = '';
  syncAllWysiwygToTextareas(form);
  const fd = new FormData(form);
  const title = String(fd.get('title') || '').trim().slice(0, 100);
  if (!title) {
    errEl.textContent = 'Please enter a title.';
    return;
  }
  const rawPhoto = String(fd.get('photoUrl') || '').trim();
  const photoUrl = sanitizeImageUrl(rawPhoto);
  if (rawPhoto && !photoUrl) {
    errEl.textContent = 'Featured image URL must start with https:// or assets/.';
    return;
  }
  const rawBody = sanitizeRichHtml(String(fd.get('body') || ''));
  const body = stripRichHtml(rawBody) ? rawBody : '';
  if (body.length > 8000) {
    errEl.textContent = `Content exceeds 8000 characters including HTML formatting (${body.length}/8000).`;
    return;
  }
  const galleryModeRaw = String(fd.get('galleryMode') || 'grid');
  const galleryMode = ['grid', 'carousel', 'slideshow'].includes(galleryModeRaw) ? galleryModeRaw : 'grid';
  const gallery = normalizeGallery(state.caseGallery);
  const existingId = String(fd.get('id') || '').trim();
  const prev = existingId ? state.cases.find((item) => item.id === existingId) : null;
  const excerpt = body ? extractExcerpt(body, 220) : '';
  const introExcerpt = body ? extractExcerpt(body, 320) : '';
  const data = {
    title,
    category: prev?.category || 'Project',
    crop: prev?.crop || 'crop-road',
    photoUrl,
    gallery,
    galleryMode,
    type: prev?.type || 'Project inquiry',
    summary: excerpt,
    intro: introExcerpt,
    challenge: '',
    approach: '',
    outcome: '',
    body,
    step1Title: '',
    step1Copy: '',
    step2Title: '',
    step2Copy: '',
    step3Title: '',
    step3Copy: ''
  };
  const isNew = !existingId;
  const id = isNew ? uniqueId(data.title, new Set(state.cases.map((c) => c.id))) : existingId;
  try {
    setSaveIndicator('Saving…');
    await setDoc(doc(state.db, 'caseStudies', id), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
    if (isNew) state.cases.push({ id, ...data, updatedAt: new Date() });
    else {
      const idx = state.cases.findIndex((c) => c.id === id);
      if (idx >= 0) state.cases[idx] = { id, ...data, updatedAt: new Date() };
    }
    await writeRevision('case', id, `${isNew ? 'Created' : 'Updated'} project: ${data.title}`, data);
    $('#case-dialog').close();
    updateNavBadges();
    renderDashboard();
    renderCasesTable();
    setSaveIndicator('Saved');
    showBanner(`Project "${data.title}" saved.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    errEl.textContent = err?.message || 'Could not save project.';
  }
}

async function duplicateCase(id) {
  const src = state.cases.find((c) => c.id === id);
  if (!src) return;
  const newId = uniqueId(`${src.title}-copy`, new Set(state.cases.map((c) => c.id)));
  const data = { ...stripAuditFields(src), title: `${src.title} (Copy)`.slice(0, 100) };
  delete data._seeded;
  try {
    await setDoc(doc(state.db, 'caseStudies', newId), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
    state.cases.push({ id: newId, ...data, updatedAt: new Date() });
    await writeRevision('case', newId, `Duplicated project: ${data.title}`, data);
    updateNavBadges();
    renderDashboard();
    renderCasesTable();
    showBanner(`Duplicated "${src.title}".`, 'success');
  } catch (err) {
    showBanner(`Could not duplicate project: ${err?.message}`, 'error');
  }
}

async function deleteCase(id) {
  const c = state.cases.find((item) => item.id === id);
  if (!c) return;
  const ok = await confirmAction('Delete project?', `Permanently delete "${c.title}"?`);
  if (!ok) return;
  try {
    await deleteDoc(doc(state.db, 'caseStudies', id));
    state.cases = state.cases.filter((item) => item.id !== id);
    updateNavBadges();
    renderDashboard();
    renderCasesTable();
    showBanner(`Deleted "${c.title}".`, 'success');
  } catch (err) {
    showBanner(`Could not delete project: ${err?.message}`, 'error');
  }
}

// --- 6. TEAM & ROLES ---
function renderRolesTable() {
  const tbody = $('#roles-tbody');
  if (!tbody) return;
  if (!state.roles.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="color:var(--wp-muted);">No roles configured yet.</td></tr>';
    return;
  }
  tbody.innerHTML = state.roles.map((r) => `
    <tr>
      <td>
        <button type="button" class="wp-row-title" data-edit-role="${esc(r.id)}">${esc(r.name)}</button>
        <div class="wp-row-actions">
          <button type="button" data-edit-role="${esc(r.id)}">Edit</button>
          <span>|</span>
          <button type="button" data-dup-role="${esc(r.id)}">Duplicate</button>
          <span>|</span>
          <button type="button" class="danger" data-del-role="${esc(r.id)}">Delete</button>
        </div>
      </td>
      <td>${r.group === 'internal' ? 'Internal' : 'External'}</td>
      <td><span class="wp-status-tag">${esc(r.role)}</span></td>
      <td style="color:var(--wp-muted);font-size:0.82rem;">${esc(stripRichHtml(r.copy))}</td>
    </tr>
  `).join('');
  $$('[data-edit-role]', tbody).forEach((btn) => btn.addEventListener('click', () => openRoleDialog(btn.dataset.editRole)));
  $$('[data-dup-role]', tbody).forEach((btn) => btn.addEventListener('click', () => duplicateRole(btn.dataset.dupRole)));
  $$('[data-del-role]', tbody).forEach((btn) => btn.addEventListener('click', () => deleteRole(btn.dataset.delRole)));
}

function openRoleDialog(id = '') {
  const dlg = $('#role-dialog');
  const form = $('#form-role');
  $('#role-form-error').textContent = '';
  form.reset();
  const r = id ? state.roles.find((item) => item.id === id) : null;
  $('#role-dialog-title').textContent = r ? 'Edit Team Role' : 'Add Team Role';
  form.elements.id.value = r ? r.id : '';
  form.elements.group.value = r?.group || 'internal';
  form.elements.order.value = r?.order ?? state.roles.length;
  form.elements.name.value = r?.name || '';
  form.elements.role.value = r?.role || '';
  form.elements.status.value = r?.status || '';
  form.elements.copy.value = r?.copy || '';
  form.elements.placeholder.value = r?.placeholder || '';
  form.elements.focus.value = Array.isArray(r?.focus) ? r.focus.join('\n') : '';
  form.elements.link.value = r?.link || '';
  form.elements.linkText.value = r?.linkText || '';
  syncWysiwyg(form.elements.copy);
  dlg.showModal();
}

async function saveRoleForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('#role-form-error');
  errEl.textContent = '';
  syncAllWysiwygToTextareas(form);
  const fd = new FormData(form);
  const rawLink = String(fd.get('link') || '').trim();
  const link = sanitizeLink(rawLink);
  if (rawLink && !link) {
    errEl.textContent = 'Related link must be https://, mailto:, or a relative site path.';
    return;
  }
  const copy = sanitizeRichHtml(String(fd.get('copy') || ''));
  if (copy.length > 600) {
    errEl.textContent = `Description exceeds 600 characters including HTML formatting (${copy.length}/600).`;
    return;
  }
  const focus = String(fd.get('focus') || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8);
  const data = {
    group: String(fd.get('group') || 'internal'),
    order: Math.max(0, Math.min(20, Number(fd.get('order') || 0))),
    name: String(fd.get('name') || '').trim().slice(0, 100),
    role: String(fd.get('role') || '').trim().slice(0, 100),
    status: String(fd.get('status') || '').trim().slice(0, 120),
    copy,
    placeholder: String(fd.get('placeholder') || '').trim().slice(0, 240),
    focus,
    link,
    linkText: String(fd.get('linkText') || '').trim().slice(0, 80)
  };
  const existingId = String(fd.get('id') || '').trim();
  const isNew = !existingId;
  const id = isNew ? uniqueId(data.name, new Set(state.roles.map((r) => r.id))) : existingId;
  try {
    setSaveIndicator('Saving…');
    await setDoc(doc(state.db, 'teamRoles', id), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
    if (isNew) state.roles.push({ id, ...data, updatedAt: new Date() });
    else {
      const idx = state.roles.findIndex((r) => r.id === id);
      if (idx >= 0) state.roles[idx] = { id, ...data, updatedAt: new Date() };
    }
    state.roles.sort((a, b) => Number(a.order ?? 99) - Number(b.order ?? 99));
    await writeRevision('role', id, `${isNew ? 'Created' : 'Updated'} team role: ${data.name}`, data);
    $('#role-dialog').close();
    renderDashboard();
    renderRolesTable();
    setSaveIndicator('Saved');
    showBanner(`Role "${data.name}" saved.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    errEl.textContent = err?.message || 'Could not save role.';
  }
}

async function duplicateRole(id) {
  const src = state.roles.find((r) => r.id === id);
  if (!src) return;
  const newId = uniqueId(`${src.name}-copy`, new Set(state.roles.map((r) => r.id)));
  const data = { ...stripAuditFields(src), name: `${src.name} (Copy)`.slice(0, 100), order: Math.min(20, state.roles.length) };
  delete data._seeded;
  try {
    await setDoc(doc(state.db, 'teamRoles', newId), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
    state.roles.push({ id: newId, ...data, updatedAt: new Date() });
    await writeRevision('role', newId, `Duplicated role: ${data.name}`, data);
    renderDashboard();
    renderRolesTable();
    showBanner(`Duplicated "${src.name}".`, 'success');
  } catch (err) {
    showBanner(`Could not duplicate role: ${err?.message}`, 'error');
  }
}

async function deleteRole(id) {
  const r = state.roles.find((item) => item.id === id);
  if (!r) return;
  const ok = await confirmAction('Delete team role?', `Permanently delete "${r.name}"?`);
  if (!ok) return;
  try {
    await deleteDoc(doc(state.db, 'teamRoles', id));
    state.roles = state.roles.filter((item) => item.id !== id);
    renderDashboard();
    renderRolesTable();
    showBanner(`Deleted role "${r.name}".`, 'success');
  } catch (err) {
    showBanner(`Could not delete role: ${err?.message}`, 'error');
  }
}

// --- 7. MEDIA LIBRARY ---
function getAllMediaItems() {
  const savedUrls = new Set(state.media.map((m) => m.url));
  const combined = [
    ...state.media.map((m) => ({ ...m, builtin: false })),
    ...BUILTIN_MEDIA.filter((b) => !savedUrls.has(b.url))
  ];
  return combined;
}

function renderMediaGrid() {
  const grid = $('#media-grid');
  if (!grid) return;
  const cat = $('#media-cat-filter')?.value || 'all';
  const search = ($('#media-search')?.value || '').trim().toLowerCase();
  const items = getAllMediaItems().filter((m) => {
    if (cat !== 'all' && m.category !== cat) return false;
    if (search && !`${m.title} ${m.url} ${m.alt} ${m.category}`.toLowerCase().includes(search)) return false;
    return true;
  });
  if (!items.length) {
    grid.innerHTML = '<p style="color:var(--wp-muted);">No matching media items found.</p>';
    return;
  }
  grid.innerHTML = items.map((m) => {
    const safeUrl = sanitizeImageUrl(m.url);
    return `
      <article class="media-card">
        <div class="media-thumb-box">
          ${safeUrl ? `<img src="${esc(safeUrl)}" alt="${esc(m.alt || m.title)}">` : '<small>Invalid URL</small>'}
        </div>
        <div class="media-card-body">
          <strong>${esc(m.title)}</strong>
          <small>${esc(m.category)}${m.builtin ? ' · Built-in' : ''}</small>
          <small style="word-break:break-all;">${esc(m.url)}</small>
        </div>
        <div class="media-card-actions">
          <button type="button" class="wp-btn wp-btn-sm" data-copy-media="${esc(m.url)}">Copy URL</button>
          ${m.builtin
            ? `<button type="button" class="wp-btn wp-btn-sm" data-pin-media="${esc(m.id)}">Add to library</button>`
            : `<button type="button" class="wp-btn wp-btn-sm" data-edit-media="${esc(m.id)}">Edit</button><button type="button" class="wp-btn wp-btn-sm wp-btn-danger" data-del-media="${esc(m.id)}">Delete</button>`}
        </div>
      </article>
    `;
  }).join('');

  $$('[data-copy-media]', grid).forEach((btn) => {
    btn.addEventListener('click', () => copyText(btn.dataset.copyMedia));
  });
  $$('[data-pin-media]', grid).forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = BUILTIN_MEDIA.find((x) => x.id === btn.dataset.pinMedia);
      if (b) openMediaDialog('', b);
    });
  });
  $$('[data-edit-media]', grid).forEach((btn) => {
    btn.addEventListener('click', () => openMediaDialog(btn.dataset.editMedia));
  });
  $$('[data-del-media]', grid).forEach((btn) => {
    btn.addEventListener('click', () => deleteMedia(btn.dataset.delMedia));
  });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showBanner(`Copied: ${text}`, 'success');
  } catch {
    showBanner(`URL: ${text}`, 'info');
  }
}

function getPhotoTargetMeta(target) {
  if (target === 'listing-photo') {
    return { input: $('#form-listing')?.elements?.photoUrl, previewId: 'listing-photo-preview', category: 'Property' };
  }
  if (target === 'case-photo') {
    return { input: $('#form-case')?.elements?.photoUrl, previewId: 'case-photo-preview', category: 'Architecture' };
  }
  if (target === 'media-url') {
    return { input: $('#form-media')?.elements?.url, previewId: 'media-url-preview', category: $('#form-media')?.elements?.category?.value || 'General' };
  }
  if (target && target.startsWith('page-')) {
    const fieldName = target.slice(5);
    const category = fieldName === 'heroPhotoUrl' ? 'Hero' : fieldName === 'directorPhotoUrl' ? 'Team' : 'General';
    return { input: $('#form-page-editor')?.elements?.[fieldName], previewId: `${target}-preview`, category };
  }
  return { input: null, previewId: '', category: 'General' };
}

function syncPhotoPreview(target) {
  const { input, previewId } = getPhotoTargetMeta(target);
  const strip = previewId ? document.getElementById(previewId) : null;
  if (!strip || !input) return;
  const clean = sanitizeImageUrl(input.value);
  if (target === 'case-photo') {
    const img = strip.querySelector('img');
    const empty = strip.querySelector('.wp-featured-empty');
    const clearBtn = document.getElementById('btn-clear-case-photo');
    if (img) {
      img.hidden = !clean;
      if (clean) img.src = clean;
      else img.removeAttribute('src');
    }
    if (empty) empty.hidden = Boolean(clean);
    if (clearBtn) clearBtn.hidden = !clean;
    return;
  }
  strip.hidden = !clean;
  if (clean) {
    const img = strip.querySelector('img');
    const span = strip.querySelector('span');
    if (img) img.src = clean;
    if (span) span.textContent = clean;
  }
}

async function uploadAndRegisterMedia(file, category = 'General', onProgress = null) {
  const uploaded = await uploadCmsImage(file, onProgress);
  const id = uniqueId(uploaded.title, new Set(state.media.map((m) => m.id)));
  const record = {
    title: uploaded.title,
    url: uploaded.url,
    category,
    alt: uploaded.title
  };
  await setDoc(doc(state.db, 'media', id), {
    ...record,
    createdAt: serverTimestamp(),
    updatedBy: state.user.uid,
    updatedAt: serverTimestamp()
  });
  const saved = { id, ...record, createdAt: new Date(), updatedAt: new Date() };
  state.media.unshift(saved);
  updateNavBadges();
  renderDashboard();
  renderMediaGrid();
  return saved;
}

async function handleBulkMediaUpload(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  const wrap = $('#media-upload-progress');
  const fill = $('#media-upload-fill');
  const label = $('#media-upload-label');
  const catSel = $('#media-cat-filter')?.value;
  const category = catSel && catSel !== 'all' ? catSel : 'Property';

  if (wrap) wrap.hidden = false;
  let uploadedCount = 0;
  try {
    setSaveIndicator('Uploading…');
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      if (label) label.textContent = `Uploading ${i + 1}/${files.length}: ${f.name}`;
      if (fill) fill.style.width = '5%';
      await uploadAndRegisterMedia(f, category, (pct) => {
        if (fill) fill.style.width = `${pct}%`;
        if (label) label.textContent = `Uploading ${i + 1}/${files.length}: ${f.name} (${pct}%)`;
      });
      uploadedCount += 1;
    }
    setSaveIndicator('Saved');
    showBanner(`Uploaded ${uploadedCount} photo${uploadedCount === 1 ? '' : 's'} to Media Library.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(err?.message || 'Photo upload failed.', 'error');
  } finally {
    if (wrap) wrap.hidden = true;
    if (fill) fill.style.width = '0%';
    const input = $('#media-upload-input');
    if (input) input.value = '';
  }
}

function triggerInlineUpload(target) {
  state.inlineUploadTarget = target;
  const input = $('#inline-upload-input');
  if (!input) return;
  input.value = '';
  input.click();
}

function openMediaDialog(id = '', prefill = null) {
  const dlg = $('#media-dialog');
  const form = $('#form-media');
  $('#media-form-error').textContent = '';
  form.reset();
  const item = id ? state.media.find((m) => m.id === id) : null;
  $('#media-dialog-title').textContent = item ? 'Edit Media Item' : 'Add Media Item';
  form.elements.id.value = item ? item.id : '';
  form.elements.title.value = item?.title || prefill?.title || '';
  form.elements.url.value = item?.url || prefill?.url || '';
  form.elements.category.value = item?.category || prefill?.category || 'Property';
  form.elements.alt.value = item?.alt || prefill?.alt || '';
  syncPhotoPreview('media-url');
  dlg.showModal();
}

async function saveMediaForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('#media-form-error');
  errEl.textContent = '';
  const fd = new FormData(form);
  const rawUrl = String(fd.get('url') || '').trim();
  const url = sanitizeImageUrl(rawUrl);
  if (!url) {
    errEl.textContent = 'Image URL must start with https:// or assets/.';
    return;
  }
  const data = {
    title: String(fd.get('title') || '').trim().slice(0, 100),
    url,
    category: String(fd.get('category') || 'General'),
    alt: String(fd.get('alt') || '').trim().slice(0, 200)
  };
  const existingId = String(fd.get('id') || '').trim();
  const isNew = !existingId;
  const id = isNew ? uniqueId(data.title, new Set(state.media.map((m) => m.id))) : existingId;
  try {
    setSaveIndicator('Saving…');
    if (isNew) {
      await setDoc(doc(state.db, 'media', id), { ...data, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      state.media.unshift({ id, ...data, createdAt: new Date(), updatedAt: new Date() });
    } else {
      await updateDoc(doc(state.db, 'media', id), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      const idx = state.media.findIndex((m) => m.id === id);
      if (idx >= 0) state.media[idx] = { ...state.media[idx], ...data, updatedAt: new Date() };
    }
    $('#media-dialog').close();
    updateNavBadges();
    renderDashboard();
    renderMediaGrid();
    setSaveIndicator('Saved');
    showBanner(`Media item "${data.title}" saved.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    errEl.textContent = err?.message || 'Could not save media item.';
  }
}

async function deleteMedia(id) {
  const m = state.media.find((item) => item.id === id);
  if (!m) return;
  const ok = await confirmAction('Delete media item?', `Remove "${m.title}" from your Media Library? (Files hosted externally or in assets/ will not be deleted.)`);
  if (!ok) return;
  try {
    await deleteDoc(doc(state.db, 'media', id));
    state.media = state.media.filter((item) => item.id !== id);
    updateNavBadges();
    renderDashboard();
    renderMediaGrid();
    showBanner(`Removed "${m.title}" from Media Library.`, 'success');
  } catch (err) {
    showBanner(`Could not delete media item: ${err?.message}`, 'error');
  }
}

function openMediaPicker(target = 'listing-photo') {
  state.mediaPickerTarget = target;
  const dlg = $('#media-picker-dialog');
  const grid = $('#media-picker-grid');
  const items = getAllMediaItems();
  grid.innerHTML = items.map((m) => {
    const safeUrl = sanitizeImageUrl(m.url);
    return `
      <button type="button" class="media-picker-item" data-pick-url="${esc(safeUrl)}">
        <img src="${esc(safeUrl)}" alt="${esc(m.alt || m.title)}">
        <span>${esc(m.title)}</span>
      </button>
    `;
  }).join('');
  $$('[data-pick-url]', grid).forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.mediaPickerTarget === 'case-gallery') {
        const pickedUrl = sanitizeImageUrl(btn.dataset.pickUrl);
        if (pickedUrl) {
          if (state.caseGallery.length >= MAX_GALLERY_ITEMS) {
            showBanner(`Gallery limit reached (${MAX_GALLERY_ITEMS} photos max).`, 'error');
          } else if (state.caseGallery.some((item) => item.url === pickedUrl)) {
            showBanner('That photo is already in the gallery.', 'info');
          } else {
            state.caseGallery.push({ url: pickedUrl, caption: '' });
            renderCaseGallery();
          }
        }
        dlg.close();
        return;
      }
      const { input } = getPhotoTargetMeta(state.mediaPickerTarget);
      if (input) {
        input.value = btn.dataset.pickUrl;
        syncPhotoPreview(state.mediaPickerTarget);
      }
      dlg.close();
    });
  });
  dlg.showModal();
}

// --- 8. REVISIONS ---
function renderRevisionsTable() {
  const tbody = $('#revisions-tbody');
  if (!tbody) return;
  if (!state.revisions.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="color:var(--wp-muted);">No revisions yet. Edits to pages, listings, lots, projects, and roles are saved automatically.</td></tr>';
    return;
  }
  tbody.innerHTML = state.revisions.map((rev) => `
    <tr>
      <td><strong>${esc(rev.summary)}</strong></td>
      <td><span class="wp-status-tag draft">${esc(rev.targetType)}</span></td>
      <td>${esc(rev.authorEmail)}</td>
      <td>${esc(formatDate(rev.createdAt))}</td>
      <td><button type="button" class="wp-btn wp-btn-sm" data-view-rev="${esc(rev.id)}">View / Restore</button></td>
    </tr>
  `).join('');
  $$('[data-view-rev]', tbody).forEach((btn) => {
    btn.addEventListener('click', () => openRevisionDialog(btn.dataset.viewRev));
  });
}

function openRevisionDialog(id) {
  const rev = state.revisions.find((r) => r.id === id);
  if (!rev) return;
  state.activeRevision = rev;
  $('#revision-dialog-title').textContent = rev.summary || 'Revision Snapshot';
  $('#revision-dialog-meta').textContent = `Target: ${rev.targetType}/${rev.targetId} · Saved by ${rev.authorEmail} on ${formatDate(rev.createdAt)}`;
  $('#revision-dialog-json').textContent = JSON.stringify(rev.payload || {}, null, 2);
  $('#btn-restore-revision').hidden = rev.targetType === 'stage';
  $('#revision-dialog').showModal();
}

async function restoreActiveRevision() {
  const rev = state.activeRevision;
  if (!rev || !rev.payload) return;
  const ok = await confirmAction('Restore this version?', `Overwrite current ${rev.targetType} (${rev.targetId}) with this saved snapshot?`);
  if (!ok) return;
  const data = stripAuditFields(rev.payload);
  try {
    setSaveIndicator('Restoring…');
    if (['contact', 'hero', 'services', 'sections', 'team'].includes(rev.targetType)) {
      await saveSiteDoc(rev.targetType, { ...state[rev.targetType], ...data }, `Restored ${rev.targetType}: ${rev.summary}`);
    } else if (rev.targetType === 'listing') {
      const ref = doc(state.db, 'listings', rev.targetId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
      await writeRevision('listing', rev.targetId, `Restored listing: ${data.title || rev.targetId}`, data);
      await loadAllData();
    } else if (rev.targetType === 'lot') {
      await setDoc(doc(state.db, 'masterplanLots', rev.targetId), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      await writeRevision('lot', rev.targetId, `Restored Masterplan Lot ${rev.targetId}`, data);
      await loadAllData();
    } else if (rev.targetType === 'case') {
      await setDoc(doc(state.db, 'caseStudies', rev.targetId), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      await writeRevision('case', rev.targetId, `Restored project: ${data.title || rev.targetId}`, data);
      await loadAllData();
    } else if (rev.targetType === 'role') {
      await setDoc(doc(state.db, 'teamRoles', rev.targetId), { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      await writeRevision('role', rev.targetId, `Restored team role: ${data.name || rev.targetId}`, data);
      await loadAllData();
    }
    $('#revision-dialog').close();
    renderAll();
    setSaveIndicator('Restored');
    showBanner('Snapshot restored successfully.', 'success');
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(`Restore failed: ${err?.message}`, 'error');
  }
}

// --- 9. USERS & ADMINS ---
function renderUsersPanel() {
  const builtinList = $('#builtin-admins-list');
  if (builtinList) {
    builtinList.innerHTML = ADMIN_BOOTSTRAP_EMAILS.map((email) => `
      <li>
        <span><strong>${esc(email)}</strong></span>
        <span class="wp-status-tag">Owner (Built-in)</span>
      </li>
    `).join('');
  }
  const tbody = $('#admins-tbody');
  if (!tbody) return;
  if (!state.admins.length) {
    tbody.innerHTML = '<tr><td colspan="4" style="color:var(--wp-muted);">No additional admins added in Firestore yet.</td></tr>';
    return;
  }
  tbody.innerHTML = state.admins.map((a) => `
    <tr>
      <td><strong>${esc(a.email)}</strong></td>
      <td>${esc(a.label || 'Editor')}</td>
      <td><code>${esc(a.id)}</code></td>
      <td>
        <div class="wp-row-actions" style="margin:0;">
          <button type="button" data-edit-admin="${esc(a.id)}">Edit</button>
          <span>|</span>
          <button type="button" class="danger" data-del-admin="${esc(a.id)}">Remove</button>
        </div>
      </td>
    </tr>
  `).join('');
  $$('[data-edit-admin]', tbody).forEach((btn) => btn.addEventListener('click', () => openAdminDialog(btn.dataset.editAdmin)));
  $$('[data-del-admin]', tbody).forEach((btn) => btn.addEventListener('click', () => deleteAdmin(btn.dataset.delAdmin)));
}

function openAdminDialog(uid = '') {
  const dlg = $('#admin-user-dialog');
  const form = $('#form-admin-user');
  $('#admin-user-form-error').textContent = '';
  form.reset();
  const existing = uid ? state.admins.find((a) => a.id === uid) : null;
  $('#admin-user-dialog-title').textContent = existing ? 'Edit Admin User' : 'Add Admin User';
  form.elements.isEdit.value = existing ? '1' : '';
  form.elements.uid.value = existing ? existing.id : '';
  form.elements.uid.readOnly = Boolean(existing);
  form.elements.email.value = existing?.email || '';
  form.elements.label.value = existing?.label || '';
  dlg.showModal();
}

async function saveAdminForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = $('#admin-user-form-error');
  errEl.textContent = '';
  const fd = new FormData(form);
  const uid = String(fd.get('uid') || '').trim();
  const email = String(fd.get('email') || '').trim().toLowerCase();
  const label = String(fd.get('label') || '').trim().slice(0, 100);
  const isEdit = Boolean(fd.get('isEdit'));
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) {
    errEl.textContent = 'UID must be 1–128 letters, numbers, underscores, or hyphens.';
    return;
  }
  try {
    setSaveIndicator('Saving…');
    if (isEdit) {
      await updateDoc(doc(state.db, 'admins', uid), { email, label });
      const idx = state.admins.findIndex((a) => a.id === uid);
      if (idx >= 0) state.admins[idx] = { ...state.admins[idx], email, label };
    } else {
      await setDoc(doc(state.db, 'admins', uid), {
        email,
        label,
        addedBy: state.user.uid,
        createdAt: serverTimestamp()
      });
      state.admins.push({ id: uid, email, label, addedBy: state.user.uid, createdAt: new Date() });
    }
    $('#admin-user-dialog').close();
    renderDashboard();
    renderUsersPanel();
    setSaveIndicator('Saved');
    showBanner(`Admin user "${email}" saved.`, 'success');
  } catch (err) {
    setSaveIndicator('Error');
    errEl.textContent = err?.message || 'Could not save admin user.';
  }
}

async function deleteAdmin(uid) {
  const a = state.admins.find((item) => item.id === uid);
  if (!a) return;
  const ok = await confirmAction('Remove admin access?', `Remove "${a.email}" (${uid}) from authorized editors?`);
  if (!ok) return;
  try {
    await deleteDoc(doc(state.db, 'admins', uid));
    state.admins = state.admins.filter((item) => item.id !== uid);
    renderDashboard();
    renderUsersPanel();
    showBanner(`Removed "${a.email}".`, 'success');
  } catch (err) {
    showBanner(`Could not remove admin: ${err?.message}`, 'error');
  }
}

// --- 10. SETTINGS ---
function renderSettingsContact() {
  const form = $('#form-settings-contact');
  if (!form) return;
  const schema = PAGE_SCHEMAS.contact;
  form.innerHTML = schema.map((sec) => `
    <div class="cms-subbox">
      <h4>${esc(sec.group)}</h4>
      <div class="cms-subgrid">
        ${sec.fields.map((f) => renderFieldHtml(f, state.contact[f.name])).join('')}
      </div>
    </div>
  `).join('') + '<div><button class="wp-btn wp-btn-primary" type="submit">Save Site Settings</button></div>';
}

async function saveSettingsContact(e) {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  const data = {};
  PAGE_SCHEMAS.contact.forEach((sec) => {
    sec.fields.forEach((f) => {
      let val = String(fd.get(f.name) ?? '').trim();
      if (f.name === 'whatsappNumber') val = sanitizeWhatsapp(val);
      data[f.name] = val;
    });
  });
  try {
    await saveSiteDoc('contact', data, 'Updated global contact & footer settings');
    showBanner('Global site settings saved.', 'success');
  } catch (err) {
    showBanner(`Could not save settings: ${err?.message}`, 'error');
  }
}

// --- Seed & Export ---
async function initializeMissingDefaults() {
  const ok = await confirmAction('Initialize missing defaults?', 'Seeds any missing pages, sample listings, lots, projects, stages, or team roles without overwriting existing edits.');
  if (!ok) return;
  setSaveIndicator('Seeding…');
  try {
    const siteDefs = [
      ['contact', DEFAULT_CONTACT],
      ['hero', DEFAULT_HERO],
      ['services', DEFAULT_SERVICES],
      ['sections', DEFAULT_SECTIONS],
      ['team', DEFAULT_TEAM]
    ];
    for (const [id, data] of siteDefs) {
      const ref = doc(state.db, 'siteContent', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...data, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    for (const l of DEFAULT_LISTINGS) {
      const { id, ...rest } = l;
      const ref = doc(state.db, 'listings', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...rest, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    for (const lot of DEFAULT_LOTS) {
      const { id, ...rest } = lot;
      const ref = doc(state.db, 'masterplanLots', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...rest, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    for (const c of DEFAULT_CASES) {
      const { id, ...rest } = c;
      const ref = doc(state.db, 'caseStudies', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...rest, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    for (const s of DEFAULT_STAGES) {
      const { id, ...rest } = s;
      const ref = doc(state.db, 'transformationStages', String(id));
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...rest, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    for (const r of DEFAULT_ROLES) {
      const { id, ...rest } = r;
      const ref = doc(state.db, 'teamRoles', id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, { ...rest, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      }
    }
    await loadAllData();
    setSaveIndicator('Saved');
    showBanner('Default content initialized successfully.', 'success');
  } catch (err) {
    setSaveIndicator('Error');
    showBanner(`Initialization failed: ${err?.message}`, 'error');
  }
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportFullBackup() {
  downloadJson(`lerone-cms-backup-${new Date().toISOString().slice(0, 10)}.json`, {
    exportedAt: new Date().toISOString(),
    siteContent: {
      contact: state.contact,
      hero: state.hero,
      services: state.services,
      sections: state.sections,
      team: state.team
    },
    transformationStages: state.stages,
    listings: state.listings.map((l) => ({ id: l.id, ...stripAuditFields(l) })),
    masterplanLots: state.lots.map((l) => ({ id: l.id, ...stripAuditFields(l) })),
    caseStudies: state.cases.map((c) => ({ id: c.id, ...stripAuditFields(c) })),
    teamRoles: state.roles.map((r) => ({ id: r.id, ...stripAuditFields(r) })),
    media: state.media.map((m) => ({ id: m.id, ...stripAuditFields(m) }))
  });
  showBanner('Full CMS JSON backup downloaded.', 'success');
}

// --- Auth Handling (preserves forced ID token refresh after verification) ---
function showAuthGate(mode, user = null) {
  $('#auth-loading').hidden = mode !== 'loading';
  $('#auth-signed-out').hidden = mode !== 'signed-out';
  $('#auth-denied').hidden = mode !== 'denied' && mode !== 'unverified';
  const appEl = $('#admin-app');
  const isAuthed = mode === 'ready';
  appEl.hidden = !isAuthed;
  $('#wp-new-wrap').hidden = !isAuthed;
  $('#btn-sign-out').hidden = !isAuthed;
  const userChip = $('#admin-user-email');
  userChip.hidden = !isAuthed;
  if (isAuthed && user) userChip.textContent = user.email || '';

  if (mode === 'unverified' && user) {
    $('#denied-eyebrow').textContent = 'Email verification required';
    $('#denied-title').textContent = 'Verify your admin email.';
    const copy = $('#denied-copy');
    copy.textContent = '';
    copy.append('You are signed in as ');
    const strong = document.createElement('strong');
    strong.textContent = user.email || '';
    copy.append(strong, '. Please verify your email address, then click refresh below.');
    $('#btn-send-verify').hidden = false;
    $('#btn-recheck-verify').hidden = false;
  } else if (mode === 'denied' && user) {
    $('#denied-eyebrow').textContent = 'Access restricted';
    $('#denied-title').textContent = 'Not an authorized editor.';
    const copy = $('#denied-copy');
    copy.textContent = '';
    copy.append('You are signed in as ');
    const strong = document.createElement('strong');
    strong.textContent = user.email || '';
    copy.append(strong, ', which does not have permission to edit Lerone website content. Please sign in with an authorized admin account.');
    $('#btn-send-verify').hidden = true;
    $('#btn-recheck-verify').hidden = true;
  }
}

async function handleUser(user) {
  state.user = user || null;
  showAuthError('#auth-error', '');
  showAuthError('#auth-notice', '');
  showAuthError('#denied-error', '');
  showAuthError('#denied-notice', '');

  if (!user) {
    showAuthGate('signed-out');
    return;
  }

  let tokenResult = await user.getIdTokenResult();
  if (user.emailVerified && !tokenResult.claims.email_verified) {
    tokenResult = await user.getIdTokenResult(true);
  }

  if (!tokenResult.claims.email_verified) {
    showAuthGate('unverified', user);
    return;
  }

  const allowed = await checkIsAdmin(user);
  if (!allowed) {
    showAuthGate('denied', user);
    return;
  }

  showAuthGate('ready', user);
  await loadAllData();
}

function bindEvents() {
  // Status banner dismiss
  $('#status-close')?.addEventListener('click', () => { $('#status-banner').hidden = true; });

  // Auth forms & buttons
  $('#form-email-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('#auth-error', '');
    showAuthError('#auth-notice', '');
    const fd = new FormData(e.currentTarget);
    try {
      const cred = await signInWithEmailAndPassword(state.auth, String(fd.get('email') || '').trim(), String(fd.get('password') || ''));
      await handleUser(cred.user);
    } catch (err) {
      showAuthError('#auth-error', formatAuthError(err));
    }
  });

  $('#btn-reset-password')?.addEventListener('click', async () => {
    showAuthError('#auth-error', '');
    showAuthError('#auth-notice', '');
    const email = ($('#form-email-login')?.elements?.email?.value || '').trim();
    if (!email) {
      showAuthError('#auth-error', 'Enter your admin email address first, then click "Lost your password?".');
      return;
    }
    try {
      await sendPasswordResetEmail(state.auth, email);
      showAuthError('#auth-notice', `Password reset link sent to ${email}.`);
    } catch (err) {
      showAuthError('#auth-error', formatAuthError(err));
    }
  });

  $('#btn-sign-in')?.addEventListener('click', async () => {
    showAuthError('#auth-error', '');
    try {
      await signInWithPopup(state.auth, state.googleProvider);
    } catch (err) {
      showAuthError('#auth-error', formatAuthError(err));
    }
  });

  $('#btn-send-verify')?.addEventListener('click', async () => {
    showAuthError('#denied-error', '');
    showAuthError('#denied-notice', '');
    try {
      if (state.auth.currentUser) {
        await sendEmailVerification(state.auth.currentUser);
        showAuthError('#denied-notice', 'Verification email sent. Check your inbox and spam folder, then click refresh.');
      }
    } catch (err) {
      showAuthError('#denied-error', formatAuthError(err));
    }
  });

  $('#btn-recheck-verify')?.addEventListener('click', async () => {
    showAuthError('#denied-error', '');
    showAuthError('#denied-notice', '');
    try {
      if (state.auth.currentUser) {
        await state.auth.currentUser.reload();
        await state.auth.currentUser.getIdToken(true);
        await handleUser(state.auth.currentUser);
      }
    } catch (err) {
      showAuthError('#denied-error', formatAuthError(err));
    }
  });

  const doSignOut = async () => {
    try { await signOut(state.auth); } catch (err) { showBanner(err?.message || 'Sign-out failed.', 'error'); }
  };
  $('#btn-sign-out')?.addEventListener('click', doSignOut);
  $('#btn-denied-signout')?.addEventListener('click', doSignOut);

  // Sidebar & top bar controls
  $$('.wp-nav-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $$('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jump));
  });
  $('#btn-collapse-sidebar')?.addEventListener('click', () => {
    $('#admin-app')?.classList.toggle('collapsed');
  });
  $('#btn-mobile-menu')?.addEventListener('click', () => {
    $('#admin-app')?.classList.toggle('mobile-open');
  });

  // + New dropdown
  const newBtn = $('#btn-new-dropdown');
  const newMenu = $('#wp-new-menu');
  newBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = newMenu.hidden;
    newMenu.hidden = !open;
    newBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  document.addEventListener('click', () => {
    if (newMenu && !newMenu.hidden) {
      newMenu.hidden = true;
      newBtn?.setAttribute('aria-expanded', 'false');
    }
  });
  $$('[data-quick-new]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (newMenu) newMenu.hidden = true;
      newBtn?.setAttribute('aria-expanded', 'false');
      const target = btn.dataset.quickNew;
      if (target === 'listing') openListingDialog('');
      else if (target === 'case') openCaseDialog('');
      else if (target === 'role') openRoleDialog('');
      else if (target === 'media') openMediaDialog('');
      else if (target === 'admin') openAdminDialog('');
    });
  });

  // Dashboard
  $('#btn-seed-all')?.addEventListener('click', initializeMissingDefaults);
  $('#btn-export-backup')?.addEventListener('click', exportFullBackup);
  $('#form-quick-draft')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    syncAllWysiwygToTextareas(form);
    const fd = new FormData(form);
    const description = sanitizeRichHtml(String(fd.get('description') || ''));
    if (description.length > 1000) {
      showBanner(`Description exceeds 1000 characters including HTML formatting (${description.length}/1000).`, 'error');
      return;
    }
    const data = {
      title: String(fd.get('title') || '').trim().slice(0, 90),
      category: 'Residential land',
      location: String(fd.get('location') || '').trim().slice(0, 90),
      price: null,
      area: null,
      status: 'Available',
      visibility: 'hidden',
      featured: false,
      description,
      features: [],
      image: 'hillside',
      photoUrl: ''
    };
    const id = uniqueId(data.title, new Set(state.listings.map((l) => l.id)));
    try {
      await setDoc(doc(state.db, 'listings', id), { ...data, createdAt: serverTimestamp(), updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      state.listings.unshift({ id, ...data, createdAt: new Date(), updatedAt: new Date() });
      await writeRevision('listing', id, `Created quick draft: ${data.title}`, data);
      form.reset();
      syncWysiwyg(form.elements.description);
      updateNavBadges();
      renderDashboard();
      renderListingsTable();
      showBanner(`Draft "${data.title}" saved in Properties.`, 'success');
    } catch (err) {
      showBanner(`Could not save draft: ${err?.message}`, 'error');
    }
  });

  // Pages
  $('#btn-back-to-pages')?.addEventListener('click', () => {
    state.previewOpen = false;
    updatePreviewPane();
    renderPagesList();
  });
  $('#btn-toggle-preview')?.addEventListener('click', () => {
    state.previewOpen = !state.previewOpen;
    updatePreviewPane();
  });
  $('#btn-refresh-preview')?.addEventListener('click', updatePreviewPane);
  $('#btn-page-publish')?.addEventListener('click', saveActivePage);
  $('#btn-page-defaults')?.addEventListener('click', resetActivePageDefaults);
  $('#form-page-editor')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveActivePage();
  });

  // Properties
  $('#btn-add-listing')?.addEventListener('click', () => openListingDialog(''));
  $('#btn-seed-listings')?.addEventListener('click', seedSampleListings);
  $('#btn-export-listings')?.addEventListener('click', () => {
    downloadJson('lerone-listings.json', state.listings.map((l) => ({ id: l.id, ...stripAuditFields(l) })));
  });
  $('#listings-category-filter')?.addEventListener('change', () => { state.selectedListingIds.clear(); renderListingsTable(); });
  $('#listing-search')?.addEventListener('input', () => renderListingsTable());
  $('#listings-select-all')?.addEventListener('change', (e) => {
    const rows = getFilteredListings();
    if (e.target.checked) rows.forEach((r) => state.selectedListingIds.add(r.id));
    else rows.forEach((r) => state.selectedListingIds.delete(r.id));
    renderListingsTable();
  });
  $('#btn-apply-bulk')?.addEventListener('click', applyBulkListingAction);
  $('#form-listing')?.addEventListener('submit', saveListingForm);
  $('#close-listing-dialog')?.addEventListener('click', () => $('#listing-dialog').close());
  $('#cancel-listing-dialog')?.addEventListener('click', () => $('#listing-dialog').close());
  $('#close-media-picker')?.addEventListener('click', () => $('#media-picker-dialog').close());
  $('#cancel-media-picker')?.addEventListener('click', () => $('#media-picker-dialog').close());
  $('#btn-picker-upload')?.addEventListener('click', () => {
    const target = state.mediaPickerTarget || 'listing-photo';
    $('#media-picker-dialog').close();
    if (target === 'case-gallery') $('#case-gallery-upload-input')?.click();
    else triggerInlineUpload(target);
  });

  // Delegated photo Upload / Library / Clear buttons across all dialogs and page editors
  document.addEventListener('click', (e) => {
    const uploadBtn = e.target.closest('[data-upload-target]');
    if (uploadBtn) {
      triggerInlineUpload(uploadBtn.dataset.uploadTarget);
      return;
    }
    const pickBtn = e.target.closest('[data-pick-target]');
    if (pickBtn) {
      openMediaPicker(pickBtn.dataset.pickTarget);
      return;
    }
    const clearBtn = e.target.closest('[data-clear-target]');
    if (clearBtn) {
      const target = clearBtn.dataset.clearTarget;
      const { input } = getPhotoTargetMeta(target);
      if (input) input.value = '';
      syncPhotoPreview(target);
    }
  });

  // Keep inline photo previews synced when pasting URLs directly
  $('#form-listing')?.elements?.photoUrl?.addEventListener('input', () => syncPhotoPreview('listing-photo'));
  $('#form-case')?.elements?.photoUrl?.addEventListener('input', () => syncPhotoPreview('case-photo'));
  $('#form-media')?.elements?.url?.addEventListener('input', () => syncPhotoPreview('media-url'));
  $('#form-page-editor')?.addEventListener('input', (e) => {
    if (e.target.name === 'heroPhotoUrl' || e.target.name === 'directorPhotoUrl') {
      syncPhotoPreview(`page-${e.target.name}`);
    }
  });

  // Inline single-file upload handler
  $('#inline-upload-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const target = state.inlineUploadTarget;
    if (!file || !target) return;
    const { input, category } = getPhotoTargetMeta(target);
    try {
      setSaveIndicator('Uploading…');
      showBanner(`Uploading "${file.name}"…`, 'info');
      const saved = await uploadAndRegisterMedia(file, category);
      if (input) {
        input.value = saved.url;
        syncPhotoPreview(target);
      }
      if (target === 'media-url') {
        const mediaForm = $('#form-media');
        if (mediaForm && !mediaForm.elements.title.value.trim()) {
          mediaForm.elements.title.value = saved.title;
        }
        if (mediaForm && !mediaForm.elements.alt.value.trim()) {
          mediaForm.elements.alt.value = saved.alt;
        }
      }
      setSaveIndicator('Uploaded');
      showBanner(`Photo "${saved.title}" uploaded and saved to Media Library.`, 'success');
    } catch (err) {
      setSaveIndicator('Error');
      showBanner(err?.message || 'Photo upload failed.', 'error');
    } finally {
      e.target.value = '';
      state.inlineUploadTarget = null;
    }
  });

  // Projects
  $('#btn-add-case')?.addEventListener('click', () => openCaseDialog(''));
  $('#form-case')?.addEventListener('submit', saveCaseForm);
  $('#close-case-dialog')?.addEventListener('click', () => $('#case-dialog').close());
  $('#cancel-case-dialog')?.addEventListener('click', () => $('#case-dialog').close());
  $('#btn-gallery-upload')?.addEventListener('click', () => $('#case-gallery-upload-input')?.click());
  $('#case-gallery-upload-input')?.addEventListener('change', (e) => handleCaseGalleryUpload(e.target.files));
  $('#btn-gallery-pick')?.addEventListener('click', () => openMediaPicker('case-gallery'));
  $$('[data-gallery-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setCaseGalleryMode(btn.dataset.galleryMode));
  });

  // Team & Roles
  $('#btn-add-role')?.addEventListener('click', () => openRoleDialog(''));
  $('#btn-edit-team-page')?.addEventListener('click', () => {
    switchTab('pages');
    openPageEditor('team');
  });
  $('#form-role')?.addEventListener('submit', saveRoleForm);
  $('#close-role-dialog')?.addEventListener('click', () => $('#role-dialog').close());
  $('#cancel-role-dialog')?.addEventListener('click', () => $('#role-dialog').close());

  // Media Library
  const mediaUploadInput = $('#media-upload-input');
  const dropzone = $('#media-dropzone');
  $('#btn-upload-media')?.addEventListener('click', () => mediaUploadInput?.click());
  dropzone?.addEventListener('click', () => mediaUploadInput?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      mediaUploadInput?.click();
    }
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    handleBulkMediaUpload(e.dataTransfer?.files);
  });
  mediaUploadInput?.addEventListener('change', (e) => handleBulkMediaUpload(e.target.files));
  $('#btn-add-media')?.addEventListener('click', () => openMediaDialog(''));
  $('#media-cat-filter')?.addEventListener('change', renderMediaGrid);
  $('#media-search')?.addEventListener('input', renderMediaGrid);
  $('#form-media')?.addEventListener('submit', saveMediaForm);
  $('#close-media-dialog')?.addEventListener('click', () => $('#media-dialog').close());
  $('#cancel-media-dialog')?.addEventListener('click', () => $('#media-dialog').close());

  // Revisions
  $('#btn-refresh-revisions')?.addEventListener('click', async () => {
    try {
      const revs = await readCollection('revisions', query(collection(state.db, 'revisions'), orderBy('createdAt', 'desc'), limit(50)));
      state.revisions = revs.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
      renderRevisionsTable();
      renderDashboardActivity();
      showBanner('Revisions refreshed.', 'success');
    } catch (err) {
      showBanner(`Could not refresh revisions: ${err?.message}`, 'error');
    }
  });
  $('#btn-restore-revision')?.addEventListener('click', restoreActiveRevision);
  $('#close-revision-dialog')?.addEventListener('click', () => $('#revision-dialog').close());
  $('#cancel-revision-dialog')?.addEventListener('click', () => $('#revision-dialog').close());

  // Users & Admins
  $('#btn-add-admin')?.addEventListener('click', () => openAdminDialog(''));
  $('#form-admin-user')?.addEventListener('submit', saveAdminForm);
  $('#close-admin-user-dialog')?.addEventListener('click', () => $('#admin-user-dialog').close());
  $('#cancel-admin-user-dialog')?.addEventListener('click', () => $('#admin-user-dialog').close());

  // Settings
  $('#form-settings-contact')?.addEventListener('submit', saveSettingsContact);
  $('#btn-settings-export')?.addEventListener('click', exportFullBackup);
  $('#btn-settings-seed')?.addEventListener('click', initializeMissingDefaults);
}

async function init() {
  bindEvents();
  enhanceAllWysiwyg(document);
  try {
    const fb = await getFirebase();
    state.db = fb.db;
    state.auth = fb.auth;
    state.googleProvider = fb.googleProvider;
    onAuthStateChanged(state.auth, (user) => {
      handleUser(user);
    });
  } catch (err) {
    showAuthGate('signed-out');
    showAuthError('#auth-error', err?.message || 'Could not initialize Firebase.');
  }
}

init();
