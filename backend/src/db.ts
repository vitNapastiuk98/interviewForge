import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Settings } from './shared/contracts.js';
import { defaultDataDir, migrationsDir as defaultMigrationsDir } from './paths.js';

export function openDatabase(dataDir: string = defaultDataDir, migrationsDir: string = defaultMigrationsDir): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, 'interviewforge.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  
  runMigrations(db, migrationsDir);
  
  return db;
}

function runMigrations(db: Database.Database, migrationsDir: string): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  
  if (!existsSync(migrationsDir)) return;
  
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?').get(file);
    if (applied) continue;
    
    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(file, new Date().toISOString());
    })();
  }
}

const DEFAULT_SETTINGS: Settings = {
  baseUrl: 'http://localhost:11434',
  model: 'qwen3.5:9b',
  temperature: 0.7,
  numCtx: 16384,
  seed: null,
  systemPrompt: '',
  difficulty: { easy: 1, medium: 1, hard: 1 },
  hintPolicy: { enabled: true, penalty: 1, maxHints: 3 },
  timerMinutes: 30,
};

export function getSettings(db: Database.Database): Settings {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('settings') as { value: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(db: Database.Database, settings: Settings): void {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('settings', JSON.stringify(settings));
}

export function saveGradedAttempt(
  db: Database.Database,
  input: { requestId: string; answer: string; hintCount: number },
  questionId: string,
  feedback: { score: number; points: any[]; missingKeyPoints: any[]; followUp: string; seniorAddition: string },
  sessionId: string | null
): { id: string; questionId: string; sessionId: string | null; kind: string; answer: string; feedback: any; score: number; hintCount: number; createdAt: string } {
  const id = randomUUID();
  const created = new Date();
  const createdAt = created.toISOString();
  const kind = sessionId ? 'mock' : 'question';

  db.prepare(`
    INSERT INTO attempts (id, request_id, question_id, session_id, kind, answer_or_code, feedback_json, score, hint_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.requestId, questionId, sessionId, kind, input.answer, JSON.stringify(feedback), feedback.score, input.hintCount, createdAt);

  const previous = db.prepare('SELECT box FROM review_cards WHERE question_id = ?').get(questionId) as any;
  const box = feedback.score < 7 ? 0 : Math.min(5, (previous?.box ?? 0) + 1);
  const due = new Date(created.getTime() + [0, 1, 3, 7, 14, 30][box] * 86_400_000).toISOString();
  
  db.prepare(`
    INSERT INTO review_cards (id, question_id, box, due_at, last_attempt_id)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(question_id) DO UPDATE SET box = excluded.box, due_at = excluded.due_at, last_attempt_id = excluded.last_attempt_id
  `).run(randomUUID(), questionId, box, due, id);

  return {
    id,
    questionId,
    sessionId,
    kind,
    answer: input.answer,
    feedback,
    score: feedback.score,
    hintCount: input.hintCount,
    createdAt,
  };
}
