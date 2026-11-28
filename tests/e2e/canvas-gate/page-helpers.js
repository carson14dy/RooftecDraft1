// The canvas checks' in-page helpers (A3; plan 1.5, gate 2), injected into every page the canvas gate opens
// (canvas-gate.spec.ts, as an init script). The same helpers the canvas build checked all 28 artboards with, now pointed
// at the app: visibility, accessible names, the controls on screen, the open popups ("surfaces"), a snapshot of the page
// for "did this press change anything", the text a person can read or hear, and the measurements for checks 3 to 6.
// Plain browser JavaScript, not type-checked; it defines window.__ck and nothing else.
(function () {
  window.__ck = {
    vis(e) { const r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; for (let a = e; a; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 && a !== e) return false; } return true; },
    name(e) {
      let n = e.getAttribute('aria-label'); if (n && n.trim()) return n.trim();
      const lb = e.getAttribute('aria-labelledby'); if (lb) { const t = lb.split(/\s+/).map((id) => { const x = document.getElementById(id); return x ? x.textContent : ''; }).join(' ').trim(); if (t) return t; }
      if (e.labels && e.labels.length) { const t = [...e.labels].map((x) => x.textContent).join(' ').trim(); if (t) return t; }
      const t = (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' '); if (t) return t;
      if (e.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(e.type) && e.value) return e.value;
      const img = e.querySelector && e.querySelector('img[alt]'); if (img && img.alt.trim()) return img.alt.trim();
      return (e.getAttribute('title') || '').trim();
    },
    key(e) { return e.tagName.toLowerCase() + '|' + (e.getAttribute('role') || '') + '|' + this.name(e).slice(0, 80); },
    controls(sel) {
      const seen = new Set(), out = [], occ = {};
      document.querySelectorAll(sel).forEach((e) => {
        if (seen.has(e) || !this.vis(e)) return; seen.add(e);
        if (e.getAttribute('role') === 'region' || e.getAttribute('role') === 'tabpanel') return; // a keyboard-scrollable region is not a control
        const k = this.key(e); const o = occ[k] || 0; occ[k] = o + 1;
        const cur = e.getAttribute('aria-current');
        out.push({ k, o, name: this.name(e).slice(0, 80), tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', type: e.type || '', href: e.getAttribute('href') || '',
          disabled: !!e.disabled || e.getAttribute('aria-disabled') === 'true', exempt: e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-selected') === 'true' || (cur !== null && cur !== 'false'),
          shell: !!e.closest('header, #sv-side, .sv-foot, aside.sv-rail, .sh-vab'), popup: (e.getAttribute('aria-haspopup') || 'false') !== 'false', combo: e.getAttribute('role') === 'combobox',
          inSurf: !!e.closest('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[aria-modal=true],dialog[open]') });
      });
      return out;
    },
    find(c, sel) {
      const occ = {};
      for (const e of document.querySelectorAll(sel)) { if (!this.vis(e) || e.getAttribute('role') === 'region' || e.getAttribute('role') === 'tabpanel') continue; const k = this.key(e); const o = occ[k] || 0; occ[k] = o + 1; if (k === c.k && o === c.o) return e; }
      return null;
    },
    // A surface is named by its label, its id, or else its role (or aria-modal) plus its first heading, so a page dialog without id still reads as new.
    sname(e) {
      const n = e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => { const x = id && document.getElementById(id); return x ? x.textContent.trim() : ''; }).join(' ').trim() || e.id; if (n) return n;
      const h = e.querySelector('h1,h2,h3,h4,[role=heading]'); return (e.getAttribute('role') || (e.tagName === 'DIALOG' ? 'dialog' : 'modal')) + ':' + (h ? h.textContent.trim().replace(/\s+/g, ' ').slice(0, 60) : '');
    },
    surfaces() { return [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[aria-modal=true],dialog[open]')].filter((e) => this.vis(e)); },
    snap() {
      const root = document.getElementById('dc-root') || document.body;
      let scroll = (document.scrollingElement || document.documentElement).scrollTop;
      document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) scroll += e.scrollTop; });
      const form = [...document.querySelectorAll('input,select,textarea')].map((e) => (e.type === 'checkbox' || e.type === 'radio' ? (e.checked ? '1' : '0') : e.value)).join('|');
      return { html: root.innerHTML.replace(/\sstyle="[^"]*"/g, '').replace(/\sdata-lift="[^"]*"/g, '') + '\u0000' + form, scroll, url: location.href,
        aria: [...document.querySelectorAll('[aria-expanded],[aria-pressed],[aria-selected],[aria-checked],[aria-current]')].map((e) => ['aria-expanded', 'aria-pressed', 'aria-selected', 'aria-checked', 'aria-current'].map((a) => e.getAttribute(a) || '').join('')).join(','),
        surf: this.surfaces().map((e) => this.sname(e)).join('|') };
    },
    texts() {
      const out = new Set();
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName)) continue;
        const t = n.textContent.replace(/\s+/g, ' ').trim(); if (!t) continue;
        let shown = true; for (let a = p; a; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.display === 'none' || cs.visibility === 'hidden') { shown = false; break; } }
        if (shown) out.add(t);
      }
      document.querySelectorAll('[aria-label],[title],[alt],[placeholder],input[value],button[value],option[value]').forEach((e) => ['aria-label', 'title', 'alt', 'placeholder', 'value'].forEach((a) => { const v = e.getAttribute(a); if (v && v.trim()) out.add(v.trim()); }));
      if (document.title) out.add(document.title);
      return [...out];
    },
    hashLinks() { return [...document.querySelectorAll('a[href="#"]')].map((a) => this.name(a) || a.outerHTML.slice(0, 60)); },
    measure(touch) {
      // Colors come as rgb(a) or as color(display-p3 r g b / a) (the stage colors); both read as [r, g, b, a] with r, g, b in 0 to 255.
      const parse = (c) => { const p3 = /color\(display-p3\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?/.exec(c); if (p3) return [p3[1] * 255, p3[2] * 255, p3[3] * 255, p3[4] === undefined ? 1 : +p3[4]];
        const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
      const lum = (c) => { const m = parse(c); if (!m) return null; const [r, g, b] = m.slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      // The first opaque background up the tree; a gradient or picture met first means the background cannot be measured (null: skipped).
      const bgOf = (el) => { while (el) { const cs = getComputedStyle(el), m = parse(cs.backgroundColor); if (m && m[3] > 0.9) return cs.backgroundColor; if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; el = el.parentElement; } return 'rgb(255,255,255)'; };
      const inter = [...document.querySelectorAll('a[href],button,select,input,textarea,[role=button],[tabindex]:not([tabindex="-1"])')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
      const min = touch ? 44 : 24;
      const small = inter.filter((e) => { const r = e.getBoundingClientRect(); return r.width < min - 0.5 || r.height < min - 0.5; }).map((e) => { const r = e.getBoundingClientRect(); return (this.name(e) || e.tagName).slice(0, 40) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); });
      const named = [...document.querySelectorAll('button,a[href],[role=button],[role=tab],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=switch],[role=checkbox],[role=option],input,select,textarea,summary,[tabindex="0"]')].filter((e) => this.vis(e) && !(e.tagName === 'INPUT' && e.type === 'hidden'));
      const unnamed = named.filter((e) => !this.name(e)).map((e) => e.outerHTML.slice(0, 90));
      const bad = [], seen = new Set();
      document.querySelectorAll('body *').forEach((el) => {
        const t = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' '); if (!t) return;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
        if (el.closest('[aria-hidden="true"]') && el.closest('svg')) return;
        const bg = bgOf(el); if (bg === null) return;
        const L1 = lum(cs.color), L2 = lum(bg); if (L1 == null || L2 == null) return;
        const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), fs = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
        const need = fs >= 24 || (fs >= 18.66 && bold) ? 3 : 4.5;
        if (cr < need) { const k = t.slice(0, 30) + '|' + cs.color; if (!seen.has(k)) { seen.add(k); bad.push(t.slice(0, 30) + ' ' + cs.color + ' on ' + bg + ' ' + fs + 'px ' + cr.toFixed(2)); } }
      });
      let overflow = document.documentElement.scrollWidth > innerWidth + 1 ? document.documentElement.scrollWidth + ' > ' + innerWidth : '';
      // Inner sideways scrollers (wide tables, strips) are scrolled to their end too; the page must still not scroll sideways.
      const inner = [...document.querySelectorAll('body *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1 && this.vis(e));
      if (!overflow && inner.length) {
        const x0 = inner.map((e) => e.scrollLeft); inner.forEach((e) => { e.scrollLeft = e.scrollWidth; });
        return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
          const w = document.documentElement.scrollWidth;
          if (w > innerWidth + 1) overflow = w + ' > ' + innerWidth + ' with ' + inner.length + ' inner scrollers at their end';
          inner.forEach((e, i) => { e.scrollLeft = x0[i]; });
          done({ small, unnamed, lowContrast: bad, overflow, inner: inner.length });
        })));
      }
      return { small, unnamed, lowContrast: bad, overflow, inner: inner.length };
    }
  };})();
