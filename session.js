const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");
const input = require("input"); // በ terminal ላይ ጽሑፍ ለመቀበል

// 👇 እዚህ ጋር ከ my.telegram.org ያገኙትን ያስገቡ
const apiId = 36309981; // የእርስዎ api_id
const apiHash = "8148a8e51e733444173e926d052f45e1";

const stringSession = new StringSession(""); // መጀመሪያ ባዶ ይሁን

(async () => {
  console.log("Loading interactive example...");
  const client = new TelegramClient(stringSession, apiId, apiHash, {
    connectionRetries: 5,
  });
  
  await client.start({
    phoneNumber: async () => await input.text("የስልክ ቁጥርዎን ያስገቡ (+251...): "),
    password: async () => await input.text("የይለፍ ቃል (ካለ): "),
    phoneCode: async () => await input.text("የመጣውን ኮድ (OTP) ያስገቡ: "),
    onError: (err) => console.log(err),
  });
  
  console.log("✅ በተሳካ ሁኔታ ገብተዋል!");
  console.log("ይህን የሚከተለውን ረጅም ጽሑፍ (Session String) ይቅዱትና ወደ .env ፋይልዎ ያስቀምጡት፦\n");
  console.log("=========================================");
  console.log(client.session.save()); 
  console.log("=========================================\n");
  
  await client.disconnect();
  process.exit(0);
})();