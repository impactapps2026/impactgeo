// Penyimpanan di perangkat (IndexedDB): proyek, jalur, titik GPS, foto, titik lapangan, peta PDF, tile offline,
// layer batas, area poligon, plot contoh, kunjungan ulang.
// Versi basis data baru memindahkan data ImpactGeo 2.0 secara otomatis.
'use strict'
;(() => {
const DB = {
  _db: null,
  open () {
    if (this._db) return Promise.resolve(this._db)
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('impactgeo', 4)
      req.onupgradeneeded = e => {
        const db = req.result, tx = req.transaction, old = e.oldVersion
        const ensure = (name, opts, idx = []) => {
          const os = db.objectStoreNames.contains(name) ? tx.objectStore(name) : db.createObjectStore(name, opts)
          for (const i of idx) if (!os.indexNames.contains(i)) os.createIndex(i, i)
          return os
        }
        const projects = ensure('projects', { keyPath: 'id', autoIncrement: true })
        const tracks = ensure('tracks', { keyPath: 'id', autoIncrement: true }, ['projectId'])
        const points = ensure('points', { keyPath: 'id', autoIncrement: true }, ['trackId'])
        const photos = ensure('photos', { keyPath: 'n' }, ['projectId'])
        ensure('marks', { keyPath: 'id', autoIncrement: true }, ['projectId'])
        ensure('docs', { keyPath: 'id', autoIncrement: true })
        ensure('tiles', { keyPath: 'k' })
        // 3.3: layer batas, area poligon, plot contoh, kunjungan ulang
        ensure('layers', { keyPath: 'id', autoIncrement: true })
        ensure('polys', { keyPath: 'id', autoIncrement: true }, ['projectId'])
        ensure('plots', { keyPath: 'id', autoIncrement: true }, ['projectId'])
        ensure('visits', { keyPath: 'id', autoIncrement: true }, ['projectId', 'ref'])
        if (old === 1) {
          // Migrasi 2.0: satu sesi → satu proyek + satu jalur
          let s = {}
          try { s = JSON.parse(localStorage.getItem('ig-session') || '{}') } catch {}
          projects.put({ id: 1, name: s.project || 'Survei lapangan', block: s.block || '', created: s.started || Date.now(), fields: [] })
          tracks.put({ id: 1, projectId: 1, name: 'Jalur 2.0', started: s.started || Date.now(), ended: Date.now(), distance: s.distance || 0, activeMs: s.activeMs || 0, state: 3 })
          points.openCursor().onsuccess = ev => { const c = ev.target.result; if (c) { const v = c.value; v.trackId = 1; c.update(v); c.continue() } }
          photos.openCursor().onsuccess = ev => { const c = ev.target.result; if (c) { const v = c.value; v.projectId = 1; c.update(v); c.continue() } }
          try { localStorage.setItem('ig-proj', '1') } catch {}
        }
      }
      req.onsuccess = () => { this._db = req.result; resolve(this._db) }
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('Tutup tab ImpactGeo lain lalu buka ulang'))
    })
  },
  async _tx (store, mode, fn) {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode), os = tx.objectStore(store)
      const out = fn(os)
      tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error || new Error('Penyimpanan HP penuh?'))
    })
  },
  put (store, value) { return this._tx(store, 'readwrite', os => os.put(value)) },
  get (store, key) { return this._tx(store, 'readonly', os => os.get(key)) },
  del (store, key) { return this._tx(store, 'readwrite', os => os.delete(key)) },
  clear (store) { return this._tx(store, 'readwrite', os => os.clear()) },
  all (store) { return this._tx(store, 'readonly', os => os.getAll()) },
  by (store, index, value) { return this._tx(store, 'readonly', os => os.index(index).getAll(value)) },
  delBy (store, index, value) {
    return this._tx(store, 'readwrite', os => { os.index(index).openKeyCursor(IDBKeyRange.only(value)).onsuccess = e => { const c = e.target.result; if (c) { os.delete(c.primaryKey); c.continue() } } })
  },
  putMany (store, values) { return this._tx(store, 'readwrite', os => { for (const v of values) os.put(v) }) },
  count (store) { return this._tx(store, 'readonly', os => os.count()) }
}

const Prefs = {
  get (k, def) { try { const v = localStorage.getItem('ig-' + k); return v == null ? def : JSON.parse(v) } catch { return def } },
  set (k, v) { try { localStorage.setItem('ig-' + k, JSON.stringify(v)) } catch {} }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {})
window.DB = DB
window.Prefs = Prefs
})()
