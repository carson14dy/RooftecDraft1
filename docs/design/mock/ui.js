/* Rooftec design draft #1: formatting helpers, icons and the office shell shared by the mock screens. */
(function () {
  'use strict';
  const RT = window.RT;
  const TZ = RT.TZ;

  // ---------- formatting (money in cents, squares in hundredths, times in the company zone) ----------
  const money = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sq = (h) => (h / 100).toFixed(2);
  const signedSq = (h) => (h > 0 ? '+' : h < 0 ? '−' : '') + (Math.abs(h) / 100).toFixed(2);
  const pitch = (p) => `${Number.isInteger(p) ? p : p.toFixed(2)}/12`;
  const fmtTime = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
  const time = (t) => fmtTime.format(new Date(t)).replace('AM', 'a.m.').replace('PM', 'p.m.').replace(/ | /g, ' ');
  const fmtDay = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
  const day = (t) => fmtDay.format(new Date(t)).replace(',', '');
  const fmtShort = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
  const short = (t) => fmtShort.format(new Date(t));
  const stamp = (t) => `${short(t)}, ${time(t)}`;
  function dur(ms) {
    const m = Math.round(ms / 60000), dd = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
    return dd ? `${dd} d ${hh} h ${String(mm).padStart(2, '0')} m` : `${hh} h ${String(mm).padStart(2, '0')} m`;  // taste-skill-ignore: minutes in a duration
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- icons: one outline set at 1.5 px ----------
  const P = {
    leads: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    projects: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
    organizer: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1"/>',
    export: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    check: '<path d="m5 12 5 5L20 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    alert: '<path d="M12 3 2 20h20zM12 10v4M12 17.5v.01"/>',
    dash: '<path d="M7 12h10"/>',
    open: '<circle cx="12" cy="12" r="8"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
    retry: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
    signal: '<path d="M4 20v-3M9 20v-7M14 20v-11M19 20V4"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    note: '<path d="M5 4h10l4 4v12H5zM15 4v4h4M8 12h8M8 16h5"/>',
  };
  const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name]}</svg>`;

  // People get a stable initial and a pale tint of their own hue, at least 60 degrees apart.
  const PEOPLE = { 'Carson DeYoung': ['CD', '#e0ecff', '#1e3a8a'], 'Nate Sorensen': ['NS', '#dcfce7', '#14532d'], 'Mateo Ruiz': ['MR', '#fef3c7', '#78350f'] };
  function avatar(name) { const [i, bg, ink] = PEOPLE[name] || [name.split(' ').map((w) => w[0]).join(''), '#f3f4f6', '#374151']; return `<span class="avatar" style="background:${bg};color:${ink}">${i}</span>`; }

  // ---------- the office shell ----------
  function shell({ active, job, where }) {
    const nav = [
      ['leads.html', 'leads', 'Leads', RT.leadCounts.overdue + RT.leadCounts.today],
      ['index.html', 'projects', 'Projects', null],
      ['#', 'map', 'Map', null],
      ['#', 'organizer', 'Organizer', null],
    ];
    const jobs = [
      ['index.html', '1420 Example Ave', 'Held until the windows end', '1420'],
      ['#', '1907 Example Ave', 'Installing today', '1907'],
      ['measurements.html', '2207 Example Ave', 'Quote v1 in draft', '2207'],
    ];
    const sb = document.getElementById('sidebar');
    sb.innerHTML = `
      <a class="brand" href="index.html" aria-label="Rooftec home"><img src="../logo/rooftec-lockup-light.svg" alt="Rooftec" width="97" height="28"></a>
      <button class="scope" type="button" aria-label="Company: DeYoung Roofing"><span><small>Company</small><b>DeYoung Roofing</b></span>${icon('down', 'sm')}</button>
      ${nav.map(([href, ic, label, count]) => `<a class="nav-item" href="${href}"${active === ic ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${count ? `<span class="count" aria-label="${count} due today or overdue">${count}</span>` : ''}</a>`).join('')}
      <div class="group-label">Open jobs</div>
      ${jobs.map(([href, a, s, id]) => `<a class="job-link" href="${href}"${job === id ? ' aria-current="page"' : ''}><b>${a}</b><span>${s}</span></a>`).join('')}
      <div class="bottom">
        <a class="nav-item" href="#">${icon('export')}<span>Export records</span></a>
        <a class="nav-item" href="#">${icon('settings')}<span>Settings</span></a>
        <div class="user">${avatar('Carson DeYoung')}<span><b>Carson DeYoung</b><small>Owner/Admin</small></span></div>
      </div>`;
    const tb = document.getElementById('topbar');
    tb.innerHTML = `
      <button class="icon-btn plain" type="button" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false" id="menu-btn">${icon('menu')}</button>
      <img src="../logo/rooftec-icon-light.svg" alt="" width="28" height="28">
      <span class="where">${esc(where)}</span>`;
    const btn = document.getElementById('menu-btn');
    btn.addEventListener('click', () => { const open = sb.classList.toggle('open'); btn.setAttribute('aria-expanded', String(open)); });
  }

  function projectTabs(current, links) {
    const tabs = ['Overview', 'Roof history', 'Measurements', 'Quote', 'Agreement', 'Money', 'Photos', 'Crew'];
    return `<nav class="tabs" aria-label="Project">${tabs.map((t) => {
      if (t === current) return `<a href="#" aria-current="page">${t}</a>`;
      return links[t] ? `<a href="${links[t]}">${t}</a>` : `<span aria-disabled="true">${t}</span>`;
    }).join('')}</nav>`;
  }

  window.UI = { money, sq, signedSq, pitch, time, day, short, stamp, dur, esc, icon, avatar, shell, projectTabs };
})();
