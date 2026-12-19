import { useSyncExternalStore } from "react";

const listeners = new Set();

let storeState = {
  playlists: [],
  loaded: false,
  loading: false,
  error: null,
};

let mutationChain = Promise.resolve();
function serializeMutation(fn) {
  const next = mutationChain.then(fn, fn);
  mutationChain = next.catch(() => {});
  return next;
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {}
  }
}

function setState(patch) {
  storeState = { ...storeState, ...patch };
  emit();
}

function sanitizeFilenameBase(name) {
  const cleaned = String(name || "playlist")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .slice(0, 80);
  return cleaned || "playlist";
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function formatPlaylistDuration(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs < 10 ? "0" : ""}${secs}s`;
  return `${secs}s`;
}

export const playlistStore = {
  async load() {
    setState({ loading: true, error: null });
    try {
      const res = await fetch("/api/audio/playlists", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Failed to load playlists");
      }
      setState({
        playlists: Array.isArray(data.playlists) ? data.playlists : [],
        loaded: true,
        loading: false,
        error: null,
      });
      return storeState.playlists;
    } catch (err) {
      setState({ loading: false, error: err?.message || "Failed to load playlists" });
      return storeState.playlists;
    }
  },

  create(name, trackIds = [], description = "") {
    return serializeMutation(async () => {
      const cleanName = String(name || "").trim();
      if (!cleanName) return { ok: false, error: "Playlist name is required" };
      try {
        const res = await fetch("/api/audio/playlists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: cleanName,
            description: String(description || "").trim(),
            track_ids: Array.isArray(trackIds) ? trackIds : [],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || "Could not create playlist" };
        }
        setState({
          playlists: Array.isArray(data.playlists) ? data.playlists : storeState.playlists,
          loaded: true,
          error: null,
        });
        return { ok: true, playlist: data.playlist, playlists: data.playlists };
      } catch {
        return { ok: false, error: "Network error creating playlist" };
      }
    });
  },

  update(playlistId, patch = {}) {
    return serializeMutation(async () => {
      if (!playlistId) return { ok: false, error: "Missing playlist id" };
      try {
        const res = await fetch(`/api/audio/playlists/${encodeURIComponent(playlistId)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || "Could not update playlist" };
        }
        setState({
          playlists: Array.isArray(data.playlists) ? data.playlists : storeState.playlists,
          error: null,
        });
        return { ok: true, playlist: data.playlist, playlists: data.playlists };
      } catch {
        return { ok: false, error: "Network error updating playlist" };
      }
    });
  },

  modifyTracks(playlistId, { add = [], remove = [] } = {}) {
    return serializeMutation(async () => {
      if (!playlistId) return { ok: false, error: "Missing playlist id" };
      try {
        const res = await fetch(`/api/audio/playlists/${encodeURIComponent(playlistId)}/tracks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            add: Array.isArray(add) ? add : [],
            remove: Array.isArray(remove) ? remove : [],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || "Could not modify playlist tracks" };
        }
        setState({
          playlists: Array.isArray(data.playlists) ? data.playlists : storeState.playlists,
          error: null,
        });
        return {
          ok: true,
          playlist: data.playlist,
          playlists: data.playlists,
          addedCount: data.added_count || 0,
          removedCount: data.removed_count || 0,
        };
      } catch {
        return { ok: false, error: "Network error modifying playlist tracks" };
      }
    });
  },

  async remove(playlistId) {
    if (!playlistId) return { ok: false, error: "Missing playlist id" };
    return serializeMutation(async () => {
      try {
        const res = await fetch(`/api/audio/playlists/${encodeURIComponent(playlistId)}`, {
          method: "DELETE",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || "Could not delete playlist" };
        }
        setState({
          playlists: Array.isArray(data.playlists) ? data.playlists : storeState.playlists,
          error: null,
        });
        return { ok: true, deletedId: data.deleted_id, playlists: data.playlists };
      } catch {
        return { ok: false, error: "Network error deleting playlist" };
      }
    });
  },

  async migrateTrackIds(moves) {
    if (!Array.isArray(moves) || moves.length === 0) return { ok: true, updated: 0 };
    return serializeMutation(async () => {
      try {
        const res = await fetch("/api/audio/playlists/migrate-ids", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moves }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) return { ok: false, error: data?.error || "Migrate failed" };
        if (Array.isArray(data.playlists)) {
          setState({ playlists: data.playlists });
        }
        return { ok: true, updated: data.updated || 0 };
      } catch {
        return { ok: false, error: "Network error migrating track ids" };
      }
    });
  },

  exportPlaylist(playlist, tracksById, format = "m3u8") {
    if (!playlist) return false;
    const baseName = sanitizeFilenameBase(playlist.name);
    const ids = Array.isArray(playlist.track_ids) ? playlist.track_ids : [];
    const resolved = ids.map((id) => ({ id, track: tracksById?.get?.(id) || null }));

    if (format === "json") {
      const doc = {
        version: 1,
        name: playlist.name,
        description: playlist.description || "",
        track_ids: ids,
        exported_at: new Date().toISOString(),
      };
      triggerDownload(
        `${baseName}.atelier-playlist.json`,
        JSON.stringify(doc, null, 2),
        "application/json;charset=utf-8"
      );
      return true;
    }

    const lines = ["#EXTM3U", `#PLAYLIST:${playlist.name}`];
    for (const { id, track } of resolved) {
      if (track) {
        const dur = Math.round(Number(track.duration_sec) || -1);
        const title = track.title || track.filename?.replace(/\.[^/.]+$/, "") || "Untitled";
        const artist = track.artist || "Unknown Artist";
        const rel = track.subfolder ? `${track.subfolder}/${track.filename}` : track.filename;
        lines.push(`#EXTINF:${dur},${artist} - ${title}`);
        lines.push(`#HM-ID:${id}`);
        lines.push(rel || id);
      } else {
        lines.push(`#HM-ID:${id}`);
        lines.push(id);
      }
    }
    triggerDownload(
      `${baseName}.m3u8`,
      lines.join("\n") + "\n",
      "application/vnd.apple.mpegurl;charset=utf-8"
    );
    return true;
  },

  async importPlaylistFromText(filename, text, allTracks = []) {
    const rawText = String(text || "").trim();
    if (!rawText) return { ok: false, error: "Selected file is empty" };

    const tracksById = new Map();
    const tracksByRel = new Map();
    const tracksByName = new Map();
    for (const tr of allTracks) {
      if (!tr || !tr.id) continue;
      tracksById.set(tr.id, tr);
      const sub = tr.subfolder ? `${tr.subfolder}/${tr.filename}` : tr.filename;
      if (sub) tracksByRel.set(sub.toLowerCase(), tr);
      if (tr.filename && !tracksByName.has(tr.filename.toLowerCase())) {
        tracksByName.set(tr.filename.toLowerCase(), tr);
      }
    }

    const fallbackName = String(filename || "Imported Playlist")
      .replace(/\.atelier-playlist\.json$/i, "")
      .replace(/\.(json|m3u8|m3u)$/i, "")
      .trim();

    let resolvedName = fallbackName || "Imported Playlist";
    let matchedIds = [];
    let missingCount = 0;

    if (/\.json$/i.test(filename || "") || rawText.startsWith("{")) {
      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return { ok: false, error: "Invalid JSON playlist file" };
      }
      if (parsed?.name) resolvedName = String(parsed.name).trim() || resolvedName;
      const rawIds = Array.isArray(parsed?.track_ids) ? parsed.track_ids : [];
      for (const tid of rawIds) {
        const hit = tracksById.get(String(tid || "").trim());
        if (hit) matchedIds.push(hit.id);
        else missingCount += 1;
      }
    } else {
      const lines = rawText.split(/\r?\n/);
      let pendingHmId = null;
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith("#PLAYLIST:")) {
          const titlePart = line.slice("#PLAYLIST:".length).trim();
          if (titlePart) resolvedName = titlePart;
          continue;
        }
        if (line.startsWith("#HM-ID:")) {
          pendingHmId = line.slice("#HM-ID:".length).trim();
          continue;
        }
        if (line.startsWith("#")) continue;

        let matched = null;
        if (pendingHmId && tracksById.has(pendingHmId)) {
          matched = tracksById.get(pendingHmId);
        }
        pendingHmId = null;
        if (!matched) {
          const norm = line.replace(/\\/g, "/").toLowerCase();
          matched = tracksByRel.get(norm) || null;
          if (!matched) {
            const leaf = norm.split("/").pop();
            if (leaf) matched = tracksByName.get(leaf) || null;
          }
        }
        if (matched) matchedIds.push(matched.id);
        else missingCount += 1;
      }
    }

    const deduped = Array.from(new Set(matchedIds));
    const created = await this.create(resolvedName, deduped);
    if (!created.ok) return created;
    return {
      ok: true,
      playlist: created.playlist,
      matchedCount: deduped.length,
      missingCount,
    };
  },
};

function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return storeState;
}

export function useAudioPlaylists() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
