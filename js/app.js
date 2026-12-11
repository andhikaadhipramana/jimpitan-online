import { firebaseConfig, useEmulators } from './firebase-environment.js';
import { $, button, dateTime, errorText, node, notice, periodLabel, rupiah } from './ui.js';
import { createAudit } from './audit.js';
import { createActorLookup } from './audit-data.js';

if (![firebaseConfig?.apiKey, firebaseConfig?.projectId].every(value => typeof value === 'string' && value.trim())) {
  notice('Konfigurasi Firebase lokal belum tersedia atau tidak lengkap. Untuk demo, buka ?emulator=1 setelah emulator berjalan. Untuk proyek sendiri, ikuti setup di README.md.', 'unpaid');
} else {
  start().catch(error => notice(`Aplikasi gagal dimulai. ${errorText(error)}`, 'unpaid'));
}

async function start() {
  notice(useEmulators ? 'Menghubungkan ke emulator lokal…' : 'Menghubungkan ke Firebase…');
  const [db, { createScan }, { createAdmin }] = await Promise.all([
    import('./firebase.js'), import('./scan.js'), import('./admin.js')
  ]);
  const nav = [...$('nav').querySelectorAll('button[data-view]')];
  const more = $('nav-more');
  const extra = $('nav-extra');
  const closeMore = () => more.setAttribute('aria-expanded', 'false');
  let session, view, unsubscribe, historyVersion = 0, authVersion = 0, loginMessage = '';
  const isView = name => Boolean(session && view === name);

  function action(handler) {
    return async event => {
      event?.preventDefault();
      const identity = session;
      const page = view;
      const control = event?.currentTarget;
      if (control?.dataset.busy) return;
      if (control) control.dataset.busy = 'true';
      notice();
      try { await handler(event); }
      catch (error) {
        if (session === identity && view === page) {
          if (control === $('login-form')) $('login-notice').textContent = errorText(error);
          else notice(errorText(error), 'unpaid');
        }
      } finally { if (control) delete control.dataset.busy; }
    };
  }

  const scan = createScan({ db, action, isView, getSession: () => session });
  const loadedProfiles = new Map();
  const admin = createAdmin({ action, isView, getSession: () => session, rememberProfiles(profiles) {
    loadedProfiles.clear();
    for (const profile of profiles) loadedProfiles.set(profile.id, profile);
  } });
  function getDisplayProfile(actor, uid, fresh = false) {
    if (!actor || session !== actor) return null;
    if (uid === actor.uid) return actor.profile;
    if (actor.role !== 'admin') return null;
    return !fresh && loadedProfiles.has(uid) ? loadedProfiles.get(uid) : db.getUser(uid);
  }
  const audit = createAudit({ listAuditPage: db.listAuditPage,
    getUser: (uid, fresh) => getDisplayProfile(session, uid, fresh),
    onDenied: () => loadedProfiles.clear(), isActive: () => isView('audit'), getSession: () => session });

  async function history(refresh = false) {
    const version = ++historyVersion;
    const actor = session;
    const list = $('history-list');
    $('history-caption').textContent = actor.role === 'admin' ? 'Semua catatan, termasuk yang dibatalkan.' : 'Hanya pembayaran yang Anda catat.';
    list.replaceChildren(node('p', 'Memuat riwayat…', 'feedback'));
    let records;
    const current = () => session === actor && version === historyVersion && isView('history');
    try { records = await db.listHistory(actor.role === 'admin' ? null : actor.uid); }
    catch (error) {
      if (!current()) return;
      if (error.code === 'permission-denied') loadedProfiles.clear();
      list.replaceChildren(node('p', `Riwayat gagal dimuat. ${errorText(error)}`, 'feedback error'));
      return;
    }
    if (!current()) return;
    const resolveName = createActorLookup(uid => getDisplayProfile(actor, uid, refresh));
    const uids = new Set(records.flatMap(item => [item.petugasId, item.dibatalkanOleh]).filter(Boolean));
    const names = new Map(await Promise.all([...uids].map(async uid => [uid, await resolveName(uid)])));
    if (!current()) return;
    const name = uid => names.get(uid) || 'Petugas tidak diketahui';
    records.sort((a, b) => b.dibuatPada.toMillis() - a.dibuatPada.toMillis());
    list.replaceChildren(...records.map(item => {
      const article = node('article', undefined, 'item history-card');
      const valid = item.status === 'valid';
      const heading = node('div', undefined, 'record-line');
      const title = node('div');
      title.append(node('h2', item.rumahId), node('p', `Periode ${periodLabel(item.periode)}`, 'muted'));
      const amount = node('div', undefined, 'history-amount');
      amount.append(node('span', rupiah(item.nominal), 'amount'),
        node('span', valid ? 'Sudah bayar' : 'Batal', `badge ${valid ? 'paid' : 'cancelled'}`));
      heading.append(title, amount);
      article.append(heading, node('p', `Dicatat ${dateTime(item.dibuatPada)} · Petugas pencatat: ${name(item.petugasId)}`, 'muted'));
      if (!valid) article.append(node('p', `Dibatalkan ${dateTime(item.dibatalkanPada)} · Pembatal: ${name(item.dibatalkanOleh)}`, 'muted'));
      if (item.catatan) article.append(node('p', item.catatan));
      const footer = node('div', undefined, 'history-footer');
      const technical = node('details', undefined, 'technical-uid');
      technical.append(node('summary', 'Informasi teknis (UID)'), node('p', `Petugas pencatat: ${item.petugasId ?? '—'}`));
      if (!valid) technical.append(node('p', `Pembatal: ${item.dibatalkanOleh ?? '—'}`));
      footer.append(technical);
      if (valid && (actor.role === 'admin' || item.petugasId === actor.uid)) footer.append(button('Batalkan pembayaran', action(async () => {
        if (!window.confirm(`Batalkan pembayaran ${item.rumahId} untuk periode ${periodLabel(item.periode)}?`)) return;
        await db.cancelPayment(actor.uid, item);
        if (session === actor && isView('history')) {
          await history();
          if (session === actor && isView('history')) notice('Pembayaran dibatalkan. Dokumen tidak dihapus.', 'good');
        }
      }), 'danger'));
      article.append(footer);
      return article;
    }));
    if (!records.length) list.append(node('p', 'Belum ada catatan pembayaran.', 'empty-state'));
  }

  async function show(next, focusHeading = false) {
    if (!session || !nav.some(item => item.dataset.view === next && !item.hidden)) return;
    if (next === 'audit' && session.role !== 'admin') return;
    if (view === next && !focusHeading) return;
    const changed = view !== next;
    if (changed) {
      if (view === 'scan') scan.leave().catch(console.error);
      if (view === 'report') admin.leaveReport();
      if (view === 'audit') audit.leave();
      if (view === 'history') { historyVersion++; $('history-list').replaceChildren(); }
      view = next;
      for (const item of nav) {
        const active = item.dataset.view === view;
        $(item.dataset.view).hidden = !active;
        if (active) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
      }
    }
    const extraItem = nav.find(item => item.dataset.view === view && extra.contains(item));
    more.textContent = extraItem ? `Lainnya: ${extraItem.textContent}` : 'Lainnya';
    more.classList.toggle('is-current', Boolean(extraItem));
    if (focusHeading) {
      const heading = $(next).querySelector('h1');
      heading.tabIndex = -1;
      heading.focus();
      closeMore();
    }
    if (!changed) return;
    if (next === 'history') await history();
    else if (next === 'audit') audit.open().catch(console.error);
    else await admin[next]?.();
  }

  function clearSession() {
    unsubscribe?.();
    unsubscribe = null;
    session = null;
    loadedProfiles.clear();
    view = null;
    historyVersion++;
    scan.leave().catch(console.error);
    admin.reset();
    audit.reset();
    $('history-list').replaceChildren();
    $('workspace').hidden = true;
    $('sidebar').hidden = true;
    $('logout').hidden = true;
    $('login').hidden = true;
    $('identity').textContent = '';
    $('login-notice').textContent = '';
    closeMore();
  }

  async function rejectLogin(message) {
    loginMessage = message;
    clearSession();
    await db.signOut(db.auth);
  }

  for (const item of nav) item.addEventListener('click', action(async () => {
    const actor = session;
    try { await show(item.dataset.view, true); }
    catch (error) { if (actor === session && isView(item.dataset.view)) notice(errorText(error), 'unpaid'); }
  }));
  more.addEventListener('click', () => more.setAttribute('aria-expanded', String(more.getAttribute('aria-expanded') !== 'true')));
  $('nav').addEventListener('keydown', event => {
    if (event.key === 'Escape' && more.getAttribute('aria-expanded') === 'true' && more.getClientRects().length) {
      closeMore();
      more.focus();
    }
  });
  $('reload-history').addEventListener('click', action(() => history(true)));
  $('logout').addEventListener('click', action(() => db.signOut(db.auth)));
  $('login-form').addEventListener('submit', action(async event => {
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    $('login-notice').textContent = '';
    submit.textContent = 'Sedang masuk…';
    $('login-notice').className = 'feedback';
    $('login-notice').textContent = 'Sedang masuk…';
    submit.disabled = true;
    try { await db.signInWithEmailAndPassword(db.auth, form.elements.email.value.trim(), form.elements.password.value); }
    finally {
      form.elements.password.value = '';
      submit.disabled = false;
      submit.textContent = 'Masuk';
      $('login-notice').className = 'feedback error';
      $('login-notice').textContent = '';
    }
  }));

  db.onAuthStateChanged(db.auth, async user => {
    const version = ++authVersion;
    clearSession();
    if (!user) {
      $('login').hidden = false;
      notice();
      $('login-notice').textContent = loginMessage;
      loginMessage = '';
      return;
    }
    notice('Memeriksa hak akses…');
    const denied = 'Akun belum terdaftar atau nonaktif. Hubungi admin.';
    let profile;
    try { profile = await db.getUser(user.uid); }
    catch (error) {
      if (version === authVersion) await rejectLogin(error.code === 'permission-denied' ? denied : errorText(error));
      return;
    }
    if (version !== authVersion) return;
    if (!profile?.aktif || !['admin', 'petugas'].includes(profile.role)) { await rejectLogin(denied); return; }
    session = { uid: user.uid, role: profile.role, profile };
    const renderIdentity = data => $('identity').replaceChildren(node('span', data.nama), node('small', data.role === 'admin' ? 'Admin' : 'Petugas'));
    renderIdentity(profile);
    for (const item of nav) item.hidden = item.hasAttribute('data-admin') && profile.role !== 'admin';
    more.hidden = profile.role !== 'admin';
    $('workspace').hidden = false;
    $('sidebar').hidden = false;
    $('logout').hidden = false;
    notice();
    unsubscribe = db.onSnapshot(db.userRef(user.uid), snapshot => {
      if (version !== authVersion) return;
      const data = snapshot.data();
      if (!data?.aktif || data.role !== profile.role) rejectLogin(denied).catch(console.error);
      else { session.profile = data; renderIdentity(data); }
    }, error => {
      if (version === authVersion) rejectLogin(error.code === 'permission-denied' ? denied : errorText(error)).catch(console.error);
    });
    const landing = profile.role === 'admin' ? 'report' : 'scan';
    try { await show(landing); }
    catch (error) { if (version === authVersion && isView(landing)) notice(errorText(error), 'unpaid'); }
  });
  window.addEventListener('pagehide', () => { if (isView('scan')) scan.leave().catch(console.error); });
}