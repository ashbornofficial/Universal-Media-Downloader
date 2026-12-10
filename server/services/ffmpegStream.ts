import { spawn } from 'node:child_process';
import type { Response } from 'express';
import { getMediaReferer } from '../providers/proxyHeaders';
import { log } from '../logger';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

/** Hard ceiling for a single ffmpeg job (HLS remux / mp3 extraction). */
const MAX_JOB_MS = 10 * 60 * 1000;

let active = 0;

export type FfmpegMode = 'audio' | 'mux';

/**
 * Pipe `inputUrl` through ffmpeg to the HTTP response.
 *
 * Hardening vs. running a bare `spawn('ffmpeg', ['-i', userUrl])`:
 *  - `-protocol_whitelist` stops playlists from pulling `file:`, `concat:`, `data:` ... inputs
 *  - concurrency cap (ffmpeg is CPU heavy – one abuser must not take the box down)
 *  - network read/write timeout + wall-clock kill switch
 *  - stderr is drained (a full pipe would stall the process) and logged at debug level only
 *
 * The caller MUST have verified `inputUrl` (signed token or allow-listed host) already.
 */
export function streamThroughFfmpeg(
  res: Response,
  opts: { inputUrl: string; mode: FfmpegMode; filename: string; inline: boolean; maxConcurrent: number }
): void {
  if (active >= opts.maxConcurrent) {
    res.status(503).setHeader('Retry-After', '10');
    res.json({ error: 'Server is busy processing other media. Please retry in a few seconds.' });
    return;
  }

  const referer = getMediaReferer(opts.inputUrl);
  const headers =
    [`User-Agent: ${BROWSER_UA}`, ...(referer ? [`Referer: ${referer}`] : [])].join('\r\n') + '\r\n';

  const isAudio = opts.mode === 'audio';
  const safeBase = opts.filename.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[a-z0-9]+$/i, '') || 'media';
  const outName = `${safeBase}.${isAudio ? 'mp3' : 'mp4'}`;

  const args = [
    '-hide_banner',
    '-nostdin',
    '-loglevel', 'error',
    '-protocol_whitelist', 'http,https,tcp,tls,crypto',
    '-rw_timeout', '15000000',
    '-headers', headers,
    '-i', opts.inputUrl,
    ...(isAudio
      ? ['-vn', '-acodec', 'libmp3lame', '-q:a', '2', '-f', 'mp3']
      : ['-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', 'frag_keyframe+empty_moov+faststart', '-f', 'mp4']),
    'pipe:1',
  ];

  active++;
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      active = Math.max(0, active - 1);
    }
  };

  let ff;
  try {
    ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    release();
    log.error('Failed to spawn ffmpeg', {}, err);
    res.status(502).json({ error: isAudio ? 'Audio extraction failed' : 'Video muxing failed' });
    return;
  }

  res.setHeader('Content-Type', isAudio ? 'audio/mpeg' : 'video/mp4');
  res.setHeader('Content-Disposition', `${opts.inline ? 'inline' : 'attachment'}; filename="${outName}"`);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

  const killTimer = setTimeout(() => ff.kill('SIGKILL'), MAX_JOB_MS);
  killTimer.unref();

  ff.stdout.pipe(res);
  ff.stderr.on('data', (d: Buffer) => log.debug('ffmpeg', { stderr: d.toString().slice(0, 300) }));

  const cleanup = () => {
    clearTimeout(killTimer);
    release();
  };
  ff.on('close', cleanup);
  ff.on('error', (err) => {
    cleanup();
    log.error('ffmpeg error', {}, err);
    if (!res.headersSent) res.status(502).send(isAudio ? 'Audio extraction failed' : 'Video muxing failed');
    else res.destroy();
  });
  res.on('close', () => ff.kill('SIGKILL'));
}
