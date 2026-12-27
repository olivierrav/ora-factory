cat << 'EOF' > ~/infra/telegram-orchestrator/index.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Chargement simple du .env
const env = Object.fromEntries(
  readFileSync('.env', 'utf-8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const idx = l.indexOf('=');
      return [l.slice(0, idx).trim(), l.slice(idx + 1).trim().replace(/^"|"$/g, '')];
    })
);

const API = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}`;
const CLAUDE_BIN = '/opt/homebrew/bin/claude';

let offset = 0;
let currentChild = null;
let currentTask = null;
let taskStartedAt = null;
let lastLogs = '';

async function sendMessage(chatId, text) {
  await fetch(`${API}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 4000),
      disable_web_page_preview: true,
    }),
  });
}

function appendLogs(chunk) {
  lastLogs = (lastLogs + chunk.toString()).slice(-2000);
}

function formatDuration(ms) {
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min > 0 ? `${min} min ${sec} s` : `${sec} s`;
}

function runTask(chatId, instruction) {
  if (currentChild) {
    sendMessage(chatId, '⏳ Une tâche est déjà en cours. Envoie /status pour voir où elle en est ou /stop pour l’arrêter.');
    return;
  }

  currentTask = instruction;
  taskStartedAt = Date.now();
  lastLogs = '';

  sendMessage(chatId, `🚀 Tâche reçue ! Claude Code démarre sur dev-factory-ora...\n\n"${instruction}"`);

  const child = spawn(
    CLAUDE_BIN,
    ['-p', instruction, '--allowedTools', 'Bash,Edit,Write,Read'],
    {
      cwd: env.PROJECT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'], // Supprime le warning stdin et démarre sans attendre 3 s
      env: { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` },
    }
  );

  currentChild = child;

  const timer = setTimeout(() => {
    if (currentChild === child) {
      child.kill('SIGTERM');
    }
  }, 15 * 60 * 1000); // 15 min max

  child.stdout.on('data', appendLogs);
  child.stderr.on('data', appendLogs);

  child.on('close', (code, signal) => {
    clearTimeout(timer);
    const duration = formatDuration(Date.now() - taskStartedAt);
    const summary = (lastLogs || 'Terminé sans sortie.').trim().slice(-1500);

    currentChild = null;
    currentTask = null;
    taskStartedAt = null;

    if (signal === 'SIGTERM' || signal === 'SIGKILL') {
      sendMessage(chatId, `🛑 Tâche arrêtée après ${duration}.\n\nDerniers logs :\n${summary}`);
    } else if (code === 0) {
      sendMessage(chatId, `✅ Tâche terminée en ${duration} !\n\n${summary}\n\n🔗 Tester : ${env.PREVIEW_URL}`);
    } else {
      sendMessage(chatId, `⚠️ Erreur (code ${code}) après ${duration} :\n\n${summary}\n\nRéponds-moi pour donner une nouvelle instruction.`);
    }
  });

  child.on('error', (err) => {
    clearTimeout(timer);
    currentChild = null;
    currentTask = null;
    taskStartedAt = null;
    sendMessage(chatId, `⚠️ Impossible de lancer Claude Code : ${err.message}`);
  });
}

async function poll() {
  console.log('🤖 Orchestrateur Ora démarré (en écoute sur Telegram)...');
  while (true) {
    try {
      const res = await fetch(`${API}/getUpdates?timeout=30&offset=${offset}`);
      const data = await res.json();
      for (const update of data.result || []) {
        offset = update.update_id + 1;
        const msg = update.message;
        if (!msg || !msg.text) continue;

        if (String(msg.from.id) !== env.ALLOWED_USER_ID) {
          console.warn(`Message ignoré de l'ID non autorisé : ${msg.from.id}`);
          continue;
        }

        const text = msg.text.trim();
        if (text === '/start') {
          await sendMessage(
            msg.chat.id,
            '👋 Bienvenue sur dev-factory-ora !\n\n• Envoie une instruction pour lancer Claude Code\n• /status — avancement en direct\n• /stop — arrêter la tâche en cours'
          );
        } else if (text === '/status') {
          if (!currentChild) {
            await sendMessage(msg.chat.id, '🟢 dev-factory-ora est libre et prêt.');
          } else {
            const elapsed = formatDuration(Date.now() - taskStartedAt);
            const tail = (lastLogs || '(pas encore de sortie...)').trim().slice(-800);
            await sendMessage(
              msg.chat.id,
              `🔨 En cours depuis ${elapsed}\n\n📌 Tâche : "${currentTask}"\n\n📄 Derniers logs :\n${tail}`
            );
          }
        } else if (text === '/stop') {
          if (!currentChild) {
            await sendMessage(msg.chat.id, 'ℹ️ Aucune tâche en cours à arrêter.');
          } else {
            await sendMessage(msg.chat.id, '🛑 Arrêt demandé, interruption de Claude Code...');
            currentChild.kill('SIGTERM');
          }
        } else {
          runTask(msg.chat.id, text);
        }
      }
    } catch (e) {
      console.error('Erreur polling:', e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

poll();
EOF