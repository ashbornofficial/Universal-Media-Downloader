/**
 * Tiny dependency-free logger. JSON lines in production (easy to ship to any log
 * collector), readable lines in development. Never logs request bodies or tokens.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let threshold: number = ORDER[(process.env.LOG_LEVEL as Level) || 'info'] ?? ORDER.info;
let json = process.env.NODE_ENV === 'production';

export function configureLogger(opts: { level: Level; json: boolean }): void {
  threshold = ORDER[opts.level];
  json = opts.json;
}

function serializeError(err: unknown): Record<string, unknown> | undefined {
  if (!err) return undefined;
  if (err instanceof Error) {
    return { name: err.name, message: err.message, stack: err.stack };
  }
  return { message: String(err) };
}

function write(level: Level, msg: string, meta?: Record<string, unknown>, err?: unknown): void {
  if (ORDER[level] < threshold) return;
  const errInfo = serializeError(err);
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  if (json) {
    stream.write(
      JSON.stringify({ time: new Date().toISOString(), level, msg, ...meta, ...(errInfo ? { err: errInfo } : {}) }) + '\n'
    );
  } else {
    const extra = meta && Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
    const errLine = errInfo ? `\n${errInfo.stack || errInfo.message}` : '';
    stream.write(`${level.toUpperCase().padEnd(5)} ${msg}${extra}${errLine}\n`);
  }
}

export const log = {
  debug: (msg: string, meta?: Record<string, unknown>) => write('debug', msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => write('info', msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>, err?: unknown) => write('warn', msg, meta, err),
  error: (msg: string, meta?: Record<string, unknown>, err?: unknown) => write('error', msg, meta, err),
};
