// Penyimpanan permanen di perangkat (IndexedDB): titik jalur, foto, dan PDF peta.
// Data tetap ada walau aplikasi ditutup atau HP dimulai ulang.
'use strict'

const DB = {
  _db: null,
  open () {
    if (this._db) return Promise.resolve(this._db)
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('impactgeo', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        db.createObjectStore('points', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('photos', { keyPath: 'n' })
        db.createObjectStore('docs', { keyPath: 'id', autoIncrement: true })
      }
      req.onsuccess = () => { this._db = req.result; resolve(this._db) }
      req.onerror = () => reject(req.error)
    })
  },
  async _tx (store, mode, fn) {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode), os = tx.objectStore(store)
      let out
      Promise.resolve(fn(os)).then(r => { out = r })
      tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error || new Error('Penyimpanan dibatalkan (memori penuh?)'))
    })
  },
  put (store, value) { return this._tx(store, 'readwrite', os => os.put(value)) },
  del (store, key) { return this._tx(store, 'readwrite', os => os.delete(key)) },
  clear (store) { return this._tx(store, 'readwrite', os => os.clear()) },
  all (store) { return this._tx(store, 'readonly', os => os.getAll()) }
}

// Pengaturan kecil disimpan di localStorage
const Prefs = {
  get (k, def) { try { const v = localStorage.getItem('ig-' + k); return v == null ? def : JSON.parse(v) } catch { return def } },
  set (k, v) { try { localStorage.setItem('ig-' + k, JSON.stringify(v)) } catch {} }
}

// Minta browser tidak menghapus data saat memori menipis
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {})

window.DB = DB
window.Prefs = Prefs
