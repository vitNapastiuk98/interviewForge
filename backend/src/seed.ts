import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { defaultDataDir } from './paths.js';

const DATA_DIR = process.env.DATA_DIR || defaultDataDir;

function openDatabase(dataDir: string = DATA_DIR): Database.Database {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, 'interviewforge.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}

function createTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS topics (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      weight INTEGER NOT NULL DEFAULT 1,
      archived_at TEXT
    );

    CREATE TABLE IF NOT EXISTS subtopics (
      id TEXT PRIMARY KEY,
      topic_id TEXT NOT NULL,
      name TEXT NOT NULL,
      weight INTEGER NOT NULL DEFAULT 1,
      archived_at TEXT,
      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE,
      UNIQUE(topic_id, name)
    );

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      topic_id TEXT NOT NULL,
      topic_snapshot_json TEXT NOT NULL,
      prompt TEXT NOT NULL,
      expected_key_points_json TEXT NOT NULL,
      answer TEXT NOT NULL,
      hints_json TEXT NOT NULL,
      follow_up TEXT NOT NULL,
      exercise_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (topic_id) REFERENCES topics(id)
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      session_id TEXT,
      kind TEXT NOT NULL,
      answer_or_code TEXT NOT NULL,
      feedback_json TEXT NOT NULL,
      score INTEGER NOT NULL,
      hint_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (question_id) REFERENCES questions(id),
      UNIQUE(request_id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      config_json TEXT NOT NULL,
      started_at TEXT NOT NULL,
      deadline_at TEXT,
      ended_at TEXT,
      score REAL
    );

    CREATE TABLE IF NOT EXISTS session_items (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      started_at TEXT NOT NULL,
      hint_count INTEGER NOT NULL DEFAULT 0,
      answer TEXT,
      attempt_id TEXT,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id),
      FOREIGN KEY (attempt_id) REFERENCES attempts(id)
    );

    CREATE TABLE IF NOT EXISTS review_cards (
      id TEXT PRIMARY KEY,
      question_id TEXT NOT NULL UNIQUE,
      box INTEGER NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL,
      last_attempt_id TEXT,
      FOREIGN KEY (question_id) REFERENCES questions(id),
      FOREIGN KEY (last_attempt_id) REFERENCES attempts(id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      job_title TEXT NOT NULL,
      company TEXT NOT NULL,
      job_description TEXT NOT NULL,
      user_input TEXT NOT NULL DEFAULT '',
      cover_letter TEXT,
      successful INTEGER NOT NULL DEFAULT 0,
      feedback TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS design_sessions (
      id TEXT PRIMARY KEY,
      scenario TEXT NOT NULL,
      messages_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS design_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      feedback_json TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS practice_sessions (
      id TEXT PRIMARY KEY,
      exercise_type TEXT NOT NULL,
      code TEXT NOT NULL,
      result_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS prompt_overrides (
      key TEXT PRIMARY KEY,
      template TEXT NOT NULL
    );
  `);
}

const TOPICS = [
  { id: 'js-fundamentals', name: 'JS fundamentals', weight: 3, subtopics: ['closures', 'prototypes', 'event loop', 'coercion', 'generators'] },
  { id: 'async', name: 'Async', weight: 3, subtopics: ['promises', 'fetch', 'AbortController', 'concurrency patterns'] },
  { id: 'dom-browser', name: 'DOM & browser', weight: 2, subtopics: ['rendering pipeline', 'reflow/repaint', 'storage', 'Web APIs'] },
  { id: 'react', name: 'React', weight: 3, subtopics: ['hooks', 'rendering', 'reconciliation', 'state management', 'SSR'] },
  { id: 'typescript', name: 'TypeScript', weight: 2, subtopics: ['generics', 'narrowing'] },
  { id: 'css-layout', name: 'CSS & layout', weight: 2, subtopics: ['specificity', 'flexbox/grid', 'CWV-adjacent rendering topics'] },
  { id: 'performance', name: 'Performance', weight: 2, subtopics: ['Core Web Vitals', 'bundle size', 'lazy loading', 'caching'] },
  { id: 'a11y-testing', name: 'Accessibility & testing', weight: 2, subtopics: ['jest/vitest', 'RTL', 'a11y audits'] },
  { id: 'angular', name: 'Angular', weight: 2, subtopics: ['components & templates', 'dependency injection', 'change detection', 'signals', 'routing & forms'] },
  { id: 'rxjs', name: 'RxJS', weight: 2, subtopics: ['observables & subscriptions', 'operators', 'subjects', 'switchMap/mergeMap/concatMap', 'error handling & leaks'] },
  { id: 'vue', name: 'Vue', weight: 2, subtopics: ['reactivity (ref/reactive)', 'composition API', 'components, props & emits', 'Pinia state management', 'router & lifecycle'] },
];

const QUESTIONS = [
  {
    id: 'sample-closures',
    type: 'conceptual',
    difficulty: 'medium',
    topic_id: 'js-fundamentals',
    topic_snapshot: { name: 'JS fundamentals', subtopics: ['closures'], model: 'seed' },
    prompt: 'Explain how closures work in JavaScript and provide a practical use case.',
    key_points: [
      { id: 'definition', text: 'A closure is a function that remembers its lexical scope even when executed outside that scope', weight: 2 },
      { id: 'mechanism', text: 'Inner function has access to outer function variables even after outer function returns', weight: 2 },
      { id: 'use-case', text: 'Practical example: data privacy, factory functions, or partial application', weight: 1 },
    ],
    answer: 'A closure is created when a nested function retains access to variables from its enclosing scope, even after the outer function has returned. This happens because the inner function maintains a reference to its lexical environment. A common use case is creating private variables through factory functions, where the returned function can access and modify variables that are not accessible from outside.',
    hints: [
      'Think about what happens when a function is created inside another function.',
      'Consider the scope chain and how variable lookup works.',
      'A practical example: function counter() { let count = 0; return () => ++count; }',
    ],
    follow_up: 'How would you implement a private counter using closures that cannot be reset from outside?',
  },
  {
    id: 'sample-await',
    type: 'conceptual',
    difficulty: 'medium',
    topic_id: 'async',
    topic_snapshot: { name: 'Async', subtopics: ['promises'], model: 'seed' },
    prompt: 'Explain the difference between async/await and Promise chains, and when you would prefer one over the other.',
    key_points: [
      { id: 'syntax', text: 'async/await is syntactic sugar over Promises, making async code look synchronous', weight: 2 },
      { id: 'error-handling', text: 'async/await uses try/catch; Promise chains use .catch()', weight: 2 },
      { id: 'trade-offs', text: 'async/await is clearer for sequential operations; Promise.all for parallel; chains for simple transformations', weight: 1 },
    ],
    answer: 'async/await provides a more readable, synchronous-looking syntax for handling Promises. Under the hood, async functions always return a Promise, and await pauses execution until the Promise resolves. Error handling differs: async/await uses try/catch blocks, while Promise chains use .catch(). Prefer async/await for sequential operations and complex control flow; use Promise chains for simple transformations or when you need Promise.all/Promise.race for parallel operations.',
    hints: [
      'Both are ways to handle asynchronous operations in JavaScript.',
      'Consider readability and error handling patterns.',
      'Think about sequential vs parallel execution.',
    ],
    follow_up: 'How would you handle errors in a series of async operations using both approaches?',
  },
];

export function seedDatabase(db: Database.Database): { topics: number; subtopics: number; questions: number } {
  createTables(db);

  const insertTopic = db.prepare('INSERT OR IGNORE INTO topics (id, name, weight) VALUES (?, ?, ?)');
  const insertSubtopic = db.prepare('INSERT OR IGNORE INTO subtopics (id, topic_id, name, weight) VALUES (?, ?, ?, 1)');
  const insertQuestion = db.prepare(`
    INSERT OR IGNORE INTO questions 
    (id, type, difficulty, topic_id, topic_snapshot_json, prompt, expected_key_points_json, answer, hints_json, follow_up, exercise_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `);
  const insertApplication = db.prepare(`
    INSERT OR IGNORE INTO applications 
    (id, job_title, company, job_description, user_input, cover_letter, successful, feedback, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSession = db.prepare(`
    INSERT OR IGNORE INTO sessions 
    (id, kind, status, config_json, started_at, deadline_at, ended_at, score)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertAttempt = db.prepare(`
    INSERT OR IGNORE INTO attempts 
    (id, request_id, question_id, session_id, kind, answer_or_code, feedback_json, score, hint_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertReviewCard = db.prepare(`
    INSERT OR IGNORE INTO review_cards 
    (id, question_id, box, due_at, last_attempt_id)
    VALUES (?, ?, ?, ?, ?)
  `);

  let topicCount = 0;
  let subtopicCount = 0;
  let questionCount = 0;

  for (const topic of TOPICS) {
    const result = insertTopic.run(topic.id, topic.name, topic.weight);
    if (result.changes > 0) topicCount++;

    for (const subtopic of topic.subtopics) {
      const subtopicId = `${topic.id}:${subtopic.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      const subResult = insertSubtopic.run(subtopicId, topic.id, subtopic);
      if (subResult.changes > 0) subtopicCount++;
    }
  }

  const now = new Date().toISOString();
  for (const q of QUESTIONS) {
    const result = insertQuestion.run(
      q.id,
      q.type,
      q.difficulty,
      q.topic_id,
      JSON.stringify(q.topic_snapshot),
      q.prompt,
      JSON.stringify(q.key_points),
      q.answer,
      JSON.stringify(q.hints),
      q.follow_up,
      now
    );
    if (result.changes > 0) questionCount++;
  }

  const sampleApplication = {
    id: 'sample-app-1',
    job_title: 'Senior Frontend Engineer',
    company: 'Sipwise',
    job_description: 'Build and maintain web applications using modern frontend technologies',
    user_input: 'Focus on React, TypeScript, and system design',
    cover_letter: 'I am excited to apply for the Senior Frontend Engineer position...',
    successful: 0,
    feedback: null,
    created_at: now,
    updated_at: now,
  };
  insertApplication.run(
    sampleApplication.id,
    sampleApplication.job_title,
    sampleApplication.company,
    sampleApplication.job_description,
    sampleApplication.user_input,
    sampleApplication.cover_letter,
    sampleApplication.successful,
    sampleApplication.feedback,
    sampleApplication.created_at,
    sampleApplication.updated_at
  );

  const sampleSession = {
    id: 'sample-session-1',
    kind: 'mock',
    status: 'completed',
    config_json: JSON.stringify({ duration: 45, questions: 5 }),
    started_at: now,
    deadline_at: null,
    ended_at: now,
    score: 85.5,
  };
  insertSession.run(
    sampleSession.id,
    sampleSession.kind,
    sampleSession.status,
    sampleSession.config_json,
    sampleSession.started_at,
    sampleSession.deadline_at,
    sampleSession.ended_at,
    sampleSession.score
  );

  const sampleAttempt = {
    id: 'sample-attempt-1',
    request_id: 'req-001',
    question_id: 'sample-closures',
    session_id: 'sample-session-1',
    kind: 'mock',
    answer_or_code: 'A closure is a function that remembers its lexical scope...',
    feedback_json: JSON.stringify({ strengths: ['Clear explanation'], improvements: ['Add more examples'] }),
    score: 8,
    hint_count: 0,
    created_at: now,
  };
  insertAttempt.run(
    sampleAttempt.id,
    sampleAttempt.request_id,
    sampleAttempt.question_id,
    sampleAttempt.session_id,
    sampleAttempt.kind,
    sampleAttempt.answer_or_code,
    sampleAttempt.feedback_json,
    sampleAttempt.score,
    sampleAttempt.hint_count,
    sampleAttempt.created_at
  );

  const sampleReviewCard = {
    id: 'sample-review-1',
    question_id: 'sample-closures',
    box: 1,
    due_at: now,
    last_attempt_id: 'sample-attempt-1',
  };
  insertReviewCard.run(
    sampleReviewCard.id,
    sampleReviewCard.question_id,
    sampleReviewCard.box,
    sampleReviewCard.due_at,
    sampleReviewCard.last_attempt_id
  );

  const totalTopics = (db.prepare('SELECT COUNT(*) as count FROM topics').get() as any).count;
  const totalSubtopics = (db.prepare('SELECT COUNT(*) as count FROM subtopics').get() as any).count;
  const totalQuestions = (db.prepare('SELECT COUNT(*) as count FROM questions').get() as any).count;

  return { topics: totalTopics, subtopics: totalSubtopics, questions: totalQuestions };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDatabase();
  const result = seedDatabase(db);
  console.log(`Seeded: ${result.topics} topics, ${result.subtopics} subtopics, ${result.questions} questions`);
  db.close();
}
