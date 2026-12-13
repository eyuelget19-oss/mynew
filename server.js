require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');
const axios = require('axios');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = process.env.ADMIN_ID || '';
const telegramApi = axios.create({ baseURL: `https://api.telegram.org/bot${BOT_TOKEN}` });

async function sendTelegramMessage(chatId, text, extra = {}) {
  try { await telegramApi.post('/sendMessage', { chat_id: chatId, text, parse_mode: 'Markdown', ...extra }); } 
  catch (e) { console.error('Telegram Error:', e.message); }
}

// ==================== MONGODB SETUP ====================
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// --- Schemas ---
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
const User = mongoose.model('User', userSchema);

const transactionSchema = new mongoose.Schema({
  telegram_id: String,
  type: String,
  amount: Number,
  phone: String,
  txid: String,
  status: { type: String, default: 'pending' },
  created_at: { type: Date, default: Date.now }
});
const Transaction = mongoose.model('Transaction', transactionSchema);

const gameHistorySchema = new mongoose.Schema({
  telegram_id: String,
  date: { type: Date, default: Date.now },
  cartelas: String,
  bet: Number,
  derash: Number,
  status: String
});
const GameHistory = mongoose.model('GameHistory', gameHistorySchema);

const gameSchema = new mongoose.Schema({
  id: { type: String, unique: true },
  bet: Number,
  derash: Number,
  selected_cartelas: String,
  winner_cartelas: String,
  winner_name: String,
  created_at: { type: Date, default: Date.now }
});
const Game = mongoose.model('Game', gameSchema);

const settingSchema = new mongoose.Schema({ key: { type: String, unique: true }, value: String });
const Setting = mongoose.model('Setting', settingSchema);

const promoCodeSchema = new mongoose.Schema({
  code: { type: String, unique: true },
  amount: Number,
  max_uses: Number,
  uses: { type: Number, default: 0 }
});
const PromoCode = mongoose.model('PromoCode', promoCodeSchema);

const bonusSchema = new mongoose.Schema({
  amount: Number,
  message: String,
  expires_at: Date,
  created_at: { type: Date, default: Date.now }
});
const Bonus = mongoose.model('Bonus', bonusSchema);

const bonusClaimSchema = new mongoose.Schema({
  bonus_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Bonus' },
  telegram_id: String,
  claimed_at: { type: Date, default: Date.now }
});
bonusClaimSchema.index({ bonus_id: 1, telegram_id: 1 }, { unique: true });
const BonusClaim = mongoose.model('BonusClaim', bonusClaimSchema);

// --- Initialize Default Settings ---
async function initSettings() {
  const defaults = {
    max_cartela: '600',
    countdown: '50',
    invite_enabled: '0',
    invite_referrer_bonus: '20',
    invite_newuser_bonus: '10',
    deposit_bonus_enabled: '0',
    deposit_bonus_percent: '10',
    deposit_bonus_duration: '3600',
    telebirr_number: '0928361886',
    telebirr_name: 'eyberu',
    help_telegram: 'Lucky_bingos_officals',
    robotic_enabled: '0',
    robotic_count: '10',
    robotic_winrate: '100',
    robotic_names: 'Ghost1,Ghost2,Ghost3,Ghost4,Ghost5,Ghost6,Ghost7,Ghost8,Ghost9,Ghost10',
    force_win: '0'
  };
  for (const [key, value] of Object.entries(defaults)) {
    await Setting.updateOne({ key }, { $setOnInsert: { value } }, { upsert: true });
  }
  console.log('✅ Default settings initialized');
}
initSettings();

// --- Helper Functions ---
async function getSetting(key) {
  const row = await Setting.findOne({ key });
  return row ? row.value : null;
}
async function setSetting(key, value) {
  await Setting.updateOne({ key }, { value }, { upsert: true });
}

// Load initial settings into memory
(async () => {
  maxCartela = parseInt(await getSetting('max_cartela')) || 600;
  countdownTimer = parseInt(await getSetting('countdown')) || 50;
  forceWinMode = (await getSetting('force_win')) === '1';
  roboticEnabled = (await getSetting('robotic_enabled')) === '1';
  roboticCount = parseInt(await getSetting('robotic_count')) || 10;
  roboticWinRate = parseInt(await getSetting('robotic_winrate')) || 100;
  const namesStr = await getSetting('robotic_names');
  roboticNames = namesStr ? namesStr.split(',').map(s => s.trim()).filter(Boolean) : [];
})();

// ==================== ADMIN API ====================
let ADMIN_SECRET_CODE = "admin123"; 
let AUTO_CALL_SPEED = 3000;
let maxCartela = 600;
let countdownTimer = 50;
let currentPhase = 'lobby';
let forceWinMode = false;
let roboticEnabled = false;
let roboticCount = 10;
let roboticWinRate = 100;
let roboticNames = [];

app.post('/api/admin/login', (req, res) => {
  if (req.body.code === ADMIN_SECRET_CODE) res.json({ success: true });
  else res.status(401).json({ success: false });
});

app.post('/api/admin/change-password', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  if(req.body.newCode && req.body.newCode.length > 3) {
    ADMIN_SECRET_CODE = req.body.newCode;
    res.json({ success: true });
  } else res.status(400).json({ error: "Password too short" });
});

app.get('/api/admin/settings', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const max_cartela = parseInt(await getSetting('max_cartela')) || 600;
  const countdown = parseInt(await getSetting('countdown')) || 50;
  const telebirr_number = await getSetting('telebirr_number') || '0928361886';
  const telebirr_name = await getSetting('telebirr_name') || 'eyberu';
  const help_telegram = await getSetting('help_telegram') || 'Lucky_bingos_officals';
  res.json({ max_cartela, countdown, telebirr_number, telebirr_name, help_telegram });
});

app.post('/api/admin/settings', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { max_cartela, countdown, telebirr_number, telebirr_name, help_telegram } = req.body;
  if (max_cartela && ![600, 800, 1000].includes(max_cartela)) return res.status(400).json({ error: "Invalid max cartela" });
  if (countdown && ![50, 40, 25].includes(countdown)) return res.status(400).json({ error: "Invalid countdown" });

  if (max_cartela) { await setSetting('max_cartela', max_cartela); maxCartela = max_cartela; io.emit('maxCartelaUpdate', { max: maxCartela }); }
  if (countdown) { await setSetting('countdown', countdown); countdownTimer = countdown; }
  if (telebirr_number) await setSetting('telebirr_number', telebirr_number);
  if (telebirr_name) await setSetting('telebirr_name', telebirr_name);
  if (help_telegram) await setSetting('help_telegram', help_telegram);

  if (telebirr_number || telebirr_name) {
    const num = await getSetting('telebirr_number');
    const name = await getSetting('telebirr_name');
    io.emit('telebirrUpdated', { number: num, name: name });
  }
  res.json({ success: true });
});

app.get('/api/payment-settings', async (req, res) => {
  const number = await getSetting('telebirr_number') || '0928361886';
  const name = await getSetting('telebirr_name') || 'eyberu';
  res.json({ number, name });
});

app.get('/api/admin/deposit-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const enabled = (await getSetting('deposit_bonus_enabled')) === '1';
  const percent = parseInt(await getSetting('deposit_bonus_percent')) || 10;
  const duration = parseInt(await getSetting('deposit_bonus_duration')) || 3600;
  res.json({ enabled, percent, duration });
});

app.post('/api/admin/deposit-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, percent, duration } = req.body;
  if (enabled !== undefined) await setSetting('deposit_bonus_enabled', enabled ? '1' : '0');
  if (percent) await setSetting('deposit_bonus_percent', percent);
  if (duration) await setSetting('deposit_bonus_duration', duration);
  res.json({ success: true });
});

app.delete('/api/admin/clear-transactions', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  await Transaction.deleteMany({});
  res.json({ success: true });
});

app.delete('/api/admin/clear-game-history', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  await Game.deleteMany({});
  await GameHistory.deleteMany({});
  res.json({ success: true });
});

app.get('/api/admin/data', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const users = await User.find({}).sort({ created_at: -1 });
  const txs = await Transaction.find({}).sort({ created_at: -1 }).populate('telegram_id', 'username phone');
  
  const pendingDeposits = txs.filter(t => t.type === 'deposit' && t.status === 'pending');
  const pendingWithdraws = txs.filter(t => t.type === 'withdraw' && t.status === 'pending');
  const depHistory = txs.filter(t => t.type === 'deposit' && t.status !== 'pending');
  const witHistory = txs.filter(t => t.type === 'withdraw' && t.status !== 'pending');
  
  let totalDeposit = 0; let totalWithdraw = 0;
  depHistory.filter(t => t.status === 'approved').forEach(t => totalDeposit += t.amount);
  witHistory.filter(t => t.status === 'approved').forEach(t => totalWithdraw += t.amount);
  
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let dailyDeposit = 0, dailyWithdraw = 0;
  let weeklyDeposit = 0, weeklyWithdraw = 0;
  let monthlyDeposit = 0, monthlyWithdraw = 0;

  txs.filter(t => t.status === 'approved').forEach(t => {
    const txDate = new Date(t.created_at);
    if (t.type === 'deposit') {
      if (txDate >= oneDayAgo) dailyDeposit += t.amount;
      if (txDate >= oneWeekAgo) weeklyDeposit += t.amount;
      if (txDate >= oneMonthAgo) monthlyDeposit += t.amount;
    } else if (t.type === 'withdraw') {
      if (txDate >= oneDayAgo) dailyWithdraw += t.amount;
      if (txDate >= oneWeekAgo) weeklyWithdraw += t.amount;
      if (txDate >= oneMonthAgo) monthlyWithdraw += t.amount;
    }
  });

  res.json({
    users,
    pendingDeposits,
    pendingWithdraws,
    depHistory,
    witHistory,
    games: await Game.find({}).sort({ created_at: -1 }).limit(50),
    totalBotUsers: users.length,
    activePlayers: game.taken ? game.taken.size : 0,
    cardsTaken: game.taken ? game.taken.size : 0,
    botsCount: game.roboticBots ? game.roboticBots.length : 0,
    totalDeposit, totalWithdraw,
    netTotal: totalDeposit - totalWithdraw,
    dailyDeposit, dailyWithdraw,
    weeklyDeposit, weeklyWithdraw,
    monthlyDeposit, monthlyWithdraw,
    activity: [],
    max_cartela: maxCartela
  });
});

app.post('/api/admin/notify-new-tx', (req, res) => {
  const { username, amount, type } = req.body;
  io.emit('newTransaction', { username, amount, type });
  res.json({ success: true });
});

app.post('/api/admin/process-transaction', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { txId, telegram_id, type, amount, action } = req.body;
  
  if (action === 'approve') {
    await Transaction.findByIdAndUpdate(txId, { status: 'approved' });
    if (type === 'deposit') {
      const enabled = (await getSetting('deposit_bonus_enabled')) === '1';
      if (enabled) {
        const percent = parseInt(await getSetting('deposit_bonus_percent')) || 10;
        const bonusAmount = (amount * percent) / 100;
        const totalAdd = amount + bonusAmount;
        await User.updateOne({ telegram_id }, { $inc: { playWallet: totalAdd } });
        sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ዲፖዚት ተቀባይነት አግኝቷል!\n🎁 ተጨማሪ ${bonusAmount.toFixed(2)} Birr ቦነስ አግኝተዋል!`);
      } else {
        await User.updateOne({ telegram_id }, { $inc: { playWallet: amount } });
        sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ዲፖዚት ተቀባይነት አግኝቷል!`);
      }
    } else if (type === 'withdraw') {
      sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ወጪ (Withdraw) ተፈቅዷል!`);
    }
    res.json({ success: true });
  } else {
    await Transaction.findByIdAndUpdate(txId, { status: 'rejected' });
    if (type === 'withdraw') {
      await User.updateOne({ telegram_id }, { $inc: { winWallet: amount } });
    }
    sendTelegramMessage(telegram_id, `❌ የ ${amount} Birr ጥያቄዎ ውድቅ ተደርጓል።`);
    res.json({ success: true });
  }
});

app.get('/api/admin/active-players', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const activeList = [];
  game.players.forEach((p, uid) => {
    if (p.cartelas.length > 0) {
      activeList.push({ uid, name: p.name, cartelas: p.cartelas, cartelasCount: p.cartelas.length, isBot: false });
    }
  });
  if (game.roboticBots) {
    game.roboticBots.forEach(bot => {
      activeList.push({ uid: bot.id, name: bot.name, cartelas: [bot.cartelaId], cartelasCount: 1, isBot: true });
    });
  }
  res.json(activeList);
});

app.get('/api/admin/player-cards/:uid', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const uid = req.params.uid;
  if (uid.startsWith('BOT_') && game.roboticBots) {
    const bot = game.roboticBots.find(b => b.id === uid);
    if (bot) return res.json({ cards: [bot.card], called: game.called });
  }
  const p = game.players.get(uid);
  res.json({ cards: p ? p.cards : [], called: game.called });
});

app.get('/api/admin/user-details/:id', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const uid = req.params.id;
  const user = await User.findOne({ telegram_id: uid });
  if (!user) return res.status(404).json({ error: "Not found" });
  
  const referrals = await User.find({ referred_by: uid }).select('telegram_id username playWallet');
  const wins = await GameHistory.countDocuments({ telegram_id: uid, status: 'win' });
  
  let refName = null; let refPhone = null;
  if (user.referred_by) {
    const ref = await User.findOne({ telegram_id: user.referred_by });
    if (ref) { refName = ref.username; refPhone = ref.phone; }
  }

  res.json({ 
    ...user.toObject(), 
    totalWins: wins, 
    referred_by: user.referred_by, 
    referrer_username: refName, 
    referrer_phone: refPhone, 
    totalInvited: referrals.length, 
    totalBonusGained: 0, 
    referrals: referrals 
  });
});

app.post('/api/admin/user-status', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  await User.updateOne({ telegram_id: req.body.telegram_id }, { is_active: req.body.status });
  res.json({ success: true });
});

app.delete('/api/admin/delete-user/:id', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  await User.deleteOne({ telegram_id: req.params.id });
  res.json({ success: true });
});

app.post('/api/admin/direct-message', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  sendTelegramMessage(req.body.telegram_id, req.body.message);
  res.json({ success: true });
});

app.post('/api/admin/edit-wallet', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { telegram_id, field, amount } = req.body;
  const col = field === 'win' ? 'winWallet' : 'playWallet';
  await User.updateOne({ telegram_id }, { [col]: amount });
  sendTelegramMessage(telegram_id, `🔔 የእርስዎ ${field === 'win' ? 'Win' : 'Play'} Wallet ወደ ${amount} Birr ተቀይሯል።`);
  res.json({ success: true });
});

app.post('/api/admin/permit', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const result = await User.updateOne({ telegram_id: req.body.telegram_id }, { permit: req.body.permit });
  res.json({ success: true, changes: result.modifiedCount });
});

app.post('/api/admin/give-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { telegram_id, amount } = req.body;
  const result = await User.updateOne({ telegram_id }, { $inc: { playWallet: amount } });
  if (result.modifiedCount > 0) {
    sendTelegramMessage(telegram_id, `🎁 ከአስተዳዳሪው ${amount} Birr ቦነስ አግኝተዋል!`);
    res.json({ success: true });
  } else {
    res.json({ success: false });
  }
});

app.post('/api/admin/send-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { amount, message, duration } = req.body;
  const expires_at = new Date(Date.now() + duration * 1000);
  
  const bonus = await Bonus.create({ amount, message, expires_at });
  io.emit('newBonus', { id: bonus._id, amount, message });
  
  const users = await User.find({});
  users.forEach(u => {
    sendTelegramMessage(u.telegram_id, `🎁 *አዲስ ቦነስ!*\n\n${message}\n\n+${amount} Birr ለማግኘት ጨዋታውን ይክፈቱ!`, {
      reply_markup: { inline_keyboard: [[{ text: '🎁 Claim Bonus', callback_data: `claim_${bonus._id}` }]] }
    });
  });
  res.json({ success: true });
});

app.post('/api/admin/promo', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { code, amount, max_uses } = req.body;
  try {
    await PromoCode.create({ code: code.toUpperCase(), amount, max_uses });
    io.emit('broadcast-message', { message: `🎁 አዲስ ፕሮሞ ኮድ! ${code.toUpperCase()} ተጠቅመው ${amount} Birr ያግኙ!` });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Promo exists" });
  }
});

app.get('/api/admin/invite-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const enabled = (await getSetting('invite_enabled')) === '1';
  const referrerBonus = parseInt(await getSetting('invite_referrer_bonus')) || 20;
  const newUserBonus = parseInt(await getSetting('invite_newuser_bonus')) || 10;
  res.json({ enabled, referrerBonus, newUserBonus });
});

app.post('/api/admin/invite-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, referrerBonus, newUserBonus } = req.body;
  if (enabled !== undefined) await setSetting('invite_enabled', enabled ? '1' : '0');
  if (referrerBonus) await setSetting('invite_referrer_bonus', referrerBonus);
  if (newUserBonus) await setSetting('invite_newuser_bonus', newUserBonus);
  res.json({ success: true });
});

app.get('/api/admin/leaderboard', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const rows = await User.aggregate([
    { $match: { referred_by: { $ne: null } } },
    { $group: { _id: "$referred_by", count: { $sum: 1 } } },
    { $sort: { count: -1 } }
  ]);
  const result = [];
  for (const r of rows) {
    const u = await User.findOne({ telegram_id: r._id });
    result.push({ telegram_id: r._id, username: u ? u.username : 'Unknown', phone: u ? u.phone : 'N/A', referral_count: r.count, bonus_gained: r.count * 20 });
  }
  res.json(result);
});

app.post('/api/admin/broadcast', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  io.emit('broadcast-message', { message: req.body.message });
  res.json({ success: true });
});

app.get('/api/admin/current-ball', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const lastBall = game.called.length > 0 ? game.called[game.called.length - 1] : null;
  res.json({ phase: game.phase, isPaused: game.isPaused, lastBall, cardsTaken: game.taken.size, autoMode: game.autoMode, derash: game.derash });
});

app.post('/api/admin/game-control', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { action } = req.body;
  
  if (action === 'start') {
    if (game.timer) { clearInterval(game.timer); game.timer = null; }
    game = createGame();
    game.isPaused = false;
    io.emit('forceRefresh');
    res.json({ success: true });
  } 
  else if (action === 'stop') {
    if (game.timer) { clearInterval(game.timer); game.timer = null; }
    game.isPaused = true;
    game.phase = 'stopped';
    io.emit('gameUpdate', getPublicGame());
    io.emit('forceRefresh');
    res.json({ success: true });
  } 
  else if (action === 'auto-on') { game.autoMode = true; res.json({ success: true }); } 
  else if (action === 'auto-off') { game.autoMode = false; res.json({ success: true }); } 
  else { res.json({ success: false }); }
});

// ==================== MANUAL CALL + FORCE WIN + ROBOTIC API ====================
app.post('/api/admin/manual-call', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { ball } = req.body;
  if (!ball) return res.status(400).json({ error: "Ball required" });

  const match = ball.trim().match(/^([BINGO])\s*-\s*(\d+)$/i);
  if (!match) return res.status(400).json({ error: "Invalid format. Use B - 10" });

  const letter = match[1].toUpperCase();
  const num = parseInt(match[2]);
  const ranges = { B: [1,15], I: [16,30], N: [31,45], G: [46,60], O: [61,75] };

  if (!ranges[letter] || num < ranges[letter][0] || num > ranges[letter][1]) {
    return res.status(400).json({ error: `Invalid number for ${letter} column` });
  }

  if (game.phase !== 'playing') return res.status(400).json({ error: "Game not in playing phase" });

  const key = `${letter}-${num}`;
  if (game.calledSet.has(key)) return res.json({ success: true, message: "Already called" });

  const ballObj = { l: letter, n: num };
  game.called.push(ballObj);
  game.calledSet.add(key);
  io.emit('ballCalled', { ball: ballObj, called: game.called });
  io.emit('gameUpdate', getPublicGame());

  const winners = checkBingo();
  if (winners.length > 0) endGame(winners);

  res.json({ success: true });
});

app.post('/api/admin/force-win', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  forceWinMode = !!req.body.enabled;
  await setSetting('force_win', forceWinMode ? '1' : '0');
  res.json({ success: true, forceWin: forceWinMode });
});

app.get('/api/admin/force-win', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  res.json({ forceWin: forceWinMode });
});

app.get('/api/admin/robotic-settings', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  res.json({ enabled: roboticEnabled, count: roboticCount, winRate: roboticWinRate, names: roboticNames });
});

app.post('/api/admin/robotic-settings', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, count, winRate, names } = req.body;

  if (enabled !== undefined) { roboticEnabled = !!enabled; await setSetting('robotic_enabled', roboticEnabled ? '1' : '0'); }
  if (count !== undefined) { roboticCount = Math.max(1, Math.min(1000, parseInt(count) || 10)); await setSetting('robotic_count', String(roboticCount)); }
  if (winRate !== undefined) { roboticWinRate = Math.max(0, Math.min(100, parseInt(winRate) || 0)); await setSetting('robotic_winrate', String(roboticWinRate)); }
  if (names !== undefined) {
    roboticNames = (Array.isArray(names) ? names : String(names).split(',')).map(s => s.trim()).filter(Boolean);
    await setSetting('robotic_names', roboticNames.join(','));
  }

  if (roboticEnabled) spawnRoboticBots();

  res.json({ success: true, enabled: roboticEnabled, count: roboticCount, winRate: roboticWinRate, names: roboticNames });
});

// ==================== GAME CONFIG ====================
const CONFIG = { MAX_CARTELAS: 600, BET: 10, DERASH_MULT: 8, BALL_INTERVAL: 3000, RESET_DELAY: 3000 };
const COLUMNS = { B: { min: 1, max: 15 }, I: { min: 16, max: 30 }, N: { min: 31, max: 45 }, G: { min: 46, max: 60 }, O: { min: 61, max: 75 } };

let game = createGame();

function createGame() {
  return { 
    id: 'G' + Math.floor(Math.random() * 9000 + 1000), 
    phase: 'lobby', countdown: countdownTimer, 
    players: new Map(), taken: new Map(), called: [], calledSet: new Set(), 
    derash: 0, timer: null, autoMode: true, isPaused: false,
    roboticBots: [],
    botTimers: [],
    cartelaWallet: new Map()
  };
}

function updateDerash() {
  let totalCartelas = 0;
  game.players.forEach(p => {
    if (p.cartelas.length > 0) totalCartelas += p.cartelas.length;
  });
  if (game.roboticBots) {
    totalCartelas += game.roboticBots.length;
  }
  game.derash = totalCartelas * 8;
}

function spawnRoboticBots() {
  if (game.botTimers) { game.botTimers.forEach(t => clearTimeout(t)); }
  game.botTimers = [];
  game.roboticBots = [];
  if (!roboticEnabled) return;

  const availableCartelas = [];
  for (let i = 1; i <= maxCartela; i++) {
    if (!game.taken.has(i)) availableCartelas.push(i);
  }

  const botCount = Math.min(roboticCount, availableCartelas.length);
  if (botCount === 0) return;

  const totalTime = Math.max(countdownTimer - 3, 5);
  const baseInterval = (totalTime * 1000) / (botCount + 1);

  for (let i = 0; i < botCount; i++) {
    const botName = roboticNames[i % roboticNames.length] || `Ghost${i + 1}`;
    const botId = `BOT_${i + 1}`;
    const baseDelay = baseInterval * (i + 1);
    const jitter = (Math.random() - 0.5) * (baseInterval * 0.4);
    const delay = Math.max(500, Math.floor(baseDelay + jitter));

    const timer = setTimeout(() => {
      if (game.phase !== 'lobby') return;
      const avail = [];
      for (let c = 1; c <= maxCartela; c++) {
        if (!game.taken.has(c)) avail.push(c);
      }
      if (avail.length === 0) return;
      const cartelaId = avail[Math.floor(Math.random() * avail.length)];
      game.taken.set(cartelaId, botId);
      game.roboticBots.push({
        id: botId, name: botName, cartelaId: cartelaId,
        card: { id: cartelaId, grid: generateCard(), color: getRandomColor() }
      });
      updateDerash();
      io.emit('gameUpdate', getPublicGame());
    }, delay);
    game.botTimers.push(timer);
  }
}

function startLobbyTimer() {
  if (game.timer) return;
  game.phase = 'lobby'; game.countdown = countdownTimer;
  io.emit('countdown', game.countdown); io.emit('gameUpdate', getPublicGame());
  game.timer = setInterval(() => {
    game.countdown--; io.emit('countdown', game.countdown);
    if (game.countdown <= 0) { clearInterval(game.timer); game.timer = null; startGame(); }
  }, 1000);
}

function getRandomColor() {
  const colors = ['#3b82f6', '#8b5cf6', '#ec4899', '#22c55e', '#f97316', '#06b6d4', '#eab308'];
  return colors[Math.floor(Math.random() * colors.length)];
}

function generateCard() {
  const grid = [];
  const letterOrder = ['B', 'I', 'N', 'G', 'O'];
  const colNums = {
    B: Array.from({length: 15}, (_, i) => i + 1),
    I: Array.from({length: 15}, (_, i) => i + 16),
    N: Array.from({length: 15}, (_, i) => i + 31),
    G: Array.from({length: 15}, (_, i) => i + 46),
    O: Array.from({length: 15}, (_, i) => i + 61)
  };
  for (let c = 0; c < 5; c++) {
    const letter = letterOrder[c];
    const nums = colNums[letter];
    for (let i = nums.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nums[i], nums[j]] = [nums[j], nums[i]];
    }
  }
  for (let r = 0; r < 5; r++) {
    const row = [];
    for (let c = 0; c < 5; c++) {
      const letter = letterOrder[c];
      const num = colNums[letter][r];
      row.push({ l: letter, n: num, free: (r === 2 && c === 2) });
    }
    grid.push(row);
  }
  return grid;
}

function getPublicGame() {
  return {
    id: game.id, phase: game.phase, countdown: game.countdown,
    players: game.taken.size, taken: Array.from(game.taken.keys()),
    derash: game.derash, calledCount: game.called.length,
    autoMode: game.autoMode, isPaused: game.isPaused
  };
}

function getPlayerCartelas(userId) {
  const p = game.players.get(userId);
  return p ? p.cartelas : [];
}

function startGame() {
  if (game.phase === 'playing') return;
  if (game.botTimers) { game.botTimers.forEach(t => clearTimeout(t)); game.botTimers = []; }
  game.phase = 'playing';
  game.called = [];
  game.calledSet = new Set();
  updateDerash();
  io.emit('gameUpdate', getPublicGame());
  game.timer = setInterval(() => {
    if (game.isPaused) return;
    if (game.called.length >= 75) { endGame([]); return; }
    callBall();
  }, AUTO_CALL_SPEED);
}

function callBall() {
  let availableBalls = [];
  for (const [l, range] of Object.entries(COLUMNS)) {
    for (let n = range.min; n <= range.max; n++) {
      if (!game.calledSet.has(`${l}-${n}`)) availableBalls.push({ l, n });
    }
  }
  if (availableBalls.length === 0) { endGame([]); return; }
  const ball = availableBalls[Math.floor(Math.random() * availableBalls.length)];
  game.called.push(ball);
  game.calledSet.add(`${ball.l}-${ball.n}`);
  io.emit('ballCalled', { ball, called: game.called });
  io.emit('gameUpdate', getPublicGame());
  const winners = checkBingo();
  if (winners.length > 0) endGame(winners);
}

function checkBingo() {
  const winners = [];
  if (forceWinMode && game.roboticBots && game.roboticBots.length > 0) {
    if (Math.random() * 100 < roboticWinRate) {
      game.roboticBots.forEach(bot => {
        if (isBingo(bot.card.grid)) winners.push({ uid: bot.id, name: bot.name, cid: bot.cartelaId, grid: bot.card.grid, isBot: true });
      });
      return winners;
    }
  }
  game.players.forEach((p, uid) => {
    if (p.cartelas.length === 0) return;
    p.cards.forEach(card => {
      if (isBingo(card.grid)) winners.push({ uid, name: p.name, cid: card.id, grid: card.grid });
    });
  });
  if (game.roboticBots && game.roboticBots.length > 0) {
    game.roboticBots.forEach(bot => {
      if (isBingo(bot.card.grid)) winners.push({ uid: bot.id, name: bot.name, cid: bot.cartelaId, grid: bot.card.grid, isBot: true });
    });
  }
  return winners;
}

function isBingo(grid) {
  for (let r = 0; r < 5; r++) {
    let rowComplete = true;
    for (let c = 0; c < 5; c++) {
      const cell = grid[r][c];
      if (!cell.free && !game.calledSet.has(`${cell.l}-${cell.n}`)) { rowComplete = false; break; }
    }
    if (rowComplete) return true;
  }
  for (let c = 0; c < 5; c++) {
    let colComplete = true;
    for (let r = 0; r < 5; r++) {
      const cell = grid[r][c];
      if (!cell.free && !game.calledSet.has(`${cell.l}-${cell.n}`)) { colComplete = false; break; }
    }
    if (colComplete) return true;
  }
  let diag1 = true, diag2 = true;
  for (let i = 0; i < 5; i++) {
    const cell1 = grid[i][i];
    const cell2 = grid[i][4 - i];
    if (!cell1.free && !game.calledSet.has(`${cell1.l}-${cell1.n}`)) diag1 = false;
    if (!cell2.free && !game.calledSet.has(`${cell2.l}-${cell2.n}`)) diag2 = false;
  }
  if (diag1 || diag2) return true;
  return false;
}

async function endGame(winners) {
  if (game.phase !== 'playing') return;
  game.phase = 'ended';
  if (game.timer) { clearInterval(game.timer); game.timer = null; }

  if (winners && winners.length > 0) {
    const payout = game.derash;
    const winner = winners[0];
    const isBotWinner = winner.isBot === true;

    await Game.create({
      id: game.id, bet: CONFIG.BET, derash: game.derash,
      selected_cartelas: Array.from(game.taken.keys()).join(','),
      winner_cartelas: String(winner.cid), winner_name: winner.name
    });

    const historyDocs = [];
    game.players.forEach((p, uid) => {
      p.cartelas.forEach(cid => {
        const isWinner = uid === winner.uid && cid === winner.cid;
        historyDocs.push({
          telegram_id: uid, cartelas: String(cid), bet: CONFIG.BET,
          derash: isWinner ? payout : 0, status: isWinner ? 'win' : 'lose'
        });
      });
    });
    if (historyDocs.length > 0) await GameHistory.insertMany(historyDocs);

    if (!isBotWinner) {
      await User.updateOne({ telegram_id: winner.uid }, { $inc: { winWallet: payout } });
      sendTelegramMessage(winner.uid, `🎉 *BINGO!* 🎉\n\nእንኳን ደስ አለዎት! በ Cartela #${winner.cid} አሸንፈዋል!\n💰 ያሸነፉት ገንዘብ: ${payout.toFixed(2)} Birr\n\nወደ Win Walletዎ ተጨምሯል።`);
    }
    io.emit('gameEnded', { winners, payout, forceWin: forceWinMode });
  } else {
    io.emit('gameEnded', { winners: [{ name: 'No one', cid: '-', grid: null }], payout: 0 });
  }

  setTimeout(() => {
    game = createGame();
    io.emit('gameUpdate', getPublicGame());
    startLobbyTimer();
    spawnRoboticBots();
    io.emit('forceRefresh'); 
  }, CONFIG.RESET_DELAY);
}

io.on('connection', (socket) => {
  socket.on('join', async ({ userId, name, username }) => {
    socket.userId = userId; socket.name = name;
    let user = await User.findOne({ telegram_id: userId });
    
    if (!user) {
      const inviteEnabled = (await getSetting('invite_enabled')) === '1';
      const newBonus = inviteEnabled ? (parseInt(await getSetting('invite_newuser_bonus')) || 10) : 10;
      user = await User.create({ telegram_id: userId, username, playWallet: newBonus });
      socket.emit('init', { userId, game: getPublicGame(), myCartelas: [] });
      socket.emit('maxCartelaUpdate', { max: maxCartela });
      socket.emit('userData', { winWallet: 0, playWallet: newBonus, phone: 'Not set', gamesWon: 0, totalInvite: 0, totalEarning: 0 });
    } else {
      if (user.is_active === 0) {
        socket.emit('error', '⚠️ Your account has been deactivated. Please contact support.');
        return;
      }

      const history = await GameHistory.find({ telegram_id: userId }).sort({ date: -1 }).limit(20);
      const transactions = await Transaction.find({ telegram_id: userId }).sort({ created_at: -1 }).limit(20);
      socket.emit('historyData', { gameHistory: history, walletHistory: transactions });

      const prevGames = await Game.find({}).sort({ created_at: -1 }).limit(4);
      const prevWinners = prevGames.map(g => g.winner_cartelas).filter(Boolean);
      socket.emit('prevWinnersData', prevWinners);

      if (game.phase === 'lobby' && !game.players.has(userId)) game.players.set(userId, { name, cartelas: [], cards: [] });
      socket.emit('init', { userId, game: getPublicGame(), myCartelas: getPlayerCartelas(userId) });
      socket.emit('maxCartelaUpdate', { max: maxCartela });
      
      const p = game.players.get(userId);
      if (p && p.cards && p.cards.length > 0) socket.emit('myCards', p.cards);
      
      if (game.phase === 'lobby' && !game.timer) {
        startLobbyTimer();
        spawnRoboticBots();
      }
    }
  });

  socket.on('getUserData', async (uid) => {
    const row = await User.findOne({ telegram_id: uid });
    if (row) {
      const wins = await GameHistory.countDocuments({ telegram_id: uid, status: 'win' });
      socket.emit('userData', { 
        winWallet: Math.max(0, row.winWallet), 
        playWallet: Math.max(0, row.playWallet), 
        phone: row.phone, username: row.username,
        gamesWon: wins, totalInvite: 0, totalEarning: 0
      });
    }
  });

  socket.on('getHistory', async (uid) => {
    const history = await GameHistory.find({ telegram_id: uid }).sort({ date: -1 }).limit(20);
    const transactions = await Transaction.find({ telegram_id: uid }).sort({ created_at: -1 }).limit(20);
    socket.emit('historyData', { gameHistory: history, walletHistory: transactions });
  });

  socket.on('clearUserHistory', async (uid) => {
    await Transaction.deleteMany({ telegram_id: uid });
    socket.emit('historyCleared');
    socket.emit('getHistory', uid);
  });

  socket.on('clearUserGameHistory', async (uid) => {
    await GameHistory.deleteMany({ telegram_id: uid });
    socket.emit('historyCleared');
    socket.emit('getHistory', uid);
  });

  socket.on('depositRequest', async ({ userId, username, amount, txid }) => {
    await Transaction.create({ telegram_id: userId, type: 'deposit', amount, txid });
    socket.emit('depositSuccess');
    io.emit('newTransaction', { username, amount, type: 'deposit' });
  });

  socket.on('withdrawRequest', async ({ userId, username, amount, phone }) => {
    const row = await User.findOne({ telegram_id: userId });
    if (row && row.winWallet >= amount) {
      await Transaction.create({ telegram_id: userId, type: 'withdraw', amount, phone });
      await User.updateOne({ telegram_id: userId }, { $inc: { winWallet: -amount } });
      socket.emit('withdrawSuccess');
      io.emit('newTransaction', { username, amount, type: 'withdraw' });
    } else {
      socket.emit('error', '⚠️ በ Win Wallet ውስጥ በቂ ገንዘብ የለም!');
    }
  });

  socket.on('redeemPromo', async ({ userId, code }) => {
    const promo = await PromoCode.findOne({ code: code.toUpperCase(), $expr: { $lt: ["$uses", "$max_uses"] } });
    if (!promo) return socket.emit('error', '❌ የተሳሳተ ወይም ያለፈበት ፕሮሞ ኮድ!');
    await User.updateOne({ telegram_id: userId }, { $inc: { playWallet: promo.amount } });
    await PromoCode.updateOne({ _id: promo._id }, { $inc: { uses: 1 } });
    socket.emit('promoSuccess', `🎉 የ ${promo.amount} Birr ፕሮሞ ኮድ በተሳካ ሁኔታ ተጠቅመዋል!`);
    socket.emit('getUserData', userId);
  });

  socket.on('getActiveBonus', async () => {
    const bonus = await Bonus.findOne({ expires_at: { $gt: new Date() } }).sort({ created_at: -1 });
    socket.emit('activeBonus', bonus || null);
  });

  socket.on('claimBonus', async ({ userId, bonusId }) => {
    const bonus = await Bonus.findOne({ _id: bonusId, expires_at: { $gt: new Date() } });
    if (!bonus) return socket.emit('error', '⚠️ ቦነሱ አልተገኘም ወይም ጊዜው አልፏል!');
    
    try {
      await BonusClaim.create({ bonus_id: bonusId, telegram_id: userId });
      await User.updateOne({ telegram_id: userId }, { $inc: { playWallet: bonus.amount } });
      socket.emit('bonusClaimed', `✅ የ ${bonus.amount} Birr ቦነስ በተሳካ ሁኔታ ተቀብለዋል!`);
      socket.emit('getUserData', userId);
    } catch (err) {
      socket.emit('error', '⚠️ ይህን ቦነስ አስቀድመው ተቀብለዋል!');
    }
  });

  // 🆕 INSTANT CARTELA RESERVATION (MongoDB Version)
  socket.on('pickCartela', async (id) => {
    const userId = socket.userId;
    if ((game.phase !== 'lobby' && game.phase !== 'stopped') || !game.players.has(userId)) return;
    const p = game.players.get(userId);
    
    // Deselect (Refund)
    if (game.taken.get(id) === userId) {
      game.taken.delete(id);
      p.cartelas = p.cartelas.filter(c => c !== id);
      p.cards = p.cards.filter(c => c.id !== id);
      
      const walletType = game.cartelaWallet.get(id) || 'play';
      const col = walletType === 'win' ? 'winWallet' : 'playWallet';
      
      await User.updateOne({ telegram_id: userId }, { $inc: { [col]: CONFIG.BET } });
      
      game.cartelaWallet.delete(id);
      updateDerash();
      io.emit('gameUpdate', getPublicGame());
      socket.emit('myCartelasUpdate', p.cartelas);
      socket.emit('myCards', p.cards);
      io.emit('activePlayersUpdate', { activePlayers: game.taken.size });
      socket.emit('getUserData', userId);
      return;
    }

    // Instant block if taken
    if (game.taken.has(id)) {
      return socket.emit('error', 'ይህ ካርቴላ ተይዟል!');
    }

    // Instant Reserve
    game.taken.set(id, userId);
    p.cartelas.push(id);
    p.cards.push({ id: id, grid: generateCard(), color: getRandomColor() });
    game.cartelaWallet.set(id, 'play'); 
    
    updateDerash();
    io.emit('gameUpdate', getPublicGame());
    socket.emit('myCartelasUpdate', p.cartelas);
    socket.emit('myCards', p.cards);
    io.emit('activePlayersUpdate', { activePlayers: game.taken.size });

    // Background DB Logic
    try {
      const user = await User.findOne({ telegram_id: userId });
      if (!user || user.is_active === 0) throw new Error('deactivated');
      
      const playWallet = user.playWallet || 0;
      const winWallet = user.winWallet || 0;
      const isAdmin = (userId === ADMIN_ID);

      if ((playWallet + winWallet) < CONFIG.BET && !isAdmin && !user.permit) throw new Error('insufficient');
      
      let maxAllowed = (isAdmin || user.permit) ? 9999 : Math.floor((playWallet + winWallet) / 10);
      if (p.cartelas.length > maxAllowed) throw new Error('max_limit');

      let deductFromPlay = 0;
      let deductFromWin = 0;
      let walletType = 'play';
      
      if (playWallet >= CONFIG.BET) {
        deductFromPlay = CONFIG.BET;
        deductFromWin = 0;
        walletType = 'play';
      } else {
        deductFromPlay = playWallet;
        deductFromWin = CONFIG.BET - playWallet;
        walletType = 'win';
      }

      // Atomic Update (Transaction Lock alternative for MongoDB)
      const result = await User.updateOne(
        { telegram_id: userId, $expr: { $gte: [{ $add: ["$playWallet", "$winWallet"] }, CONFIG.BET] } },
        { $inc: { playWallet: -deductFromPlay, winWallet: -deductFromWin } }
      );

      if (result.modifiedCount === 0) throw new Error('tx_failed');

      game.cartelaWallet.set(id, walletType);
      socket.emit('getUserData', userId);

    } catch (err) {
      // Rollback reservation
      game.taken.delete(id);
      p.cartelas = p.cartelas.filter(c => c !== id);
      p.cards = p.cards.filter(c => c.id !== id);
      game.cartelaWallet.delete(id);
      updateDerash();
      io.emit('gameUpdate', getPublicGame());
      socket.emit('myCartelasUpdate', p.cartelas);
      socket.emit('myCards', p.cards);
      io.emit('activePlayersUpdate', { activePlayers: game.taken.size });
      
      if (err.message === 'deactivated') socket.emit('error', '⚠️ Your account is deactivated.');
      else if (err.message === 'insufficient') socket.emit('error', '⚠️ Insufficient Fund Please 🙏 Deposit ያድርጉ!');
      else if (err.message === 'max_limit') socket.emit('error', `⚠️ ቢበዛ ${maxAllowed} ካርቴላ ብቻ መምረጥ ይችላሉ!`);
      else socket.emit('error', '⚠️ Transaction failed. Please try again.');
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`🌐 Server running on http://0.0.0.0:${PORT}`));