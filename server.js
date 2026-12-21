require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');
const axios = require('axios');

const app = express();
app.use(require('cors')());
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = process.env.ADMIN_ID || '';
const telegramApi = axios.create({ baseURL: `https://api.telegram.org/bot${BOT_TOKEN}` });

async function sendTelegramMessage(chatId, text, extra = {}) {
  try { await telegramApi.post('/sendMessage', { chat_id: chatId, text, ...extra }); } 
  catch (e) { console.error('Telegram Error:', e.message); }
}

// ==================== MONGODB CONNECTION ====================
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// ==================== MONGOOSE SCHEMAS ====================
const userSchema = new mongoose.Schema({
  telegram_id: { type: String, unique: true, required: true },
  username: String,
  phone: String,
  playWallet: { type: Number, default: 0 },
  winWallet: { type: Number, default: 0 },
  referred_by: { type: String, default: null },
  is_active: { type: Number, default: 1 },
  permit: { type: Number, default: 0 }, is_agent: { type: Number, default: 0 }, agent_bonus_type: { type: String, default: "percent" }, agent_bonus_value: { type: Number, default: 10 }, agent_wallet: { type: String, default: "win" }, agent_note: { type: String, default: "" }, agent_earned: { type: Number, default: 0 },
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
  id: String,
  bet: Number,
  derash: Number,
  selected_cartelas: String,
  winner_cartelas: String,
  winner_name: String,
  created_at: { type: Date, default: Date.now }
});
const Game = mongoose.model('Game', gameSchema);

const settingSchema = new mongoose.Schema({ key: String, value: String });
const Setting = mongoose.model('Setting', settingSchema);

const promoCodeSchema = new mongoose.Schema({
  code: String,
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
  bonus_id: mongoose.Schema.Types.ObjectId,
  telegram_id: String,
  claimed_at: { type: Date, default: Date.now }
});
const BonusClaim = mongoose.model('BonusClaim', bonusClaimSchema);

// ==================== HELPER FUNCTIONS ====================
async function getSetting(key) {
  const row = await Setting.findOne({ key });
  return row ? row.value : null;
}

async function setSetting(key, value) {
  await Setting.updateOne({ key }, { value }, { upsert: true });
}

// ==================== ADMIN AUTH ====================
let ADMIN_SECRET_CODE = process.env.ADMIN_PASSWORD || "admin123"; 
let AUTO_CALL_SPEED = 3000;
let maxCartela = 600;
let countdownTimer = 50;
let currentPhase = 'lobby';
let forceWinMode = false;
let customWinnerPlan = { active: false, realUids: [], ghostCount: 0 };
let roboticEnabled = false;
let roboticCount = 10, roboticAutoRange = false, roboticRangeMin = 5, roboticRangeMax = 30;
let roboticWinRate = 100;
let roboticNames = [];
let botRoundNameHistory = [[], []];

(async () => {
  const max = await getSetting('max_cartela');
  if (max) maxCartela = parseInt(max);
  const cd = await getSetting('countdown');
  if (cd) countdownTimer = parseInt(cd);
  const fw = await getSetting('force_win');
  if (fw) forceWinMode = fw === '1';
  const re = await getSetting('robotic_enabled');
  if (re) roboticEnabled = re === '1';
  const rc = await getSetting('robotic_count');
  if (rc) roboticCount = parseInt(rc) || 10;
  const rw = await getSetting('robotic_winrate');
  if (rw) roboticWinRate = parseInt(rw) || 100;
  const rn = await getSetting('robotic_names');
  if (rn) roboticNames = rn.split(',').map(s => s.trim()).filter(Boolean);

  const defaults = {
    max_cartela: '600', countdown: '50', invite_enabled: '0',
    invite_referrer_bonus: '20', invite_newuser_bonus: '10',
    deposit_bonus_enabled: '0', deposit_bonus_percent: '10',
    deposit_bonus_duration: '3600', telebirr_number: '0928361886',
    telebirr_name: 'eyberu', help_telegram: 'Lucky_bingos_officals',
    robotic_enabled: '0', robotic_count: '10', robotic_winrate: '100',
    robotic_names: 'Ghost1,Ghost2,Ghost3,Ghost4,Ghost5,Ghost6,Ghost7,Ghost8,Ghost9,Ghost10',
    force_win: '0'
  };
  for (const [k, v] of Object.entries(defaults)) {
    const exists = await getSetting(k);
    if (exists === null) await setSetting(k, v);
  }
})();

// 🆕 Login now requires username & password
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  const expectedUsername = process.env.ADMIN_USERNAME || 'admin';
  const expectedPassword = process.env.ADMIN_PASSWORD || 'admin123';

  if (username === expectedUsername && password === expectedPassword) {
    res.json({ success: true, token: expectedPassword });
  } else {
    res.status(401).json({ success: false });
  }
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
  const val1 = await getSetting('max_cartela');
  const val2 = await getSetting('countdown');
  const tn = await getSetting('telebirr_number');
  const tname = await getSetting('telebirr_name');
  const ht = await getSetting('help_telegram');
  res.json({
    max_cartela: parseInt(val1) || 600,
    countdown: parseInt(val2) || 50,
    telebirr_number: tn || '0928361886',
    telebirr_name: tname || 'eyberu',
    help_telegram: ht || 'Lucky_bingos_officals'
  });
});

app.post('/api/admin/settings', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { max_cartela, countdown, telebirr_number, telebirr_name, help_telegram } = req.body;
  if (max_cartela && ![600, 800, 1000].includes(max_cartela)) return res.status(400).json({ error: "Invalid max cartela" });
  if (countdown && ![50, 40, 25].includes(countdown)) return res.status(400).json({ error: "Invalid countdown" });

  if (max_cartela) { await setSetting('max_cartela', String(max_cartela)); maxCartela = max_cartela; io.emit('maxCartelaUpdate', { max: maxCartela }); }
  if (countdown) { await setSetting('countdown', String(countdown)); countdownTimer = countdown; }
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

app.get('/ping',(req,res)=>res.status(200).send('OK'));
app.get('/api/payment-settings', async (req, res) => {
  const num = await getSetting('telebirr_number');
  const name = await getSetting('telebirr_name');
  res.json({ number: num || '0928361886', name: name || 'eyberu' });
});

app.get('/api/admin/deposit-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const e = await getSetting('deposit_bonus_enabled');
  const p = await getSetting('deposit_bonus_percent');
  const d = await getSetting('deposit_bonus_duration');
  res.json({ enabled: e === '1', percent: parseInt(p) || 10, duration: parseInt(d) || 3600 });
});

app.post('/api/admin/deposit-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, percent, duration } = req.body;
  if (enabled !== undefined) await setSetting('deposit_bonus_enabled', enabled ? '1' : '0');
  if (percent) await setSetting('deposit_bonus_percent', String(percent));
  if (duration) await setSetting('deposit_bonus_duration', String(duration));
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
  const users = await User.find().sort({ created_at: -1 }).lean();
  const txs = await Transaction.find().sort({ created_at: -1 }).lean();
  const games = await Game.find().sort({ created_at: -1 }).limit(50).lean();

  for (const u of users) {
    u.depositCount = txs.filter(t => t.telegram_id === u.telegram_id && t.type === 'deposit' && t.status === 'approved').length;
    u.totalDepositedAmount = txs.filter(t => t.telegram_id === u.telegram_id && t.type === 'deposit' && t.status === 'approved').reduce((s,t) => s + (t.amount || 0), 0);
  }
  for (const t of txs) {
    const u = users.find(x => x.telegram_id === t.telegram_id);
    t.user_name = u ? u.username : null;
    t.user_phone = u ? u.phone : null;
  }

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
    users: users || [],
    pendingDeposits, pendingWithdraws, depHistory, witHistory, games,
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
      const enabled = await getSetting('deposit_bonus_enabled');
      if (enabled === '1') {
        const percentStr = await getSetting('deposit_bonus_percent');
        const percent = parseInt(percentStr) || 10;
        const bonusAmount = (amount * percent) / 100;
        const totalAdd = amount + bonusAmount;
        await User.updateOne({ telegram_id }, { $inc: { playWallet: totalAdd } });
        sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ዲፖዚት ተቀባይነት አግኝቷል!\n🎁 ተጨማሪ ${bonusAmount.toFixed(2)} Birr ቦነስ አግኝተዋል!`);
      } else {
        await User.updateOne({ telegram_id }, { $inc: { playWallet: amount } });
        sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ዲፖዚት ተቀባይነት አግኝቷል!`);
      }
        const cnt=await Transaction.countDocuments({telegram_id,type:"deposit",status:"approved"});if(cnt===1){const du=await User.findOne({telegram_id}).lean();if(du&&du.referred_by){const ag=await User.findOne({telegram_id:du.referred_by,is_agent:1}).lean();if(ag){const c=ag.agent_bonus_type==="fixed"?(ag.agent_bonus_value||0):((amount*(ag.agent_bonus_value||0))/100);if(c>0){const wc=ag.agent_wallet==="play"?"playWallet":"winWallet";await User.updateOne({telegram_id:ag.telegram_id},{$inc:{[wc]:c,agent_earned:c}});sendTelegramMessage(ag.telegram_id,"🕵️ Agent ቦነስ! +"+c.toFixed(2)+" Birr ንብሮት መጥቶልዎታል!");}}}} } else if (type === 'withdraw') {
      const updated = await User.findOneAndUpdate(
        { telegram_id, winWallet: { $gte: amount } },
        { $inc: { winWallet: -amount } }
      );
      if (!updated) {
        await Transaction.findByIdAndUpdate(txId, { status: 'pending' });
        return res.status(400).json({ error: "በተጫዋቹ Win Wallet ውስጥ በቂ ገንዘብ የለም!" });
      }
      sendTelegramMessage(telegram_id, `✅ የ ${amount} Birr ወጪ (Withdraw) ተፈቅዷል!`);
    }
    res.json({ success: true });
  } else {
    await Transaction.findByIdAndUpdate(txId, { status: 'rejected' });
  }
});

function calcCardStats(cards) {
  let minLeft = 5, maxMatched = 0;
  for (const card of cards) {
    const g = card.grid;
    const lines = [];
    for (let r = 0; r < 5; r++) lines.push(g[r]);
    for (let c = 0; c < 5; c++) lines.push([g[0][c], g[1][c], g[2][c], g[3][c], g[4][c]]);
    lines.push([g[0][0], g[1][1], g[2][2], g[3][3], g[4][4]]);
    lines.push([g[0][4], g[1][3], g[2][2], g[3][1], g[4][0]]);
    for (const line of lines) {
      let matched = 0;
      for (const cell of line) {
        if (cell.free || game.calledSet.has(`${cell.l}-${cell.n}`)) matched++;
      }
      if (matched > maxMatched) maxMatched = matched;
      if (5 - matched < minLeft) minLeft = 5 - matched;
    }
  }
  return { minLeft, progress: Math.round((maxMatched / 5) * 100) };
}
app.get('/api/admin/active-players', (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const activeList = [];
  game.players.forEach((p, uid) => {
    if (p.cartelas.length > 0) {
      const st = calcCardStats(p.cards || []);
      activeList.push({ uid, name: p.name, cartelas: p.cartelas, cartelasCount: p.cartelas.length, isBot: false, minLeft: st.minLeft, progress: st.progress });
    }
  });
  if (game.roboticBots) {
    game.roboticBots.forEach(bot => {
      const st = calcCardStats(bot.card ? [bot.card] : []);
      activeList.push({ uid: bot.id, name: bot.name, cartelas: [bot.cartelaId], cartelasCount: 1, isBot: true, minLeft: st.minLeft, progress: st.progress });
    });
  }
  activeList.sort((a, b) => a.minLeft - b.minLeft || b.progress - a.progress);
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
  const user = await User.findOne({ telegram_id: uid }).lean();
  if (!user) return res.status(404).json({ error: "Not found" });
  const referrals = await User.find({ referred_by: uid }).select('telegram_id username playWallet').lean();
  const winRow = await GameHistory.countDocuments({ telegram_id: uid, status: 'win' });
  const totalGames = await GameHistory.countDocuments({ telegram_id: uid });
  const depTxs = await Transaction.find({ telegram_id: uid, type: 'deposit', status: 'approved' }).lean();
  const witTxs = await Transaction.find({ telegram_id: uid, type: 'withdraw', status: 'approved' }).lean();
  const totalDeposited = depTxs.reduce((a, b) => a + (b.amount || 0), 0);
  const totalWithdrawn = witTxs.reduce((a, b) => a + (b.amount || 0), 0);

  let refName = null; let refPhone = null;
  if (user.referred_by) {
    const ref = await User.findOne({ telegram_id: user.referred_by }).select('username phone').lean();
    if (ref) { refName = ref.username; refPhone = ref.phone; }
  }

  res.json({
    ...user,
    totalWins: winRow || 0,
    totalGames: totalGames || 0,
    totalDeposited,
    totalWithdrawn,
    depositCount: depTxs.length,
    totalGames: totalGames || 0,
    totalDeposited,
    totalWithdrawn,
    depositCount: depTxs.length,
    referred_by: user.referred_by,
    referrer_username: refName,
    referrer_phone: refPhone,
    totalInvited: referrals.length,
    totalBonusGained: 0,
    referrals: referrals || []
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

app.get("/api/admin/agents",async(req,res)=>{if(req.headers.authorization!==ADMIN_SECRET_CODE)return res.status(401).json({error:"Unauthorized"});const agents=await User.find({is_agent:1}).lean();const allUsers=await User.find().select("telegram_id username referred_by").lean();const deps=await Transaction.find({type:"deposit",status:"approved"}).sort({created_at:1}).lean();const fMap=new Map();for(const tx of deps)if(!fMap.has(tx.telegram_id))fMap.set(tx.telegram_id,tx.amount||0);let ti=0,td=0,tc=0;const roster=agents.map(ag=>{const inv=allUsers.filter(u=>u.referred_by===ag.telegram_id);let dc=0,fv=0;for(const u of inv)if(fMap.has(u.telegram_id)){dc++;fv+=fMap.get(u.telegram_id);}ti+=inv.length;td+=dc;tc+=(ag.agent_earned||0);return{telegram_id:ag.telegram_id,username:ag.username||"Agent",phone:ag.phone||"",bonusType:ag.agent_bonus_type||"percent",bonusValue:ag.agent_bonus_value||10,wallet:ag.agent_wallet||"win",note:ag.agent_note||"",invited:inv.length,depositors:dc,firstDepVolume:fv,earned:ag.agent_earned||0};});res.json({stats:{activeAgents:agents.length,totalInvites:ti,firstTimeDepositors:td,totalCommissions:tc},roster});});app.post("/api/admin/assign-agent",async(req,res)=>{if(req.headers.authorization!==ADMIN_SECRET_CODE)return res.status(401).json({error:"Unauthorized"});const{query,bonusType,bonusValue,wallet,note}=req.body;const q=String(query||"").trim().replace(/^@/,"");if(!q)return res.status(400).json({error:"Enter User ID, Phone, or Username"});const u=await User.findOne({$or:[{telegram_id:q},{phone:q},{username:new RegExp(""+q+"$","i")}]});if(!u)return res.status(404).json({error:"Player not found"});await User.updateOne({telegram_id:u.telegram_id},{$set:{is_agent:1,agent_bonus_type:bonusType==="fixed"?"fixed":"percent",agent_bonus_value:parseFloat(bonusValue)||10,agent_wallet:wallet==="play"?"play":"win",agent_note:String(note||"").trim()}});sendTelegramMessage(u.telegram_id,"🕵️ እንኳን ደስ አለዎት! የAgent ኃላፊነት ተሰጥቶዎታል።");res.json({success:true});});
app.post('/api/admin/promote-agent', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { telegram_id, is_agent } = req.body;
  await User.updateOne({ telegram_id }, { $set: { is_agent: is_agent ? 1 : 0 } });
  res.json({ success: true });
});

app.post('/api/admin/promote-agent', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { telegram_id, is_agent } = req.body;
  await User.updateOne({ telegram_id }, { $set: { is_agent: is_agent ? 1 : 0 } });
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
  } else res.json({ success: false });
});

app.post('/api/admin/send-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { amount, message, duration } = req.body;
  const expires_at = new Date(Date.now() + duration * 1000);
  const bonus = await Bonus.create({ amount, message, expires_at });
  io.emit('newBonus', { id: bonus._id.toString(), amount, message });

  const users = await User.find().select('telegram_id').lean();
  users.forEach(u => {
    sendTelegramMessage(u.telegram_id, `🎁 *አዲስ ቦነስ!*\n\n${message}\n\n+${amount} Birr ለማግኘት ጨዋታውን ይክፈቱ!`, {
      reply_markup: { inline_keyboard: [[{ text: '🎁 Claim Bonus', callback_data: `claim_${bonus._id}` }]] }
    });
  });
  res.json({ success: true });
});

async function broadcastToTelegramUsers(text) {
  const users = await User.find().select("telegram_id").lean();
  for (const u of users) {
    if (u.telegram_id && !String(u.telegram_id).startsWith("demo_") && !String(u.telegram_id).startsWith("BOT_")) {
      await sendTelegramMessage(u.telegram_id, text);
      await new Promise(r => setTimeout(r, 40));
    }
  }
}

app.post('/api/admin/promo', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { code, amount, max_uses } = req.body;
  try {
    await PromoCode.create({ code: code.toUpperCase(), amount, max_uses, uses: 0 });
    const msgText = `🎁 አዲስ ፕሮሞ ኮድ!

ኮድ: ${code.toUpperCase()}
ቦነስ: ${amount} Birr

ጨዋታውን ከፍተው Wallet ውስጥ Redeem ያድርጉ!`; io.emit("broadcast-message", { message: msgText }); broadcastToTelegramUsers(msgText);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: "Promo exists" }); }
});

app.get('/api/admin/invite-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const e = await getSetting('invite_enabled');
  const r = await getSetting('invite_referrer_bonus');
  const n = await getSetting('invite_newuser_bonus');
  res.json({ enabled: e === '1', referrerBonus: parseInt(r) || 20, newUserBonus: parseInt(n) || 10 });
});

app.post('/api/admin/invite-bonus', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, referrerBonus, newUserBonus } = req.body;
  if (enabled !== undefined) await setSetting('invite_enabled', enabled ? '1' : '0');
  if (referrerBonus) await setSetting('invite_referrer_bonus', String(referrerBonus));
  if (newUserBonus) await setSetting('invite_newuser_bonus', String(newUserBonus));
  if (enabled) { const invMsg = `👥 የመጋበዣ ቦነስ ተጀምሯል!\n\nጓደኛዎን ሲጋብዙ እርስዎ ${referrerBonus || 20} Birr፣ አዲሱ ተጋባዥ ደግሞ ${newUserBonus || 10} Birr ቦነስ ያገኛሉ!`; io.emit('broadcast-message', { message: invMsg }); broadcastToTelegramUsers(invMsg); }
  res.json({ success: true });
});

app.get('/api/admin/leaderboard', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const agg = await User.aggregate([
    { $match: { referred_by: { $ne: null } } },
    { $group: { _id: "$referred_by", count: { $sum: 1 } } },
    { $sort: { count: -1 } }
  ]);
  const result = [];
  for (const r of agg) {
    const u = await User.findOne({ telegram_id: r._id }).select('username phone').lean();
    result.push({
      telegram_id: r._id,
      username: u ? u.username : 'Unknown',
      phone: u ? u.phone : 'N/A',
      referral_count: r.count,
      bonus_gained: r.count * 20
    });
  }
  res.json(result);
});

app.post('/api/admin/broadcast', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const msg = req.body.message;
  if (!msg) return res.status(400).json({ error: "Empty message" });
  io.emit('broadcast-message', { message: msg });
  broadcastToTelegramUsers(`📢 ከአስተዳዳሪው የተላከ መልዕክት:\n\n${msg}`);
  res.json({ success: true });
});

app.get("/api/admin/custom-winners",async(req,res)=>{if(req.headers.authorization!==ADMIN_SECRET_CODE)return res.status(401).json({error:"Unauthorized"});const realPlayers=[];for(const[uid,p]of game.players.entries()){if(!p.cartelas||p.cartelas.length===0)continue;const u=await User.findOne({telegram_id:uid}).select("username").lean();realPlayers.push({uid,name:(u&&u.username)||p.name||uid,cartelas:p.cartelas});}res.json({...customWinnerPlan,activeRealPlayers:realPlayers});});app.post("/api/admin/custom-winners",(req,res)=>{if(req.headers.authorization!==ADMIN_SECRET_CODE)return res.status(401).json({error:"Unauthorized"});const{active,realUids,ghostCount}=req.body;customWinnerPlan={active:!!active,realUids:Array.isArray(realUids)?realUids.map(String):[],ghostCount:Math.max(0,parseInt(ghostCount)||0)};res.json({success:true,...customWinnerPlan});});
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
    forceWinMode = true;
    roboticEnabled = true;
    roboticAutoRange = true;
    setSetting('force_win', '1');
    setSetting('robotic_enabled', '1');
    game = createGame();
    game.isPaused = false;
    startLobbyTimer();
    spawnRoboticBots();
    io.emit('gameUpdate', getPublicGame());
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
  res.json({ enabled: roboticEnabled, count: roboticCount, winRate: roboticWinRate, names: roboticNames, autoRange: roboticAutoRange, rangeMin: roboticRangeMin, rangeMax: roboticRangeMax });
});

app.post('/api/admin/robotic-settings', async (req, res) => {
  if (req.headers.authorization !== ADMIN_SECRET_CODE) return res.status(401).json({ error: "Unauthorized" });
  const { enabled, count, winRate, names, autoRange, rangeMin, rangeMax, immediate } = req.body; if(autoRange!==undefined){roboticAutoRange=!!autoRange;await setSetting("robotic_auto_range",roboticAutoRange?"1":"0");} if(rangeMin!==undefined){roboticRangeMin=Math.max(1,Math.min(maxCartela||1000,parseInt(rangeMin)||5));} if(rangeMax!==undefined){roboticRangeMax=Math.max(1,Math.min(maxCartela||1000,parseInt(rangeMax)||30));}

  if (enabled !== undefined) { roboticEnabled = !!enabled; await setSetting('robotic_enabled', roboticEnabled ? '1' : '0'); }
  if (count !== undefined) { roboticCount = Math.max(1, Math.min(1000, parseInt(count) || 10)); await setSetting('robotic_count', String(roboticCount)); }
  if (winRate !== undefined) { roboticWinRate = Math.max(0, Math.min(100, parseInt(winRate) || 0)); await setSetting('robotic_winrate', String(roboticWinRate)); }
  if (names !== undefined) {
    roboticNames = (Array.isArray(names) ? names : String(names).split(',')).map(s => s.trim()).filter(Boolean);
    await setSetting('robotic_names', roboticNames.join(','));
  }

  if (roboticEnabled) {
    if (immediate) {
      if (game.roboticBots && game.roboticBots.length > 0) {
        game.roboticBots.forEach(b => game.taken.delete(b.cartelaId));
        game.roboticBots = [];
      }
      const prevPhase = game.phase;
      if (game.phase !== 'lobby') game.phase = 'lobby';
      spawnRoboticBots();
      game.phase = prevPhase;
      io.emit('activePlayersUpdate', { activePlayers: game.taken.size });
      broadcastGame();
    } else {
      spawnRoboticBots();
    }
  }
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
  game.players.forEach(p => { if (p.cartelas.length > 0) totalCartelas += p.cartelas.length; });
  if (game.roboticBots) totalCartelas += game.roboticBots.length;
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
  let tc=roboticCount; if(roboticAutoRange){const lo=Math.min(roboticRangeMin,roboticRangeMax),hi=Math.max(roboticRangeMin,roboticRangeMax);tc=Math.floor(Math.random()*(hi-lo+1))+lo;roboticCount=tc;} const botCount=Math.min(tc,availableCartelas.length);
  if (botCount === 0) return;

  const totalTime = Math.max(countdownTimer - 3, 5);
  const baseInterval = (totalTime * 1000) / (botCount + 1);

  const shuf = (arr) => { const a = [...arr]; for (let j = a.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [a[j], a[k]] = [a[k], a[j]]; } return a; };
  const uniqueNames = [...new Set(roboticNames.map(n => n.trim()).filter(Boolean))];
  if (!global._botHist2) global._botHist2 = [[], []];
  const blocked = new Set([...global._botHist2[0], ...global._botHist2[1]]);
  const fresh = shuf(uniqueNames.filter(n => !blocked.has(n)));
  const rest = shuf(uniqueNames.filter(n => blocked.has(n)));
  const nameBag = [...fresh, ...rest, ...shuf(uniqueNames)];
  global._botHist2 = [global._botHist2[1], nameBag.slice(0, botCount)];
  for (let i = 0; i < botCount; i++) {
    const botName = nameBag[i] || `Ghost${i + 1}`;
    const botId = `BOT_${i + 1}`;
    const baseDelay = baseInterval * (i + 1);
    const jitter = (Math.random() - 0.5) * (baseInterval * 0.4);
    const delay = Math.max(500, Math.floor(baseDelay + jitter));

    const timer = setTimeout(() => {
      if (game.phase !== 'lobby') return;
      const avail = [];
      for (let c = 1; c <= maxCartela; c++) { if (!game.taken.has(c)) avail.push(c); }
      if (avail.length === 0) return;
      const cartelaId = avail[Math.floor(Math.random() * avail.length)];
      game.taken.set(cartelaId, botId);
      game.roboticBots.push({ id: botId, name: botName, cartelaId, card: { id: cartelaId, grid: generateCard(), color: getRandomColor() } });
      updateDerash();
      io.emit('gameUpdate', getPublicGame());
    }, delay);
    game.botTimers.push(timer);
  }
}

function startLobbyTimer() {
  if (game.timer) { clearInterval(game.timer); game.timer = null; }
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
    const nums = colNums[letterOrder[c]];
    for (let i = nums.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nums[i], nums[j]] = [nums[j], nums[i]];
    }
  }
  for (let r = 0; r < 5; r++) {
    const row = [];
    for (let c = 0; c < 5; c++) {
      const letter = letterOrder[c];
      row.push({ l: letter, n: colNums[letter][r], free: (r === 2 && c === 2) });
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
  let pool=availableBalls;if(customWinnerPlan.active&&customWinnerPlan.realUids.length>0){const rk=new Set();for(const rUid of customWinnerPlan.realUids){const rp=game.players.get(rUid);if(rp&&rp.cards)rp.cards.forEach(c=>c.grid.forEach(r=>r.forEach(cell=>{if(!cell.free)rk.add(cell.l+"-"+cell.n)})));}const rs=availableBalls.filter(b=>rk.has(b.l+"-"+b.n));if(rs.length)pool=rs;}else if(forceWinMode&&game.roboticBots&&game.roboticBots.length>0){const blk=new Set(),bk=new Set();game.roboticBots.forEach(b=>b.card.grid.forEach(r=>r.forEach(c=>{if(!c.free)bk.add(c.l+"-"+c.n)})));for(const b of availableBalls){const k=b.l+"-"+b.n;game.calledSet.add(k);let rw=false;game.players.forEach(p=>{if(!rw&&p.cartelas.length)p.cards.forEach(c=>{if(isBingo(c.grid))rw=true})});game.calledSet.delete(k);if(rw)blk.add(k)}const s1=availableBalls.filter(b=>bk.has(b.l+"-"+b.n)&&!blk.has(b.l+"-"+b.n)),s2=availableBalls.filter(b=>!blk.has(b.l+"-"+b.n));if(s1.length)pool=s1;else if(s2.length)pool=s2;}const ball = pool[Math.floor(Math.random() * pool.length)];
  game.called.push(ball);
  game.calledSet.add(`${ball.l}-${ball.n}`);
  io.emit('ballCalled', { ball, called: game.called });
  io.emit('gameUpdate', getPublicGame());
  const winners = checkBingo();
  if (winners.length > 0) endGame(winners);
}

function checkBingo() {
  const winners = [];
  if (customWinnerPlan.active && (customWinnerPlan.realUids.length > 0 || customWinnerPlan.ghostCount > 0)) {
    if (customWinnerPlan.realUids.length > 0) {
      for (const rUid of customWinnerPlan.realUids) {
        const p = game.players.get(rUid);
        if (p && p.cards) {
          p.cards.forEach(card => { if (isBingo(card.grid)) winners.push({ uid: rUid, name: p.name, cid: card.id, grid: card.grid }); });
        }
      }
      return winners;
    } else if (game.roboticBots && game.roboticBots.length > 0) {
      game.roboticBots.forEach(bot => { if (isBingo(bot.card.grid)) winners.push({ uid: bot.id, name: bot.name, cid: bot.cartelaId, grid: bot.card.grid, isBot: true }); });
      return winners;
    }
  }
  if (forceWinMode && game.roboticBots && game.roboticBots.length > 0) {
    game.roboticBots.forEach(bot => {
      if (isBingo(bot.card.grid)) winners.push({ uid: bot.id, name: bot.name, cid: bot.cartelaId, grid: bot.card.grid, isBot: true });
    });
    return winners;
  }
  game.players.forEach((p, uid) => {
    if (p.cartelas.length === 0) return;
    p.cards.forEach(card => { if (isBingo(card.grid)) winners.push({ uid, name: p.name, cid: card.id, grid: card.grid }); });
  });
  if (game.roboticBots && game.roboticBots.length > 0) {
    game.roboticBots.forEach(bot => {
      if (isBingo(bot.card.grid)) winners.push({ uid: bot.id, name: bot.name, cid: bot.cartelaId, grid: bot.card.grid, isBot: true });
    });
  }
  return winners;
}

function isBingo(grid) {
  const mk = (r, c) => grid[r][c].free || game.calledSet.has(`${grid[r][c].l}-${grid[r][c].n}`);
  for (let r = 0; r < 5; r++) { if ([0,1,2,3,4].every(c => mk(r, c))) return true; }
  for (let c = 0; c < 5; c++) { if ([0,1,2,3,4].every(r => mk(r, c))) return true; }
  if ([0,1,2,3,4].every(i => mk(i, i))) return true;
  if ([0,1,2,3,4].every(i => mk(i, 4 - i))) return true;
  if (mk(0,0) && mk(0,4) && mk(4,0) && mk(4,4)) return true;
  return false;
}

async function endGame(winners) {
  if (game.phase !== 'playing') return;
  game.phase = 'ended';
  if (game.timer) { clearInterval(game.timer); game.timer = null; }

  let finalWinners = winners || [];
  if (customWinnerPlan.active && (customWinnerPlan.realUids.length > 0 || customWinnerPlan.ghostCount > 0)) {
    const customList = [];
    for (const rUid of customWinnerPlan.realUids) {
      const p = game.players.get(rUid);
      const uDoc = await User.findOne({ telegram_id: rUid }).select('username').lean();
      let cid = (p && p.cartelas && p.cartelas[0]) ? p.cartelas[0] : 1;
      if (p && p.cards) { const wc = p.cards.find(c => isBingo(c.grid)); if (wc) cid = wc.id; }
      customList.push({ uid: rUid, name: (uDoc && uDoc.username) || (p && p.name) || rUid, cid, isBot: false, grid: game.cards.get(cid) || null });
    }
    const botsPool = (game.roboticBots || []).slice(0, customWinnerPlan.ghostCount);
    for (let bi = 0; bi < customWinnerPlan.ghostCount; bi++) {
      const b = botsPool[bi] || { uid: 'BOT_' + (bi + 1), name: 'Ghost' + (bi + 1), cid: bi + 1 };
      customList.push({ uid: b.uid, name: b.name, cid: b.cid, isBot: true, grid: game.cards.get(b.cid) || null });
    }
    if (customList.length > 0) finalWinners = customList;
    customWinnerPlan = { active: false, realUids: [], ghostCount: 0 };
  }

  if (finalWinners && finalWinners.length > 0) {
    const payout = game.derash / finalWinners.length;
    const winnerNames = [];
    for (const w of finalWinners) {
      if (!w.isBot) { const uDoc = await User.findOne({ telegram_id: w.uid }).select('username').lean(); winnerNames.push((uDoc && uDoc.username) ? uDoc.username : w.name); }
      else { winnerNames.push(w.name); }
    }
    await Game.create({
      id: game.id, bet: CONFIG.BET, derash: game.derash,
      selected_cartelas: '',
      winner_cartelas: finalWinners.map(w => w.cid).join(','),
      winner_name: winnerNames.join(', ')
    });
    const historyDocs = [];
    game.players.forEach((p, uid) => {
      p.cartelas.forEach(cid => {
        const isW = finalWinners.some(w => w.uid === uid);
        historyDocs.push({ telegram_id: uid, cartelas: String(cid), bet: CONFIG.BET, derash: isW ? payout : 0, status: isW ? 'win' : 'lose' });
      });
    });
    const winDocs = historyDocs.filter(d => d.status === 'win'); if (winDocs.length > 0) await GameHistory.insertMany(winDocs);
    for (const w of finalWinners) {
      if (!w.isBot) {
        await User.updateOne({ telegram_id: w.uid }, { $inc: { winWallet: payout } });
        sendTelegramMessage(w.uid, `🎉 BINGO! 🎉\n\nእንኳን ደስ አለዎት! በ Cartela #${w.cid} አሸንፈዋል!\n💰 ያሸነፉት ገንዘብ: ${payout.toFixed(2)} Birr\n\nወደ Win Walletዎ ተጨምሯል።`);
      }
    }
    io.emit('gameEnded', { winners: finalWinners, payout, forceWin: forceWinMode });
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

// ==================== SOCKET.IO ====================
io.on('connection', (socket) => {
  socket.on('join', async ({ userId, name, username, startParam }) => { if(!userId || String(userId).startsWith('demo_')) return;
    const cleanUname = (username && username !== 'User' && username !== 'user') ? username : (name && name !== 'Player' ? name : 'user');
    const refId = (startParam && String(startParam) !== String(userId)) ? String(startParam) : null;
    socket.userId = userId; socket.name = name;
    let row = await User.findOne({ telegram_id: userId });
    if (!row) {
      const invEnabled = await getSetting('invite_enabled');
      if (invEnabled === '1') {
        const refBonus = await getSetting('invite_referrer_bonus');
        const newBonus = await getSetting('invite_newuser_bonus');
        await User.create({ telegram_id: userId, username: cleanUname, playWallet: 10 });
        socket.emit('init', { userId, game: getPublicGame(), myCartelas: [] });
        socket.emit('maxCartelaUpdate', { max: maxCartela });
        socket.emit('userData', { winWallet: 0, playWallet: parseInt(newBonus) || 10, phone: 'Not set', gamesWon: 0, totalInvite: 0, totalEarning: 0 });
      } else {
        await User.create({ telegram_id: userId, username: cleanUname, playWallet: 10 });
        socket.emit('init', { userId, game: getPublicGame(), myCartelas: [] });
        socket.emit('maxCartelaUpdate', { max: maxCartela });
        socket.emit('userData', { winWallet: 0, playWallet: 10, phone: 'Not set', gamesWon: 0, totalInvite: 0, totalEarning: 0 });
      }
    } else {
      const profUpd = {}; if (cleanUname && cleanUname !== 'user' && (!row.username || row.username === 'user' || row.username === 'User')) profUpd.username = cleanUname; if (!row.referred_by && refId) profUpd.referred_by = refId; if (Object.keys(profUpd).length > 0) await User.updateOne({ telegram_id: userId }, { $set: profUpd });
      if (cleanUname && cleanUname !== 'user' && (!row.username || row.username === 'user' || row.username === 'User')) { await User.updateOne({ telegram_id: userId }, { $set: { username: cleanUname } }); }
      if (row.is_active === 0) {
        socket.emit('error', '⚠️ Your account has been deactivated. Please contact support.');
        return;
      }
      const history = await GameHistory.find({ telegram_id: userId }).sort({ date: -1 }).limit(20).lean();
      const transactions = await Transaction.find({ telegram_id: userId }).sort({ created_at: -1 }).limit(20).lean();
      socket.emit('historyData', { gameHistory: history || [], walletHistory: transactions || [] });

      const prevGames = await Game.find().sort({ created_at: -1 }).limit(4).select('winner_cartelas').lean();
      const prevWinners = prevGames.map(g => g.winner_cartelas).filter(Boolean);
      socket.emit('prevWinnersData', prevWinners);

      if (game.phase === 'lobby' && !game.players.has(userId)) game.players.set(userId, { name, cartelas: [], cards: [] });
      socket.emit('init', { userId, game: getPublicGame(), myCartelas: getPlayerCartelas(userId) });
      socket.emit('maxCartelaUpdate', { max: maxCartela });
      const p = game.players.get(userId);
      if (p && p.cards && p.cards.length > 0) socket.emit('myCards', p.cards);
      if (game.phase === 'lobby' && !game.timer) { startLobbyTimer(); spawnRoboticBots(); }
    }
  });

  socket.on('savePhone', async ({ userId, phone }) => { if (!userId || !phone || String(userId).startsWith('demo_')) return; await User.updateOne({ telegram_id: String(userId) }, { $set: { phone: String(phone) } }); });
  socket.on('savePhone', async ({ userId, phone }) => { if (!userId || !phone || String(userId).startsWith('demo_')) return; await User.updateOne({ telegram_id: String(userId) }, { $set: { phone: String(phone) } }); });
  socket.on('getUserData', async (uid) => {
    const row = await User.findOne({ telegram_id: uid });
    if (row) {
      const w = await GameHistory.countDocuments({ telegram_id: uid, status: 'win' });
      socket.emit('userData', {
        winWallet: Math.max(0, row.winWallet), playWallet: Math.max(0, row.playWallet),
        phone: row.phone, username: row.username,
        gamesWon: w || 0, totalInvite: 0, totalEarning: 0
      });
    }
  });

  socket.on('getHistory', async (uid) => {
    const history = await GameHistory.find({ telegram_id: uid }).sort({ date: -1 }).limit(20).lean();
    const transactions = await Transaction.find({ telegram_id: uid }).sort({ created_at: -1 }).limit(20).lean();
    socket.emit('historyData', { gameHistory: history || [], walletHistory: transactions || [] });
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

  socket.on('depositRequest', async ({ userId, username, amount, txid }) => { if(!userId || String(userId).startsWith('demo_')) return;
    await Transaction.create({ telegram_id: userId, type: 'deposit', amount, txid });
    socket.emit('depositSuccess');
    io.emit('newTransaction', { username, amount, type: 'deposit' });
  });

  socket.on('withdrawRequest', async ({ userId, username, amount, phone }) => { if(!userId || String(userId).startsWith('demo_')) return;
    const row = await User.findOne({ telegram_id: userId });
    if (row && row.winWallet >= amount) {
      await Transaction.create({ telegram_id: userId, type: 'withdraw', amount, phone });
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
    await PromoCode.updateOne({ code: promo.code }, { $inc: { uses: 1 } });
    socket.emit('promoSuccess', `🎉 የ ${promo.amount} Birr ፕሮሞ ኮድ በተሳካ ሁኔታ ተጠቅመዋል!`);
    socket.emit('getUserData', userId);
  });

  socket.on('getActiveBonus', async () => {
    const bonus = await Bonus.findOne({ expires_at: { $gt: new Date() } }).sort({ created_at: -1 }).lean();
    if (bonus) bonus.id = bonus._id.toString();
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
    } catch (e) {
      socket.emit('error', '⚠️ ይህን ቦነስ አስቀድመው ተቀብለዋል!');
    }
  });

  socket.on('pickCartela', async (id) => {
    const userId = socket.userId;
    if ((game.phase !== 'lobby' && game.phase !== 'stopped') || !game.players.has(userId)) return;
    const p = game.players.get(userId);

    if (game.taken.get(id) === userId) {
      game.taken.delete(id);
      p.cartelas = p.cartelas.filter(c => c !== id);
      p.cards = p.cards.filter(c => c.id !== id);
      const walletType = game.cartelaWallet.get(id) || 'play';
      const col = walletType === 'win' ? 'winWallet' : 'playWallet';
      User.updateOne({ telegram_id: userId }, { $inc: { [col]: CONFIG.BET } }).catch(()=>{});
      game.cartelaWallet.delete(id);
      updateDerash();
      io.emit('gameUpdate', getPublicGame());
      socket.emit('myCartelasUpdate', p.cartelas);
      socket.emit('myCards', p.cards);
      io.emit('activePlayersUpdate', { activePlayers: game.taken.size });
      socket.emit('getUserData', userId);
      return;
    }

    if (game.taken.has(id)) return socket.emit('error', 'ይህ ካርቴላ ተይዟል!');

    game.taken.set(id, userId);
    p.cartelas.push(id);
    p.cards.push({ id, grid: generateCard(), color: getRandomColor() });
    game.cartelaWallet.set(id, 'play');
    updateDerash();
    io.emit('gameUpdate', getPublicGame());
    socket.emit('myCartelasUpdate', p.cartelas);
    socket.emit('myCards', p.cards);
    io.emit('activePlayersUpdate', { activePlayers: game.taken.size });

    try {
      const row = await User.findOne({ telegram_id: userId });
      if (row && row.is_active === 0) {
        game.taken.delete(id); p.cartelas = p.cartelas.filter(c => c !== id); p.cards = p.cards.filter(c => c.id !== id); game.cartelaWallet.delete(id);
        updateDerash(); io.emit('gameUpdate', getPublicGame());
        socket.emit('myCartelasUpdate', p.cartelas); socket.emit('myCards', p.cards);
        return socket.emit('error', '⚠️ Your account is deactivated.');
      }
      const playWallet = row ? row.playWallet : 0;
      const winWallet = row ? row.winWallet : 0;
      const permit = row ? row.permit : 0;
      const isAdmin = (userId === ADMIN_ID);

      if ((playWallet + winWallet) < CONFIG.BET && !isAdmin && !permit) {
        game.taken.delete(id); p.cartelas = p.cartelas.filter(c => c !== id); p.cards = p.cards.filter(c => c.id !== id); game.cartelaWallet.delete(id);
        updateDerash(); io.emit('gameUpdate', getPublicGame());
        socket.emit('myCartelasUpdate', p.cartelas); socket.emit('myCards', p.cards);
        return socket.emit('error', '⚠️ Insufficient Fund Please 🙏 Deposit ያድርጉ!');
      }

      const maxAllowed = (isAdmin || permit) ? 9999 : Math.floor((playWallet + winWallet) / 10);
      if (p.cartelas.length > maxAllowed) {
        game.taken.delete(id); p.cartelas = p.cartelas.filter(c => c !== id); p.cards = p.cards.filter(c => c.id !== id); game.cartelaWallet.delete(id);
        updateDerash(); io.emit('gameUpdate', getPublicGame());
        socket.emit('myCartelasUpdate', p.cartelas); socket.emit('myCards', p.cards);
        return socket.emit('error', `⚠️ ቢበዛ ${maxAllowed} ካርቴላ ብቻ መምረጥ ይችላሉ!`);
      }

      const deductFromPlay = playWallet >= CONFIG.BET ? CONFIG.BET : playWallet;
      const deductFromWin = playWallet >= CONFIG.BET ? 0 : (CONFIG.BET - playWallet);
      const walletType = playWallet >= CONFIG.BET ? 'play' : 'win';

      await User.updateOne({ telegram_id: userId }, { $inc: { playWallet: -deductFromPlay, winWallet: -deductFromWin } });
      game.cartelaWallet.set(id, walletType);
      socket.emit('getUserData', userId);
    } catch (err) {
      game.taken.delete(id); p.cartelas = p.cartelas.filter(c => c !== id); p.cards = p.cards.filter(c => c.id !== id); game.cartelaWallet.delete(id);
      updateDerash(); io.emit('gameUpdate', getPublicGame());
      socket.emit('myCartelasUpdate', p.cartelas); socket.emit('myCards', p.cards);
      socket.emit('error', '⚠️ Transaction failed.');
    }
  });
});

const PORT = process.env.APP_PORT || process.env.PORT || 8000;
server.listen(PORT, '0.0.0.0', () => console.log(`🌐 Server running on http://0.0.0.0:${PORT}`));
require('./bot');
