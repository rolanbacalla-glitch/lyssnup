import PocketBase from 'pocketbase';
import type {
  ListeningHistoryEntry,
  RadioStation,
  SavedPlaylist,
  Track,
  UPnPServer,
} from '../types/media';

const STORAGE_KEYS = {
  favorites: 'lyssnup_favorite_stations',
  playlists: 'lyssnup_playlists',
  upnpDevices: 'lyssnup_upnp_devices',
  history: 'lyssnup_listening_history',
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export class PocketBaseRepository {
  private pb: PocketBase;
  private url: string;
  private isOnline = false;

  constructor(initialUrl?: string) {
    this.url =
      initialUrl ||
      import.meta.env.VITE_POCKETBASE_URL ||
      'http://127.0.0.1:8090';
    this.pb = new PocketBase(this.url);
    this.pb.autoCancellation(false);
  }

  getUrl(): string {
    return this.url;
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }

  setUrl(nextUrl: string): void {
    const clean = nextUrl.trim() || 'http://127.0.0.1:8090';
    if (clean === this.url) return;
    this.url = clean;
    this.pb = new PocketBase(clean);
    this.pb.autoCancellation(false);
    this.isOnline = false;
  }

  async checkHealth(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1600);
      await this.pb.health.check({ signal: controller.signal });
      window.clearTimeout(timeout);
      this.isOnline = true;
      return true;
    } catch {
      this.isOnline = false;
      return false;
    }
  }

  // --- favorite_stations ---
  async getFavoriteStations(): Promise<RadioStation[]> {
    const local = readLocal<RadioStation[]>(STORAGE_KEYS.favorites, []);
    if (!this.isOnline) return local;
    try {
      const records = await this.pb.collection('favorite_stations').getFullList({
        sort: '-created',
      });
      const mapped = records.map((r) => ({
        stationuuid: String(r.stationuuid || r.id),
        name: String(r.name || 'Radio Station'),
        url: String(r.url || ''),
        urlResolved: String(r.url_resolved || r.url || ''),
        homepage: String(r.homepage || ''),
        favicon: String(r.favicon || ''),
        countrycode: String(r.countrycode || 'GB'),
        country: String(r.country || 'United Kingdom'),
        tags: Array.isArray(r.tags) ? (r.tags as string[]) : [],
        codec: String(r.codec || 'MP3'),
        bitrate: Number(r.bitrate || 128),
        votes: Number(r.votes || 0),
        bbcServiceId: r.bbc_service_id ? String(r.bbc_service_id) : undefined,
      }));
      writeLocal(STORAGE_KEYS.favorites, mapped);
      return mapped;
    } catch {
      return local;
    }
  }

  async toggleFavoriteStation(station: RadioStation): Promise<RadioStation[]> {
    const current = readLocal<RadioStation[]>(STORAGE_KEYS.favorites, []);
    const exists = current.some((s) => s.stationuuid === station.stationuuid);
    const updated = exists
      ? current.filter((s) => s.stationuuid !== station.stationuuid)
      : [station, ...current];
    writeLocal(STORAGE_KEYS.favorites, updated);

    if (this.isOnline) {
      try {
        if (exists) {
          const existing = await this.pb
            .collection('favorite_stations')
            .getFirstListItem(`stationuuid="${station.stationuuid}"`);
          await this.pb.collection('favorite_stations').delete(existing.id);
        } else {
          await this.pb.collection('favorite_stations').create({
            stationuuid: station.stationuuid,
            name: station.name,
            url: station.url,
            url_resolved: station.urlResolved,
            homepage: station.homepage,
            favicon: station.favicon,
            countrycode: station.countrycode,
            country: station.country,
            tags: station.tags,
            codec: station.codec,
            bitrate: station.bitrate,
            votes: station.votes,
            bbc_service_id: station.bbcServiceId ?? '',
          });
        }
      } catch {
        // localStorage already updated
      }
    }

    return updated;
  }

  // --- playlists ---
  async getPlaylists(): Promise<SavedPlaylist[]> {
    const local = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    if (!this.isOnline) return local;
    try {
      const records = await this.pb.collection('playlists').getFullList({
        sort: '-created',
      });
      const mapped: SavedPlaylist[] = records.map((r) => ({
        id: r.id,
        name: String(r.name || 'Untitled Mix'),
        tracks: Array.isArray(r.tracks) ? (r.tracks as Track[]) : [],
        createdAt: String(r.created || new Date().toISOString()),
      }));
      writeLocal(STORAGE_KEYS.playlists, mapped);
      return mapped;
    } catch {
      return local;
    }
  }

  async savePlaylist(name: string, tracks: Track[]): Promise<SavedPlaylist[]> {
    const newItem: SavedPlaylist = {
      id: `pl-${Date.now()}`,
      name: name.trim() || 'Spatial Mix',
      tracks,
      createdAt: new Date().toISOString(),
    };
    const current = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    const updated = [newItem, ...current];
    writeLocal(STORAGE_KEYS.playlists, updated);

    if (this.isOnline) {
      try {
        await this.pb.collection('playlists').create({
          name: newItem.name,
          tracks: newItem.tracks,
        });
      } catch {
        // Fallback already persisted locally
      }
    }

    return updated;
  }

  async deletePlaylist(id: string): Promise<SavedPlaylist[]> {
    const current = readLocal<SavedPlaylist[]>(STORAGE_KEYS.playlists, []);
    const updated = current.filter((p) => p.id !== id);
    writeLocal(STORAGE_KEYS.playlists, updated);

    if (this.isOnline) {
      try {
        await this.pb.collection('playlists').delete(id);
      } catch {
        // Ignore if local-only ID
      }
    }

    return updated;
  }

  // --- upnp_devices ---
  async syncUpnpDevices(servers: UPnPServer[]): Promise<void> {
    writeLocal(STORAGE_KEYS.upnpDevices, servers);
    if (!this.isOnline) return;
    try {
      for (const s of servers) {
        const existing = await this.pb
          .collection('upnp_devices')
          .getList(1, 1, { filter: `device_id="${s.id}"` });
        if (existing.items.length === 0) {
          await this.pb.collection('upnp_devices').create({
            device_id: s.id,
            name: s.name,
            model: s.model,
            ip_address: s.ipAddress,
            status: s.status,
          });
        }
      }
    } catch {
      // Offline fallback active
    }
  }

  // --- listening_history ---
  async getListeningHistory(): Promise<ListeningHistoryEntry[]> {
    const local = readLocal<ListeningHistoryEntry[]>(STORAGE_KEYS.history, []);
    if (!this.isOnline) return local;
    try {
      const records = await this.pb.collection('listening_history').getList(1, 30, {
        sort: '-created',
      });
      const mapped: ListeningHistoryEntry[] = records.items.map((r) => ({
        id: r.id,
        trackId: String(r.track_id || ''),
        title: String(r.title || ''),
        artist: String(r.artist || ''),
        album: String(r.album || ''),
        source: (r.source || 'local') as ListeningHistoryEntry['source'],
        coverUrl: String(r.cover_url || ''),
        playedAt: String(r.played_at || r.created || new Date().toISOString()),
      }));
      writeLocal(STORAGE_KEYS.history, mapped);
      return mapped;
    } catch {
      return local;
    }
  }

  async recordHistory(track: Track): Promise<ListeningHistoryEntry[]> {
    const entry: ListeningHistoryEntry = {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: track.id,
      title: track.liveTrackTitle || track.title,
      artist: track.liveTrackArtist || track.artist,
      album: track.album,
      source: track.source,
      coverUrl: track.coverUrl,
      playedAt: new Date().toISOString(),
    };

    const current = readLocal<ListeningHistoryEntry[]>(STORAGE_KEYS.history, []);
    const deduped = current.filter(
      (item, idx) => !(idx === 0 && item.trackId === entry.trackId && item.title === entry.title)
    );
    const updated = [entry, ...deduped].slice(0, 30);
    writeLocal(STORAGE_KEYS.history, updated);

    if (this.isOnline) {
      try {
        await this.pb.collection('listening_history').create({
          track_id: entry.trackId,
          title: entry.title,
          artist: entry.artist,
          album: entry.album,
          source: entry.source,
          cover_url: entry.coverUrl,
          played_at: entry.playedAt,
        });
      } catch {
        // Local fallback active
      }
    }

    return updated;
  }
}
