const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let me = null, timer, toastTimer;

async function api(url, body, raw) {
  const opt = body === undefined ? {} : { method: 'POST', body: raw ? body : JSON.stringify(body),
    headers: { 'Content-Type': raw ? body.type : 'application/json' } };
  const r = await fetch('/api/' + url, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function toast(msg) {
  $('#toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').textContent = '', 4000);
}
const field = (label, name, value = '', type = 'text', extra = 'required') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const chips = (list, cls = '') => String(list).split(',').map(s => s.trim()).filter(Boolean)
  .map(s => `<span class="chip ${cls}">${esc(s)}</span>`).join('') || '<em>Not added yet</em>';
const button = (label, act, id, cls = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
const empty = msg => `<p>${msg}</p>`;

function studentCard(u) {
  const skills = u.teach.split(',').map(s => s.trim()).filter(Boolean);
  return `<article class="card">
    <img class="avatar" src="/api/avatar/${u.id}" alt="" onerror="this.style.visibility='hidden'">
    <h3>${esc(u.name)}</h3><div>${esc([u.dept, u.year && 'Year ' + u.year, u.college].filter(Boolean).join(', '))}</div>
    <p>${esc(u.bio)}</p><div>Teaches: ${chips(u.teach)}</div><div>Wants to learn: ${chips(u.learn, 'learn')}</div>
    ${skills.length ? `<form data-form="request"><input type="hidden" name="to" value="${u.id}">
      <label>Skill<select name="skill">${skills.map(s => `<option>${esc(s)}</option>`).join('')}</select></label>
      <input name="note" placeholder="Message to mentor (optional)" aria-label="Message to mentor"><button>Send request</button></form>` : '<p></p>'}
    <a class="btn" href="#chat/${u.id}">Message</a> ${button('Report', 'report', u.id, 'alt')}</article>`;
}

const views = {
  async find() {
    return `<h1>Find a student mentor</h1><form class="narrow" data-form="search">
      ${field('Skill', 'q', '', 'search', 'placeholder="C programming"')}
      <label>Look in<select name="in"><option value="teach">Skills they teach</option><option value="learn">Skills they want to learn</option><option value="">Both</option></select></label>
      ${field('Department', 'dept', '', 'text', '')}<button>Search</button></form>
      <div class="grid" id="results">${(await api('students')).map(studentCard).join('') || empty('No other students yet. Invite a classmate to register.')}</div>`;
  },
  async profile() {
    return `<h1>My profile</h1><img class="avatar" src="/api/avatar/${me.id}?${Date.now()}" alt="Your picture" onerror="this.style.visibility='hidden'">
      <form class="narrow" data-form="avatar">${field('Profile picture (PNG or JPG, up to 1 MB)', 'file', '', 'file', 'accept="image/png,image/jpeg" required')}<button>Upload picture</button></form>
      <form class="narrow" data-form="profile">${field('Name', 'name', me.name)}${field('College', 'college', me.college, 'text', '')}
      ${field('Department', 'dept', me.dept, 'text', '')}${field('Year of study', 'year', me.year, 'text', '')}
      ${field('Skills you can teach (comma separated)', 'teach', me.teach, 'text', '')}${field('Skills you want to learn (comma separated)', 'learn', me.learn, 'text', '')}
      <label>Short introduction<textarea name="bio" rows="3">${esc(me.bio)}</textarea></label><button>Save profile</button></form>
      <h2>Change password</h2><form class="narrow" data-form="password">${field('Current password', 'current', '', 'password')}
      ${field('New password', 'password', '', 'password', 'minlength="8" required')}<button>Change password</button></form>`;
  },
  async requests() {
    const list = await api('requests');
    return '<h1>Learning requests</h1>' + ['pending', 'accepted', 'rejected'].map(s => `<h2>${s[0].toUpperCase() + s.slice(1)}</h2><div class="grid">${
      list.filter(r => r.status === s).map(r => {
        const incoming = r.to_id === me.id;
        return `<div class="card"><h3>${esc(r.skill)}</h3>${incoming ? 'From ' + esc(r.from_name) : 'To ' + esc(r.to_name)}<p>${esc(r.note)}</p>
          ${incoming && s === 'pending' ? button('Accept', 'accept', r.id) + ' ' + button('Reject', 'reject', r.id, 'alt') : ''}
          <a href="#chat/${incoming ? r.from_id : r.to_id}">Message</a></div>`;
      }).join('') || empty('None')}</div>`).join('');
  },
  async notes() {
    const list = await api('materials');
    return `<h1>Study materials</h1><form class="narrow" data-form="upload">${field('Title', 'title')}
      ${field('PDF file (up to 5 MB)', 'file', '', 'file', 'accept="application/pdf" required')}<button>Upload PDF</button></form>
      <div class="grid">${list.map(m => `<div class="card"><h3>${esc(m.title)}</h3>${esc(m.filename)}<p>Uploaded by ${esc(m.name)}</p>
        <a class="btn" href="/api/materials/${m.id}/download">Download</a>
        ${m.user_id === me.id || me.role === 'admin' ? button('Delete', 'delFile', m.id, 'alt') : ''}</div>`).join('') || empty('No files yet. Upload the first one.')}</div>`;
  },
  async chat(id) {
    const chats = await api('chats');
    let html = `<h1>Messages</h1><p>${chats.map(c => `<a class="chip" href="#chat/${c.id}">${esc(c.name)}</a>`).join('') || 'Start a chat from Find students.'}</p>`;
    if (id) {
      html += `<div class="msgs" id="msgs"></div><form data-form="message"><input type="hidden" name="to" value="${Number(id)}">
        <input name="body" placeholder="Write a message" aria-label="Message" autocomplete="off" required maxlength="1000"><button>Send</button></form>`;
      setTimeout(() => { loadMessages(id); timer = setInterval(() => loadMessages(id), 4000); });
    }
    return html;
  },
  async groups() {
    const list = await api('groups');
    return `<h1>Study groups</h1><form class="narrow" data-form="group">${field('Group name', 'name')}${field('Subject', 'subject')}
      ${field('Description', 'descr', '', 'text', '')}<button>Create group</button></form><div class="grid">${list.map(g => `<div class="card">
      <h3>${esc(g.name)}</h3><span class="chip">${esc(g.subject)}</span><p>${esc(g.descr)}</p><p>${g.size} member(s): ${esc(g.names)}</p>
      ${button(g.joined ? 'Leave group' : 'Join group', 'join', g.id)}
      ${me.role === 'admin' ? button('Delete', 'delGroup', g.id, 'alt') : ''}</div>`).join('') || empty('No groups yet. Create one.')}</div>`;
  },
  async progress() {
    const list = await api('progress'), done = list.filter(p => p.done);
    return `<h1>Learning progress</h1><p>${done.length} of ${list.length} sessions completed, ${done.reduce((a, p) => a + p.hours, 0)} hours.</p>
      <progress value="${done.length}" max="${list.length || 1}"></progress>
      <form class="narrow" data-form="progress">${field('Activity', 'title')}${field('Hours', 'hours', '1', 'number', 'min="0.25" max="24" step="0.25" required')}<button>Add session</button></form>
      <div class="grid">${list.map(p => `<div class="card"><h3>${esc(p.title)}</h3><p>${p.hours} hour(s), added ${esc(p.created.slice(0, 10))}</p>
      ${button(p.done ? 'Completed (undo)' : 'Mark completed', 'done', p.id, p.done ? 'alt' : '')}</div>`).join('')}</div>`;
  },
  async admin() {
    const d = await api('admin');
    return `<h1>Admin dashboard</h1><h2>Reports</h2><div class="grid">${d.reports.map(r => `<div class="card"><h3>${esc(r.target)}</h3>
      Reported by ${esc(r.reporter)}<p>${esc(r.reason)}</p>${button('Dismiss', 'dismiss', r.id)}</div>`).join('') || empty('No open reports.')}</div>
      <h2>Students (${d.users.length})</h2><div class="grid">${d.users.map(u => `<div class="card"><h3>${esc(u.name)}</h3>${esc(u.email)}<p>${u.blocked ? 'Blocked' : esc(u.role)}</p>
      ${u.role === 'admin' ? '' : button(u.blocked ? 'Unblock' : 'Block', 'block', u.id) + ' ' + button('Reset password', 'reset', u.id, 'alt')}</div>`).join('')}</div>
      <p>Remove files on the Notes page and groups on the Groups page.</p>`;
  },
  async login() {
    return `<h1>Teach what you know. Learn what you don’t.</h1><div class="grid">
      <form class="card" data-form="login"><h2>Log in</h2>${field('Email', 'email', '', 'email')}${field('Password', 'password', '', 'password')}<button>Log in</button>
      <small>Forgot your password? Ask your SkillBridge admin for a temporary one.</small></form>
      <form class="card" data-form="register"><h2>Create account</h2>${field('Name', 'name')}${field('Email', 'email', '', 'email')}
      ${field('Password (8 or more characters)', 'password', '', 'password', 'minlength="8" required')}<button>Create account</button></form></div>`;
  }
};

async function loadMessages(id) {
  try {
    const list = await api('messages/' + Number(id)), box = $('#msgs');
    if (!box || box.childElementCount === list.length) return;
    box.innerHTML = list.map(m => `<div class="msg ${m.from_id === me.id ? 'mine' : ''}">${esc(m.body)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  } catch (e) { toast(e.message); }
}

async function render() {
  clearInterval(timer);
  me = await api('me').catch(() => null);
  let [page, id] = location.hash.slice(1).split('/');
  if (!me) page = 'login';
  else if (!views[page] || page === 'login' || (page === 'admin' && me.role !== 'admin')) page = 'find';
  const links = { find: 'Find students', requests: 'Requests', notes: 'Notes', chat: 'Messages', groups: 'Groups', progress: 'Progress', profile: 'Profile' };
  if (me?.role === 'admin') links.admin = 'Admin';
  $('#nav').innerHTML = me ? Object.entries(links).map(([k, v]) => `<a href="#${k}" class="${k === page ? 'on' : ''}">${v}</a>`).join('')
    + button('Log out', 'logout', 0, 'alt') : '';
  try { $('#main').innerHTML = await views[page](id); } catch (e) { toast(e.message); }
}

document.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, kind = form.dataset.form, d = Object.fromEntries(new FormData(form));
  try {
    if (kind === 'search') {
      const found = await api('students?' + new URLSearchParams(d));
      $('#results').innerHTML = found.map(studentCard).join('') || empty('No students match. Try a shorter skill name.');
      return;
    }
    if (kind === 'message') {
      await api('messages/' + d.to, { body: d.body });
      form.elements.body.value = '';
      return loadMessages(d.to);
    }
    if (kind === 'upload') await api('materials?' + new URLSearchParams({ title: d.title, filename: d.file.name }), d.file, true);
    else if (kind === 'avatar') await api('avatar', d.file, true);
    else await api({ login: 'login', register: 'register', profile: 'me', password: 'password', request: 'requests', group: 'groups', progress: 'progress' }[kind], d);
    toast({ login: 'Logged in', register: 'Account created', request: 'Request sent' }[kind] || 'Saved');
    if (kind === 'register') location.hash = 'profile';
    if (kind !== 'request') render();
  } catch (err) { toast(err.message); }
});

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  const actions = {
    logout: () => api('logout', {}),
    accept: () => api('requests/' + id, { status: 'accepted' }),
    reject: () => api('requests/' + id, { status: 'rejected' }),
    delFile: () => confirm('Delete this file?') && api(`materials/${id}/delete`, {}),
    delGroup: () => confirm('Delete this group?') && api(`admin/groups/${id}/delete`, {}),
    join: () => api(`groups/${id}/toggle`, {}),
    done: () => api(`progress/${id}/toggle`, {}),
    block: () => api(`admin/users/${id}/block`, {}),
    dismiss: () => api(`admin/reports/${id}/dismiss`, {}),
    reset: async () => confirm('Reset this password?') && prompt('Temporary password. Copy it now:', (await api(`admin/users/${id}/reset`, {})).password),
    report: async () => {
      const reason = prompt('Why are you reporting this student?');
      if (reason) { await api('report', { id, reason }); toast('Report sent'); }
    }
  };
  try { await actions[act](); if (act !== 'report') render(); } catch (err) { toast(err.message); }
});
window.addEventListener('hashchange', render);
render();
