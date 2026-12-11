import { AUDIT_LABELS, createActorLookup, normalizeAuditFilters } from './audit-data.js';
import { $, dateTime, node, periodLabel, rupiah } from './ui.js';

export const AUDIT_PAGE_CACHE = 5;

export function createAuditController({ listAuditPage, getUser, getSession, isActive, onState, onActor, onDenied }) {
  const pages = new Map();
  let generation = 0, activePage, retry, filters, lookup, refreshProfiles = false;

  function reset() {
    generation++;
    pages.clear();
    activePage = retry = filters = null;
    lookup = null;
    refreshProfiles = false;
    onState({ kind: 'reset' });
  }

  async function load(request) {
    const session = getSession();
    if (session?.role !== 'admin' || !isActive()) return;
    const version = ++generation;
    const current = () => generation === version && getSession() === session && session.role === 'admin' && isActive();
    const { number, cursor, backwards } = request;
    retry = null;
    onState({ kind: 'loading' });
    let page;
    try {
      page = pages.get(number) ?? await listAuditPage({ filters, cursor, backwards });
    } catch (error) {
      if (!current()) return;
      const denied = error?.code === 'permission-denied';
      if (denied) {
        pages.clear();
        activePage = null;
        lookup = null;
        onDenied?.();
      }
      retry = denied ? { number: 1 } : request;
      onState({ kind: 'error', error });
      return;
    }
    if (!current()) return;
    if (number !== 1 && !page.items.length) {
      onState({ kind: 'stale' });
      return;
    }
    pages.delete(number);
    pages.set(number, page);
    if (pages.size > AUDIT_PAGE_CACHE) pages.delete(pages.keys().next().value);
    activePage = { number, ...page };
    onState({ kind: 'page', page: activePage });
    const fresh = refreshProfiles;
    const names = lookup ??= createActorLookup(uid => getSession() === session ? getUser(uid, fresh) : null);
    const uids = new Set(page.items.flatMap(({ aktorUid, sebelum, sesudah }) =>
      [aktorUid, sebelum?.petugasId, sebelum?.dibatalkanOleh, sesudah?.petugasId, sesudah?.dibatalkanOleh]).filter(Boolean));
    await Promise.all([...uids].map(async uid => {
      const name = await names(uid);
      if (current() && name) onActor(uid, name);
    }));
  }

  function apply(input, refreshNames = false) {
    const next = normalizeAuditFilters(input);
    pages.clear();
    activePage = null;
    if (refreshNames) { lookup = null; refreshProfiles = true; }
    filters = next;
    return load({ number: 1 });
  }

  return {
    reset, apply,
    refresh: () => apply(filters ?? {}, true),
    retry: () => retry && load(retry),
    next: () => activePage?.hasNext && load({ number: activePage.number + 1, cursor: activePage.nextCursor }),
    previous: () => activePage?.hasPrevious && activePage.number > 1 &&
      load({ number: activePage.number - 1, cursor: activePage.firstCursor, backwards: true })
  };
}

const missing = '—';
const text = value => typeof value === 'string' && value.trim() ? value : missing;
const uidText = uid => text(uid) === missing ? 'UID tidak tersedia' : `UID ${uid}`;
const money = value => Number.isSafeInteger(value) && value > 0 ? rupiah(value) : missing;

function time(value) {
  try {
    return typeof value?.toDate === 'function' ? dateTime(value) : missing;
  } catch { return missing; }
}

function fieldList(make, fields) {
  const list = make('dl', undefined, 'audit-fields');
  for (const [name, value] of fields) {
    const cell = make('dd', typeof value === 'string' ? value : undefined);
    if (typeof value !== 'string') cell.append(value);
    list.append(make('dt', name), cell);
  }
  return list;
}

function snapshot(make, identity, title, value, before = false) {
  const section = make('div');
  section.append(make('h3', title));
  if (before && value === null) {
    section.append(make('p', 'Belum ada pembayaran sebelum aktivitas ini.'));
  } else if (!value || typeof value !== 'object' || Array.isArray(value)) {
    section.append(make('p', 'Data snapshot tidak lengkap.'));
  } else {
    const status = { valid: ['Sudah bayar', 'paid'], batal: ['Batal', 'cancelled'], belum_bayar: ['Belum bayar', 'unpaid'] };
    const badge = Object.hasOwn(status, value.status) ? status[value.status] : null;
    section.append(fieldList(make, [
      ['Kode rumah', text(value.rumahId)], ['Periode iuran', periodLabel(text(value.periode))],
      ['Status', badge ? make('span', badge[0], `badge ${badge[1]}`) : missing],
      ['Nominal', money(value.nominal)], ['Petugas pencatat', identity(value.petugasId)],
      ['Waktu pencatatan', time(value.dibuatPada)], ['Pembatal', identity(value.dibatalkanOleh)],
      ['Waktu pembatalan', time(value.dibatalkanPada)], ['Catatan', text(value.catatan)]
    ]));
  }
  return section;
}

export function renderAuditItem(item, make = node) {
  const article = make('article', undefined, 'item audit-item');
  const label = typeof item.jenis === 'string' && Object.hasOwn(AUDIT_LABELS, item.jenis)
    ? AUDIT_LABELS[item.jenis] : 'Jenis tidak diketahui';
  const identities = [];
  function identity(uid) {
    if (uid == null) return missing;
    const label = make('span', `Petugas tidak diketahui (${uidText(uid)})`);
    if (text(uid) !== missing) identities.push([uid, label]);
    return label;
  }
  const metadata = fieldList(make, [
    ['Kode rumah', text(item.rumahId)], ['Periode iuran', periodLabel(text(item.periode))],
    [item.jenis === 'dibatalkan' ? 'Nominal catatan yang dibatalkan' : 'Nominal', money(item.sesudah?.nominal)],
    ['Waktu aktivitas', time(item.waktu)], ['Aktor', identity(item.aktorUid)]
  ]);
  const detail = make('details');
  const grid = make('div', undefined, 'audit-comparison');
  grid.append(snapshot(make, identity, 'Sebelum', item.sebelum, true), snapshot(make, identity, 'Sesudah', item.sesudah));
  const technical = make('details', undefined, 'technical-uid');
  const uid = value => value === undefined || value === null ? missing : uidText(value);
  technical.append(make('summary', 'Informasi teknis (UID)'), fieldList(make, [
    ['Aktor', item.aktorUid === null ? missing : uidText(item.aktorUid)], ['Pencatat (sebelum)', uid(item.sebelum?.petugasId)],
    ['Pembatal (sebelum)', uid(item.sebelum?.dibatalkanOleh)], ['Pencatat (sesudah)', uid(item.sesudah?.petugasId)],
    ['Pembatal (sesudah)', uid(item.sesudah?.dibatalkanOleh)]
  ]));
  detail.append(make('summary', 'Detail aktivitas'), grid, technical);
  article.append(make('strong', label), metadata, detail);
  return { article, identities };
}

export function createAudit({ listAuditPage, getUser, isActive, getSession, onDenied }) {
  const form = $('audit-filter'), list = $('audit-list'), status = $('audit-status');
  const previous = $('audit-previous'), next = $('audit-next'), retry = $('audit-retry');
  const actors = new Map();
  const controller = createAuditController({ listAuditPage, getUser, getSession, isActive, onDenied,
    onState(state) {
      // Do not strand keyboard focus on a control that is about to become unavailable.
      if ([previous, next, retry].includes(document.activeElement) && state.kind !== 'reset') status.focus();
      list.setAttribute('aria-busy', String(state.kind === 'loading'));
      status.classList.toggle('unpaid', state.kind === 'error' || state.kind === 'stale');
      retry.hidden = state.kind !== 'error';
      previous.disabled = next.disabled = true;
      actors.clear();
      list.replaceChildren();
      if (state.kind === 'loading') status.textContent = 'Memuat Audit Log…';
      else if (state.kind === 'error') {
        status.textContent = state.error.code === 'permission-denied' ? 'Akses Audit Log ditolak.'
          : state.error.code === 'failed-precondition' ? 'Audit Log belum dapat dimuat. Hubungi pengelola untuk memeriksa konfigurasi Firestore.'
            : 'Audit Log gagal dimuat. Periksa koneksi lalu coba lagi.';
      } else if (state.kind === 'stale') status.textContent = 'Halaman tidak tersedia. Pilih Muat terbaru.';
      else if (state.kind === 'page') {
        const { number, items, hasPrevious, hasNext } = state.page;
        status.textContent = items.length ? `Halaman ${number} · ${items.length} aktivitas pada halaman ini.`
          : 'Belum ada aktivitas yang cocok.';
        for (const item of items) {
          const { article, identities } = renderAuditItem(item);
          for (const [uid, label] of identities) {
            if (!actors.has(uid)) actors.set(uid, []);
            actors.get(uid).push(label);
          }
          list.append(article);
        }
        previous.disabled = !hasPrevious || number <= 1;
        next.disabled = !hasNext;
      } else status.textContent = '';
    },
    onActor(uid, name) { for (const actor of actors.get(uid) ?? []) actor.textContent = name; }
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const { jenis, rumahId, periode } = form.elements;
    try { controller.apply({ jenis: jenis.value, rumahId: rumahId.value, periode: periode.value }); }
    catch (error) { $('audit-filter-error').textContent = error.message; return; }
    $('audit-filter-error').textContent = '';
  });
  $('audit-reset').addEventListener('click', () => {
    form.reset();
    $('audit-filter-error').textContent = '';
    controller.apply({});
  });
  $('audit-refresh').addEventListener('click', controller.refresh);
  previous.addEventListener('click', controller.previous);
  next.addEventListener('click', controller.next);
  retry.addEventListener('click', controller.retry);

  function reset() {
    form.reset();
    $('audit-filter-error').textContent = '';
    controller.reset();
  }
  return { open: () => controller.apply({}), leave: reset, reset };
}