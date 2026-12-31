import { renderRichHtml, sanitizeLink, sanitizeRichHtml } from './cms-defaults.js';

const instances = new WeakMap();

function saveSelection(container) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  return container.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
}

function restoreSelection(range) {
  if (!range) return;
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

function insertSafeHtmlAtCursor(html) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const temp = document.createElement('div');
  renderRichHtml(temp, html);
  const frag = document.createDocumentFragment();
  let last = null;
  while (temp.firstChild) {
    last = frag.appendChild(temp.firstChild);
  }
  range.insertNode(frag);
  if (last) {
    range.setStartAfter(last);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

export function enhanceWysiwyg(textarea, options = {}) {
  if (!textarea || textarea.dataset.wysiwyg === '1') {
    if (textarea) syncWysiwyg(textarea);
    return instances.get(textarea) || null;
  }

  const maxLen = Number(options.maxLength || textarea.getAttribute('maxlength') || 1000);
  const compact = Boolean(options.compact);
  const placeholder = options.placeholder || textarea.getAttribute('placeholder') || 'Start writing…';

  textarea.dataset.wysiwyg = '1';
  textarea.classList.add('wysiwyg-source');
  textarea.hidden = true;
  if (textarea.hasAttribute('required')) {
    textarea.dataset.wysiwygRequired = '1';
    textarea.removeAttribute('required');
  }

  const wrap = document.createElement('div');
  wrap.className = 'wysiwyg-wrap';

  const head = document.createElement('div');
  head.className = 'wysiwyg-head';

  const toolbar = document.createElement('div');
  toolbar.className = 'wysiwyg-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Rich text formatting');

  const controls = compact
    ? [
        { cmd: 'bold', label: 'B', title: 'Bold', style: 'font-weight:800;' },
        { cmd: 'italic', label: 'I', title: 'Italic', style: 'font-style:italic;' },
        { cmd: 'underline', label: 'U', title: 'Underline', style: 'text-decoration:underline;' },
        { sep: true },
        { action: 'br', label: '↵ Break', title: 'Insert line break' },
        { action: 'link', label: 'Link', title: 'Insert or edit link' },
        { cmd: 'removeFormat', label: 'Clear', title: 'Remove formatting' }
      ]
    : [
        { cmd: 'bold', label: 'B', title: 'Bold', style: 'font-weight:800;' },
        { cmd: 'italic', label: 'I', title: 'Italic', style: 'font-style:italic;' },
        { cmd: 'underline', label: 'U', title: 'Underline', style: 'text-decoration:underline;' },
        { cmd: 'strikeThrough', label: 'S', title: 'Strikethrough', style: 'text-decoration:line-through;' },
        { sep: true },
        { block: 'P', label: 'P', title: 'Paragraph' },
        { block: 'H2', label: 'H2', title: 'Heading 2' },
        { block: 'H3', label: 'H3', title: 'Heading 3' },
        { sep: true },
        { cmd: 'insertUnorderedList', label: '• List', title: 'Bullet list' },
        { cmd: 'insertOrderedList', label: '1. List', title: 'Numbered list' },
        { block: 'BLOCKQUOTE', label: '❝', title: 'Quote' },
        { sep: true },
        { action: 'link', label: 'Link', title: 'Insert or edit link' },
        { cmd: 'removeFormat', label: 'Clear', title: 'Remove formatting' }
      ];

  const cmdButtons = [];
  controls.forEach((c) => {
    if (c.sep) {
      const sep = document.createElement('span');
      sep.className = 'wysiwyg-sep';
      sep.setAttribute('aria-hidden', 'true');
      toolbar.appendChild(sep);
      return;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wysiwyg-btn';
    btn.textContent = c.label;
    btn.title = c.title;
    if (c.style) btn.setAttribute('style', c.style);
    if (c.cmd) {
      btn.dataset.cmd = c.cmd;
      cmdButtons.push(btn);
    }
    if (c.block) btn.dataset.block = c.block;
    if (c.action) btn.dataset.action = c.action;
    toolbar.appendChild(btn);
  });

  const tabs = document.createElement('div');
  tabs.className = 'wysiwyg-tabs';
  const btnVisual = document.createElement('button');
  btnVisual.type = 'button';
  btnVisual.textContent = 'Visual';
  btnVisual.setAttribute('aria-pressed', 'true');
  const btnHtml = document.createElement('button');
  btnHtml.type = 'button';
  btnHtml.textContent = 'HTML';
  btnHtml.setAttribute('aria-pressed', 'false');
  tabs.append(btnVisual, btnHtml);

  head.append(toolbar, tabs);

  // Inline link bar (avoids window.prompt)
  const linkBar = document.createElement('div');
  linkBar.className = 'wysiwyg-link-bar';
  linkBar.hidden = true;
  const linkInput = document.createElement('input');
  linkInput.type = 'text';
  linkInput.placeholder = 'https://example.com or properties.html';
  const linkApply = document.createElement('button');
  linkApply.type = 'button';
  linkApply.className = 'wp-btn wp-btn-sm wp-btn-primary';
  linkApply.textContent = 'Apply link';
  const linkRemove = document.createElement('button');
  linkRemove.type = 'button';
  linkRemove.className = 'wp-btn wp-btn-sm';
  linkRemove.textContent = 'Unlink';
  const linkCancel = document.createElement('button');
  linkCancel.type = 'button';
  linkCancel.className = 'wp-btn wp-btn-sm';
  linkCancel.textContent = 'Cancel';
  const linkError = document.createElement('small');
  linkError.style.color = '#a33219';
  linkError.style.width = '100%';
  linkError.hidden = true;
  linkBar.append(linkInput, linkApply, linkRemove, linkCancel, linkError);

  const isPost = options.size === 'post' || textarea.dataset.wysiwygSize === 'post';
  if (isPost) textarea.classList.add('is-post');

  // Visual editable surface
  const surface = document.createElement('div');
  surface.className = isPost
    ? 'wysiwyg-surface is-post'
    : compact
      ? 'wysiwyg-surface is-compact'
      : 'wysiwyg-surface';
  surface.contentEditable = 'true';
  surface.setAttribute('role', 'textbox');
  surface.setAttribute('aria-multiline', 'true');
  surface.dataset.placeholder = placeholder;

  // Footer with live character counter
  const footer = document.createElement('div');
  footer.className = 'wysiwyg-footer';
  const hint = document.createElement('span');
  hint.textContent = 'Visual WYSIWYG editor · safe HTML';
  const counter = document.createElement('span');
  footer.append(hint, counter);

  // Insert wrapper around textarea
  textarea.parentNode.insertBefore(wrap, textarea);
  wrap.append(head, linkBar, surface, textarea, footer);

  let mode = 'visual';
  let savedRange = null;

  function updateCounter() {
    const len = (textarea.value || '').length;
    counter.textContent = `${len} / ${maxLen} chars`;
    counter.className = len > maxLen ? 'is-over' : len >= maxLen * 0.85 ? 'is-near' : '';
  }

  function updateActiveStates() {
    if (mode !== 'visual') return;
    cmdButtons.forEach((btn) => {
      try {
        btn.classList.toggle('is-active', document.queryCommandState(btn.dataset.cmd));
      } catch {
        btn.classList.remove('is-active');
      }
    });
  }

  function syncToTextarea() {
    if (mode === 'visual') {
      const cleaned = sanitizeRichHtml(surface.innerHTML);
      textarea.value = cleaned;
    } else {
      textarea.value = sanitizeRichHtml(textarea.value);
    }
    updateCounter();
  }

  function syncFromTextarea() {
    renderRichHtml(surface, textarea.value || '');
    textarea.value = sanitizeRichHtml(textarea.value || '');
    updateCounter();
  }

  function setMode(nextMode) {
    if (nextMode === mode) return;
    linkBar.hidden = true;
    linkError.hidden = true;
    if (nextMode === 'html') {
      textarea.value = sanitizeRichHtml(surface.innerHTML);
      surface.hidden = true;
      textarea.hidden = false;
      toolbar.style.opacity = '0.45';
      toolbar.style.pointerEvents = 'none';
      textarea.focus();
    } else {
      const clean = sanitizeRichHtml(textarea.value);
      textarea.value = clean;
      renderRichHtml(surface, clean);
      textarea.hidden = true;
      surface.hidden = false;
      toolbar.style.opacity = '';
      toolbar.style.pointerEvents = '';
      surface.focus();
    }
    mode = nextMode;
    btnVisual.setAttribute('aria-pressed', mode === 'visual' ? 'true' : 'false');
    btnHtml.setAttribute('aria-pressed', mode === 'html' ? 'true' : 'false');
    updateCounter();
  }

  // Toolbar actions
  toolbar.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });

  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || mode !== 'visual') return;
    surface.focus();
    if (btn.dataset.cmd) {
      document.execCommand(btn.dataset.cmd, false, null);
      syncToTextarea();
      updateActiveStates();
      return;
    }
    if (btn.dataset.block) {
      document.execCommand('formatBlock', false, btn.dataset.block);
      syncToTextarea();
      updateActiveStates();
      return;
    }
    if (btn.dataset.action === 'br') {
      insertSafeHtmlAtCursor('<br>');
      syncToTextarea();
      return;
    }
    if (btn.dataset.action === 'link') {
      savedRange = saveSelection(surface);
      linkError.hidden = true;
      linkInput.value = 'https://';
      linkBar.hidden = false;
      linkInput.focus();
      linkInput.select();
    }
  });

  linkApply.addEventListener('click', () => {
    const safeUrl = sanitizeLink(linkInput.value);
    if (!safeUrl) {
      linkError.textContent = 'Enter a valid https://, mailto:, or relative URL.';
      linkError.hidden = false;
      return;
    }
    linkBar.hidden = true;
    linkError.hidden = true;
    surface.focus();
    restoreSelection(savedRange);
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      const a = document.createElement('a');
      a.href = safeUrl;
      a.textContent = safeUrl;
      insertSafeHtmlAtCursor(a.outerHTML);
    } else {
      document.execCommand('createLink', false, safeUrl);
    }
    syncToTextarea();
  });

  linkRemove.addEventListener('click', () => {
    linkBar.hidden = true;
    linkError.hidden = true;
    surface.focus();
    restoreSelection(savedRange);
    document.execCommand('unlink', false, null);
    syncToTextarea();
  });

  linkCancel.addEventListener('click', () => {
    linkBar.hidden = true;
    linkError.hidden = true;
    surface.focus();
    restoreSelection(savedRange);
  });

  btnVisual.addEventListener('click', () => setMode('visual'));
  btnHtml.addEventListener('click', () => setMode('html'));

  surface.addEventListener('input', () => {
    const cleaned = sanitizeRichHtml(surface.innerHTML);
    textarea.value = cleaned;
    updateCounter();
  });

  surface.addEventListener('blur', () => {
    syncToTextarea();
  });

  surface.addEventListener('keyup', updateActiveStates);
  surface.addEventListener('mouseup', updateActiveStates);

  surface.addEventListener('paste', (e) => {
    e.preventDefault();
    const html = e.clipboardData?.getData('text/html');
    const text = e.clipboardData?.getData('text/plain') || '';
    if (html) {
      insertSafeHtmlAtCursor(sanitizeRichHtml(html));
    } else {
      insertSafeHtmlAtCursor(sanitizeRichHtml(text));
    }
    syncToTextarea();
  });

  textarea.addEventListener('input', updateCounter);
  textarea.addEventListener('blur', () => {
    textarea.value = sanitizeRichHtml(textarea.value);
    updateCounter();
  });

  // Initial render
  syncFromTextarea();

  const api = { syncFromTextarea, syncToTextarea, setMode, surface };
  instances.set(textarea, api);
  return api;
}

export function syncWysiwyg(textarea) {
  const api = instances.get(textarea);
  if (api) api.syncFromTextarea();
}

export function syncAllWysiwygToTextareas(root = document) {
  root.querySelectorAll('textarea[data-wysiwyg="1"]').forEach((ta) => {
    const api = instances.get(ta);
    if (api) api.syncToTextarea();
  });
}

export function enhanceAllWysiwyg(root = document) {
  root.querySelectorAll('textarea[data-wysiwyg-init]').forEach((ta) => {
    enhanceWysiwyg(ta, { compact: ta.dataset.wysiwygInit === 'compact' });
  });
}
