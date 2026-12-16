import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { renderPng } from "./draw.ts";
import { ACCEPT_ATTR, fileToDataUrl, labelFromFile } from "./images.ts";
import { exportJson, importJson, type ImportOk } from "./io.ts";
import { fill, formatKb, type Copy, type Lang } from "./messages.ts";
import {
  ITEMS_MAX,
  LISTS_MAX,
  ROWS_MAX,
  addItem,
  addRow,
  cancel as cancelCarry,
  carryStep,
  contrast,
  drop as dropCarry,
  itemCount,
  itemName,
  locate,
  moveRow,
  moveTo,
  navigate,
  newList,
  pickUp,
  recolorRow,
  removeItem,
  removeRow,
  renameRow,
  textOn,
  updateItem,
  type Carry,
  type Pos,
  type TierList,
} from "./model.ts";
import { readMerkliste } from "./merkliste.ts";
import { keyIntent, pollPads, type Intent, type PadLike, type PadsMemory } from "./pad.ts";
import { fileName } from "./png.ts";
import { STORAGE_BUDGET, loadStore, persist, type LoadStatus, type Store, type StorageLike } from "./storage.ts";

function browserStorage(): StorageLike | null {
  try {
    const s = window.localStorage;
    s.getItem("consolecheat-theme");
    return s;
  } catch {
    return null;
  }
}

function readPads(): PadLike[] {
  try {
    const list = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    return Array.from(list ?? []).filter((p): p is Gamepad => !!p) as unknown as PadLike[];
  } catch {
    return [];
  }
}

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Notice = { tone: "ok" | "bad" | "warn"; text: string } | null;
type UndoEntry = { listId: string; before: TierList; id: string };
type Drag = { id: string; x: number; y: number };

/** Text field that commits on blur or Enter (so trimming never fights the cursor). */
function TextField({ value, onCommit, label, testId, maxLength, className = "" }: { value: string; onCommit: (v: string) => void; label: string; testId: string; maxLength: number; className?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={"field " + className}
      aria-label={label}
      data-testid={testId}
      value={draft}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (draft !== value) onCommit(draft);
        }
      }}
    />
  );
}

export function TierListApp({ text, lang, generation }: { text: Copy; lang: Lang; generation: number }) {
  const storageRef = useRef<StorageLike | null>(null);
  const init = useRef<{ store: Store; status: LoadStatus; raw: string | null } | null>(null);
  if (!init.current) {
    storageRef.current = browserStorage();
    init.current = loadStore(storageRef.current, text.listDefault);
  }
  const [store, setStore] = useState<Store>(init.current.store);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(init.current.status);
  const lastRaw = useRef<string | null>(init.current.raw);
  const storeRef = useRef(store);
  const [notice, setNotice] = useState<Notice>(null);
  const [live, setLive] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const [carry, setCarry] = useState<Carry | null>(null);
  const carryRef = useRef<Carry | null>(null);
  const [undo, setUndo] = useState<UndoEntry[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<Pos | null>(null);
  const dragRef = useRef<{ id: string; sx: number; sy: number; x: number; y: number; started: boolean; target: Pos | null } | null>(null);
  const focusReq = useRef<string | null>(null);
  const [broken, setBroken] = useState<Record<string, true>>({});
  const [pads, setPads] = useState<string[]>([]);
  const [preview, setPreview] = useState<ImportOk | null>(null);
  const [ioMsg, setIoMsg] = useState<Notice>(null);
  const [pngMsg, setPngMsg] = useState<Notice>(null);
  const [pngSize, setPngSize] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [usedChars, setUsedChars] = useState(init.current.raw?.length ?? 0);
  const merkliste = useMemo(() => readMerkliste(storageRef.current), [generation]);
  const importRef = useRef<HTMLInputElement>(null);
  const itemImageRef = useRef<HTMLInputElement>(null);
  const firstGen = useRef(generation);

  const list = store.lists.find((l) => l.id === store.active) ?? store.lists[0];
  storeRef.current = store;
  selectedRef.current = selected;
  carryRef.current = carry;

  // Data deleted on the Datenschutz page: start over from the (now empty) storage.
  useEffect(() => {
    if (generation === firstGen.current) return;
    firstGen.current = generation;
    const fresh = loadStore(storageRef.current, text.listDefault);
    lastRaw.current = fresh.raw;
    setStore(fresh.store);
    setLoadStatus(fresh.status);
    setUndo([]);
    setCarry(null);
    setSelected(null);
    setUsedChars(fresh.raw?.length ?? 0);
  }, [generation, text.listDefault]);

  /** Applies a change; save=false keeps it in memory only (while an item is carried). */
  const commit = useCallback(
    (next: Store, opts: { save?: boolean; fallback?: Store } = {}) => {
      storeRef.current = next;
      if (opts.save === false) {
        setStore(next);
        return "unchanged" as const;
      }
      const r = persist(storageRef.current, next, lastRaw.current, opts.fallback);
      lastRaw.current = r.raw;
      storeRef.current = r.store;
      setStore(r.store);
      if (r.raw) setUsedChars(r.raw.length);
      if (r.status === "imageDropped") setNotice({ tone: "warn", text: text.imageQuota });
      else if (r.status === "unsaved") setNotice({ tone: "bad", text: text.quotaUnsaved });
      else if (r.status === "blocked") setNotice({ tone: "warn", text: text.storageBlocked });
      else if (r.status === "ok") setNotice((n) => (n && (n.text === text.quotaUnsaved || n.text === text.storageBlocked) ? null : n));
      return r.status;
    },
    [text],
  );

  const withList = (s: Store, l: TierList): Store => ({ ...s, lists: s.lists.map((x) => (x.id === l.id ? l : x)) });
  const activeOf = (s: Store) => s.lists.find((l) => l.id === s.active) ?? s.lists[0];

  /** Non-move edits make the move history meaningless, so undo is cleared. */
  const editList = (fn: (l: TierList) => TierList, opts: { fallback?: (l: TierList) => TierList } = {}) => {
    const cur = storeRef.current;
    const l = activeOf(cur);
    const next = fn(l);
    if (next === l) return false;
    setUndo([]);
    commit(withList(cur, next), opts.fallback ? { fallback: withList(cur, opts.fallback(l)) } : {});
    return true;
  };

  const rowName = (l: TierList, c: number) => (c >= l.rows.length ? text.pool : l.rows[c].label || "#" + (c + 1));
  const posText = (tpl: string, l: TierList, id: string) => {
    const p = locate(l, id);
    if (!p) return "";
    const n = c2len(l, p.c);
    return fill(tpl, { label: itemName(l.items[id], text.imageWord), row: rowName(l, p.c), i: p.i + 1, n });
  };
  const c2len = (l: TierList, c: number) => (c >= l.rows.length ? l.pool.length : l.rows[c].items.length);

  const focusItem = (id: string | null) => {
    focusReq.current = id;
  };
  useEffect(() => {
    const id = focusReq.current;
    if (!id) return;
    focusReq.current = null;
    const el = document.querySelector<HTMLElement>('[data-item-id="' + CSS.escape(id) + '"]');
    if (el && document.activeElement !== el) el.focus({ preventScroll: false });
  });

  /** Keyboard and gamepad share this: pick up, move, drop, cancel, and focus navigation. */
  const handleIntent = useCallback(
    (intent: Intent, fromId?: string | null) => {
      const cur = storeRef.current;
      const l = activeOf(cur);
      const c = carryRef.current;
      if (c && l.items[c.id]) {
        if (intent === "grab") {
          const { changed } = dropCarry(l, c);
          if (changed) setUndo((u) => [...u, { listId: l.id, before: c.before, id: c.id }].slice(-20));
          carryRef.current = null;
          setCarry(null);
          commit(cur);
          setLive(posText(text.dropped, l, c.id));
          focusItem(c.id);
          return;
        }
        if (intent === "cancel") {
          const back = cancelCarry(c);
          carryRef.current = null;
          setCarry(null);
          commit(withList(cur, back));
          setLive(posText(text.cancelled, back, c.id));
          focusItem(c.id);
          return;
        }
        const r = carryStep(l, c, intent);
        if (r.moved) commit(withList(cur, r.list), { save: false });
        setLive(posText(r.moved ? text.pos : text.edge, r.list, c.id));
        focusItem(c.id);
        return;
      }
      const sel = fromId ?? (selectedRef.current && l.items[selectedRef.current] ? selectedRef.current : null);
      if (intent === "grab") {
        const id = sel ?? navigate(l, null, "down");
        if (!id) return;
        const k = pickUp(l, id);
        if (!k) return;
        carryRef.current = k;
        setCarry(k);
        setSelected(id);
        setLive(posText(text.picked, l, id));
        focusItem(id);
        return;
      }
      if (intent === "cancel") return;
      const id = navigate(l, sel, intent);
      if (!id) {
        if (sel) setLive(posText(text.pos, l, sel));
        return;
      }
      setSelected(id);
      setLive(posText(text.pos, l, id));
      focusItem(id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit, text],
  );

  function onItemKey(e: ReactKeyboardEvent<HTMLElement>, id: string) {
    if (e.key === "Tab" && carryRef.current) {
      handleIntent("cancel");
      return;
    }
    const intent = keyIntent(e, !!carryRef.current);
    if (!intent) return;
    e.preventDefault();
    e.stopPropagation();
    handleIntent(intent, id);
  }

  // Gamepad polling on requestAnimationFrame (D-pad/stick, × pick up/drop, ○ cancel).
  useEffect(() => {
    let raf = 0;
    let memory: PadsMemory = {};
    let last = "";
    const loop = () => {
      const r = pollPads(readPads(), memory);
      memory = r.memory;
      const key = r.connected.join("|");
      if (key !== last) {
        last = key;
        setPads(r.connected);
      }
      for (const it of r.intents) handleIntent(it);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [handleIntent]);

  // ---- pointer drag (mouse, pen and touch) -----------------------------------

  function hitTest(x: number, y: number, dragId: string): Pos | null {
    const boxes = Array.from(document.querySelectorAll<HTMLElement>("[data-container]"));
    let best: { el: HTMLElement; d: number } | null = null;
    for (const el of boxes) {
      const r = el.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = dx + dy;
      if (!best || d < best.d) best = { el, d };
    }
    if (!best || best.d > 80) return null;
    const c = Number(best.el.dataset.container);
    let i = 0;
    for (const it of Array.from(best.el.querySelectorAll<HTMLElement>("[data-item-id]"))) {
      if (it.dataset.itemId === dragId) continue;
      const r = it.getBoundingClientRect();
      if (y > r.bottom || (y >= r.top && x > r.left + r.width / 2)) i += 1;
    }
    return { c, i };
  }

  useEffect(() => {
    if (!drag) return;
    let raf = 0;
    const tick = () => {
      const d = dragRef.current;
      if (!d || !d.started) return;
      const edge = 56;
      let dy = 0;
      if (d.y < edge) dy = -Math.ceil((edge - d.y) / 4);
      else if (d.y > window.innerHeight - edge) dy = Math.ceil((d.y - (window.innerHeight - edge)) / 4);
      if (dy) {
        window.scrollBy(0, dy);
        d.target = hitTest(d.x, d.y, d.id);
        setTarget(d.target);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag !== null]);

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (e.button !== 0 || carryRef.current) return;
    dragRef.current = { id, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, started: false, target: null };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is optional.
    }
  }
  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const d = dragRef.current;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.started) {
      if (Math.hypot(d.x - d.sx, d.y - d.sy) < 6) return;
      d.started = true;
    }
    e.preventDefault();
    d.target = hitTest(d.x, d.y, d.id);
    setDrag({ id: d.id, x: d.x, y: d.y });
    setTarget(d.target);
  }
  function endDrag(e: ReactPointerEvent<HTMLElement>, cancelled: boolean) {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    setTarget(null);
    if (!d) return;
    if (!d.started) {
      if (!cancelled) {
        setSelected(d.id);
        (e.currentTarget as HTMLElement).focus();
      }
      return;
    }
    if (cancelled || !d.target) return;
    const cur = storeRef.current;
    const l = activeOf(cur);
    const next = moveTo(l, d.id, d.target);
    if (next === l) return;
    setUndo((u) => [...u, { listId: l.id, before: l, id: d.id }].slice(-20));
    commit(withList(cur, next));
    setSelected(d.id);
    setLive(posText(text.dropped, next, d.id));
    focusItem(d.id);
  }

  function doUndo() {
    const cur = storeRef.current;
    const l = activeOf(cur);
    const last = [...undo].reverse().find((u) => u.listId === l.id);
    if (!last) return;
    setUndo((u) => u.filter((x) => x !== last));
    commit(withList(cur, last.before));
    setLive(posText(text.undone, last.before, last.id));
    setSelected(last.id);
    focusItem(last.id);
  }

  // ---- items -------------------------------------------------------------------

  function addText() {
    const label = newLabel.trim();
    if (!label) return;
    if (itemCount(list) >= ITEMS_MAX) {
      setNotice({ tone: "bad", text: text.itemsFull });
      return;
    }
    if (editList((l) => addItem(l, label))) {
      setNewLabel("");
      setLive(fill(text.added, { label }));
    }
  }

  async function addFiles(files: FileList | File[] | null) {
    if (!files) return;
    const errors: string[] = [];
    for (const f of Array.from(files)) {
      if (itemCount(activeOf(storeRef.current)) >= ITEMS_MAX) {
        errors.push(text.itemsFull);
        break;
      }
      const r = await fileToDataUrl(f);
      if (!r.ok) {
        errors.push(fill(text.imageErrors[r.error], { name: f.name }));
        continue;
      }
      const label = labelFromFile(f.name) || text.imageWord;
      const id = "i" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      editList((l) => addItem(l, label, r.url, id), { fallback: (l) => addItem(l, label, null, id) });
      setLive(fill(text.added, { label }));
    }
    if (errors.length) setNotice({ tone: "bad", text: errors.join(" ") });
  }

  async function setItemImage(file: File | undefined) {
    if (!file || !selected) return;
    const r = await fileToDataUrl(file);
    if (!r.ok) {
      setNotice({ tone: "bad", text: fill(text.imageErrors[r.error], { name: file.name }) });
      return;
    }
    const id = selected;
    editList((l) => updateItem(l, id, { image: r.url }), { fallback: (l) => l });
    setBroken((b) => {
      const n = { ...b };
      delete n[id];
      return n;
    });
  }

  // ---- lists -------------------------------------------------------------------

  function addList() {
    const cur = storeRef.current;
    if (cur.lists.length >= LISTS_MAX) return;
    const l = newList(fill(text.listN, { n: cur.lists.length + 1 }));
    setUndo([]);
    commit({ ...cur, lists: [...cur.lists, l], active: l.id });
  }
  function deleteList() {
    const cur = storeRef.current;
    if (cur.lists.length <= 1) return;
    const lists = cur.lists.filter((l) => l.id !== cur.active);
    setUndo([]);
    setConfirmDelete(false);
    commit({ ...cur, lists, active: lists[0].id });
  }

  // ---- export / import -------------------------------------------------------

  async function exportPng() {
    setPngMsg({ tone: "ok", text: text.exportPngBusy });
    try {
      const r = await renderPng(list, { hidePool: store.hidePool, poolLabel: text.pool, titleFallback: text.title });
      download(fileName(list.title) + ".png", r.blob);
      setPngSize(r.width + "x" + r.height);
      setPngMsg({ tone: "ok", text: fill(text.exportPngDone, { w: r.width, h: r.height }) });
    } catch {
      setPngMsg({ tone: "bad", text: text.exportPngFailed });
    }
  }

  async function onImportFile(file: File | undefined) {
    setPreview(null);
    setIoMsg(null);
    if (!file) return;
    let content: string;
    try {
      content = await file.text();
    } catch {
      setIoMsg({ tone: "bad", text: text.issues.read });
      return;
    }
    const r = importJson(content);
    if (!r.ok) {
      setIoMsg({ tone: "bad", text: text.issues[r.error] + (r.where ? " (" + fill(text.issueAt, { where: r.where }) + ")" : "") });
      return;
    }
    setPreview(r);
  }
  function applyImport(mode: "add" | "replace") {
    if (!preview) return;
    const cur = storeRef.current;
    if (mode === "add" && cur.lists.length + preview.lists.length > LISTS_MAX) {
      setIoMsg({ tone: "bad", text: text.importTooMany });
      return;
    }
    const lists = mode === "add" ? [...cur.lists, ...preview.lists] : preview.lists;
    setUndo([]);
    setCarry(null);
    commit({ ...cur, lists, active: preview.lists[0].id });
    setPreview(null);
    if (importRef.current) importRef.current.value = "";
    setIoMsg({ tone: "ok", text: text.importDone });
  }

  // ---- render ------------------------------------------------------------------

  const tabbable = selected && list.items[selected] ? selected : (list.rows.find((r) => r.items.length)?.items[0] ?? list.pool[0] ?? null);
  const sel = selected ? list.items[selected] : undefined;
  const merklisteLabels = useMemo(() => new Set(Object.values(list.items).map((i) => i.label.toLocaleLowerCase(lang))), [list, lang]);

  const renderItems = (ids: string[], c: number) => {
    const out: ReactNode[] = [];
    let k = 0;
    const marker = (key: string) => <span key={key} className="tier-marker" aria-hidden="true" data-testid="drop-marker" />;
    for (const id of ids) {
      if (drag && target && target.c === c && id !== drag.id && k === target.i) out.push(marker("m"));
      if (!drag || id !== drag.id) k += 1;
      const it = list.items[id];
      if (!it) continue;
      const name = itemName(it, text.imageWord);
      const showImg = !!it.image && !broken[id];
      const carried = carry?.id === id;
      out.push(
        <div
          key={id}
          role="button"
          tabIndex={tabbable === id ? 0 : -1}
          data-item-id={id}
          data-testid={"item-" + (it.label || id)}
          aria-label={name}
          aria-pressed={carried ? true : undefined}
          aria-describedby="item-hint"
          aria-current={selected === id ? "true" : undefined}
          className={"tier-item" + (showImg ? " has-img" : "") + (carried ? " is-carried" : "") + (drag?.id === id ? " is-dragging" : "") + (selected === id ? " is-selected" : "")}
          onPointerDown={(e) => onPointerDown(e, id)}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
          onKeyDown={(e) => onItemKey(e, id)}
          onFocus={() => setSelected(id)}
        >
          {showImg ? <img src={it.image as string} alt="" draggable={false} onError={() => setBroken((b) => ({ ...b, [id]: true }))} /> : null}
          {it.label || !showImg ? <span className={showImg ? "tier-cap" : "tier-text"}>{name}</span> : null}
        </div>,
      );
    }
    if (drag && target && target.c === c && k <= target.i) out.push(marker("m-end"));
    return out;
  };

  const containerRow = (label: string, color: string | null, ids: string[], c: number, key: string, testId: string) => (
    <div className="tier-row" key={key} data-testid={testId}>
      <div className="tier-label" style={color ? { background: color, color: textOn(color) } : undefined}>
        <span>{label}</span>
      </div>
      <div className="tier-items" data-container={c} role="group" aria-label={label}>
        {renderItems(ids, c)}
        {ids.length === 0 ? <span className="tier-empty">{c >= list.rows.length ? text.poolEmpty : text.rowEmpty}</span> : null}
      </div>
    </div>
  );

  const dragItem = drag ? list.items[drag.id] : undefined;

  return (
    <div className="grid gap-6">
      {loadStatus === "corrupt" ? (
        <p className="notice-warn text-sm" role="alert" data-testid="storage-corrupt">{text.storageCorrupt}</p>
      ) : loadStatus === "blocked" ? (
        <p className="notice-warn text-sm" role="alert" data-testid="storage-blocked">{text.storageBlocked}</p>
      ) : null}
      {notice ? (
        <p className={"text-sm notice-" + notice.tone} role="alert" data-testid="notice">{notice.text}</p>
      ) : null}

      <div className="panel flex min-w-0 flex-wrap items-end gap-3 rounded-xl p-4">
        {store.lists.length > 1 ? (
          <label className="block min-w-0 text-sm">
            {text.listLabel}
            <select className="field mt-1" data-testid="list-select" value={list.id} onChange={(e) => { setUndo([]); setCarry(null); commit({ ...storeRef.current, active: e.target.value }); }}>
              {store.lists.map((l, i) => (
                <option key={l.id} value={l.id}>{l.title || fill(text.listN, { n: i + 1 })}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block min-w-0 flex-1 text-sm">
          {text.listTitle}
          <TextField className="mt-1" value={list.title} label={text.listTitle} testId="list-title" maxLength={80} onCommit={(v) => editList((l) => ({ ...l, title: v.replace(/\s+/g, " ").trim().slice(0, 80) }))} />
        </label>
        <button type="button" className="btn btn-ghost" data-testid="list-new" disabled={store.lists.length >= LISTS_MAX} onClick={addList}>{text.newList}</button>
        <button type="button" className="btn btn-bad" data-testid="list-delete" disabled={store.lists.length <= 1} onClick={() => setConfirmDelete(true)}>{text.deleteList}</button>
        {confirmDelete ? (
          <div role="alertdialog" aria-labelledby="list-del-ask" className="w-full rounded-lg border border-line p-3">
            <p id="list-del-ask" className="text-sm">{fill(text.deleteListAsk, { title: list.title || text.title })}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-bad" data-testid="list-delete-yes" onClick={deleteList}>{text.deleteListYes}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>{text.cancel}</button>
            </div>
          </div>
        ) : null}
      </div>

      <section className="panel min-w-0 rounded-xl p-3 sm:p-4" aria-labelledby="board-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="board-title" className="min-w-0 break-words font-display text-xl font-semibold" data-testid="board-title">{list.title || text.title}</h3>
          <button type="button" className="btn btn-ghost" data-testid="undo" disabled={!undo.some((u) => u.listId === list.id)} onClick={doUndo}>{text.undo}</button>
        </div>
        <p id="item-hint" className="sr-only">{text.itemHint}</p>
        <div className="tier-board mt-3" data-testid="board" aria-label={fill(text.boardLabel, { title: list.title || text.title })}>
          {list.rows.map((r, c) => containerRow(r.label, r.color, r.items, c, r.id, "row-" + c))}
          {containerRow(text.pool, null, list.pool, list.rows.length, "pool", "pool")}
        </div>
        <p className="sr-only" aria-live="polite" data-testid="live">{live}</p>
        <p className="mt-2 min-h-5 text-sm text-muted" aria-hidden="true" data-testid="live-visible">{live}</p>
        <p className="text-xs text-subtle" data-testid="pads">{pads.length ? fill(text.padList, { list: pads.map((p) => p.slice(0, 40)).join(", ") }) : text.padNone}</p>
      </section>

      {drag && dragItem ? (
        <div className="tier-ghost" style={{ left: drag.x - 36, top: drag.y - 36 }} aria-hidden="true" data-testid="ghost">
          {dragItem.image && !broken[drag.id] ? <img src={dragItem.image} alt="" /> : <span className="tier-text">{itemName(dragItem, text.imageWord)}</span>}
        </div>
      ) : null}

      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <section className="panel min-w-0 rounded-xl p-4 sm:p-6" aria-labelledby="add-h">
          <h3 id="add-h" className="font-display text-lg font-semibold">{text.addHeading}</h3>
          <form className="mt-3 flex min-w-0 gap-2" onSubmit={(e) => { e.preventDefault(); addText(); }}>
            <input className="field min-w-0 flex-1" aria-label={text.addLabel} placeholder={text.addLabel} data-testid="add-label" maxLength={60} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
            <button type="submit" className="btn btn-primary shrink-0" data-testid="add-button">{text.addButton}</button>
          </form>
          <label className="mt-4 block text-sm" htmlFor="add-files">{text.addImages}</label>
          <input id="add-files" type="file" multiple accept={ACCEPT_ATTR} className="mt-1 block w-full max-w-full text-sm" data-testid="add-files" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
          <div
            className="tier-dropzone mt-3 rounded-lg p-4 text-center text-sm text-muted"
            data-testid="file-drop"
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
            onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files); }}
          >
            {text.dropFiles}
          </div>
          <p className="mt-2 text-xs text-subtle">{text.imageHint}</p>
          <p className="mt-2 text-xs text-subtle" data-testid="usage">{fill(text.usage, { used: formatKb(usedChars, lang), total: formatKb(STORAGE_BUDGET, lang) })}</p>
          {merkliste.length ? (
            <details className="mt-4" data-testid="merkliste">
              <summary className="cursor-pointer text-sm font-semibold">{text.merklisteHeading + " (" + merkliste.length + ")"}</summary>
              <p className="mt-1 text-xs text-subtle">{text.merklisteHint}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {merkliste.map((m) => (
                  <button key={m} type="button" className="chip" aria-label={fill(text.merklisteAdd, { name: m })} disabled={merklisteLabels.has(m.toLocaleLowerCase(lang))} onClick={() => { editList((l) => addItem(l, m)); setLive(fill(text.added, { label: m })); }}>
                    {"+ " + m}
                  </button>
                ))}
              </div>
            </details>
          ) : null}
        </section>

        <section className="panel min-w-0 rounded-xl p-4 sm:p-6" aria-labelledby="sel-h">
          <h3 id="sel-h" className="font-display text-lg font-semibold">{text.selectedHeading}</h3>
          {sel && selected ? (
            <div className="mt-3 grid gap-2" data-testid="selected">
              <label className="block text-sm">
                {text.itemLabel}
                <TextField className="mt-1" value={sel.label} label={text.itemLabel} testId="sel-label" maxLength={60} onCommit={(v) => editList((l) => updateItem(l, selected, { label: v }))} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost" onClick={() => itemImageRef.current?.click()}>{text.addImageToItem}</button>
                <input ref={itemImageRef} type="file" accept={ACCEPT_ATTR} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="sel-image" onChange={(e) => { void setItemImage(e.target.files?.[0]); e.target.value = ""; }} />
                {sel.image ? <button type="button" className="btn btn-ghost" data-testid="sel-remove-image" disabled={!sel.label} onClick={() => editList((l) => updateItem(l, selected, { image: null }))}>{text.removeImage}</button> : null}
                <button type="button" className="btn btn-bad" data-testid="sel-delete" onClick={() => { const name = itemName(sel, text.imageWord); editList((l) => removeItem(l, selected)); setSelected(null); setLive(fill(text.itemDeleted, { label: name })); }}>{text.deleteItem}</button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">{text.selectedNone}</p>
          )}

          <h3 className="mt-6 font-display text-lg font-semibold">{text.rowsHeading}</h3>
          <ol className="mt-3 grid gap-2" data-testid="row-editor">
            {list.rows.map((r, i) => {
              const fg = textOn(r.color);
              return (
                <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-1">
                  <span className="tier-swatch" style={{ background: r.color, color: fg }} title={fill(text.contrastInfo, { ratio: contrast(r.color, fg).toFixed(1) })} data-testid={"row-contrast-" + i} data-ratio={contrast(r.color, fg).toFixed(2)}>Aa</span>
                  <TextField className="w-20 min-w-0 flex-1" value={r.label} label={fill(text.rowLabel, { n: i + 1 })} testId={"row-label-" + i} maxLength={24} onCommit={(v) => editList((l) => renameRow(l, r.id, v))} />
                  <input type="color" className="tier-color" aria-label={fill(text.rowColor, { n: i + 1 })} data-testid={"row-color-" + i} value={r.color} onChange={(e) => editList((l) => recolorRow(l, r.id, e.target.value))} />
                  <button type="button" className="btn btn-ghost px-2" aria-label={fill(text.rowUp, { n: i + 1 })} data-testid={"row-up-" + i} disabled={i === 0} onClick={() => editList((l) => moveRow(l, i, i - 1))}>↑</button>
                  <button type="button" className="btn btn-ghost px-2" aria-label={fill(text.rowDown, { n: i + 1 })} data-testid={"row-down-" + i} disabled={i === list.rows.length - 1} onClick={() => editList((l) => moveRow(l, i, i + 1))}>↓</button>
                  <button
                    type="button"
                    className="btn btn-bad px-2"
                    aria-label={fill(text.rowDelete, { n: i + 1 })}
                    data-testid={"row-delete-" + i}
                    disabled={list.rows.length <= 1}
                    onClick={() => { const n = r.items.length; if (editList((l) => removeRow(l, r.id))) setLive(fill(text.rowDeleted, { label: r.label, n })); }}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ol>
          <button type="button" className="btn btn-ghost mt-3" data-testid="row-add" disabled={list.rows.length >= ROWS_MAX} onClick={() => editList((l) => addRow(l, String(l.rows.length + 1)))}>{text.rowAdd}</button>
          <p className="mt-2 text-xs text-subtle">{text.rowsHint}</p>
        </section>
      </div>

      <section className="panel min-w-0 rounded-xl p-4 sm:p-6" aria-labelledby="io-h">
        <h3 id="io-h" className="font-display text-lg font-semibold">{text.exportHeading}</h3>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" data-testid="export-png" data-size={pngSize} onClick={() => void exportPng()}>{text.exportPng}</button>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" data-testid="hide-pool" checked={store.hidePool} onChange={(e) => commit({ ...storeRef.current, hidePool: e.target.checked })} />
            {text.hidePool}
          </label>
        </div>
        {pngMsg ? <p className={"mt-2 text-sm notice-" + pngMsg.tone} role="status" data-testid="png-msg">{pngMsg.text}</p> : null}
        <button type="button" className="btn btn-ghost mt-4" data-testid="export-json" onClick={() => download("tierlists.json", new Blob([exportJson(store.lists)], { type: "application/json" }))}>{text.exportJson}</button>
        <label className="mt-4 block text-sm" htmlFor="import-file">{text.importLabel}</label>
        <input id="import-file" ref={importRef} type="file" accept=".json,application/json" className="mt-1 block w-full max-w-full text-sm" data-testid="import-file" onChange={(e) => void onImportFile(e.target.files?.[0])} />
        <p className="mt-1 text-xs text-subtle">{text.importHint}</p>
        {ioMsg ? <p className={"mt-2 text-sm notice-" + ioMsg.tone} role={ioMsg.tone === "ok" ? "status" : "alert"} data-testid={ioMsg.tone === "ok" ? "import-ok" : "import-error"}>{ioMsg.text}</p> : null}
        {preview ? (
          <div className="mt-3 rounded-lg border border-line p-3" role="region" aria-label={text.previewTitle} data-testid="preview">
            <p className="text-sm font-semibold">{text.previewTitle}</p>
            <p className="mt-1 text-sm" data-testid="preview-text">{fill(text.previewText, { lists: preview.lists.length, items: preview.items, images: preview.images })}</p>
            <ul className="mt-1 text-xs text-muted">
              {preview.lists.map((l, i) => (
                <li key={l.id} className="truncate">{(l.title || fill(text.listN, { n: i + 1 })) + " · " + l.rows.map((r) => r.label).join(" ")}</li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" data-testid="preview-add" onClick={() => applyImport("add")}>{text.previewAdd}</button>
              <button type="button" className="btn btn-ghost" data-testid="preview-replace" onClick={() => applyImport("replace")}>{text.previewReplace}</button>
              <button type="button" className="btn btn-ghost" data-testid="preview-cancel" onClick={() => { setPreview(null); if (importRef.current) importRef.current.value = ""; }}>{text.previewCancel}</button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
