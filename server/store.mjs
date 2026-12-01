import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeQuestion, safeId } from './auth.mjs';
import { normalizeMath } from './math.mjs';

export class StoreError extends Error {
  constructor(message = 'That item was not found.', { status = 404, code = 'NOT_FOUND' } = {}) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
    this.code = code;
  }
}

const hash = (value) => createHash('sha256').update(value).digest('hex');
const STATUS = new Set(['in_progress', 'understood', 'needs_review']);
const MODES = new Set(['TEXT', 'VOICE', 'SUMMARY']);
const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

function input(condition, message = 'Invalid input.') {
  if (!condition) throw new StoreError(message, { status: 400, code: 'INVALID_INPUT' });
}
function identity(value) { input(safeId(value, 128), 'Invalid user identity.'); return value; }
function itemId(value) { input(safeId(value), 'Invalid identifier.'); return value; }
function iso(value) { return value === null || value === undefined ? null : new Date(value).toISOString(); }

/**
 * Single-process durable store. All content reads/writes take the authenticated
 * user first. Opaque session values are hashed before persistence. No audio or
 * provider key is stored. `now` is injectable only for deterministic tests.
 */
export function createStore(filename, { now = () => Date.now() } = {}) {
  input(typeof filename === 'string' && filename.length > 0, 'Invalid database path.');
  const disk = filename !== ':memory:';
  if (disk) mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  if (disk && process.platform !== 'win32') chmodSync(filename, 0o600);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS cly_users (
      id TEXT PRIMARY KEY, display_name TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cly_questions (
      user_id TEXT NOT NULL, id TEXT NOT NULL, topic TEXT NOT NULL,
      reference_json TEXT NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY(user_id,id),
      FOREIGN KEY(user_id) REFERENCES cly_users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS cly_conversations (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, question_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(id,user_id),
      FOREIGN KEY(user_id,question_id) REFERENCES cly_questions(user_id,id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS cly_conversations_owner ON cly_conversations(user_id,question_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS cly_messages (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, conversation_id TEXT NOT NULL,
      sequence INTEGER NOT NULL, role TEXT NOT NULL CHECK(role IN ('USER','ASSISTANT')),
      content_markdown TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('TEXT','VOICE','SUMMARY')),
      interrupted INTEGER NOT NULL DEFAULT 0, hint_only INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
      math_json TEXT NOT NULL DEFAULT '[]',
      UNIQUE(conversation_id,sequence),
      FOREIGN KEY(conversation_id,user_id) REFERENCES cly_conversations(id,user_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS cly_progress (
      user_id TEXT NOT NULL, question_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('not_started','in_progress','understood','needs_review')),
      discussion_count INTEGER NOT NULL DEFAULT 0, doubts_asked INTEGER NOT NULL DEFAULT 0,
      last_activity_at INTEGER,
      PRIMARY KEY(user_id,question_id),
      FOREIGN KEY(user_id,question_id) REFERENCES cly_questions(user_id,id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS cly_turn_results (
      user_id TEXT NOT NULL, conversation_id TEXT NOT NULL, client_turn_id TEXT NOT NULL,
      result_json TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY(user_id,conversation_id,client_turn_id),
      FOREIGN KEY(conversation_id,user_id) REFERENCES cly_conversations(id,user_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS cly_sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, scope_json TEXT,
      FOREIGN KEY(user_id) REFERENCES cly_users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS cly_sessions_expiry ON cly_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS cly_used_nonces (nonce_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
  `);

  // Additive migration for a pilot database created before scoped sessions.
  if (!db.prepare('PRAGMA table_info(cly_sessions)').all().some((column) => column.name === 'scope_json')) {
    db.exec('ALTER TABLE cly_sessions ADD COLUMN scope_json TEXT');
    // Old sessions have no proven scope. Reauthenticate instead of silently
    // granting a site user access to every historical imported reference.
    db.exec('DELETE FROM cly_sessions');
  }

  // Existing messages predate the trusted hint marker. Keep their default
  // false so old explanation history can never enter a restricted hint turn.
  if (!db.prepare('PRAGMA table_info(cly_messages)').all().some((column) => column.name === 'hint_only')) {
    db.exec('ALTER TABLE cly_messages ADD COLUMN hint_only INTEGER NOT NULL DEFAULT 0');
  }
  if (!db.prepare('PRAGMA table_info(cly_messages)').all().some((column) => column.name === 'math_json')) {
    db.exec("ALTER TABLE cly_messages ADD COLUMN math_json TEXT NOT NULL DEFAULT '[]'");
  }

  const query = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  let transactionDepth = 0;
  function transaction(operation) {
    if (transactionDepth > 0) return operation();
    db.exec('BEGIN IMMEDIATE');
    transactionDepth++;
    try { const result = operation(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
    finally { transactionDepth--; }
  }
  function requireUser(userId) {
    identity(userId);
    if (!query('SELECT id FROM cly_users WHERE id=?', userId)) throw new StoreError();
  }
  function ownQuestion(userId, questionId) {
    identity(userId); itemId(questionId);
    const row = query('SELECT reference_json FROM cly_questions WHERE user_id=? AND id=?', userId, questionId);
    return row ? JSON.parse(row.reference_json) : null;
  }
  function ownConversation(userId, conversationId) {
    identity(userId); itemId(conversationId);
    const row = query('SELECT id,question_id FROM cly_conversations WHERE user_id=? AND id=?', userId, conversationId);
    return row ? { id: row.id, questionId: row.question_id } : null;
  }
  function requireConversation(userId, conversationId) {
    const row = ownConversation(userId, conversationId);
    if (!row) throw new StoreError();
    return row;
  }
  function message(row) {
    const math = JSON.parse(row.math_json || '[]');
    return {
      id: row.id, role: row.role, contentMarkdown: row.content_markdown,
      mode: row.mode, createdAt: iso(row.created_at),
      ...(row.interrupted ? { interrupted: true } : {}),
      ...(row.hint_only ? { hintOnly: true } : {}),
      ...(math.length ? { math } : {}),
    };
  }
  function purgeExpired() {
    const time = now();
    run('DELETE FROM cly_sessions WHERE expires_at<=?', time);
    run('DELETE FROM cly_used_nonces WHERE expires_at<=?', Math.floor(time / 1000));
  }

  const store = {
    upsertUser({ id, displayName }) {
      identity(id);
      input(typeof displayName === 'string' && displayName.trim().length > 0 && displayName.length <= 80
        && !/[\u0000-\u001f\u007f-\u009f]/u.test(displayName), 'Invalid display name.');
      const time = now();
      run(`INSERT INTO cly_users(id,display_name,created_at,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,updated_at=excluded.updated_at`, id, displayName.trim(), time, time);
      return { id, displayName: displayName.trim() };
    },
    getUser(userId) {
      identity(userId);
      const row = query('SELECT id,display_name FROM cly_users WHERE id=?', userId);
      return row ? { id: row.id, displayName: row.display_name } : null;
    },
    saveQuestion(userId, reference) {
      requireUser(userId);
      const checked = normalizeQuestion(reference);
      run(`INSERT INTO cly_questions(user_id,id,topic,reference_json,updated_at) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id,id) DO UPDATE SET topic=excluded.topic,reference_json=excluded.reference_json,updated_at=excluded.updated_at`,
        userId, checked.id, checked.topic, JSON.stringify(checked), now());
      return checked;
    },
    listQuestions(userId) {
      requireUser(userId);
      return all('SELECT reference_json FROM cly_questions WHERE user_id=? ORDER BY rowid', userId).map((row) => JSON.parse(row.reference_json));
    },
    getQuestion: ownQuestion,
    openConversation(userId, questionId, { newChat = false } = {}) {
      input(typeof newChat === 'boolean');
      if (!ownQuestion(userId, questionId)) throw new StoreError();
      return transaction(() => {
        if (!newChat) {
          const current = query('SELECT id,question_id FROM cly_conversations WHERE user_id=? AND question_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1', userId, questionId);
          if (current) return { id: current.id, questionId: current.question_id };
        }
        const id = randomUUID();
        run('INSERT INTO cly_conversations(id,user_id,question_id,created_at) VALUES(?,?,?,?)', id, userId, questionId, now());
        return { id, questionId };
      });
    },
    getConversation: ownConversation,
    listMessages(userId, conversationId) {
      requireConversation(userId, conversationId);
      return all('SELECT * FROM cly_messages WHERE user_id=? AND conversation_id=? ORDER BY sequence', userId, conversationId).map(message);
    },
    appendMessage(userId, conversationId, { role, contentMarkdown, mode = 'TEXT', interrupted = false, countDoubt = mode !== 'SUMMARY', hintOnly = false, math = [] }) {
      const conversation = requireConversation(userId, conversationId);
      input(role === 'USER' || role === 'ASSISTANT', 'Invalid message role.');
      let checkedMath;
      try { checkedMath = normalizeMath(math); } catch { throw new StoreError('Invalid symbolic equation.', { status: 400, code: 'INVALID_INPUT' }); }
      input(role === 'ASSISTANT' || checkedMath.length === 0, 'Only tutor messages can contain displayed equations.');
      input(typeof contentMarkdown === 'string' && (contentMarkdown.trim().length > 0 || checkedMath.length > 0) && contentMarkdown.length <= 24_000
        && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(contentMarkdown), 'Invalid message.');
      input(MODES.has(mode) && typeof interrupted === 'boolean' && typeof countDoubt === 'boolean' && typeof hintOnly === 'boolean');
      return transaction(() => {
        const id = randomUUID();
        const time = now();
        const sequence = query('SELECT COALESCE(MAX(sequence),0)+1 AS next FROM cly_messages WHERE user_id=? AND conversation_id=?', userId, conversationId).next;
        run('INSERT INTO cly_messages(id,user_id,conversation_id,sequence,role,content_markdown,mode,interrupted,hint_only,created_at,math_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          id, userId, conversationId, sequence, role, contentMarkdown.trim(), mode, interrupted ? 1 : 0, hintOnly ? 1 : 0, time, JSON.stringify(checkedMath));
        // Only real learner discussion changes activity counts. Neither an
        // assistant claim nor an on-demand summary proves understanding.
        if (role === 'USER' && mode !== 'SUMMARY') {
          run(`INSERT INTO cly_progress(user_id,question_id,status,discussion_count,doubts_asked,last_activity_at)
            VALUES(?,?,'in_progress',1,?,?)
            ON CONFLICT(user_id,question_id) DO UPDATE SET
              status=CASE WHEN cly_progress.status='not_started' THEN 'in_progress' ELSE cly_progress.status END,
              discussion_count=cly_progress.discussion_count+1,
              doubts_asked=cly_progress.doubts_asked+excluded.doubts_asked,
              last_activity_at=excluded.last_activity_at`, userId, conversation.questionId, countDoubt ? 1 : 0, time);
        }
        return { id, role, contentMarkdown: contentMarkdown.trim(), mode, createdAt: iso(time), ...(interrupted ? { interrupted: true } : {}), ...(hintOnly ? { hintOnly: true } : {}), ...(checkedMath.length ? { math: checkedMath } : {}) };
      });
    },
    setProgress(userId, questionId, status) {
      if (!ownQuestion(userId, questionId)) throw new StoreError();
      input(STATUS.has(status), 'Invalid self-reported progress status.');
      run(`INSERT INTO cly_progress(user_id,question_id,status,discussion_count,doubts_asked,last_activity_at)
        VALUES(?,?,?,0,0,?) ON CONFLICT(user_id,question_id) DO UPDATE SET status=excluded.status,last_activity_at=excluded.last_activity_at`,
        userId, questionId, status, now());
      return store.getProgress(userId);
    },
    getProgress(userId) {
      requireUser(userId);
      const rows = all(`SELECT q.id,q.topic,p.status,p.discussion_count,p.doubts_asked,p.last_activity_at
        FROM cly_questions q LEFT JOIN cly_progress p ON p.user_id=q.user_id AND p.question_id=q.id
        WHERE q.user_id=? ORDER BY q.rowid`, userId);
      const items = rows.map((row) => ({
        questionId: row.id, topic: row.topic, status: row.status ?? 'not_started',
        doubtsAsked: row.doubts_asked ?? 0, lastActivityAt: iso(row.last_activity_at),
      }));
      const discussed = rows.filter((row) => row.discussion_count > 0).length;
      const understood = items.filter((row) => row.status === 'understood').length;
      const needsReview = items.filter((row) => row.status === 'needs_review').length;
      const doubtsAsked = items.reduce((total, row) => total + row.doubtsAsked, 0);
      let summary = `You have discussed ${discussed} of ${items.length} questions saved in this tutor. You marked ${understood} as understood and ${needsReview} as needing review. ${doubtsAsked} learner ${doubtsAsked === 1 ? 'turn has' : 'turns have'} been recorded.`;
      const reviewTopics = [...new Set(items.filter((row) => row.status === 'needs_review').map((row) => row.topic))].slice(0, 5);
      if (reviewTopics.length) summary += ` Your review topics are ${reviewTopics.join(', ')}.`;
      summary += ' Understanding is self-reported; this is not a test score or a summary of all your activity on Clymber.';
      return { totalQuestions: items.length, discussed, understood, needsReview, doubtsAsked, items, summary };
    },
    getTurnResult(userId, conversationId, clientTurnId) {
      if (!ownConversation(userId, conversationId)) return null;
      itemId(clientTurnId);
      const row = query('SELECT result_json FROM cly_turn_results WHERE user_id=? AND conversation_id=? AND client_turn_id=?', userId, conversationId, clientTurnId);
      return row ? JSON.parse(row.result_json) : null;
    },
    saveTurnResult(userId, conversationId, clientTurnId, result) {
      requireConversation(userId, conversationId); itemId(clientTurnId);
      const json = JSON.stringify(result);
      input(typeof json === 'string' && Buffer.byteLength(json, 'utf8') <= 1_048_576, 'Turn result is too large.');
      run(`INSERT INTO cly_turn_results(user_id,conversation_id,client_turn_id,result_json,created_at) VALUES(?,?,?,?,?)
        ON CONFLICT(user_id,conversation_id,client_turn_id) DO NOTHING`, userId, conversationId, clientTurnId, json, now());
      return store.getTurnResult(userId, conversationId, clientTurnId);
    },
    /** Save a successful text exchange and its idempotency marker together. */
    commitTurn(userId, conversationId, clientTurnId, { userText, assistantText, mode = 'TEXT', hintOnly = false }) {
      requireConversation(userId, conversationId); itemId(clientTurnId);
      input((mode === 'TEXT' || mode === 'SUMMARY') && typeof hintOnly === 'boolean', 'Invalid turn mode.');
      return transaction(() => {
        if (!store.getTurnResult(userId, conversationId, clientTurnId)) {
          const user = store.appendMessage(userId, conversationId, { role: 'USER', contentMarkdown: userText, mode, countDoubt: mode !== 'SUMMARY', hintOnly });
          const assistant = store.appendMessage(userId, conversationId, { role: 'ASSISTANT', contentMarkdown: assistantText, mode, hintOnly });
          // References avoid storing a second copy of the entire transcript
          // after every turn. Replays return the current owned conversation.
          store.saveTurnResult(userId, conversationId, clientTurnId, { userMessageId: user.id, assistantMessageId: assistant.id });
        }
        return { messages: store.listMessages(userId, conversationId), progress: store.getProgress(userId) };
      });
    },
    createSession(userId, { ttlSeconds = 28_800, questionIds = null } = {}) {
      requireUser(userId);
      input(Number.isInteger(ttlSeconds) && ttlSeconds > 0 && ttlSeconds <= 86_400, 'Invalid session lifetime.');
      input(questionIds === null || (Array.isArray(questionIds) && questionIds.length <= 15 && new Set(questionIds).size === questionIds.length), 'Invalid session question scope.');
      if (questionIds !== null) for (const questionId of questionIds) { if (!ownQuestion(userId, questionId)) throw new StoreError(); }
      purgeExpired();
      const token = randomBytes(32).toString('base64url');
      run('INSERT INTO cly_sessions(token_hash,user_id,expires_at,scope_json) VALUES(?,?,?,?)', hash(token), userId, now() + ttlSeconds * 1000, questionIds === null ? null : JSON.stringify(questionIds));
      return token;
    },
    getSession(token) {
      if (typeof token !== 'string' || !SESSION_TOKEN.test(token)) return null;
      const row = query(`SELECT s.user_id,u.display_name,s.expires_at,s.scope_json FROM cly_sessions s JOIN cly_users u ON u.id=s.user_id
        WHERE s.token_hash=? AND s.expires_at>?`, hash(token), now());
      return row ? { userId: row.user_id, displayName: row.display_name, expiresAt: row.expires_at, questionIds: row.scope_json === null ? null : JSON.parse(row.scope_json) } : null;
    },
    deleteSession(token) {
      if (typeof token !== 'string' || !SESSION_TOKEN.test(token)) return false;
      return run('DELETE FROM cly_sessions WHERE token_hash=?', hash(token)).changes > 0;
    },
    /** expiresAt is epoch SECONDS, directly from a verified site payload.exp. */
    consumeNonce(nonce, expiresAt) {
      if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{20,128}$/.test(nonce)
        || !Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(now() / 1000)
        || expiresAt > Math.floor(now() / 1000) + 125) return false;
      purgeExpired();
      return run('INSERT INTO cly_used_nonces(nonce_hash,expires_at) VALUES(?,?) ON CONFLICT(nonce_hash) DO NOTHING', hash(nonce), expiresAt).changes > 0;
    },
    /** Explicit account erasure utility; all owned rows cascade, including sessions. */
    deleteUserData(userId) {
      identity(userId);
      return run('DELETE FROM cly_users WHERE id=?', userId).changes > 0;
    },
    close() { db.close(); },
  };
  return store;
}
