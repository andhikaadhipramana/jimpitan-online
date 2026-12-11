function snapshot(data) {
  if (!data) return null;
  const { rumahId, periode, nominal, petugasId, status, dibatalkanOleh, dibatalkanPada, catatan, dibuatPada } = data;
  return { rumahId, periode, nominal, petugasId, status, dibatalkanOleh, dibatalkanPada, catatan, dibuatPada };
}

const uncertain = new Set(['unavailable', 'deadline-exceeded', 'unknown', 'internal', 'cancelled', 'auth/network-request-failed']);

export function createPaymentAccess(db, auth, { collection, doc, runTransaction, serverTimestamp }) {
  function checkActor(uid) {
    if (!uid || auth.currentUser?.uid !== uid) throw new Error('Sesi sudah berubah. Masuk kembali atau muat ulang data.');
  }

  function withAudit(uid, target, prepare) {
    const log = doc(collection(db, 'auditPembayaran'));
    return transact();

    async function transact() {
      for (let attempt = 1; ; attempt++) {
        try {
          return await runTransaction(db, async transaction => {
            checkActor(uid);
            const current = (await transaction.get(target)).data();
            checkActor(uid);
            const { kind, after } = prepare(current, serverTimestamp());
            transaction.set(target, { ...after, auditTerakhirId: log.id });
            transaction.set(log, {
              aktivitasId: log.id, pembayaranId: target.id, rumahId: after.rumahId, periode: after.periode,
              jenis: kind, aktorUid: uid, waktu: kind === 'dibatalkan' ? after.dibatalkanPada : after.dibuatPada,
              sebelum: snapshot(current), sesudah: after
            });
          }, { maxAttempts: 1 });
        } catch (error) {
          // Only retry a reported conflict, not a commit whose outcome may be unknown.
          if (error.code === 'aborted' && attempt < 3) continue;
          if (uncertain.has(error.code)) {
            throw new Error('Hasil transaksi belum dapat dipastikan. Periksa ulang status pembayaran dan muat ulang Riwayat sebelum mencoba lagi.', { cause: error });
          }
          throw error;
        }
      }
    }
  }

  function savePayment(uid, code, period, nominal, catatan) {
    const target = doc(db, 'pembayaran', `${code}_${period}`);
    return withAudit(uid, target, (current, time) => {
      if (current?.status === 'valid') throw new Error('Periode ini sudah dibayar. Tidak ada catatan baru yang disimpan.');
      if (current && current.status !== 'batal') throw new Error('Status pembayaran tidak dikenali. Muat ulang data.');
      return {
        kind: current ? 'dicatat_ulang' : 'dibuat',
        after: { rumahId: code, periode: period, nominal, petugasId: uid, status: 'valid',
          dibatalkanOleh: null, dibatalkanPada: null, catatan, dibuatPada: time }
      };
    });
  }

  function cancelPayment(uid, item) {
    const target = doc(db, 'pembayaran', item.id);
    return withAudit(uid, target, (current, time) => {
      if (current?.status !== 'valid' || !current.dibuatPada.isEqual(item.dibuatPada)
        || (current.auditTerakhirId ?? null) !== (item.auditTerakhirId ?? null)) {
        throw new Error('Catatan sudah berubah. Muat ulang riwayat sebelum membatalkan.');
      }
      // Firestore Rules enforce that only the owner or an active admin can cancel.
      return {
        kind: 'dibatalkan',
        after: { ...snapshot(current), status: 'batal', dibatalkanOleh: uid, dibatalkanPada: time }
      };
    });
  }

  return { savePayment, cancelPayment };
}