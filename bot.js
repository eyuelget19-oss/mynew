require('dotenv').config();
const _tg = require('node-telegram-bot-api');
const TelegramBot = _tg.default || _tg;

const mongoose = require('mongoose');
const { io } = require("socket.io-client");

// ==================== MONGODB CONNECTION ====================
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ Bot connected to MongoDB Atlas'))
  .catch(err => console.error('❌ Bot MongoDB Connection Error:', err));

// ==================== MONGOOSE SCHEMAS ====================
// (ከ server.js ጋር ተመሳሳይ መሆን አለባቸው)
const userSchema = new mongoose.Schema({
  telegram_id: { type: String, unique: true, required: true },
  username: String,
  phone: String,
  playWallet: { type: Number, default: 0 },
  winWallet: { type: Number, default: 0 },
  referred_by: { type: String, default: null },
  is_active: { type: Number, default: 1 },
  permit: { type: Number, default: 0 },
  created_at: { type: Date, default: Date.now }
});
const User = mongoose.models.User || mongoose.model('User', userSchema);


const transactionSchema = new mongoose.Schema({
  telegram_id: String,
  type: String,
  amount: Number,
  phone: String,
  txid: String,
  status: { type: String, default: 'pending' },
  created_at: { type: Date, default: Date.now }
});
const Transaction = mongoose.models.Transaction || mongoose.model('Transaction', transactionSchema);

const settingSchema = new mongoose.Schema({ key: String, value: String });
const Setting = mongoose.models.Setting || mongoose.model('Setting', settingSchema);

const bonusSchema = new mongoose.Schema({
  amount: Number,
  message: String,
  expires_at: Date,
  created_at: { type: Date, default: Date.now }
});
const Bonus = mongoose.models.Bonus || mongoose.model('Bonus', bonusSchema);

const bonusClaimSchema = new mongoose.Schema({
  bonus_id: mongoose.Schema.Types.ObjectId,
  telegram_id: String,
  claimed_at: { type: Date, default: Date.now }
});
const BonusClaim = mongoose.models.BonusClaim || mongoose.model('BonusClaim', bonusClaimSchema);

// ==================== HELPER FUNCTIONS ====================
async function getSetting(key) {
  const row = await Setting.findOne({ key });
  return row ? row.value : null;
}

// ==================== BOT SETUP ====================
const bot = new TelegramBot(process.env.BOT_TOKEN, { 
  polling: { interval: 3000, autoStart: true, params: { timeout: 10 } },
  request: { agentOptions: { keepAlive: true, family: 4 }, url: "https://api.telegram.org" }
});

const socket = io(`http://127.0.0.1:${process.env.APP_PORT || process.env.PORT || 8000}`);
const WEBAPP_URL = 'https://mynew-akz.pages.dev'

const ADMIN_ID = process.env.ADMIN_ID || ''; 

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

async function getInviteSettings() {
  const enabled = await getSetting('invite_enabled') === '1';
  const referrerBonus = parseInt(await getSetting('invite_referrer_bonus')) || 20;
  const newUserBonus = parseInt(await getSetting('invite_newuser_bonus')) || 10;
  return { enabled, referrerBonus, newUserBonus };
}

// ==================== BOT COMMANDS & HANDLERS ====================

const FORCE_CHANNEL = '@Lucky_official_top';
const FORCE_CHANNEL_URL = 'https://t.me/Lucky_official_top';
async function isChannelMember(uid) {
  try {
    const m = await bot.getChatMember(FORCE_CHANNEL, uid);
    return ['member', 'administrator', 'creator', 'restricted'].includes(m.status);
  } catch (e) { console.error('getChatMember err:', e.message); return false; }
}
const _axMenu = require('axios');
function callSetMenu(payload) { return _axMenu.post('https://api.telegram.org/bot' + process.env.BOT_TOKEN + '/setChatMenuButton', payload).catch(e => console.error('MenuBtn err:', e.response?.data || e.message)); }
callSetMenu({ menu_button: { type: 'commands' } });
async function setMenuLocked(chatId, unlocked) {
  const appUrl = (typeof WEBAPP_URL !== 'undefined' && WEBAPP_URL) ? WEBAPP_URL : 'https://mynew-akz.pages.dev/';
  if (unlocked) { await callSetMenu({ chat_id: Number(chatId), menu_button: { type: 'web_app', text: 'Play Lucky bingo', web_app: { url: appUrl } } }); }
  else { await callSetMenu({ chat_id: Number(chatId), menu_button: { type: 'commands' } }); }
}
async function sendForceJoinMsg(chatId, refId) {
  await setMenuLocked(chatId, false);
  try { await bot.sendMessage(chatId, '🔒 ቻናሉን ሳይቀላቀሉ የቦቱ አማራጮች ዝግ ናቸው።', { reply_markup: { remove_keyboard: true } }); } catch(e) {}
  return bot.sendMessage(chatId, 'ቦቱን ለመጠቀም እባክዎ መጀመሪያ የእኛን ኦፊሴላዊ ቻናል ይቀላቀሉ!\n\nከተቀላቀሉ በኋላ ከታች ያለውን ✅ ተቀላቅያለሁ የሚለውን ቁልፍ ይጫኑ።', {
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Join Channel (@Lucky_official_top)', url: FORCE_CHANNEL_URL }],
        [{ text: '✅ ተቀላቅያለሁ (Verify)', callback_data: 'verify_sub_' + (refId || '') }]
      ]
    }
  });
}

bot.onText(/\/start(?:\s+(.+))?/, async (msg, match) => {
  const chatId = msg.chat.id; 
  const userId = msg.from.id.toString();
  const referrerId = match[1];
  if (!(await isChannelMember(userId))) { return sendForceJoinMsg(chatId, referrerId); }
  const _chkU = await User.findOne({ telegram_id: userId }).select('phone').lean();
  await setMenuLocked(chatId, !!(_chkU && _chkU.phone)); 

  try {
    const user = await User.findOne({ telegram_id: userId });
    
    if (!user) {
      const referredBy = (referrerId && referrerId !== userId) ? referrerId : null;
      const invite = await getInviteSettings();
      
      if (invite.enabled && referredBy) {
        // Update referrer wallet
        await User.updateOne({ telegram_id: referredBy }, { $inc: { playWallet: invite.referrerBonus } });
        sendMessageSafe(referredBy, `🎁 *Invitation Bonus!*\n\nአዲስ ተጠቃሚ ጋብዘዋል! +${invite.referrerBonus} Birr ወደ Play Wallet ተጨምሯል።`);
        
        // Create new user
        await User.create({ 
          telegram_id: userId, 
          username: msg.from.username || [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || 'user', 
          playWallet: invite.newUserBonus, 
          referred_by: referredBy 
        });
        
        sendMessageSafe(chatId, `🎉 እንኳን ደህና መጡ ወደ Lucky Bingo! 🎉\n\n🎁 ${invite.newUserBonus} Birr በተመዘገቡበት ምክንያት ተጨምሯል!\n🎁 የጋባዥዎም ${invite.referrerBonus} Birr ቦነስ አግኝቷል!\n\nእባክዎ የስልክ ቁጥርዎን ያጋሩን።`, contactMenu);
      } else {
        await User.create({ 
          telegram_id: userId, 
          username: msg.from.username || [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || 'user', 
          playWallet: 10, 
          referred_by: referredBy 
        });
        sendMessageSafe(chatId, `🎉 እንኳን ደህና መጡ ወደ Lucky Bingo! 🎉\n\n🎁 10 Birr በተመዘገቡበት ምክንያት ተጨምሯል!\n\nእባክዎ የስልክ ቁጥርዎን ያጋሩን።`, contactMenu);
      }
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
  } catch (err) {
    console.error('Start error:', err);
  }
});

bot.on('contact', async (msg) => {
  const chatId = msg.chat.id; 
  const userId = msg.from.id.toString(); 
  const phone = msg.contact.phone_number; 
  const username = msg.from.username || [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || 'user';

  if (msg.contact.user_id !== msg.from.id) {
    return sendMessageSafe(chatId, `⚠️ እባክዎ የራስዎን ስልክ ቁጥር ብቻ ያጋሩ!`, contactMenu);
  }
  
  try {
    const user = await User.findOne({ telegram_id: userId });
    if (user && user.phone) {
      return sendMessageSafe(chatId, `⚠️ አስቀድመው ተመዝግበዋል!`, mainMenu);
    }

    await User.updateOne({ telegram_id: userId }, { $set: { phone, username } }, { upsert: true });
    await setMenuLocked(chatId, true);
    
    bot.sendMessage(chatId, `✅ ስልክ ቁጥርዎ በተከናወነ ሁኔታ ተመዝግቧል!`, {
      reply_markup: { remove_keyboard: true }
    }).then(() => {
      setTimeout(() => {
        sendMessageSafe(chatId, `🎁 10 Birr ቦነስ ተሰጥቷል።\n\nአሁን ጌሙን መጫወት ይችላሉ።`, mainMenu);
      }, 500);
    });
  } catch (err) {
    console.error('Contact error:', err);
  }
});

bot.onText(/\/admin/, (msg) => {
  if (msg.from.id.toString() !== ADMIN_ID) return sendMessageSafe(msg.chat.id, "⚠️ ይህን ማዘዣ ማድረግ የሚችለው አስተዳዳሪው ብቻ ነው።");
  sendMessageSafe(msg.chat.id, '🛡️ Admin Dashboard\n\nከታች ያለውን ቁልፍ ይጫኑ።', { reply_markup: { inline_keyboard: [[{ text: '📊 Open Dashboard', web_app: { url: `${WEBAPP_URL}/admin.html` } }], [{ text: '🌐 Open in Browser', url: `${WEBAPP_URL}/admin.html` }]] } });
});

// Menu Commands
bot.onText(/\/play/, (msg) => { msg.text = '🎮 Play Game'; bot.emit('message', msg); });
bot.onText(/\/register/, (msg) => { msg.text = '📝 Register'; bot.emit('message', msg); });
bot.onText(/\/deposit/, (msg) => { msg.text = '💰 Deposit'; bot.emit('message', msg); });
bot.onText(/\/withdraw/, (msg) => { msg.text = '💸 Withdraw'; bot.emit('message', msg); });
bot.onText(/\/language/, (msg) => { msg.text = '🌐 Language'; bot.emit('message', msg); });
bot.onText(/\/invite/, (msg) => { msg.text = '👥 Invite'; bot.emit('message', msg); });
bot.onText(/\/support/, (msg) => { msg.text = '🛠 Support'; bot.emit('message', msg); });
bot.onText(/\/instruction/, (msg) => { msg.text = '📖 Instruction'; bot.emit('message', msg); });

// Main Message Handler
bot.on('message', async (msg) => {
  const chatId = msg.chat.id; const userId = msg.from.id.toString(); const text = msg.text;
  if (!text) return;

  try {
    if (text === '🎮 Play Game') {
      userSessions[userId] = null;
      const row = await User.findOne({ telegram_id: userId });
      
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
    } 
    else if (text === '📝 Register') {
      const regUname = msg.from.username || [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || 'user';
      await User.updateOne({ telegram_id: userId }, { $setOnInsert: { telegram_id: userId, playWallet: 10 }, $set: { username: regUname } }, { upsert: true });
      userSessions[userId] = null;
      const row = await User.findOne({ telegram_id: userId });
      if (row && row.phone) {
        return sendMessageSafe(chatId, `✅ አስቀድመው ተመዝግበዋል!`, mainMenu);
      }
      sendMessageSafe(chatId, `📝 ለመመዝገብ እባክዎ የስልክ ቁጥርዎን ያጋሩ፦`, contactMenu);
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
      const row = await User.findOne({ telegram_id: userId });
      if (row) {
        sendMessageSafe(chatId, `👤 Profile\n\n📱 Phone: ${row.phone}\n🆔 Telegram ID: ${row.telegram_id}\n👤 Username: @${row.username}\n\n💰 Win Wallet: ${row.winWallet} Birr\n🎮 Play Wallet: ${row.playWallet} Birr`);
      }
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
      const row = await User.findOne({ telegram_id: userId });
      const invite = await getInviteSettings();
      const invitedCount = await User.countDocuments({ referred_by: userId });
      const refLink = 'https://' + 't.me/bingotop_bot?start=' + userId;
      if (invite.enabled) {
        const msg = '👥 Invite & Earn!\n\nወዳጅዎን ይጋብዙ እና ቦነስ ያግኙ!\n\n🎁 የመጋበዣ ቦነስ ሲስተም ክፍት ነው!\n• ወዳጅዎን ሲጋብዙ እርስዎ: +' + invite.referrerBonus + ' Birr\n• አዲሱ ተጋባዥ ሲመዘገብ: +' + invite.newUserBonus + ' Birr\n\n👥 እስካሁን የጋበዟቸው: ' + invitedCount + ' ሰዎች\n💰 የእርስዎ Play Wallet: ' + (row ? row.playWallet : 0) + ' Birr\n\nየእርስዎ ሊንክ፦\n' + refLink;
        const shareUrl = 'https://' + 't.me/share/url?url=' + encodeURIComponent(refLink) + '&text=' + encodeURIComponent('🎁 Lucky Bingo ይቀላቀሉ እና +' + invite.newUserBonus + ' Birr ነፃ ቦነስ ያግኙ!');
        sendMessageSafe(chatId, msg, { reply_markup: { inline_keyboard: [[{ text: '📤 Share Invite Link', url: shareUrl }]] } });
      } else {
        sendMessageSafe(chatId, '👥 Invite Friends\n\n⚠️ የመጋበዣ ቦነስ ሲስተም ለጊዜው ዝግ ነው።\n\n👥 እስካሁን የጋበዟቸው: ' + invitedCount + ' ሰዎች\nየእርስዎ ሊንክ፦\n' + refLink);
      }
    }
    else if (text === '🛠 Support') {
      userSessions[userId] = null;
      const helpTg = await getSetting('help_telegram');
      sendMessageSafe(chatId, '🛠 Support\n\nለማንኛውም እርዳታ ወይም ጥያቄ ከታች ያለውን ሊንክ ይጫኑ፦', { 
        reply_markup: { 
          inline_keyboard: [[
            { text: '📞 Contact Support', url: 'https://' + 't.me/' + (helpTg || '@eyuel19').replace('@', '') }
          ]] 
        } 
      });
    }
    else {
      const session = userSessions[userId];

      if (session && session.step === 'deposit_amount') {
        if (/^\d+$/.test(text)) {
          const amount = parseInt(text);
          if (amount < 20) return sendMessageSafe(chatId, `⚠️ ዝቅተኛው የ Deposit መጠን 20 Birr ነው።`);
          userSessions[userId] = { step: 'deposit_tx', amount: amount };
          
          const tbNum = await getSetting('telebirr_number');
          const tbName = await getSetting('telebirr_name');
          
          const msgText = `💰 የብር መጠን: ${amount} Birr\n\n` +
                          `እባክዎ ወደዚህ የቴሌብር ቁጥር ይክፈሉ፦\n` +
                          `👉 \`${tbNum || '0928361886'}\` (ስም: ${tbName || 'Lucky Bingo'})\n\n` +
                          `ከከፈሉ በኋላ የከፈሉበትን *Transaction ID* ወይም *SMS* ኮፒ አድርገው እዚህ ይላኩልን።`;
          sendMessageSafe(chatId, msgText, { parse_mode: 'Markdown' });
        } else {
          sendMessageSafe(chatId, `⚠️ እባክዎ ትክክለኛ የብር መጠን በቁጥር ያስገቡ።`);
        }
      }
      else if (session && session.step === 'deposit_tx') {
        await Transaction.create({ telegram_id: userId, type: 'deposit', amount: session.amount, txid: text });
        sendMessageSafe(chatId, `⏳ Pending Transaction...\n\nእባክዎ በትዕግስት ይጠብቁን። ጥያቄዎ ለአስተዳዳሪው ተልኳል፤ ሲጸድቅ መልእክት ይደርስዎታል።`, mainMenu);
        socket.emit('newTransaction');
        userSessions[userId] = null;
      }
      else if (session && session.step === 'withdraw_amount') {
        if (/^\d+$/.test(text)) {
          const amount = parseInt(text);
          if (amount < 50) return sendMessageSafe(chatId, `⚠️ ዝቅተኛው የ Withdraw መጠን 50 Birr ነው።`);
          
          const row = await User.findOne({ telegram_id: userId });
          if (row.winWallet < amount) {
             sendMessageSafe(chatId, `⚠️ ያለዎት ሂሳብ አነስተኛ ነው! (Your balance is insufficient)`);
          } else {
             userSessions[userId] = { step: 'withdraw_phone', amount: amount };
             sendMessageSafe(chatId, `✅ መጠን: ${amount} Birr\n\n📱 እባክዎ ገንዘቡ የሚላክበትን የቴሌብር ቁጥር ያስገቡ (ለምሳሌ፦ 091234)።`);
          }
        } else {
          sendMessageSafe(chatId, `⚠️ እባክዎ ትክክለኛ የብር መጠን በቁጥር ያስገቡ።`);
        }
      }
      else if (session && session.step === 'withdraw_phone') {
        const amount = session.amount;
        const phone = text;
        
        await Transaction.create({ telegram_id: userId, type: 'withdraw', amount, phone });
        sendMessageSafe(chatId, `⏳ Transaction Pending...\n\nእባክዎ ትንሽ ይታገሱ። ጥያቄዎ ለአስተዳዳሪው ተልኳል።`, mainMenu);
        sendMessageSafe(ADMIN_ID, `🚨 New Withdrawal Request\n\nUser: @${msg.from.username}\nID: ${userId}\nAmount: ${amount} Birr\nPhone: ${phone}\n\nእባክዎ በ Admin Dashboard ላይ ያጽድቁት።`);
        socket.emit('newTransaction');
        userSessions[userId] = null;
      }
      else {
        sendMessageSafe(chatId, `⚠️ ያልታወቀ ትዕዛዝ። እባክዎ ከሜኑ ይምረጡ።`, mainMenu);
      }
    }
  } catch (err) {
    console.error('Message handler error:', err);
  }
});

// Callback Query Handler
bot.on('callback_query', async (query) => {
  try {
    if (query.data && query.data.startsWith('verify_sub_')) {
      const uid = query.from.id.toString();
      const refId = query.data.slice('verify_sub_'.length) || '';
      if (!(await isChannelMember(uid))) {
        return bot.answerCallbackQuery(query.id, { text: 'ገና ቻናሉን አልተቀላቀሉም! እባክዎ መጀመሪያ Join Channel ይጫኑ።', show_alert: true });
      }
      await bot.answerCallbackQuery(query.id, { text: '✅ እናመሰግናለን! አሁን /start ይጫኑ ወይም ወደ ቦቱ ይግቡ።' });
      try { await bot.deleteMessage(query.message.chat.id, query.message.message_id); } catch (e) {}
      bot.processUpdate({ update_id: Date.now(), message: { message_id: Date.now(), date: Math.floor(Date.now()/1000), chat: query.message.chat, from: query.from, text: refId ? '/start ' + refId : '/start', entities: [{ offset: 0, length: 6, type: 'bot_command' }] } });
      return;
    }
    if (query.data === 'lang_am') bot.answerCallbackQuery(query.id, { text: 'አማርኛ ተመርጧል!' });
    if (query.data === 'lang_en') bot.answerCallbackQuery(query.id, { text: 'English selected!' });
    
    if (query.data.startsWith('claim_')) {
      const bonusId = query.data.split('_')[1];
      const userId = query.from.id.toString();
      
      const bonus = await Bonus.findOne({ _id: bonusId, expires_at: { $gt: new Date() } });
      if (!bonus) return bot.answerCallbackQuery(query.id, { text: '⚠️ Bonus expired or invalid!', show_alert: true });
      
      try {
        await BonusClaim.create({ bonus_id: bonusId, telegram_id: userId });
        await User.updateOne({ telegram_id: userId }, { $inc: { playWallet: bonus.amount } });
        bot.answerCallbackQuery(query.id, { text: `🎁 +${bonus.amount} Birr Bonus Claimed!`, show_alert: true });
        sendMessageSafe(userId, `✅ *Bonus Claimed!*\n\n🎁 +${bonus.amount} Birr ወደ Play Wallet ተጨምሯል።`);
      } catch (e) {
        bot.answerCallbackQuery(query.id, { text: '⚠️ You already claimed this bonus!', show_alert: true });
      }
    }
  } catch (err) {
    console.error('Callback error:', err);
  }
});

process.on('unhandledRejection', (reason, promise) => { console.log('Unhandled Rejection at:', promise, 'reason:', reason); });
bot.on('polling_error', (error) => { console.log(`[Polling Error] ${error.code}: ${error.message}`); });
console.log('🤖 Lucky Bingo Bot running...');