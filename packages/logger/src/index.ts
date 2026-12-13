import { redactSecrets } from "./redact";

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogEntry = {
  ts: string;
  level: LogLevel;
  service: string;
  msg: string;
  requestId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  [key: string]: unknown;
};

export type LoggerSink = (line: string, entry: LogEntry) => void;

const defaultSink: LoggerSink = (line, entry) => {
  if (entry.level === "error") console.error(line);
  else if (entry.level === "warn") console.warn(line);
  else console.log(line);
};

export function createLogger(service: string, sink: LoggerSink = defaultSink) {
  const write = (level: LogLevel, msg: string, meta?: Record<string, unknown>) => {
    const safeMeta = meta ? redactSecrets(meta) : {};
    const entry: LogEntry = {
      ts: new Date().toISOString(),
      level,
      service,
      msg,
      ...safeMeta,
    };
    sink(JSON.stringify(entry), entry);
    return entry;
  };

  return {
    debug: (msg: string, meta?: Record<string, unknown>) => write("debug", msg, meta),
    info: (msg: string, meta?: Record<string, unknown>) => write("info", msg, meta),
    warn: (msg: string, meta?: Record<string, unknown>) => write("warn", msg, meta),
    error: (msg: string, meta?: Record<string, unknown>) => write("error", msg, meta),
  };
}

export { redactSecrets, REDACTED } from "./redact";
