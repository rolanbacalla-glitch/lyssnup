import type { AudioSourceType, ColorPalette, Track } from '../types/media';
import { cleanAlbumTitleString } from './audioFileAnalyzer';

export interface AlbumGroup {
  key: string;
  album: string;
  artist: string;
  coverUrl: string;
  coverResolution?: string;
  coverSource?: string;
  artworkUpgraded?: boolean;
  tracks: Track[];
  discNumbers: number[];
  totalDuration: number;
  primaryFormat: string;
  avgBitrateKbps: number;
  sampleRate: string;
  bitDepth: string;
  isLossless: boolean;
  qualityTierLabel?: string;
  palette: ColorPalette;
  sources: AudioSourceType[];
}

export function sortAlbumTracks(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => {
    const discA = a.discNumber ?? 1;
    const discB = b.discNumber ?? 1;
    if (discA !== discB) return discA - discB;

    const trkA = a.trackNumber ?? 9999;
    const trkB = b.trackNumber ?? 9999;
    if (trkA !== trkB) return trkA - trkB;

    return a.title.localeCompare(b.title, undefined, { numeric: true });
  });
}

export function groupTracksIntoAlbums(tracks: Track[]): AlbumGroup[] {
  const map = new Map<string, Track[]>();

  for (const track of tracks) {
    if (track.isLiveRadio) continue;
    const normalizedAlbum = cleanAlbumTitleString(track.album || track.folderName || 'Single')
      .toLowerCase()
      .trim();
    const key = normalizedAlbum || track.id;
    const list = map.get(key) ?? [];
    list.push(track);
    map.set(key, list);
  }

  const albums: AlbumGroup[] = [];

  for (const [key, rawTracks] of map.entries()) {
    const sorted = sortAlbumTracks(rawTracks);
    const first = sorted[0];
    if (!first) continue;

    // Pick best artist name across the album tracks
    const artistCounts = new Map<string, number>();
    for (const t of sorted) {
      const a = (t.artist || 'Unknown Artist').trim();
      artistCounts.set(a, (artistCounts.get(a) ?? 0) + 1);
    }
    const primaryArtist =
      Array.from(artistCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
      first.artist;

    const cleanAlbumName =
      cleanAlbumTitleString(first.album || first.folderName || 'Album') || first.album;

    // Pick track with upgraded/verified high-res cover if available
    const bestCoverTrack =
      sorted.find((t) => t.artworkUpgraded && t.coverUrl) ||
      sorted.find((t) => t.coverResolution && t.coverUrl) ||
      sorted.find((t) => Boolean(t.coverUrl)) ||
      first;

    const discSet = new Set<number>();
    let totalDuration = 0;
    let bitrateSum = 0;
    let bitrateCount = 0;
    let anyLossless = false;
    const sourceSet = new Set<AudioSourceType>();

    for (const t of sorted) {
      discSet.add(t.discNumber ?? 1);
      if (Number.isFinite(t.duration) && t.duration > 0) {
        totalDuration += t.duration;
      }
      if (t.bitrateKbps && t.bitrateKbps > 0) {
        bitrateSum += t.bitrateKbps;
        bitrateCount += 1;
      }
      if (t.isLossless) {
        anyLossless = true;
      }
      sourceSet.add(t.source);
    }

    const avgBitrateKbps =
      bitrateCount > 0 ? Math.round(bitrateSum / bitrateCount) : 0;

    albums.push({
      key,
      album: cleanAlbumName,
      artist: primaryArtist,
      coverUrl: bestCoverTrack.coverUrl,
      coverResolution: bestCoverTrack.coverResolution,
      coverSource: bestCoverTrack.coverSource,
      artworkUpgraded: bestCoverTrack.artworkUpgraded,
      tracks: sorted,
      discNumbers: Array.from(discSet).sort((a, b) => a - b),
      totalDuration,
      primaryFormat: first.format || 'FLAC',
      avgBitrateKbps,
      sampleRate: first.sampleRate || '44.1 kHz',
      bitDepth: first.bitDepth || '16-bit',
      isLossless: anyLossless,
      qualityTierLabel: first.qualityTierLabel,
      palette: bestCoverTrack.palette,
      sources: Array.from(sourceSet),
    });
  }

  return albums;
}
