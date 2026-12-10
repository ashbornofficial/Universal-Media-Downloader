import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { log } from '../logger';

/**
 * Temporary on-disk audio files produced by the Spotify -> audio pipeline.
 * Lives in a dedicated directory so cleanup can never touch unrelated temp files.
 */
export const AUDIO_TMP_DIR = path.join(os.tmpdir(), 'ninja-downloader-audio');
const MAX_FILE_AGE_MS = 60 * 60 * 1000;

export function sanitizeAudioId(raw: unknown): string {
  return String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function audioFilePath(id: string): string {
  return path.join(AUDIO_TMP_DIR, `audio_${sanitizeAudioId(id)}.mp3`);
}

/** Create the temp dir and delete files left behind by previous runs. */
export function initAudioDir(): void {
  fs.mkdirSync(AUDIO_TMP_DIR, { recursive: true });
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(AUDIO_TMP_DIR)) {
      const full = path.join(AUDIO_TMP_DIR, name);
      try {
        if (now - fs.statSync(full).mtimeMs > MAX_FILE_AGE_MS) fs.unlinkSync(full);
      } catch {
        /* ignore races */
      }
    }
  } catch (err) {
    log.warn('Could not clean audio temp dir', {}, err);
  }
}

/** Absolute path of a finished, non-empty audio file for `id`, or null. */
export function findLocalAudio(id: string): string | null {
  const clean = sanitizeAudioId(id);
  if (!clean) return null;
  for (const ext of ['mp3', 'm4a']) {
    const file = path.join(AUDIO_TMP_DIR, `audio_${clean}.${ext}`);
    try {
      if (fs.statSync(file).size > 0) return file;
    } catch {
      /* not there */
    }
  }
  return null;
}

function contentDisposition(filename: string): string {
  const clean = filename.toLowerCase().endsWith('.mp3') ? filename : `${filename}.mp3`;
  const ascii = clean.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const utf8 = encodeURIComponent(clean.replace(/[\r\n]+/g, ''))
    .replace(/['()]/g, escape)
    .replace(/\*/g, '%2A');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** Send a local audio file with Range support. */
export function sendLocalAudio(
  res: Response,
  file: string,
  opts: { download: boolean; filename: string }
): void {
  res.setHeader('Content-Type', 'audio/mpeg');
  if (opts.download) res.setHeader('Content-Disposition', contentDisposition(opts.filename));
  res.sendFile(path.basename(file), { root: AUDIO_TMP_DIR, acceptRanges: true, dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) res.status(404).send('File expired or not found');
  });
}

/**
 * Handle an internal `/api/local-audio?id=...` style URL (what the Spotify resolver hands out).
 * Returns false when the file is gone so the caller can answer 404.
 */
export function serveLocalAudioFromUrl(
  res: Response,
  relativeUrl: string,
  opts: { download: boolean; filename: string }
): boolean {
  let id = '';
  try {
    id = new URL(relativeUrl, 'http://localhost').searchParams.get('id') || '';
  } catch {
    return false;
  }
  const file = findLocalAudio(id);
  if (!file) return false;
  sendLocalAudio(res, file, opts);
  return true;
}

export function handleLocalAudioRequest(req: Request, res: Response): void {
  const file = findLocalAudio(String(req.query.id || ''));
  if (!file) {
    res.status(404).send('File expired or not found');
    return;
  }
  const download = req.query.download === 'true' || req.query.download === '1';
  sendLocalAudio(res, file, {
    download,
    filename: typeof req.query.filename === 'string' && req.query.filename ? req.query.filename : 'spotify_track.mp3',
  });
}
