import {
  getFirebase,
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  limit,
  handleFirestoreError,
  OperationType
} from './firebase-client.js';
import { renderRichHtml, safeCssUrl, sanitizeImageUrl, sanitizeLink, sanitizeWhatsapp, stripRichHtml } from './cms-defaults.js';

const setText = (sel, val) => {
  if (val === undefined || val === null) return;
  const el = document.querySelector(sel);
  if (el) el.textContent = String(val);
};

const setRich = (sel, val) => {
  if (val === undefined || val === null) return;
  const el = document.querySelector(sel);
  if (!el) return;
  el.classList.add('rich-content');
  renderRichHtml(el, val);
};

const setAccentHeading = (sel, line1, accent) => {
  const el = document.querySelector(sel);
  if (!el || (!line1 && !accent)) return;
  el.textContent = '';
  if (line1) el.appendChild(document.createTextNode(line1));
  if (accent) {
    el.appendChild(document.createElement('br'));
    const em = document.createElement('em');
    em.textContent = accent;
    el.appendChild(em);
  }
};

function applyContact(c) {
  if (!c) return;
  const phoneDigits = sanitizeWhatsapp(c.whatsappNumber);
  window.LERONE_CONTACT = {
    phone: phoneDigits,
    email: c.email || 'kareem@leronegroup.com',
    companyName: c.companyName || 'Lerone Enterprises N.V.',
    phoneDisplay: c.phoneDisplay || '+1 721 522 0546'
  };

  document.querySelectorAll('.wordmark').forEach((wm) => {
    const first = (c.companyName || 'LERONE').split(/\s+/)[0].toUpperCase();
    wm.textContent = first;
    const sub = document.createElement('span');
    sub.textContent = c.wordmarkSub || 'ENTERPRISES N.V.';
    wm.appendChild(sub);
  });

  document.querySelectorAll('footer .footer-grid > div:first-child p').forEach((p) => {
    const parts = String(c.tagline || '').split('·').map((s) => s.trim()).filter(Boolean);
    p.textContent = '';
    parts.forEach((part, idx) => {
      if (idx > 0 && idx % 2 === 0) p.appendChild(document.createElement('br'));
      else if (idx > 0) p.appendChild(document.createTextNode(' · '));
      p.appendChild(document.createTextNode(part));
    });
  });

  document.querySelectorAll('footer .footer-grid > div:last-child').forEach((col) => {
    const p = col.querySelector('p');
    if (p) {
      p.textContent = '';
      if (c.addressLine1) {
        p.appendChild(document.createTextNode(c.addressLine1));
        if (c.addressLine2) p.appendChild(document.createElement('br'));
      }
      if (c.addressLine2) p.appendChild(document.createTextNode(c.addressLine2));
    }
    const tel = col.querySelector('a[href^="tel:"]');
    if (tel) {
      tel.href = 'tel:' + String(c.phoneDisplay || '').replace(/[^\d+]/g, '');
      tel.textContent = c.phoneDisplay || '';
    }
    const mail = col.querySelector('a[href^="mailto:"]');
    if (mail && c.email) {
      mail.href = 'mailto:' + c.email;
      mail.textContent = c.email;
    }
  });

  document.querySelectorAll('footer .footer-bottom > span:first-child').forEach((sp) => {
    if (c.copyrightText) sp.textContent = c.copyrightText;
  });

  document.querySelectorAll('footer .footer-bottom > span:last-child').forEach((sp) => {
    const link = sp.querySelector('a');
    if (link && c.footerNote) {
      sp.textContent = c.footerNote + ' · ';
      sp.appendChild(link);
    }
  });

  document.querySelectorAll('a.whatsapp').forEach((a) => {
    a.href = 'https://wa.me/' + phoneDigits + '?text=' + encodeURIComponent('Hello Lerone, I would like to discuss a project.');
  });
}

function applyHero(h) {
  if (!h) return;
  const kicker = document.querySelector('.hero .kicker');
  if (kicker && h.heroKicker) {
    kicker.textContent = '';
    kicker.appendChild(document.createElement('span'));
    kicker.appendChild(document.createTextNode(' ' + h.heroKicker));
  }
  setAccentHeading('.hero h1', h.heroTitleLine1, h.heroTitleAccent);
  setRich('.hero-copy', h.heroCopy);
  const heroBtns = document.querySelectorAll('.hero-content .actions > .btn');
  if (heroBtns[0]) heroBtns[0].textContent = h.heroCtaPrimary;
  if (heroBtns[1]) heroBtns[1].textContent = h.heroCtaSecondary;
  if (heroBtns[2]) heroBtns[2].textContent = h.heroCtaTertiary;
  setText('.hero-bottom a', h.heroBottomLink);
  setText('.hero-bottom span', h.heroBottomNote);

  const vals = document.querySelectorAll('.value-strip .values > *');
  if (vals[0]) {
    vals[0].textContent = '';
    vals[0].appendChild(document.createTextNode(h.value1Label));
    vals[0].appendChild(document.createElement('br'));
    const st = document.createElement('strong');
    st.textContent = h.value1Title;
    vals[0].appendChild(st);
  }
  if (vals[1]) {
    const spans = vals[1].querySelectorAll('span');
    if (spans[0]) spans[0].textContent = h.value2Label;
    const st = vals[1].querySelector('strong');
    if (st) st.textContent = h.value2Title;
    if (spans[1]) spans[1].textContent = h.value2Cta;
  }
  if (vals[2]) {
    vals[2].textContent = '';
    vals[2].appendChild(document.createTextNode(h.value3Label));
    vals[2].appendChild(document.createElement('br'));
    const st = document.createElement('strong');
    st.textContent = h.value3Title;
    vals[2].appendChild(st);
  }

  const heroVisual = document.querySelector('.hero-visual');
  if (heroVisual) {
    const cssUrl = safeCssUrl(h.heroPhotoUrl);
    if (cssUrl) {
      heroVisual.style.backgroundImage = cssUrl;
      heroVisual.style.backgroundSize = 'cover';
      heroVisual.style.backgroundPosition = 'center';
    } else {
      heroVisual.style.backgroundImage = '';
      heroVisual.style.backgroundSize = '';
      heroVisual.style.backgroundPosition = '';
    }
  }
}

function applyServices(s) {
  if (!s) return;
  setText('#expertise .eyebrow', s.expertiseEyebrow);
  setRich('#expertise .split-heading h2', s.expertiseHeading);
  setRich('#expertise .split-heading > p', s.expertiseCopy);

  const cards = [
    ['#land', 'service1'],
    ['#architecture', 'service2'],
    ['#construction', 'service3'],
    ['#investment', 'service4']
  ];
  cards.forEach(([id, prefix]) => {
    setText(`${id} .service-type`, s[`${prefix}Type`]);
    setText(`${id} h3`, s[`${prefix}Title`]);
    setRich(`${id} p`, s[`${prefix}Copy`]);
    setText(`${id} .text-btn`, s[`${prefix}Cta`]);
  });
}

function applySections(s) {
  if (!s) return;
  setText('#transformation .eyebrow', s.transformEyebrow);
  setText('#transformation .split-heading h2', s.transformHeading);
  setRich('#transformation .split-heading > p', s.transformCopy);
  setText('#transformation .small-note', s.transformNote);

  setText('#masterplan .eyebrow', s.masterplanEyebrow);
  setRich('#masterplan .split-heading h2', s.masterplanHeading);
  setRich('#masterplan .split-heading > p', s.masterplanCopy);

  setText('#opportunities .eyebrow', s.marketEyebrow);
  setAccentHeading('#opportunities .split-heading h2', s.marketHeadingLine1, s.marketHeadingAccent);
  setRich('#opportunities .split-heading > div:last-child p', s.marketCopy);
  setText('#opportunities .preview-note', s.marketNote);
  setText('#opportunities .market-strip h3', s.marketStripHeading);
  setText('#opportunities .market-strip p', s.marketStripCopy);
  setText('#opportunities .market-strip .btn', s.marketStripCta);

  setText('#land-home .eyebrow', s.landHomeEyebrow);
  setText('#land-home .split-heading h2', s.landHomeHeading);
  setRich('#land-home .split-heading > p', s.landHomeCopy);

  setText('#projects .eyebrow', s.projectsEyebrow);
  setRich('#projects .split-heading h2', s.projectsHeading);
  setRich('#projects .split-heading > p', s.projectsCopy);

  setText('#about .eyebrow', s.aboutEyebrow);
  setRich('#about h2', s.aboutHeading);
  const aboutMainP = document.querySelector('#about .about-grid > div:first-child p:not(.eyebrow)');
  if (aboutMainP && s.aboutCopy) {
    aboutMainP.classList.add('rich-content');
    renderRichHtml(aboutMainP, s.aboutCopy);
  }
  setText('#about .btn', s.aboutCta);

  const steps = document.querySelectorAll('#about .about-list > div');
  if (steps[0]) {
    const st = steps[0].querySelector('strong');
    const sp = steps[0].querySelector('p');
    if (st) st.textContent = s.aboutStep1Title;
    if (sp) sp.textContent = s.aboutStep1Copy;
  }
  if (steps[1]) {
    const st = steps[1].querySelector('strong');
    const sp = steps[1].querySelector('p');
    if (st) st.textContent = s.aboutStep2Title;
    if (sp) sp.textContent = s.aboutStep2Copy;
  }
  if (steps[2]) {
    const st = steps[2].querySelector('strong');
    const sp = steps[2].querySelector('p');
    if (st) st.textContent = s.aboutStep3Title;
    if (sp) sp.textContent = s.aboutStep3Copy;
  }

  setText('#contact .eyebrow', s.contactEyebrow);
  setRich('#contact h2', s.contactHeading);
  setRich('#contact p:not(.eyebrow)', s.contactCopy);
  setText('#contact .btn', s.contactCta);
}

function applyTeam(t) {
  if (!t) return;
  setText('.people-hero-copy .eyebrow', t.heroEyebrow);
  setAccentHeading('.people-hero-copy h1', t.heroHeadingLine1, t.heroHeadingAccent);
  setRich('.people-hero-copy > p:not(.eyebrow)', t.heroCopy);

  const portrait = document.querySelector('.director-portrait');
  if (portrait) {
    const photoUrl = sanitizeImageUrl(t.directorPhotoUrl);
    let img = portrait.querySelector('img.director-photo-img');
    const initialsEl = portrait.querySelector('.portrait-initials');
    const labelEl = portrait.querySelector('.portrait-label');
    if (photoUrl) {
      if (!img) {
        img = document.createElement('img');
        img.className = 'director-photo-img';
        img.style.position = 'absolute';
        img.style.inset = '0';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'cover';
        portrait.appendChild(img);
      }
      img.src = photoUrl;
      img.alt = t.directorName || 'Managing Director';
      portrait.setAttribute('aria-label', t.directorName || 'Managing Director portrait');
      if (initialsEl) initialsEl.style.visibility = 'hidden';
      if (labelEl) labelEl.style.display = 'none';
    } else {
      if (img) img.remove();
      if (initialsEl) initialsEl.style.visibility = '';
      if (labelEl) labelEl.style.display = '';
    }
  }

  setText('.director-portrait .portrait-initials', t.directorInitials);
  setText('.director-copy h3', t.directorName);
  setText('.director-copy .director-role', t.directorRole);
  const bio = document.querySelector('.director-copy > p:not(.eyebrow):not(.director-role)');
  if (bio && t.directorBio) {
    bio.classList.add('rich-content');
    renderRichHtml(bio, t.directorBio);
  }
  const fields = document.querySelectorAll('.director-fields > span');
  if (fields[0]) {
    fields[0].textContent = '';
    const st = document.createElement('strong');
    st.textContent = 'Focus';
    fields[0].appendChild(st);
    fields[0].appendChild(document.createTextNode(t.directorFocus || ''));
  }
  if (fields[1]) {
    fields[1].textContent = '';
    const st = document.createElement('strong');
    st.textContent = 'Professional credentials';
    fields[1].appendChild(st);
    fields[1].appendChild(document.createTextNode(t.directorCredentials || ''));
  }
  const mailBtn = document.querySelector('.director-copy a[href^="mailto:"]');
  if (mailBtn && t.directorEmail) {
    mailBtn.href = sanitizeLink('mailto:' + t.directorEmail);
    mailBtn.textContent = 'Contact ' + (t.directorName || 'Director').split(/\s+/)[0];
  }
  const staffNote = document.querySelector('.team-note');
  if (staffNote && t.staffNote) {
    staffNote.textContent = '';
    const st = document.createElement('strong');
    st.textContent = 'Staffing and role status: ';
    const body = document.createElement('span');
    body.className = 'rich-content';
    renderRichHtml(body, t.staffNote);
    staffNote.appendChild(st);
    staffNote.appendChild(body);
  }
  setText('.people-cta .eyebrow', t.ctaEyebrow);
  setRich('.people-cta h2', t.ctaHeading);
  setRich('.people-cta p:not(.eyebrow)', t.ctaCopy);
  setText('.people-cta .btn', t.ctaButton);

  if (window.leroneSetDirectorProfile) {
    window.leroneSetDirectorProfile(t);
  }
}

const ALLOWED_CROPS = new Set([
  'crop-road', 'crop-subdivision', 'crop-rental',
  'crop-land', 'crop-architecture', 'crop-construction', 'crop-investment'
]);
const CORE_PROJECT_ORDER = ['road', 'subdivision', 'rental'];

function inferProjectFilter(category) {
  const s = String(category || '').toLowerCase();
  if (s.includes('infra') || s.includes('road')) return 'infrastructure';
  if (s.includes('dev') || s.includes('land') || s.includes('subdiv')) return 'development';
  if (s.includes('arch') || s.includes('rent') || s.includes('build') || s.includes('home')) return 'architecture';
  return 'other';
}

function getTimestampMs(val) {
  if (!val) return 0;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.seconds === 'number') return val.seconds * 1000;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildProjectCard(c) {
  const article = document.createElement('article');
  article.className = 'project';
  article.dataset.category = inferProjectFilter(c.category);

  const photo = document.createElement('div');
  const crop = ALLOWED_CROPS.has(c.crop) ? c.crop : 'crop-road';
  photo.className = 'photo ' + crop;
  photo.setAttribute('role', 'img');
  photo.setAttribute('aria-label', c.title || 'Project concept');
  const fallbackGalleryUrl = Array.isArray(c.gallery) && c.gallery[0]
    ? (typeof c.gallery[0] === 'string' ? c.gallery[0] : c.gallery[0].url)
    : '';
  const cssUrl = safeCssUrl(c.photoUrl || fallbackGalleryUrl);
  if (cssUrl) {
    photo.style.backgroundImage = cssUrl;
    photo.style.backgroundSize = 'cover';
    photo.style.backgroundPosition = 'center';
  }
  article.appendChild(photo);

  const body = document.createElement('div');
  body.className = 'project-body';

  const typeEl = document.createElement('span');
  typeEl.className = 'service-type';
  typeEl.textContent = (c.category || 'Project') + ' · Concept';
  body.appendChild(typeEl);

  const h3 = document.createElement('h3');
  h3.textContent = c.title || 'Untitled project';
  body.appendChild(h3);

  const excerpt = c.summary || stripRichHtml(c.intro || c.body || '');
  if (excerpt) {
    const p = document.createElement('p');
    p.className = 'rich-content';
    const trimmed = excerpt.length > 180 ? `${excerpt.slice(0, 179).trimEnd()}…` : excerpt;
    renderRichHtml(p, trimmed);
    body.appendChild(p);
  }

  const link = document.createElement('a');
  link.className = 'text-btn';
  link.href = 'case-study.html?id=' + encodeURIComponent(c.id || '');
  link.textContent = 'Explore project';
  body.appendChild(link);

  article.appendChild(body);
  return article;
}

function applyProjectCards(casesList) {
  const track = document.querySelector('#projects .projects');
  if (!track || !Array.isArray(casesList) || !casesList.length) return;
  const sorted = [...casesList].sort((a, b) => {
    const ia = CORE_PROJECT_ORDER.indexOf(a.id);
    const ib = CORE_PROJECT_ORDER.indexOf(b.id);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return getTimestampMs(b.updatedAt) - getTimestampMs(a.updatedAt);
  });

  const frag = document.createDocumentFragment();
  sorted.forEach((c) => {
    if (c && c.id) frag.appendChild(buildProjectCard(c));
  });
  track.replaceChildren(frag);

  const activeFilterBtn = document.querySelector('#projects [data-filter][aria-pressed="true"]');
  const activeFilter = activeFilterBtn?.dataset.filter || 'all';
  track.querySelectorAll('.project').forEach((card) => {
    card.hidden = activeFilter !== 'all' && card.dataset.category !== activeFilter;
  });

  window.dispatchEvent(new CustomEvent('lerone:projects-updated'));
}

async function safeGetDoc(db, docPath) {
  try {
    const snap = await getDoc(doc(db, docPath));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    console.warn('[CMS] Read skipped for', docPath, err?.message || err);
    return null;
  }
}

async function safeGetCollection(db, q, colPath) {
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    if (String(err?.message || '').includes('permission')) {
      handleFirestoreError(err, OperationType.LIST, colPath);
    }
    console.warn('[CMS] Collection read skipped for', colPath, err?.message || err);
    return [];
  }
}

async function bootCms() {
  const isHome = !!document.querySelector('.hero');
  const isMarket = !!document.querySelector('#all-listings') || !!document.querySelector('#featured-listings') || !!document.querySelector('#property-detail');
  const isCase = !!document.querySelector('#case-study');
  const isTeam = !!document.querySelector('#internal-roles');

  try {
    const { db } = await getFirebase();
    const tasks = [safeGetDoc(db, 'siteContent/contact')];
    if (isHome) {
      tasks.push(
        safeGetDoc(db, 'siteContent/hero'),
        safeGetDoc(db, 'siteContent/services'),
        safeGetDoc(db, 'siteContent/sections'),
        safeGetCollection(db, query(collection(db, 'transformationStages'), limit(10)), 'transformationStages'),
        safeGetCollection(db, query(collection(db, 'masterplanLots'), limit(20)), 'masterplanLots'),
        safeGetCollection(db, query(collection(db, 'caseStudies'), limit(20)), 'caseStudies')
      );
    }
    if (isMarket) {
      tasks.push(
        safeGetCollection(
          db,
          query(collection(db, 'listings'), where('visibility', '==', 'shown'), limit(50)),
          'listings'
        )
      );
    }
    if (isCase && !isHome) {
      tasks.push(
        safeGetCollection(db, query(collection(db, 'caseStudies'), limit(20)), 'caseStudies')
      );
    }
    if (isTeam) {
      tasks.push(
        safeGetDoc(db, 'siteContent/team'),
        safeGetCollection(db, query(collection(db, 'teamRoles'), limit(30)), 'teamRoles')
      );
    }

    const results = await Promise.all(tasks);
    let idx = 0;
    const contact = results[idx++];
    if (contact) applyContact(contact);

    if (isHome) {
      const hero = results[idx++];
      const services = results[idx++];
      const sections = results[idx++];
      const stages = results[idx++];
      const lots = results[idx++];
      const cases = results[idx++];
      if (hero) applyHero(hero);
      if (services) applyServices(services);
      if (sections) applySections(sections);
      if (stages?.length && window.leroneSetStages) {
        stages.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        window.leroneSetStages(stages);
      }
      if (lots?.length && window.leroneSetLots) {
        window.leroneSetLots(lots);
      }
      if (cases?.length) {
        const map = {};
        cases.forEach((c) => { map[c.id] = c; });
        applyProjectCards(cases);
        if (window.leroneSetCases) window.leroneSetCases(map);
      }
    }

    if (isMarket) {
      const listings = results[idx++];
      if (listings?.length && window.leroneSetListings) {
        window.leroneSetListings(listings);
      }
    }

    if (isCase && !isHome) {
      const cases = results[idx++];
      if (cases?.length && window.leroneSetCases) {
        const map = {};
        cases.forEach((c) => { map[c.id] = c; });
        window.leroneSetCases(map);
      }
    }

    if (isTeam) {
      const team = results[idx++];
      const roles = results[idx++];
      if (team) applyTeam(team);
      if (roles?.length && window.leroneSetTeamRoles) {
        window.leroneSetTeamRoles(roles);
      }
    }

    window.dispatchEvent(new CustomEvent('lerone:cms-updated'));
  } catch (err) {
    console.warn('[CMS] Using bundled default content:', err?.message || err);
  }
}

bootCms();
