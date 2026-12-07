(function () {
  'use strict';

  const API_BASE = './api.php';

  let db = {
    meta: {},
    teams: [],
    baseStandings: [],
    matches: [],
    favoriteTeamIds: []
  };

  let state = {
    tab: 'livescore',
    statusFilter: 'all',
    matchdayFilter: '',
    search: '',
    selectedSquadTeamId: 1,
    squadPosFilter: 'all',
    squadSearch: '',
    isAdmin: false,
    editingMatchId: null,
    selectedMatchId: null,
    pendingDeleteId: null
  };

  function applyTheme(isDarkMode) {
    document.body.classList.toggle('light-mode', !isDarkMode);
    const tombolTema = document.getElementById('btn-tema');
    if (tombolTema) {
      tombolTema.textContent = isDarkMode
        ? "Mode Terang (Tekan 'D')"
        : "Mode Gelap (Tekan 'D')";
    }
  }

  function initTheme() {
    const savedTheme = localStorage.getItem('darkMode');
    const isDarkMode = savedTheme !== 'disabled';
    applyTheme(isDarkMode);
  }

  function toggleDarkMode() {
    const isCurrentlyLight = document.body.classList.contains('light-mode');
    const nextDarkMode = isCurrentlyLight;
    applyTheme(nextDarkMode);
    localStorage.setItem('darkMode', nextDarkMode ? 'enabled' : 'disabled');
  }

  async function apiRequest(query, options) {
    const opts = Object.assign({
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json' }
    }, options || {});

    if (opts.body && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(`${API_BASE}?${query}`, opts);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return json;
  }

  function showToast(message, isError) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', Boolean(isError));
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.remove('show');
    }, 3000);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getTeam(id) {
    return db.teams.find(t => Number(t.id) === Number(id)) || {
      id,
      name: 'Klub Tidak Dikenal',
      shortName: 'Unknown',
      tla: 'UNK',
      color: '#475569',
      stadium: '-',
      logo: ''
    };
  }

  function renderLogoImg(team, sizeCls) {
    const cls = sizeCls ? `club-logo ${sizeCls}` : 'club-logo';
    if (team.logo) {
      return `<img class="${cls}" src="${escapeHtml(team.logo)}" alt="Logo ${escapeHtml(team.shortName)}" loading="lazy">`;
    }
    return `<span class="badge badge-ft">${escapeHtml(team.tla)}</span>`;
  }

  function isFavorite(teamId) {
    return Array.isArray(db.favoriteTeamIds) && db.favoriteTeamIds.includes(Number(teamId));
  }

  async function toggleFavorite(teamId) {
    try {
      const res = await apiRequest('resource=favorites', {
        method: 'POST',
        body: { teamId: Number(teamId) }
      });
      db = res.data;
      const team = getTeam(teamId);
      showToast(res.added
        ? `${team.shortName} disimpan ke Tim Favorit.`
        : `${team.shortName} dihapus dari Tim Favorit.`);
      renderAll();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function formatDateIndo(isoDate) {
    if (!isoDate) return '-';
    const parts = isoDate.split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(d);
  }

  function statusMeta(match) {
    switch (match.status) {
      case 'IN_PLAY':
        return { label: match.minute ? `${match.minute}'` : 'LIVE', cls: 'badge-live', live: true };
      case 'PAUSED':
        return { label: 'HT', cls: 'badge-ht', live: true };
      case 'FINISHED':
        return { label: 'FT', cls: 'badge-ft', live: false };
      default:
        return { label: `${match.timeWib || '00:00'} WIB`, cls: 'badge-sched', live: false };
    }
  }

  function computeStandings() {
    const map = {};
    db.teams.forEach(t => {
      const base = (db.baseStandings || []).find(b => Number(b.teamId) === Number(t.id));
      map[t.id] = {
        team: t,
        played: base ? base.played : 0,
        won: base ? base.won : 0,
        drawn: base ? base.drawn : 0,
        lost: base ? base.lost : 0,
        gf: base ? base.gf : 0,
        ga: base ? base.ga : 0,
        points: base ? base.points : 0
      };
    });

    db.matches.forEach(m => {
      if (m.status !== 'FINISHED') return;
      if (m.homeScore === null || m.awayScore === null) return;
      const home = map[m.homeTeamId];
      const away = map[m.awayTeamId];
      if (!home || !away) return;

      home.played += 1;
      away.played += 1;
      home.gf += Number(m.homeScore);
      home.ga += Number(m.awayScore);
      away.gf += Number(m.awayScore);
      away.ga += Number(m.homeScore);

      if (Number(m.homeScore) > Number(m.awayScore)) {
        home.won += 1;
        home.points += 3;
        away.lost += 1;
      } else if (Number(m.homeScore) < Number(m.awayScore)) {
        away.won += 1;
        away.points += 3;
        home.lost += 1;
      } else {
        home.drawn += 1;
        away.drawn += 1;
        home.points += 1;
        away.points += 1;
      }
    });

    return Object.values(map)
      .map(r => ({ ...r, gd: r.gf - r.ga }))
      .sort((a, b) =>
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf ||
        a.team.shortName.localeCompare(b.team.shortName)
      );
  }

  function populateTeamSelects() {
    const homeSel = document.getElementById('form-home-team');
    const awaySel = document.getElementById('form-away-team');
    const favSel = document.getElementById('quick-fav-select');
    const sorted = [...db.teams].sort((a, b) => a.name.localeCompare(b.name));
    const opts = '<option value="">-- Pilih Klub --</option>' + sorted
      .map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`)
      .join('');
    if (homeSel) homeSel.innerHTML = opts;
    if (awaySel) awaySel.innerHTML = opts;
    if (favSel) {
      favSel.innerHTML = '<option value="">+ Tambah Tim Favorit...</option>' + sorted
        .map(t => `<option value="${t.id}">${escapeHtml(t.shortName)} (${escapeHtml(t.tla)})</option>`)
        .join('');
    }
  }

  function renderAdminUI() {
    const statusBtn = document.getElementById('header-auth-btn');
    const loginGate = document.getElementById('admin-login-gate');
    const adminPanel = document.getElementById('admin-crud-panel');

    if (statusBtn) {
      if (state.isAdmin) {
        statusBtn.textContent = 'Admin • Logout';
        statusBtn.classList.add('logged-in');
      } else {
        statusBtn.textContent = 'Login Admin';
        statusBtn.classList.remove('logged-in');
      }
    }

    if (loginGate && adminPanel) {
      loginGate.style.display = state.isAdmin ? 'none' : 'block';
      adminPanel.style.display = state.isAdmin ? 'block' : 'none';
    }
  }

  function renderFavoritesBar() {
    const chipsEl = document.getElementById('fav-chips');
    const favCountEl = document.getElementById('fav-pill-count');
    const favIds = Array.isArray(db.favoriteTeamIds) ? db.favoriteTeamIds : [];

    if (favCountEl) {
      favCountEl.textContent = favIds.length > 0 ? ` (${favIds.length})` : '';
    }
    if (!chipsEl) return;

    if (favIds.length === 0) {
      chipsEl.innerHTML = '<span class="fav-empty-hint">Belum ada tim favorit. Pilih klub di samping atau klik bintang di tab Klasemen.</span>';
      return;
    }

    chipsEl.innerHTML = favIds.map(id => {
      const t = getTeam(id);
      return `
        <span class="fav-chip">
          ${renderLogoImg(t, 'club-logo-xs')}
          <span>${escapeHtml(t.shortName)}</span>
          <button type="button" class="fav-chip-remove" data-remove-fav="${t.id}" aria-label="Hapus ${escapeHtml(t.shortName)}">&times;</button>
        </span>
      `;
    }).join('');
  }

  function renderKpis() {
    const live = db.matches.filter(m => m.status === 'IN_PLAY' || m.status === 'PAUSED').length;
    const sched = db.matches.filter(m => m.status === 'SCHEDULED').length;
    const fin = db.matches.filter(m => m.status === 'FINISHED').length;

    document.getElementById('kpi-live').textContent = live;
    document.getElementById('kpi-scheduled').textContent = sched;
    document.getElementById('kpi-finished').textContent = fin;
    document.getElementById('kpi-total').textContent = db.matches.length;
  }

  function renderMatchdayOptions() {
    const sel = document.getElementById('matchday-filter');
    if (!sel) return;
    const days = [...new Set(db.matches.map(m => Number(m.matchday)))].sort((a, b) => a - b);
    const current = state.matchdayFilter;
    sel.innerHTML = '<option value="">Semua Pekan</option>' + days
      .map(d => `<option value="${d}" ${String(current) === String(d) ? 'selected' : ''}>Pekan ${d}</option>`)
      .join('');
  }


  function renderCardScorers(m) {
    const goalTypes = ['GOAL', 'PENALTY', 'OWN_GOAL'];
    const goals = (m.events || [])
      .filter(ev => goalTypes.includes(ev.type))
      .sort((a, b) => a.minute - b.minute);
    if (goals.length === 0) return '';
    const homeGoals = [];
    const awayGoals = [];
    goals.forEach(ev => {
      const tag = ev.type === 'PENALTY' ? ' (P)' : (ev.type === 'OWN_GOAL' ? ' (BD)' : '');
      const label = `${escapeHtml(ev.player)} ${ev.minute}'${tag}`;
      const forHome = (ev.type === 'OWN_GOAL')
        ? (Number(ev.teamId) === Number(m.awayTeamId))
        : (Number(ev.teamId) === Number(m.homeTeamId));
      if (forHome) homeGoals.push(label);
      else awayGoals.push(label);
    });
    return `
      <div class="match-scorers">
        <div class="scorers-home">${homeGoals.join(', ')}</div>
        <div>⚽</div>
        <div class="scorers-away">${awayGoals.join(', ')}</div>
      </div>
    `;
  }

  function renderMatches() {
    const container = document.getElementById('matches-container');
    if (!container) return;

    const q = state.search.toLowerCase();
    const filtered = db.matches
      .filter(m => {
        if (state.statusFilter === 'live' && m.status !== 'IN_PLAY' && m.status !== 'PAUSED') return false;
        if (state.statusFilter === 'scheduled' && m.status !== 'SCHEDULED') return false;
        if (state.statusFilter === 'finished' && m.status !== 'FINISHED') return false;
        if (state.statusFilter === 'favorites' && !isFavorite(m.homeTeamId) && !isFavorite(m.awayTeamId)) return false;
        if (state.matchdayFilter && Number(m.matchday) !== Number(state.matchdayFilter)) return false;
        if (q) {
          const h = getTeam(m.homeTeamId);
          const a = getTeam(m.awayTeamId);
          const hay = `${h.name} ${h.shortName} ${h.tla} ${a.name} ${a.shortName} ${a.tla}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rank = s => (s === 'IN_PLAY' || s === 'PAUSED') ? 0 : (s === 'SCHEDULED' ? 1 : 2);
        return rank(a.status) - rank(b.status) || a.date.localeCompare(b.date) || (a.timeWib || '').localeCompare(b.timeWib || '');
      });

    if (filtered.length === 0) {
      const msg = state.statusFilter === 'favorites'
        ? 'Belum ada pertandingan tim favorit. Tambahkan tim favorit terlebih dahulu.'
        : 'Tidak ada pertandingan yang cocok dengan filter saat ini.';
      container.innerHTML = `<div class="empty-state">${msg}</div>`;
      return;
    }

    const groups = {};
    filtered.forEach(m => {
      if (!groups[m.date]) groups[m.date] = [];
      groups[m.date].push(m);
    });

    container.innerHTML = Object.entries(groups).map(([date, list]) => `
      <div class="date-group">
        <div class="date-heading">${escapeHtml(formatDateIndo(date))}</div>
        <div class="match-list">
          ${list.map(m => {
            const home = getTeam(m.homeTeamId);
            const away = getTeam(m.awayTeamId);
            const homeFav = isFavorite(home.id);
            const awayFav = isFavorite(away.id);
            const st = statusMeta(m);
            const scoreHtml = (m.homeScore !== null && m.awayScore !== null)
              ? `${m.homeScore} - ${m.awayScore}`
              : '<span class="score-vs">vs</span>';
            return `
              <button type="button" class="match-card ${homeFav || awayFav ? 'has-fav' : ''}" data-open-match="${m.id}">
                <div class="match-meta">
                  <span class="badge ${st.cls}">
                    ${st.live ? '<span class="live-dot"></span>' : ''}${escapeHtml(st.label)}
                  </span>
                  <span class="matchday-tag">Pekan ${m.matchday}</span>
                </div>
                <div class="match-teams">
                  <div class="team-side home">
                    ${homeFav ? '<span class="star-inline" title="Tim Favorit">★</span>' : ''}
                    <span class="team-name">${escapeHtml(home.shortName)}</span>
                    ${renderLogoImg(home, '')}
                  </div>
                  <div class="score-box">${scoreHtml}</div>
                  <div class="team-side away">
                    ${renderLogoImg(away, '')}
                    <span class="team-name">${escapeHtml(away.shortName)}</span>
                    ${awayFav ? '<span class="star-inline" title="Tim Favorit">★</span>' : ''}
                  </div>
                </div>
                ${renderCardScorers(m)}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `).join('');
  }

  function renderStandings() {
    const tbody = document.getElementById('standings-body');
    if (!tbody) return;
    const rows = computeStandings();

    tbody.innerHTML = rows.map((r, idx) => {
      const pos = idx + 1;
      const fav = isFavorite(r.team.id);
      const zone = pos <= 4 ? 'zone-ucl' : pos === 5 ? 'zone-uel' : pos === 6 ? 'zone-uecl' : pos >= 18 ? 'zone-rel' : '';
      const gdCls = r.gd > 0 ? 'gd-pos' : r.gd < 0 ? 'gd-neg' : '';
      const gdText = r.gd > 0 ? `+${r.gd}` : `${r.gd}`;
      return `
        <tr class="${zone}">
          <td class="num">${pos}</td>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="star-btn ${fav ? 'active' : ''}" data-toggle-fav="${r.team.id}" title="${fav ? 'Hapus dari Favorit' : 'Jadikan Tim Favorit'}">${fav ? '★' : '☆'}</button>
              ${renderLogoImg(r.team, 'club-logo-sm')}
              <button type="button" class="team-link-btn" data-view-squad="${r.team.id}"><strong>${escapeHtml(r.team.shortName)}</strong></button>
            </div>
          </td>
          <td class="num">${r.played}</td>
          <td class="num">${r.won}</td>
          <td class="num">${r.drawn}</td>
          <td class="num">${r.lost}</td>
          <td class="num">${r.gf}</td>
          <td class="num">${r.ga}</td>
          <td class="num ${gdCls}">${gdText}</td>
          <td class="num pts">${r.points}</td>
        </tr>
      `;
    }).join('');
  }

  function renderSquads() {
    const picker = document.getElementById('club-picker-grid');
    const hero = document.getElementById('squad-hero');
    const sectionsEl = document.getElementById('squad-sections');
    if (!picker || !hero || !sectionsEl) return;

    const sortedTeams = [...db.teams].sort((a, b) => a.shortName.localeCompare(b.shortName));
    if (!db.teams.some(t => Number(t.id) === Number(state.selectedSquadTeamId)) && sortedTeams.length > 0) {
      state.selectedSquadTeamId = sortedTeams[0].id;
    }

    picker.innerHTML = sortedTeams.map(t => {
      const active = Number(t.id) === Number(state.selectedSquadTeamId);
      const fav = isFavorite(t.id);
      return `
        <button type="button" class="club-pick-btn ${active ? 'active' : ''}" data-pick-squad="${t.id}">
          ${renderLogoImg(t, 'club-logo-sm')}
          <span class="club-pick-name">${escapeHtml(t.shortName)}</span>
          ${fav ? '<span class="star-inline">★</span>' : ''}
        </button>
      `;
    }).join('');

    const team = getTeam(state.selectedSquadTeamId);
    const squad = team.squad || { goalkeepers: [], defenders: [], midfielders: [], forwards: [] };
    const totalPlayers =
      (squad.goalkeepers || []).length +
      (squad.defenders || []).length +
      (squad.midfielders || []).length +
      (squad.forwards || []).length;
    const fav = isFavorite(team.id);

    hero.innerHTML = `
      <div class="squad-hero-left">
        ${renderLogoImg(team, 'club-logo-lg')}
        <div>
          <div style="font-size:18px;font-weight:800;">${escapeHtml(team.name)}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:2px;">Stadion: ${escapeHtml(team.stadium)} &bull; ${totalPlayers} Pemain Terdaftar</div>
        </div>
      </div>
      <button type="button" class="btn ${fav ? 'btn-primary' : 'btn-secondary'} btn-sm" data-toggle-fav="${team.id}">
        ${fav ? '★ Tim Favorit' : '☆ Jadikan Favorit'}
      </button>
    `;

    const groups = [
      { key: 'goalkeepers', title: 'Penjaga Gawang', headerCls: 'pos-header-gk' },
      { key: 'defenders',   title: 'Pertahanan',     headerCls: 'pos-header-df' },
      { key: 'midfielders', title: 'Gelandang',      headerCls: 'pos-header-mf' },
      { key: 'forwards',    title: 'Penyerang',      headerCls: 'pos-header-fw' }
    ];

    const q = state.squadSearch.toLowerCase();
    const visibleGroups = groups.filter(g => state.squadPosFilter === 'all' || state.squadPosFilter === g.key);

    const htmlParts = visibleGroups.map(g => {
      const players = (squad[g.key] || []).filter(pl =>
        !q || pl.name.toLowerCase().includes(q) || String(pl.number).includes(q)
      );
      if (q && players.length === 0) return '';
      return `
        <div class="pos-section">
          <div class="pos-header ${g.headerCls}">
            <span>${g.title}</span>
            <span class="pos-count">${players.length} pemain</span>
          </div>
          <div class="player-grid">
            ${players.length === 0
              ? '<div style="font-size:12px;color:var(--muted);">Belum ada pemain di posisi ini.</div>'
              : players.map(pl => `
                <div class="player-card">
                  <div class="player-num">#${escapeHtml(pl.number)}</div>
                  <div>
                    <div class="player-name">${escapeHtml(pl.name)}</div>
                    <div class="player-pos-sub">${g.title}</div>
                  </div>
                </div>
              `).join('')}
          </div>
        </div>
      `;
    }).filter(Boolean);

    sectionsEl.innerHTML = htmlParts.length > 0
      ? htmlParts.join('')
      : '<div class="empty-state">Tidak ada pemain yang cocok dengan pencarian Anda.</div>';
  }

  function renderAdminTable() {
    const tbody = document.getElementById('admin-matches-body');
    if (!tbody) return;

    const sorted = [...db.matches].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    tbody.innerHTML = sorted.map(m => {
      const home = getTeam(m.homeTeamId);
      const away = getTeam(m.awayTeamId);
      const st = statusMeta(m);
      const score = (m.homeScore !== null && m.awayScore !== null) ? `${m.homeScore} - ${m.awayScore}` : '-';
      return `
        <tr>
          <td>Pekan ${m.matchday}</td>
          <td>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              ${renderLogoImg(home, 'club-logo-xs')}
              <strong>${escapeHtml(home.shortName)}</strong>
              <span style="color:var(--muted);">vs</span>
              ${renderLogoImg(away, 'club-logo-xs')}
              <strong>${escapeHtml(away.shortName)}</strong>
            </div>
          </td>
          <td class="num"><strong>${score}</strong></td>
          <td class="num"><span class="badge ${st.cls}">${escapeHtml(st.label)}</span></td>
          <td>${escapeHtml(m.date)} ${escapeHtml(m.timeWib || '')} WIB</td>
          <td style="text-align:right;">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-match="${m.id}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-match="${m.id}">Hapus</button>
          </td>
        </tr>
      `;
    }).join('');
  }


  function renderAll() {
    renderAdminUI();
    renderKpis();
    renderFavoritesBar();
    renderMatchdayOptions();
    renderMatches();
    renderStandings();
    renderSquads();
    renderAdminTable();
    if (state.selectedMatchId !== null) {
      renderMatchDetailModal(state.selectedMatchId);
    }
  }

  function switchTab(tabName) {
    state.tab = tabName;
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.toggle('active', sec.id === `view-${tabName}`);
    });
  }

  function resetForm() {
    state.editingMatchId = null;
    const form = document.getElementById('match-form');
    if (form) form.reset();
    document.getElementById('form-matchday').value = '14';
    document.getElementById('form-date').value = '2026-11-28';
    document.getElementById('form-time').value = '20:00';
    document.getElementById('form-title').textContent = 'Tambah Jadwal Pertandingan Baru';
    document.getElementById('form-submit-btn').textContent = 'Simpan ke database';
    document.getElementById('form-cancel-btn').style.display = 'none';
  }

  function startEditMatch(id) {
    if (!state.isAdmin) {
      switchTab('admin');
      showToast('Silakan login sebagai Admin terlebih dahulu.', true);
      return;
    }
    const m = db.matches.find(x => Number(x.id) === Number(id));
    if (!m) return;
    state.editingMatchId = m.id;
    switchTab('admin');
    document.getElementById('form-title').textContent = `Edit Pertandingan #${m.id} (PUT REST API)`;
    document.getElementById('form-submit-btn').textContent = 'Perbarui di database.';
    document.getElementById('form-cancel-btn').style.display = 'inline-flex';

    document.getElementById('form-matchday').value = m.matchday;
    document.getElementById('form-date').value = m.date;
    document.getElementById('form-time').value = m.timeWib || '20:00';
    document.getElementById('form-home-team').value = m.homeTeamId;
    document.getElementById('form-away-team').value = m.awayTeamId;
    document.getElementById('form-home-score').value = m.homeScore !== null ? m.homeScore : '';
    document.getElementById('form-away-score').value = m.awayScore !== null ? m.awayScore : '';
    document.getElementById('form-status').value = m.status;
    document.getElementById('form-minute').value = m.minute !== null ? m.minute : '';
    document.getElementById('form-venue').value = m.venue || '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }


  function populateEventPlayerOptions(teamId) {
    const sel = document.getElementById('event-player');
    if (!sel) return;
    const team = getTeam(teamId);
    const squad = team.squad || { forwards: [], midfielders: [], defenders: [], goalkeepers: [] };
    const groups = [
      { key: 'forwards',    label: 'Penyerang' },
      { key: 'midfielders', label: 'Gelandang' },
      { key: 'defenders',   label: 'Pertahanan' },
      { key: 'goalkeepers', label: 'Penjaga Gawang' }
    ];
    let html = '<option value="">-- Pilih Pemain (' + escapeHtml(team.shortName) + ') --</option>';
    groups.forEach(g => {
      const list = squad[g.key] || [];
      if (list.length > 0) {
        html += `<optgroup label="${g.label}">` + list.map(pl =>
          `<option value="${escapeHtml(pl.name)}">#${escapeHtml(pl.number)} ${escapeHtml(pl.name)}</option>`
        ).join('') + '</optgroup>';
      }
    });
    sel.innerHTML = html;
  }

  function renderMatchDetailModal(id) {
    const m = db.matches.find(x => Number(x.id) === Number(id));
    const backdrop = document.getElementById('detail-modal');
    if (!m || !backdrop) return;

    state.selectedMatchId = m.id;
    const home = getTeam(m.homeTeamId);
    const away = getTeam(m.awayTeamId);
    const st = statusMeta(m);

    document.getElementById('detail-meta').textContent =
      `Pekan ${m.matchday} • ${formatDateIndo(m.date)} • ${m.venue || home.stadium}`;
    document.getElementById('detail-home-logo').innerHTML = renderLogoImg(home, 'club-logo-lg');
    document.getElementById('detail-away-logo').innerHTML = renderLogoImg(away, 'club-logo-lg');
    document.getElementById('detail-home-name').textContent = home.name;
    document.getElementById('detail-away-name').textContent = away.name;

    const homeFavBtn = document.getElementById('detail-home-fav');
    const awayFavBtn = document.getElementById('detail-away-fav');
    homeFavBtn.dataset.toggleFav = home.id;
    homeFavBtn.classList.toggle('active', isFavorite(home.id));
    homeFavBtn.textContent = isFavorite(home.id) ? '★' : '☆';
    awayFavBtn.dataset.toggleFav = away.id;
    awayFavBtn.classList.toggle('active', isFavorite(away.id));
    awayFavBtn.textContent = isFavorite(away.id) ? '★' : '☆';

    document.getElementById('detail-score').textContent =
      (m.homeScore !== null && m.awayScore !== null) ? `${m.homeScore} - ${m.awayScore}` : 'vs';
    document.getElementById('detail-status').innerHTML =
      `<span class="badge ${st.cls}">${escapeHtml(st.label)}</span>`;

    document.getElementById('detail-edit-btn').style.display = state.isAdmin ? 'inline-flex' : 'none';
    document.getElementById('event-form').style.display = state.isAdmin ? 'grid' : 'none';
    document.getElementById('detail-admin-locked').style.display = state.isAdmin ? 'none' : 'flex';

    document.getElementById('event-team').innerHTML = `
      <option value="${home.id}">${escapeHtml(home.shortName)}</option>
      <option value="${away.id}">${escapeHtml(away.shortName)}</option>
    `;
    populateEventPlayerOptions(home.id);

    const evList = document.getElementById('detail-events');
    const events = [...(m.events || [])].sort((a, b) => a.minute - b.minute);
    const typeLabels = {
      GOAL: 'Gol',
      PENALTY: 'Gol Penalti',
      OWN_GOAL: 'Gol Bunuh Diri',
      YELLOW_CARD: 'Kartu Kuning',
      RED_CARD: 'Kartu Merah'
    };

    if (events.length === 0) {
      evList.innerHTML = '<li style="font-size:12px;color:var(--muted);">Belum ada catatan gol atau kartu.</li>';
    } else {
      evList.innerHTML = events.map((ev, idx) => {
        const team = getTeam(ev.teamId);
        const delBtn = state.isAdmin
          ? `<button type="button" class="btn btn-danger btn-sm" data-del-event="${idx}">Hapus</button>`
          : '';
        return `
          <li class="event-item">
            <span><strong>${ev.minute}'</strong> ${escapeHtml(ev.player)} (${escapeHtml(team.tla)}) &mdash; ${escapeHtml(typeLabels[ev.type] || ev.type)}</span>
            ${delBtn}
          </li>
        `;
      }).join('');
    }

    backdrop.classList.add('open');
  }

  function closeModals() {
    state.selectedMatchId = null;
    state.pendingDeleteId = null;
    document.getElementById('detail-modal').classList.remove('open');
    document.getElementById('delete-modal').classList.remove('open');
  }

  async function handleAdminLogout() {
    try {
      await apiRequest('resource=logout', { method: 'POST' });
      state.isAdmin = false;
      state.editingMatchId = null;
      resetForm();
      renderAll();
      showToast('Logout Admin berhasil.');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function attachEvents() {
    const tombolTema = document.getElementById('btn-tema');
    if (tombolTema) {
      tombolTema.addEventListener('click', toggleDarkMode);
    }

    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const elemenAktif = document.activeElement ? document.activeElement.tagName : '';
      if (elemenAktif === 'INPUT' || elemenAktif === 'TEXTAREA' || elemenAktif === 'SELECT') return;
      if (e.key.toLowerCase() === 'd') {
        toggleDarkMode();
      }
    });

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('header-auth-btn').addEventListener('click', () => {
      if (state.isAdmin) {
        handleAdminLogout();
      } else {
        switchTab('admin');
        const userEl = document.getElementById('login-username');
        if (userEl) userEl.focus();
      }
    });

    document.getElementById('panel-logout-btn').addEventListener('click', handleAdminLogout);

    document.getElementById('admin-login-form').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const username = document.getElementById('login-username').value.trim();
        const password = document.getElementById('login-password').value;
        await apiRequest('resource=login', {
          method: 'POST',
          body: { username, password }
        });
        state.isAdmin = true;
        e.target.reset();
        renderAll();
        showToast('Login Admin berhasil melalui REST API!');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('detail-login-btn').addEventListener('click', () => {
      closeModals();
      switchTab('admin');
    });

    document.querySelectorAll('.pill[data-status]').forEach(pill => {
      pill.addEventListener('click', () => {
        state.statusFilter = pill.dataset.status;
        document.querySelectorAll('.pill[data-status]').forEach(p => {
          p.classList.toggle('active', p === pill);
        });
        renderMatches();
      });
    });

    document.getElementById('quick-fav-select').addEventListener('change', e => {
      const val = Number(e.target.value);
      if (val) {
        if (!isFavorite(val)) {
          toggleFavorite(val);
        } else {
          showToast(`${getTeam(val).shortName} sudah ada di Tim Favorit.`);
        }
        e.target.value = '';
      }
    });

    document.getElementById('fav-chips').addEventListener('click', e => {
      const btn = e.target.closest('[data-remove-fav]');
      if (btn) toggleFavorite(Number(btn.dataset.removeFav));
    });

    document.getElementById('standings-body').addEventListener('click', e => {
      const btn = e.target.closest('[data-toggle-fav]');
      if (btn) {
        toggleFavorite(Number(btn.dataset.toggleFav));
        return;
      }
      const sqBtn = e.target.closest('[data-view-squad]');
      if (sqBtn) {
        state.selectedSquadTeamId = Number(sqBtn.dataset.viewSquad);
        switchTab('squads');
        renderSquads();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });

    document.getElementById('club-picker-grid').addEventListener('click', e => {
      const btn = e.target.closest('[data-pick-squad]');
      if (btn) {
        state.selectedSquadTeamId = Number(btn.dataset.pickSquad);
        renderSquads();
      }
    });

    document.getElementById('squad-hero').addEventListener('click', e => {
      const btn = e.target.closest('[data-toggle-fav]');
      if (btn) toggleFavorite(Number(btn.dataset.toggleFav));
    });

    document.querySelectorAll('.pill[data-squad-pos]').forEach(pill => {
      pill.addEventListener('click', () => {
        state.squadPosFilter = pill.dataset.squadPos;
        document.querySelectorAll('.pill[data-squad-pos]').forEach(p => {
          p.classList.toggle('active', p === pill);
        });
        renderSquads();
      });
    });

    document.getElementById('squad-search-input').addEventListener('input', e => {
      state.squadSearch = e.target.value.trim();
      renderSquads();
    });

    document.getElementById('detail-home-fav').addEventListener('click', e => {
      toggleFavorite(Number(e.currentTarget.dataset.toggleFav));
    });

    document.getElementById('detail-away-fav').addEventListener('click', e => {
      toggleFavorite(Number(e.currentTarget.dataset.toggleFav));
    });

    document.getElementById('matchday-filter').addEventListener('change', e => {
      state.matchdayFilter = e.target.value;
      renderMatches();
    });

    document.getElementById('search-input').addEventListener('input', e => {
      state.search = e.target.value.trim();
      renderMatches();
    });

    document.getElementById('matches-container').addEventListener('click', e => {
      const card = e.target.closest('[data-open-match]');
      if (card) renderMatchDetailModal(Number(card.dataset.openMatch));
    });

    document.getElementById('admin-matches-body').addEventListener('click', e => {
      if (!state.isAdmin) {
        showToast('Login sebagai Admin terlebih dahulu.', true);
        return;
      }
      const editBtn = e.target.closest('[data-edit-match]');
      if (editBtn) {
        startEditMatch(Number(editBtn.dataset.editMatch));
        return;
      }
      const delBtn = e.target.closest('[data-delete-match]');
      if (delBtn) {
        state.pendingDeleteId = Number(delBtn.dataset.deleteMatch);
        document.getElementById('delete-modal').classList.add('open');
      }
    });

    document.getElementById('confirm-delete-btn').addEventListener('click', async () => {
      if (!state.isAdmin || state.pendingDeleteId === null) return;
      try {
        const res = await apiRequest(`resource=matches&id=${state.pendingDeleteId}`, {
          method: 'DELETE'
        });
        db = res.data;
        closeModals();
        renderAll();
        showToast(res.message || 'Jadwal dihapus permanen dari database');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('cancel-delete-btn').addEventListener('click', closeModals);
    document.getElementById('close-detail-btn').addEventListener('click', closeModals);

    document.getElementById('detail-modal').addEventListener('click', e => {
      if (e.target.id === 'detail-modal') closeModals();
    });
    document.getElementById('delete-modal').addEventListener('click', e => {
      if (e.target.id === 'delete-modal') closeModals();
    });

    document.getElementById('detail-edit-btn').addEventListener('click', () => {
      const id = state.selectedMatchId;
      closeModals();
      if (id !== null) startEditMatch(id);
    });

    document.getElementById('event-team').addEventListener('change', e => {
      populateEventPlayerOptions(Number(e.target.value));
    });

    document.getElementById('event-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (!state.isAdmin || state.selectedMatchId === null) return;
      try {
        const res = await apiRequest(`resource=events&match_id=${state.selectedMatchId}`, {
          method: 'POST',
          body: {
            teamId: Number(document.getElementById('event-team').value),
            minute: Number(document.getElementById('event-minute').value),
            type: document.getElementById('event-type').value,
            player: document.getElementById('event-player').value.trim()
          }
        });
        db = res.data;
        e.target.reset();
        renderAll();
        showToast(res.message || 'Kejadian disimpan ke database.');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('detail-events').addEventListener('click', async e => {
      if (!state.isAdmin || state.selectedMatchId === null) return;
      const btn = e.target.closest('[data-del-event]');
      if (!btn) return;
      try {
        const res = await apiRequest(
          `resource=events&match_id=${state.selectedMatchId}&index=${Number(btn.dataset.delEvent)}`,
          { method: 'DELETE' }
        );
        db = res.data;
        renderAll();
        showToast(res.message || 'Kejadian dihapus.');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('match-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (!state.isAdmin) {
        showToast('Login sebagai Admin untuk mengelola jadwal.', true);
        return;
      }

      const homeTeamId = Number(document.getElementById('form-home-team').value);
      const awayTeamId = Number(document.getElementById('form-away-team').value);
      if (!homeTeamId || !awayTeamId || homeTeamId === awayTeamId) {
        showToast('Pilih dua klub yang berbeda.', true);
        return;
      }

      const rawHomeScore = document.getElementById('form-home-score').value;
      const rawAwayScore = document.getElementById('form-away-score').value;
      const rawMinute = document.getElementById('form-minute').value;
      const homeTeam = getTeam(homeTeamId);

      const payload = {
        matchday: Number(document.getElementById('form-matchday').value) || 14,
        date: document.getElementById('form-date').value,
        timeWib: document.getElementById('form-time').value || '20:00',
        homeTeamId,
        awayTeamId,
        homeScore: rawHomeScore === '' ? null : Number(rawHomeScore),
        awayScore: rawAwayScore === '' ? null : Number(rawAwayScore),
        status: document.getElementById('form-status').value,
        minute: rawMinute === '' ? null : Number(rawMinute),
        venue: document.getElementById('form-venue').value.trim() || homeTeam.stadium
      };

      try {
        let res;
        if (state.editingMatchId !== null) {
          res = await apiRequest(`resource=matches&id=${state.editingMatchId}`, {
            method: 'PUT',
            body: payload
          });
        } else {
          res = await apiRequest('resource=matches', {
            method: 'POST',
            body: payload
          });
        }
        db = res.data;
        resetForm();
        renderAll();
        showToast(res.message || 'Tersimpan permanen di database.');
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById('form-cancel-btn').addEventListener('click', resetForm);

  }

  async function loadFromServer() {
    try {
      const res = await apiRequest('resource=database');
      db = res.data;
      state.isAdmin = Boolean(res.isAdmin);
      populateTeamSelects();
      renderAll();
    } catch (err) {
      showToast('Gagal terhubung ke api.php. Jalankan lewat XAMPP (http://localhost/...) atau php -S localhost:8000.', true);
    }
  }

  async function init() {
    initTheme();
    attachEvents();
    resetForm();
    await loadFromServer();
  }

  document.addEventListener('DOMContentLoaded', init);
})();