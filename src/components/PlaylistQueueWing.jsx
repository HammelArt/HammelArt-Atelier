import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Disc3,
  Download,
  GripVertical,
  Library,
  ListMusic,
  ListPlus,
  Pencil,
  Play,
  Plus,
  Save,
  Search,
  Shuffle,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  audioController,
  formatAudioTime,
  getAudioCoverUrl,
} from "../utils/audioPlayer";
import { formatPlaylistDuration, playlistStore } from "../utils/audioPlaylists";

const QUEUE_TAB_KEY = "hm_bp_queue_tab_v1";

function readStoredQueueTab() {
  try {
    const v = window.localStorage.getItem(QUEUE_TAB_KEY);
    return v === "playlists" ? "playlists" : "queue";
  } catch {
    return "queue";
  }
}

function trackTitle(track) {
  return track?.title || track?.filename?.replace(/\.[^/.]+$/, "") || "Untitled";
}

function sortTrackList(list, mode) {
  const arr = [...list];
  if (mode === "reverse") {
    return arr.reverse();
  }
  const strOf = (t, key) =>
    String((t?.[key] ?? (key === "title" ? trackTitle(t) : "")) || "").toLowerCase();
  arr.sort((a, b) => {
    if (mode === "title") return strOf(a, "title").localeCompare(strOf(b, "title"));
    if (mode === "artist") {
      return (
        strOf(a, "artist").localeCompare(strOf(b, "artist")) ||
        strOf(a, "title").localeCompare(strOf(b, "title"))
      );
    }
    if (mode === "duration") return (Number(a?.duration_sec) || 0) - (Number(b?.duration_sec) || 0);
    if (mode === "bpm") return (Number(b?.bpm) || 0) - (Number(a?.bpm) || 0);
    if (mode === "newest") return (Number(b?.mtime) || 0) - (Number(a?.mtime) || 0);
    return 0;
  });
  return arr;
}

function areQueuePropsEqual(prev, next) {
  const pp = prev.player || {};
  const np = next.player || {};
  return (
    prev.allTracks === next.allTracks &&
    prev.playlists === next.playlists &&
    prev.requestedTab?.nonce === next.requestedTab?.nonce &&
    prev.requestedTab?.tab === next.requestedTab?.tab &&
    pp.queue === np.queue &&
    pp.currentTrack?.id === np.currentTrack?.id &&
    pp.isPlaying === np.isPlaying &&
    pp.queueLocked === np.queueLocked &&
    pp.queueSourceLabel === np.queueSourceLabel
  );
}

export const PlaylistQueueWing = React.memo(function PlaylistQueueWing({
  player,
  allTracks = [],
  playlists = [],
  curation,
  requestedTab = null,
}) {
  const activeQueue = player.queue.length > 0 ? player.queue : allTracks;
  const [wingTab, setWingTab] = useState(readStoredQueueTab);
  const [queueFilter, setQueueFilter] = useState("");
  const [savingQueueOpen, setSavingQueueOpen] = useState(false);
  const [saveQueueName, setSaveQueueName] = useState("");
  const [dragQueueIdx, setDragQueueIdx] = useState(-1);
  const [dropQueueIdx, setDropQueueIdx] = useState(-1);

  // Playlists tab state
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(null);
  const [newPlName, setNewPlName] = useState("");
  const [newPlIncludeQueue, setNewPlIncludeQueue] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Playlist detail editor state
  const [renamingPl, setRenamingPl] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerFilter, setPickerFilter] = useState("");
  const [dragPlIdx, setDragPlIdx] = useState(-1);
  const [dropPlIdx, setDropPlIdx] = useState(-1);
  const [plBusy, setPlBusy] = useState(false);

  const queueActiveRef = useRef(null);
  const importInputRef = useRef(null);

  const switchTab = (tab) => {
    setWingTab(tab);
    try {
      window.localStorage.setItem(QUEUE_TAB_KEY, tab);
    } catch {}
  };

  useEffect(() => {
    if (requestedTab?.nonce && requestedTab?.tab) {
      switchTab(requestedTab.tab);
    }
  }, [requestedTab?.nonce, requestedTab?.tab]);

  useEffect(() => {
    if (wingTab === "queue" && queueActiveRef.current) {
      queueActiveRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [wingTab, player.currentTrack?.id]);

  // Clear delete confirmation automatically when leaving card
  useEffect(() => {
    if (!confirmDeleteId) return undefined;
    const t = setTimeout(() => setConfirmDeleteId(null), 3500);
    return () => clearTimeout(t);
  }, [confirmDeleteId]);

  const tracksById = useMemo(() => {
    const map = new Map();
    for (const tr of allTracks) {
      if (tr?.id) map.set(tr.id, tr);
    }
    return map;
  }, [allTracks]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  // If selected playlist was deleted externally, return cleanly to overview
  useEffect(() => {
    if (selectedPlaylistId && !selectedPlaylist) {
      setSelectedPlaylistId(null);
      setRenamingPl(false);
      setPickerOpen(false);
    }
  }, [selectedPlaylistId, selectedPlaylist]);

  const queueTotalSec = useMemo(
    () => activeQueue.reduce((acc, tr) => acc + (Number(tr?.duration_sec) || 0), 0),
    [activeQueue]
  );

  const filteredQueueEntries = useMemo(() => {
    const q = queueFilter.trim().toLowerCase();
    const out = [];
    for (let idx = 0; idx < activeQueue.length; idx += 1) {
      const tr = activeQueue[idx];
      if (!tr) continue;
      if (q) {
        const hay = `${trackTitle(tr)} ${tr.artist || ""} ${tr.album || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push({ track: tr, index: idx });
    }
    return out;
  }, [activeQueue, queueFilter]);

  const resolvedPlaylistTracks = useMemo(() => {
    if (!selectedPlaylist) return [];
    const ids = Array.isArray(selectedPlaylist.track_ids) ? selectedPlaylist.track_ids : [];
    return ids.map((id) => tracksById.get(id)).filter(Boolean);
  }, [selectedPlaylist, tracksById]);

  const pickerMatches = useMemo(() => {
    if (!pickerOpen) return [];
    const q = pickerFilter.trim().toLowerCase();
    const existingSet = new Set(selectedPlaylist?.track_ids || []);
    const list = q
      ? allTracks.filter((tr) =>
          `${trackTitle(tr)} ${tr.artist || ""} ${tr.filename || ""}`.toLowerCase().includes(q)
        )
      : allTracks;
    return list.slice(0, 60).map((tr) => ({
      track: tr,
      inPlaylist: existingSet.has(tr.id),
    }));
  }, [pickerOpen, pickerFilter, allTracks, selectedPlaylist]);

  const handleSaveQueueAsPlaylist = async (e) => {
    e?.preventDefault?.();
    if (plBusy) return;
    const name = saveQueueName.trim();
    if (!name) return;
    setPlBusy(true);
    try {
      const ids = activeQueue.map((tr) => tr?.id).filter(Boolean);
      const res = await playlistStore.create(name, ids);
      if (res.ok) {
        curation?.showToast?.(`Saved playlist "${res.playlist.name}" (${ids.length} tracks)`);
        setSaveQueueName("");
        setSavingQueueOpen(false);
      } else {
        curation?.showToast?.(res.error || "Could not save playlist");
      }
    } finally {
      setPlBusy(false);
    }
  };

  const handleCreatePlaylistInline = async (e) => {
    e?.preventDefault?.();
    if (plBusy) return;
    const name = newPlName.trim();
    if (!name) return;
    setPlBusy(true);
    try {
      const ids = newPlIncludeQueue ? activeQueue.map((tr) => tr?.id).filter(Boolean) : [];
      const res = await playlistStore.create(name, ids);
      if (res.ok) {
        curation?.showToast?.(`Created playlist "${res.playlist.name}"`);
        setNewPlName("");
        setNewPlIncludeQueue(false);
        setSelectedPlaylistId(res.playlist.id);
      } else {
        curation?.showToast?.(res.error || "Could not create playlist");
      }
    } finally {
      setPlBusy(false);
    }
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || plBusy) return;
    setPlBusy(true);
    try {
      const text = await file.text();
      const res = await playlistStore.importPlaylistFromText(file.name, text, allTracks);
      if (res.ok) {
        const missingNote = res.missingCount > 0 ? `, ${res.missingCount} unmatched` : "";
        curation?.showToast?.(
          `Imported "${res.playlist.name}" (${res.matchedCount} tracks${missingNote})`
        );
        setSelectedPlaylistId(res.playlist.id);
      } else {
        curation?.showToast?.(res.error || "Could not import playlist");
      }
    } catch {
      curation?.showToast?.("Failed reading playlist file");
    } finally {
      setPlBusy(false);
    }
  };

  const handleCommitRename = async (e) => {
    e?.preventDefault?.();
    if (!selectedPlaylist || plBusy) return;
    const next = renameDraft.trim();
    if (!next || next === selectedPlaylist.name) {
      setRenamingPl(false);
      return;
    }
    setPlBusy(true);
    try {
      const res = await playlistStore.update(selectedPlaylist.id, { name: next });
      if (res.ok) {
        curation?.showToast?.(`Renamed playlist to "${next}"`);
        setRenamingPl(false);
      } else {
        curation?.showToast?.(res.error || "Rename failed");
      }
    } finally {
      setPlBusy(false);
    }
  };

  const playPlaylist = (pl, { shuffle = false, startIndex = 0 } = {}) => {
    if (!pl) return;
    const resolved = (pl.track_ids || []).map((id) => tracksById.get(id)).filter(Boolean);
    if (resolved.length === 0) {
      curation?.showToast?.("Playlist has no playable tracks yet");
      return;
    }
    let queueTracks = resolved;
    let idx = startIndex;
    if (shuffle && resolved.length > 1) {
      queueTracks = [...resolved];
      for (let i = queueTracks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = queueTracks[i];
        queueTracks[i] = queueTracks[j];
        queueTracks[j] = tmp;
      }
      idx = 0;
    }
    audioController.setQueue(queueTracks, {
      startIndex: idx,
      autoplay: true,
      lockQueue: true,
      sourceLabel: `Playlist: ${pl.name}`,
    });
  };

  const queueCanReorder = !queueFilter.trim();

  return (
    <aside className="hm-bp-queue-wing" aria-label="Playlist and Queue Studio">
      {/* Studio Wing Tabs */}
      <div className="hm-pq-wing-head">
        <div className="hm-pq-tabs" role="tablist" aria-label="Queue or Playlists">
          <button
            type="button"
            role="tab"
            data-testid="pq-tab-queue"
            aria-selected={wingTab === "queue"}
            className={`hm-pq-tab ${wingTab === "queue" ? "is-active" : ""}`}
            onClick={() => switchTab("queue")}
          >
            <ListMusic size={13} />
            <span>Up Next</span>
            <span className="hm-pq-tab-badge">{activeQueue.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="pq-tab-playlists"
            aria-selected={wingTab === "playlists"}
            className={`hm-pq-tab ${wingTab === "playlists" ? "is-active" : ""}`}
            onClick={() => switchTab("playlists")}
          >
            <Disc3 size={13} />
            <span>Playlists</span>
            <span className="hm-pq-tab-badge">{playlists.length}</span>
          </button>
        </div>

        {wingTab === "queue" && (
          <span
            className={`hm-pq-source-pill ${player.queueLocked ? "is-locked" : ""}`}
            data-testid="pq-source-pill"
            title={
              player.queueLocked
                ? "Queue is locked so browsing Music Vault won't overwrite it"
                : "Queue follows your active Music Vault view"
            }
          >
            {player.queueSourceLabel || "Library"}
          </span>
        )}
      </div>

      {/* TAB 1: UP NEXT QUEUE STUDIO */}
      {wingTab === "queue" && (
        <div className="hm-pq-body">
          <div className="hm-pq-toolbar">
            <div className="hm-pq-search-wrap">
              <Search size={12} />
              <input
                type="text"
                className="hm-pq-search-input"
                placeholder="Search queue..."
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
              />
              {queueFilter && (
                <button
                  type="button"
                  className="hm-pq-search-clear"
                  onClick={() => setQueueFilter("")}
                  title="Clear queue filter"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <select
              className="hm-pq-select"
              value=""
              data-testid="pq-queue-sort"
              onChange={(e) => {
                const val = e.target.value;
                if (val) audioController.sortQueue(val);
              }}
              title="Sort or shuffle current queue"
            >
              <option value="" disabled>
                Sort...
              </option>
              <option value="title">Title A-Z</option>
              <option value="artist">Artist A-Z</option>
              <option value="duration">Duration</option>
              <option value="bpm">BPM (High-Low)</option>
              <option value="newest">Newest</option>
              <option value="shuffle_now">Shuffle Order</option>
            </select>
          </div>

          <div className="hm-pq-action-strip">
            <span className="hm-pq-meta-summary">
              {filteredQueueEntries.length}
              {queueFilter ? ` / ${activeQueue.length}` : ""} tracks ·{" "}
              {formatPlaylistDuration(queueTotalSec)}
            </span>

            <div className="hm-pq-strip-btns">
              <button
                type="button"
                data-testid="pq-save-queue-btn"
                className={`hm-pq-mini-btn ${savingQueueOpen ? "is-on" : ""}`}
                onClick={() => setSavingQueueOpen((v) => !v)}
                disabled={activeQueue.length === 0}
                title="Save current queue as a persistent playlist"
              >
                <Save size={11} />
                <span>Save Queue</span>
              </button>

              {player.queueLocked && allTracks.length > 0 && (
                <button
                  type="button"
                  data-testid="pq-unlock-library-btn"
                  className="hm-pq-mini-btn"
                  onClick={() => {
                    audioController.unlockQueueToLibrary(allTracks);
                    curation?.showToast?.("Queue synced back to Library");
                  }}
                  title="Unlock custom queue and follow active Music Vault folder"
                >
                  <Library size={11} />
                  <span>Library</span>
                </button>
              )}

              <button
                type="button"
                data-testid="pq-clear-queue-btn"
                className="hm-pq-mini-btn"
                onClick={() => audioController.clearUpNext()}
                disabled={activeQueue.length <= 1 && Boolean(player.currentTrack)}
                title="Keep only currently playing track and clear remaining queue"
              >
                <Trash2 size={11} />
                <span>Clear</span>
              </button>
            </div>
          </div>

          {savingQueueOpen && (
            <form className="hm-pq-inline-form" onSubmit={handleSaveQueueAsPlaylist}>
              <input
                type="text"
                className="hm-pq-inline-input"
                placeholder="New playlist name..."
                value={saveQueueName}
                autoFocus
                onChange={(e) => setSaveQueueName(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
              />
              <button
                type="submit"
                className="hm-pq-primary-btn"
                disabled={!saveQueueName.trim()}
              >
                Save
              </button>
              <button
                type="button"
                className="hm-pq-mini-btn"
                onClick={() => setSavingQueueOpen(false)}
              >
                Cancel
              </button>
            </form>
          )}

          <div className="hm-bp-queue-list hm-pq-scroll-list">
            {filteredQueueEntries.length === 0 ? (
              <div className="hm-bp-queue-empty">
                {activeQueue.length === 0
                  ? "Queue is empty. Pick a track from Music Vault or a Playlist."
                  : "No queued tracks match your filter."}
              </div>
            ) : (
              filteredQueueEntries.map(({ track: qTrack, index: idx }) => {
                const isRowCurrent = player.currentTrack?.id === qTrack.id;
                const qCover = getAudioCoverUrl(qTrack);
                const qTitle = trackTitle(qTrack);
                const qArtist = qTrack.artist || "Unknown Artist";
                return (
                  <div
                    key={`${qTrack.id || "q"}-${idx}`}
                    ref={isRowCurrent ? queueActiveRef : undefined}
                    data-queue-idx={idx}
                    draggable={queueCanReorder}
                    onDragStart={(e) => {
                      if (!queueCanReorder) return;
                      setDragQueueIdx(idx);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(idx));
                    }}
                    onDragOver={(e) => {
                      if (!queueCanReorder || dragQueueIdx < 0) return;
                      e.preventDefault();
                      if (dropQueueIdx !== idx) setDropQueueIdx(idx);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragQueueIdx >= 0 && dragQueueIdx !== idx) {
                        audioController.moveQueueItem(dragQueueIdx, idx);
                      }
                      setDragQueueIdx(-1);
                      setDropQueueIdx(-1);
                    }}
                    onDragEnd={() => {
                      setDragQueueIdx(-1);
                      setDropQueueIdx(-1);
                    }}
                    className={`hm-bp-queue-item hm-pq-row ${isRowCurrent ? "is-current" : ""} ${
                      dropQueueIdx === idx && dragQueueIdx !== idx ? "is-drop-target" : ""
                    }`}
                  >
                    {queueCanReorder && (
                      <span className="hm-pq-grip" aria-hidden="true" title="Drag to reorder">
                        <GripVertical size={12} />
                      </span>
                    )}

                    <button
                      type="button"
                      className="hm-pq-row-main"
                      onClick={() =>
                        audioController.playTrack(qTrack, activeQueue, { keepQueueLock: true })
                      }
                    >
                      <span className="hm-bp-q-idx">
                        {isRowCurrent && player.isPlaying ? <Activity size={12} /> : idx + 1}
                      </span>
                      <div className="hm-bp-q-thumb">
                        {qCover ? <img src={qCover} alt="" loading="lazy" /> : <Disc3 size={14} />}
                      </div>
                      <div className="hm-bp-q-meta">
                        <div className="hm-bp-q-title">{qTitle}</div>
                        <div className="hm-bp-q-artist">{qArtist}</div>
                      </div>
                    </button>

                    <div className="hm-pq-row-actions">
                      <button
                        type="button"
                        className="hm-pq-row-btn"
                        data-testid={`pq-up-${idx}`}
                        disabled={!queueCanReorder || idx === 0}
                        onClick={() => audioController.moveQueueItem(idx, idx - 1)}
                        title="Move Up"
                        aria-label="Move Up"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="hm-pq-row-btn"
                        data-testid={`pq-down-${idx}`}
                        disabled={!queueCanReorder || idx >= activeQueue.length - 1}
                        onClick={() => audioController.moveQueueItem(idx, idx + 1)}
                        title="Move Down"
                        aria-label="Move Down"
                      >
                        <ArrowDown size={11} />
                      </button>
                      <button
                        type="button"
                        className="hm-pq-row-btn is-del"
                        data-testid={`pq-rem-${idx}`}
                        onClick={() => audioController.removeFromQueue(idx)}
                        title="Remove from Queue"
                        aria-label="Remove from Queue"
                      >
                        <X size={11} />
                      </button>
                    </div>

                    <span className="hm-bp-q-dur">
                      {formatAudioTime(qTrack.duration_sec || 0)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PERSISTENT PLAYLIST STUDIO */}
      {wingTab === "playlists" && !selectedPlaylist && (
        <div className="hm-pq-body">
          <form className="hm-pq-create-bar" onSubmit={handleCreatePlaylistInline}>
            <input
              type="text"
              data-testid="pq-new-playlist-input"
              className="hm-pq-inline-input"
              placeholder="+ New playlist name..."
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <button
              type="submit"
              data-testid="pq-create-playlist-btn"
              className="hm-pq-primary-btn"
              disabled={!newPlName.trim() || plBusy}
            >
              <Plus size={12} />
              <span>Create</span>
            </button>
            <button
              type="button"
              className="hm-pq-mini-btn"
              onClick={() => importInputRef.current?.click()}
              title="Import .m3u, .m3u8, or Atelier .json playlist"
            >
              <Upload size={11} />
              <span>Import</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,.m3u,.m3u8"
              style={{ display: "none" }}
              onChange={handleImportFile}
            />
          </form>

          {activeQueue.length > 0 && newPlName.trim().length > 0 && (
            <label className="hm-pq-check-row">
              <input
                type="checkbox"
                checked={newPlIncludeQueue}
                onChange={(e) => setNewPlIncludeQueue(e.target.checked)}
              />
              <span>Seed with current queue ({activeQueue.length} tracks)</span>
            </label>
          )}

          <div className="hm-bp-queue-list hm-pq-scroll-list">
            {playlists.length === 0 ? (
              <div className="hm-bp-queue-empty">
                No saved playlists yet. Create one above or right-click any track → Playlist.
              </div>
            ) : (
              playlists.map((pl) => {
                const resolved = (pl.track_ids || [])
                  .map((id) => tracksById.get(id))
                  .filter(Boolean);
                const firstWithCover = resolved.find((tr) => tr.has_cover);
                const coverUrl = firstWithCover ? getAudioCoverUrl(firstWithCover) : null;
                const totalSec = resolved.reduce(
                  (acc, tr) => acc + (Number(tr.duration_sec) || 0),
                  0
                );
                const isConfirming = confirmDeleteId === pl.id;

                return (
                  <div
                    key={pl.id}
                    data-playlist-card={pl.id}
                    className="hm-pq-pl-card"
                  >
                    <button
                      type="button"
                      className="hm-pq-pl-card-main"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                    >
                      <div className="hm-pq-pl-thumb">
                        {coverUrl ? (
                          <img src={coverUrl} alt="" loading="lazy" />
                        ) : (
                          <ListMusic size={15} />
                        )}
                      </div>
                      <div className="hm-bp-q-meta">
                        <div className="hm-bp-q-title">{pl.name}</div>
                        <div className="hm-bp-q-artist">
                          {resolved.length} track{resolved.length === 1 ? "" : "s"} ·{" "}
                          {formatPlaylistDuration(totalSec)}
                        </div>
                      </div>
                    </button>

                    <div className="hm-pq-pl-actions">
                      <button
                        type="button"
                        className="hm-pq-row-btn is-play"
                        onClick={() => playPlaylist(pl)}
                        disabled={resolved.length === 0}
                        title="Play Playlist"
                        aria-label={`Play ${pl.name}`}
                      >
                        <Play size={12} fill="currentColor" />
                      </button>

                      <button
                        type="button"
                        className="hm-pq-row-btn"
                        onClick={() => {
                          if (resolved.length === 0) return;
                          const r = audioController.enqueueEnd(resolved);
                          curation?.showToast?.(
                            r.added > 0
                              ? `Added ${r.added} tracks from "${pl.name}" to Queue`
                              : `All tracks from "${pl.name}" are already in Queue`
                          );
                        }}
                        disabled={resolved.length === 0}
                        title="Append Playlist to Queue"
                        aria-label={`Append ${pl.name} to Queue`}
                      >
                        <ListPlus size={12} />
                      </button>

                      <button
                        type="button"
                        data-testid={`pq-delete-${pl.id}`}
                        className={`hm-pq-row-btn is-del ${isConfirming ? "is-confirming" : ""}`}
                        onClick={async () => {
                          if (!isConfirming) {
                            setConfirmDeleteId(pl.id);
                            return;
                          }
                          setConfirmDeleteId(null);
                          const res = await playlistStore.remove(pl.id);
                          if (res.ok) {
                            curation?.showToast?.(`Deleted playlist "${pl.name}"`);
                          }
                        }}
                        title={isConfirming ? "Click again to permanently delete playlist" : "Delete Playlist"}
                      >
                        {isConfirming ? <span>Del?</span> : <Trash2 size={12} />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2B: PLAYLIST DETAIL EDITOR */}
      {wingTab === "playlists" && selectedPlaylist && (
        <div className="hm-pq-body">
          <div className="hm-pq-ed-head">
            <button
              type="button"
              className="hm-pq-mini-btn"
              onClick={() => {
                setSelectedPlaylistId(null);
                setRenamingPl(false);
                setPickerOpen(false);
              }}
              title="Back to All Playlists"
            >
              <ArrowLeft size={12} />
              <span>All</span>
            </button>

            {renamingPl ? (
              <form className="hm-pq-rename-form" onSubmit={handleCommitRename}>
                <input
                  type="text"
                  data-testid="pq-rename-input"
                  className="hm-pq-inline-input"
                  value={renameDraft}
                  autoFocus
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") setRenamingPl(false);
                  }}
                />
                <button type="submit" className="hm-pq-primary-btn" data-testid="pq-rename-save" disabled={plBusy}>
                  <Check size={12} />
                </button>
              </form>
            ) : (
              <button
                type="button"
                data-testid="pq-rename-trigger"
                className="hm-pq-ed-title-btn"
                onClick={() => {
                  setRenameDraft(selectedPlaylist.name);
                  setRenamingPl(true);
                }}
                title="Click to rename playlist"
              >
                <span className="hm-pq-ed-title">{selectedPlaylist.name}</span>
                <Pencil size={11} />
              </button>
            )}
          </div>

          <div className="hm-pq-ed-tools">
            <button
              type="button"
              data-testid="pq-play-all-btn"
              className="hm-pq-primary-btn"
              disabled={resolvedPlaylistTracks.length === 0}
              onClick={() => playPlaylist(selectedPlaylist)}
            >
              <Play size={11} fill="currentColor" />
              <span>Play All</span>
            </button>

            <button
              type="button"
              className="hm-pq-mini-btn"
              disabled={resolvedPlaylistTracks.length < 2}
              onClick={() => playPlaylist(selectedPlaylist, { shuffle: true })}
              title="Shuffle & play playlist"
            >
              <Shuffle size={11} />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              data-testid="pq-add-tracks-btn"
              className={`hm-pq-mini-btn ${pickerOpen ? "is-on" : ""}`}
              onClick={() => setPickerOpen((v) => !v)}
            >
              <Plus size={11} />
              <span>Add Tracks</span>
            </button>

            <select
              className="hm-pq-select"
              value=""
              data-testid="pq-ed-sort"
              disabled={resolvedPlaylistTracks.length < 2}
              onChange={async (e) => {
                const mode = e.target.value;
                if (!mode) return;
                const sorted = sortTrackList(resolvedPlaylistTracks, mode);
                const sortedIds = sorted.map((t) => t.id);
                const resolvedSet = new Set(sortedIds);
                const unresolvedIds = (selectedPlaylist.track_ids || []).filter((id) => !resolvedSet.has(id));
                await playlistStore.update(selectedPlaylist.id, {
                  track_ids: [...sortedIds, ...unresolvedIds],
                });
              }}
              title="Sort & save playlist order"
            >
              <option value="" disabled>
                Sort...
              </option>
              <option value="title">Title A-Z</option>
              <option value="artist">Artist A-Z</option>
              <option value="duration">Duration</option>
              <option value="bpm">BPM (High-Low)</option>
              <option value="newest">Newest</option>
              <option value="reverse">Reverse</option>
            </select>

            <button
              type="button"
              className="hm-pq-mini-btn"
              onClick={() => {
                playlistStore.exportPlaylist(selectedPlaylist, tracksById, "m3u8");
                curation?.showToast?.(`Exported "${selectedPlaylist.name}.m3u8"`);
              }}
              title="Export playlist as M3U8"
            >
              <Download size={11} />
              <span>M3U8</span>
            </button>

            <button
              type="button"
              className="hm-pq-mini-btn"
              onClick={() => {
                playlistStore.exportPlaylist(selectedPlaylist, tracksById, "json");
                curation?.showToast?.(`Exported "${selectedPlaylist.name}.atelier-playlist.json"`);
              }}
              title="Export playlist as Atelier JSON"
            >
              <span>JSON</span>
            </button>
          </div>

          {pickerOpen && (
            <div className="hm-pq-picker-box">
              <div className="hm-pq-search-wrap">
                <Search size={12} />
                <input
                  type="text"
                  data-testid="pq-picker-search"
                  className="hm-pq-search-input"
                  placeholder="Search library tracks to add/remove..."
                  value={pickerFilter}
                  autoFocus
                  onChange={(e) => setPickerFilter(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                />
                {pickerFilter && (
                  <button
                    type="button"
                    className="hm-pq-search-clear"
                    onClick={() => setPickerFilter("")}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>

              <div className="hm-pq-picker-list">
                {pickerMatches.map(({ track: tr, inPlaylist }) => (
                  <button
                    key={tr.id}
                    type="button"
                    data-picker-track={tr.id}
                    className={`hm-pq-picker-item ${inPlaylist ? "is-in" : ""}`}
                    onClick={() =>
                      playlistStore.modifyTracks(
                        selectedPlaylist.id,
                        inPlaylist ? { remove: [tr.id] } : { add: [tr.id] }
                      )
                    }
                  >
                    <span className="hm-pq-picker-name">{trackTitle(tr)}</span>
                    <span className="hm-pq-picker-sub">{tr.artist || "Unknown"}</span>
                    <span className="hm-pq-picker-state">
                      {inPlaylist ? <Check size={12} /> : <Plus size={12} />}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="hm-bp-queue-list hm-pq-scroll-list">
            {resolvedPlaylistTracks.length === 0 ? (
              <div className="hm-bp-queue-empty">
                Playlist is empty. Click &ldquo;+ Add Tracks&rdquo; above to populate it.
              </div>
            ) : (
              resolvedPlaylistTracks.map((tr, idx) => {
                const isRowCurrent = player.currentTrack?.id === tr.id;
                const cover = getAudioCoverUrl(tr);
                const reorderTrackIds = async (from, to) => {
                  if (from === to || from < 0 || to < 0) return;
                  const ids = resolvedPlaylistTracks.map((x) => x.id);
                  const [moved] = ids.splice(from, 1);
                  ids.splice(to, 0, moved);
                  const resolvedSet = new Set(ids);
                  const unresolvedIds = (selectedPlaylist.track_ids || []).filter((id) => !resolvedSet.has(id));
                  await playlistStore.update(selectedPlaylist.id, { track_ids: [...ids, ...unresolvedIds] });
                };

                return (
                  <div
                    key={`${tr.id}-${idx}`}
                    data-pl-idx={idx}
                    draggable
                    onDragStart={(e) => {
                      setDragPlIdx(idx);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(idx));
                    }}
                    onDragOver={(e) => {
                      if (dragPlIdx < 0) return;
                      e.preventDefault();
                      if (dropPlIdx !== idx) setDropPlIdx(idx);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragPlIdx >= 0 && dragPlIdx !== idx) {
                        reorderTrackIds(dragPlIdx, idx);
                      }
                      setDragPlIdx(-1);
                      setDropPlIdx(-1);
                    }}
                    onDragEnd={() => {
                      setDragPlIdx(-1);
                      setDropPlIdx(-1);
                    }}
                    className={`hm-bp-queue-item hm-pq-row ${isRowCurrent ? "is-current" : ""} ${
                      dropPlIdx === idx && dragPlIdx !== idx ? "is-drop-target" : ""
                    }`}
                  >
                    <span className="hm-pq-grip" aria-hidden="true" title="Drag to reorder">
                      <GripVertical size={12} />
                    </span>

                    <button
                      type="button"
                      className="hm-pq-row-main"
                      onClick={() => playPlaylist(selectedPlaylist, { startIndex: idx })}
                    >
                      <span className="hm-bp-q-idx">
                        {isRowCurrent && player.isPlaying ? <Activity size={12} /> : idx + 1}
                      </span>
                      <div className="hm-bp-q-thumb">
                        {cover ? <img src={cover} alt="" loading="lazy" /> : <Disc3 size={14} />}
                      </div>
                      <div className="hm-bp-q-meta">
                        <div className="hm-bp-q-title">{trackTitle(tr)}</div>
                        <div className="hm-bp-q-artist">{tr.artist || "Unknown Artist"}</div>
                      </div>
                    </button>

                    <div className="hm-pq-row-actions">
                      <button
                        type="button"
                        className="hm-pq-row-btn"
                        disabled={idx === 0}
                        onClick={() => reorderTrackIds(idx, idx - 1)}
                        title="Move Up"
                        aria-label="Move Up"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="hm-pq-row-btn"
                        disabled={idx >= resolvedPlaylistTracks.length - 1}
                        onClick={() => reorderTrackIds(idx, idx + 1)}
                        title="Move Down"
                        aria-label="Move Down"
                      >
                        <ArrowDown size={11} />
                      </button>
                      <button
                        type="button"
                        className="hm-pq-row-btn is-del"
                        onClick={() =>
                          playlistStore.modifyTracks(selectedPlaylist.id, { remove: [tr.id] })
                        }
                        title="Remove from Playlist"
                        aria-label="Remove from Playlist"
                      >
                        <X size={11} />
                      </button>
                    </div>

                    <span className="hm-bp-q-dur">
                      {formatAudioTime(tr.duration_sec || 0)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}, areQueuePropsEqual);
