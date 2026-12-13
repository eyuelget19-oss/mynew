require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const sqlite3 = require('sqlite3').verbose();

const bot = new TelegramBot(process.env.BOT_TOKEN, { 
  polling: { interval: 3000, autoStart: true, params: { timeout: 10 } },
  request: { agentOptions: { keepAlive: true, family: 4 }, url: "https://api.telegram.org" }
});

const { io } = require("socket.io-client");
const socket = io("http://localhost:3000");

const WEBAPP_URL = 'https://flier-revisit-oak.ngrok-free.dev'; 
const ADMIN_ID = process.env.ADMIN_ID || ''; 

const db = new sqlite3.Database('./bingo.db');
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (telegram_id TEXT PRIMARY KEY, username TEXT, phone TEXT, playWallet REAL DEFAULT 0, winWallet REAL DEFAULT 0, referred_by TEXT DEFAULT NULL)`);
  db.run(`CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id TEXT, type TEXT, amount REAL, phone TEXT, txid TEXT, status TEXT DEFAULT 'pending', created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS game_history (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id TEXT, date DATETIME DEFAULT CURRENT_TIMESTAMP, cartelas TEXT, bet REAL, derash REAL, status TEXT)`);
  db.run(`CREATE TABLE IF NOT EXISTS bonuses (id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL, message TEXT, expires_at DATETIME, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  db.run(`CREATE TABLE IF NOT EXISTS bonus_claims (bonus_id INTEGER, telegram_id TEXT, claimed_at DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (bonus_id, telegram_id))`);
  db.run(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`);
  
  // የነባሪ ሴቲንግስ
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('telebirr_number', '0928361886')`);
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('telebirr_name', 'Lucky Bingo')`);
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('help_telegram', 'Lucky_bingos_officals')`);
});

// ሴቲንግ ማንበቢያ
function getSetting(key, callback) {
  db.get("SELECT value FROM settings WHERE key = ?", [key], (err, row) => {
    if (err || !row) return callback(null);
    callback(row.value);
  });
}

bot.setMyCommands([
  { command: '/start', description: 'Start the bot' },
  { command: '/play', description: 'Playgame' },
  { command: '/register', description: 'register' },
  { command: '/deposit', description: 'deposit' },
  { command: '/withdraw', description: 'withdraw' },
  { command: '/language', description: 'language' },
  { command: '/invite', description: 'invite' },
  { command: '/support', description: 'support' },
  { command: '/instruction', description: 'instruction' }
]).catch(console.error);

const contactMenu = { reply_markup: { keyboard: [[{ text: '📱 Share Contact', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } };
const mainMenu = { reply_markup: { keyboard: [[{ text: '🎮 Play Game' }], [{ text: '📝 Register' }, { text: '💰 Deposit' }], [{ text: '💸 Withdraw' }, { text: '💳 Balance' }], [{ text: '🌐 Language' }, { text: '📖 Instruction' }], [{ text: '👥 Invite' }, { text: '🛠 Support' }]], resize_keyboard: true } };

const userSessions = {}; 

function sendMessageSafe(chatId, text, extra = {}) {
  bot.sendMessage(chatId, text, extra).catch(err => {
    if (err.response && err.response.body && err.response.body.description.includes('parse entities')) {
      const cleanText = text.replace(/[*_`\[\]]/g, '');
      bot.sendMessage(chatId, cleanText, { reply_markup: extra.reply_markup }).catch(() => {});
    }
  });
}

function getInviteSettings(callback) {
  db.get("SELECT value FROM settings WHERE key = 'invite_enabled'", (err, row1) => {
    const enabled = row1 ? row1.value === '1' : false;
    db.get("SELECT value FROM settings WHERE key = 'invite_referrer_bonus'", (err, row2) => {
      const referrerBonus = row2 ? parseInt(row2.value) : 20;
      db.get("SELECT value FROM settings WHERE key = 'invite_newuser_bonus'", (err, row3) => {
        const newUserBonus = row3 ? parseInt(row3.value) : 10;
        callback({ enabled, referrerBonus, newUserBonus });
      });
    });
  });
}

bot.onText(/\/start(?:\s+(.+))?/, (msg, match) => {
  const chatId = msg.chat.id; 
  const userId = msg.from.id.toString();
  const referrerId = match[1]; 

  db.get("SELECT * FROM users WHERE telegram_id = ?", [userId], (err, user) => {
    if (!user) {
      const referredBy = (referrerId && referrerId !== userId) ? referrerId : null;
      
      getInviteSettings((invite) => {
        if (invite.enabled && referredBy) {
          db.run("UPDATE users SET playWallet = playWallet + ? WHERE telegram_id = ?", [invite.referrerBonus, referredBy], (err) => {
            if (!err) {
              sendMessageSafe(referredBy, `🎁 *Invitation Bonus!*\n\nአዲስ ተጠቃሚ ጋብዘዋል! +${invite.referrerBonus} Birr ወደ Play Wallet ተጨምሯል።`);
            }
          });
          
          db.run("INSERT INTO users (telegram_id, username, playWallet, referred_by) VALUES (?, ?, ?, ?)", 
            [userId, msg.from.username || 'user', invite.newUserBonus, referredBy], (err) => {
            sendMessageSafe(chatId, `🎉 እንኳን ደህና መጡ ወደ Lucky Bingo! 🎉\n\n🎁 ${invite.newUserBonus} Birr በተመዘገቡበት ምክንያት ተጨምሯል!\n🎁 የጋባዥዎም ${invite.referrerBonus} Birr ቦነስ አግኝቷል!\n\nእባክዎ የስልክ ቁጥርዎን ያጋሩን።`, contactMenu);
          });
        } else {
          db.run("INSERT INTO users (telegram_id, username, playWallet, referred_by) VALUES (?, ?, 10, ?)", 
            [userId, msg.from.username || 'user', referredBy], (err) => {
            sendMessageSafe(chatId, `🎉 እንኳን ደህና መጡ ወደ Lucky Bingo! 🎉\n\n🎁 10 Birr በተመዘገቡበት ምክንያት ተጨምሯል!\n\nእባክዎ የስልክ ቁጥርዎን ያጋሩን።`, contactMenu);
          });
        }
      });
    } else {
      if (!user.phone) {
        sendMessageSafe(chatId, `🎉 እንኳን ደህና መጡ ወደ Lucky Bingo! 🎉\n\nእባክዎ የስልክ ቁጥርዎን ያጋሩን።`, contactMenu);
      } else {
        bot.sendMessage(chatId, `👋 እንኳን ደህና መጡ እንደገና ${msg.from.first_name}!`, {
          reply_markup: { remove_keyboard: true }
        }).then(() => {
          setTimeout(() => {
            bot.sendMessage(chatId, `👇 ሁሉንም አማራጮች ከታች ማየት ይችላሉ፦`, mainMenu);
          }, 500);
        });
      }
    }
  });
});

bot.on('contact', (msg) => {
  const chatId = msg.chat.id; 
  const userId = msg.from.id.toString(); 
  const phone = msg.contact.phone_number; 
  const username = msg.from.username || 'user';

  if (msg.contact.user_id !== msg.from.id) {
    return sendMessageSafe(chatId, `⚠️ እባክዎ የራስዎን ስልክ ቁጥር ብቻ ያጋሩ!`, contactMenu);
  }
  
  db.get("SELECT * FROM users WHERE telegram_id = ?", [userId], (err, user) => {
    if (user && user.phone) {
      return sendMessageSafe(chatId, `⚠️ አስቀድመው ተመዝግበዋል!`, mainMenu);
    }

    bot.sendMessage(chatId, `✅ ስልክ ቁጥርዎ በተከናወነ ሁኔታ ተመዝግቧል!`, {
      reply_markup: { remove_keyboard: true }
    }).then(() => {
      db.run("UPDATE users SET phone = ?, username = ? WHERE telegram_id = ?", [phone, username, userId], (err) => {
        if (!err) {
          setTimeout(() => {
            sendMessageSafe(chatId, `🎁 10 Birr ቦነስ ተሰጥቷል።\n\nአሁን ጌሙን መጫወት ይችላሉ።`, mainMenu);
          }, 500);
        }
      });
    });
  });
});

bot.onText(/\/admin/, (msg) => {
  if (msg.from.id.toString() !== ADMIN_ID) return sendMessageSafe(msg.chat.id, "⚠️ ይህን ማዘዣ ማድረግ የሚችለው አስተዳዳሪው ብቻ ነው።");
  sendMessageSafe(msg.chat.id, '🛡️ Admin Dashboard\n\nከታች ያለውን ቁልፍ ይጫኑ።', { reply_markup: { inline_keyboard: [[{ text: '📊 Open Dashboard', web_app: { url: `${WEBAPP_URL}/admin.html` } }], [{ text: '🌐 Open in Browser', url: `${WEBAPP_URL}/admin.html` }]] } });
});

bot.onText(/\/play/, (msg) => { msg.text = '🎮 Play Game'; bot.emit('message', msg); });
bot.onText(/\/register/, (msg) => { msg.text = '📝 Register'; bot.emit('message', msg); });
bot.onText(/\/deposit/, (msg) => { msg.text = '💰 Deposit'; bot.emit('message', msg); });
bot.onText(/\/withdraw/, (msg) => { msg.text = '💸 Withdraw'; bot.emit('message', msg); });
bot.onText(/\/language/, (msg) => { msg.text = '🌐 Language'; bot.emit('message', msg); });
bot.onText(/\/invite/, (msg) => { msg.text = '👥 Invite'; bot.emit('message', msg); });
bot.onText(/\/support/, (msg) => { msg.text = '🛠 Support'; bot.emit('message', msg); });
bot.onText(/\/instruction/, (msg) => { msg.text = '📖 Instruction'; bot.emit('message', msg); });

bot.on('message', (msg) => {
  const chatId = msg.chat.id; const userId = msg.from.id.toString(); const text = msg.text;
  if (!text) return;

  if (text === '🎮 Play Game') {
    userSessions[userId] = null;
    db.get("SELECT * FROM users WHERE telegram_id = ?", [userId], (err, row) => {
      if (!row || !row.phone) return sendMessageSafe(chatId, `⚠️ እባክዎ መጀመሪያ ይመዝገቡ!`, contactMenu);
      
      const name = encodeURIComponent(msg.from.first_name || 'Player'); 
      const username = encodeURIComponent(msg.from.username || 'user');
      sendMessageSafe(chatId, 'እባክዎ ጌሙን ለመጫወት ከታች ያለውን ቁልፍ ይጫኑ፦', { 
        reply_markup: { 
          inline_keyboard: [[
            { text: '▶️ ጌሙን ክፈት', web_app: { url: `${WEBAPP_URL}?userId=${userId}&name=${name}&username=${username}` } }
          ]] 
        } 
      });
    });
  } 
  else if (text === '📝 Register') {
    userSessions[userId] = null;
    db.get("SELECT * FROM users WHERE telegram_id = ?", [userId], (err, row) => {
      if (row && row.phone) {
        return sendMessageSafe(chatId, `✅ አስቀድመው ተመዝግበዋል!`, mainMenu);
      }
      sendMessageSafe(chatId, `📝 ለመመዝገብ እባክዎ የስልክ ቁጥርዎን ያጋሩ፦`, contactMenu);
    });
  }
  else if (text === '💰 Deposit') {
    userSessions[userId] = { step: 'deposit_amount' }; 
    sendMessageSafe(chatId, `💰 Deposit\n\nእባክዎ የብር መጠን ያስገቡ።\n⚠️ ዝቅተኛው መጠን 20 Birr ነው።`);
  }
  else if (text === '💸 Withdraw') {
    userSessions[userId] = { step: 'withdraw_amount' }; 
    sendMessageSafe(chatId, `💸 Withdraw\n\nእባክዎ የሚላከልዎትን የብር መጠን ያስገቡ።\n⚠️ ዝቅተኛው መጠን 50 Birr ነው።`);
  }
  else if (text === '💳 Balance') {
    userSessions[userId] = null;
    db.get("SELECT * FROM users WHERE telegram_id = ?", [userId], (err, row) => {
      if (row) sendMessageSafe(chatId, `👤 Profile\n\n📱 Phone: ${row.phone}\n🆔 Telegram ID: ${row.telegram_id}\n👤 Username: @${row.username}\n\n💰 Win Wallet: ${row.winWallet} Birr\n🎮 Play Wallet: ${row.playWallet} Birr`);
    });
  }
  else if (text === '🌐 Language') {
    userSessions[userId] = null;
    sendMessageSafe(chatId, '🌐 ቋንቋ ይምረጡ፦', { reply_markup: { inline_keyboard: [[{ text: '🇪🇹 አማርኛ', callback_data: 'lang_am' }, { text: '🇬🇧 English', callback_data: 'lang_en' }]] } });
  }
  else if (text === '📖 Instruction') {
    userSessions[userId] = null;
    sendMessageSafe(chatId, '📖 እንዴት እንደሚጫወቱ፦\n\n1. Play Game ን ይጫኑ\n2. ከ 1-600 ያሉ ካርቴላዎችን ይምረጡ (ቢበዛ 3)\n3. ቆጠራው እስኪያልቅ ይጠብቁ\n4. ኳሶች ሲጠሩ ካርድዎ ላይ ምልክት ያድርጉ\n5. 5 ረድፍ/አምድ/ዲያጎናል ሲሞላ ያሸንፋሉ!');
  }
  else if (text === '👥 Invite') {
    userSessions[userId] = null;
    db.get("SELECT playWallet FROM users WHERE telegram_id = ?", [userId], (err, row) => {
      sendMessageSafe(chatId, `👥 Invite & Earn!\n\nወዳጅዎን ይጋብዙ እና ቦነስ ያግኙ!\n\n🎁 የእርስዎ Play Wallet: ${row ? row.playWallet : 0} Birr\n\nየእርስዎ ሊንክ፦\nhttps://t.me/bingotop_bot?start=${userId}`);
    });
  }
  else if (text === '🛠 Support') {
    userSessions[userId] = null;
    // 🆕 Help Telegram ከዳታቤዝ ማንበብ
    getSetting('help_telegram', (helpTg) => {
      sendMessageSafe(chatId, '🛠 Support\n\nለማንኛውም እርዳታ ወይም ጥያቄ ከታች ያለውን ሊንክ ይጫኑ፦', { 
        reply_markup: { 
          inline_keyboard: [[
            { text: '📞 Contact Support', url: `https://t.me/${helpTg || 'Lucky_bingos_officals'}` }
          ]] 
        } 
      });
    });
  }
  else {
    const session = userSessions[userId];

    if (session && session.step === 'deposit_amount') {
      if (/^\d+$/.test(text)) {
        const amount = parseInt(text);
        if (amount < 20) return sendMessageSafe(chatId, `⚠️ ዝቅተኛው የ Deposit መጠን 20 Birr ነው።`);
        userSessions[userId] = { step: 'deposit_tx', amount: amount };
        
        // 🆕 የቴሌብር ቁጥር እና ስም ከዳታቤዝ ማንበብ
        getSetting('telebirr_number', (tbNum) => {
          getSetting('telebirr_name', (tbName) => {
            const msgText = `💰 የብር መጠን: ${amount} Birr\n\n` +
                            `እባክዎ ወደዚህ የቴሌብር ቁጥር ይክፈሉ፦\n` +
                            `👉 \`${tbNum || '0928361886'}\` (ስም: ${tbName || 'Lucky Bingo'})\n\n` +
                            `ከከፈሉ በኋላ የከፈሉበትን *Transaction ID* ወይም *SMS* ኮፒ አድርገው እዚህ ይላኩልን።`;
            sendMessageSafe(chatId, msgText, { parse_mode: 'Markdown' });
          });
        });
      } else {
        sendMessageSafe(chatId, `⚠️ እባክዎ ትክክለኛ የብር መጠን በቁጥር ያስገቡ።`);
      }
    }
    else if (session && session.step === 'deposit_tx') {
      db.run("INSERT INTO transactions (telegram_id, type, amount, txid) VALUES (?, 'deposit', ?, ?)", [userId, session.amount, text], (err) => {
        if (!err) {
          sendMessageSafe(chatId, `⏳ Pending Transaction...\n\nእባክዎ በትዕግስት ይጠብቁን። ጥያቄዎ ለአስተዳዳሪው ተልኳል፤ ሲጸድቅ መልእክት ይደርስዎታል።`, mainMenu);
          socket.emit('newTransaction');
        }
      });
      userSessions[userId] = null;
    }

    else if (session && session.step === 'withdraw_amount') {
      if (/^\d+$/.test(text)) {
        const amount = parseInt(text);
        if (amount < 50) return sendMessageSafe(chatId, `⚠️ ዝቅተኛው የ Withdraw መጠን 50 Birr ነው።`);
        
        db.get("SELECT winWallet FROM users WHERE telegram_id = ?", [userId], (err, row) => {
          if (row.winWallet < amount) {
             sendMessageSafe(chatId, `⚠️ ያለዎት ሂሳብ አነስተኛ ነው! (Your balance is insufficient)`);
          } else {
             userSessions[userId] = { step: 'withdraw_phone', amount: amount };
             sendMessageSafe(chatId, `✅ መጠን: ${amount} Birr\n\n📱 እባክዎ ገንዘቡ የሚላክበትን የቴሌብር ቁጥር ያስገቡ (ለምሳሌ፦ 091234)።`);
          }
        });
      } else {
        sendMessageSafe(chatId, `⚠️ እባክዎ ትክክለኛ የብር መጠን በቁጥር ያስገቡ።`);
      }
    }
    else if (session && session.step === 'withdraw_phone') {
      const amount = session.amount;
      const phone = text;
      
      db.run("INSERT INTO transactions (telegram_id, type, amount, phone) VALUES (?, 'withdraw', ?, ?)", [userId, amount, phone], (err) => {
        if (!err) {
          sendMessageSafe(chatId, `⏳ Transaction Pending...\n\nእባክዎ ትንሽ ይታገሱ። ጥያቄዎ ለአስተዳዳሪው ተልኳል።`, mainMenu);
          sendMessageSafe(ADMIN_ID, `🚨 New Withdrawal Request\n\nUser: @${msg.from.username}\nID: ${userId}\nAmount: ${amount} Birr\nPhone: ${phone}\n\nእባክዎ በ Admin Dashboard ላይ ያጽድቁት።`);
          socket.emit('newTransaction');
        }
      });
      userSessions[userId] = null;
    }
    else {
      sendMessageSafe(chatId, `⚠️ ያልታወቀ ትዕዛዝ። እባክዎ ከሜኑ ይምረጡ።`, mainMenu);
    }
  }
});

bot.on('callback_query', (query) => {
  if (query.data === 'lang_am') bot.answerCallbackQuery(query.id, { text: 'አማርኛ ተመርጧል!' });
  if (query.data === 'lang_en') bot.answerCallbackQuery(query.id, { text: 'English selected!' });
  
  if (query.data.startsWith('claim_')) {
    const bonusId = parseInt(query.data.split('_')[1]);
    const userId = query.from.id.toString();
    const now = new Date().toISOString();
    
    db.get("SELECT * FROM bonuses WHERE id = ? AND expires_at > ?", [bonusId, now], (err, bonus) => {
      if (!bonus) return bot.answerCallbackQuery(query.id, { text: '⚠️ Bonus expired or invalid!', show_alert: true });
      
      db.run("INSERT OR IGNORE INTO bonus_claims (bonus_id, telegram_id) VALUES (?, ?)", [bonusId, userId], function(err) {
        if (err || this.changes === 0) return bot.answerCallbackQuery(query.id, { text: '⚠️ You already claimed this bonus!', show_alert: true });
        
        db.run("UPDATE users SET playWallet = playWallet + ? WHERE telegram_id = ?", [bonus.amount, userId], () => {
          bot.answerCallbackQuery(query.id, { text: `🎁 +${bonus.amount} Birr Bonus Claimed!`, show_alert: true });
          sendMessageSafe(userId, `✅ *Bonus Claimed!*\n\n🎁 +${bonus.amount} Birr ወደ Play Wallet ተጨምሯል።`);
        });
      });
    });
  }
});

process.on('unhandledRejection', (reason, promise) => { console.log('Unhandled Rejection at:', promise, 'reason:', reason); });
bot.on('polling_error', (error) => { console.log(`[Polling Error] ${error.code}: ${error.message}`); });
console.log('🤖 Lucky Bingo Bot running...');