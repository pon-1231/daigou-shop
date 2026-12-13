const express = require('express');
const router = express.Router();
const supabase = require('../supabaseClient');

/* 客人層級的特殊備註（例如「不噴香氛」），跟訂單本身的備註是分開的兩件事：
   訂單備註只屬於那一張訂單，客人備註要能跨訂單一直跟著同一個人出現——
   同一個客人之後回購，建新訂單/匯入訂單的畫面都要能看到。用 customer_key
   （跟 records.html 的 customerKey() 同一套取法：帳號/追蹤碼用 "/" 分開，
   只取前半段 trim + 轉小寫）當身分依據，不是訂單 id。 */

router.get('/', async (req, res) => {
  if (!supabase) return res.status(500).json({ error: 'Supabase 尚未設定' });
  const { data, error } = await supabase
    .from('customer_notes')
    .select('customer_key, note, updated_at');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.put('/:key', async (req, res) => {
  if (!supabase) return res.status(500).json({ error: 'Supabase 尚未設定' });
  const key = String(req.params.key || '').trim().toLowerCase();
  if (!key) return res.status(400).json({ error: '缺少客人代號' });
  const note = String((req.body && req.body.note) || '').trim();

  // 清空備註就直接刪掉那一列，不留一堆空白紀錄佔著。
  if (!note) {
    const { error } = await supabase.from('customer_notes').delete().eq('customer_key', key);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ customer_key: key, note: '' });
  }

  const { data, error } = await supabase
    .from('customer_notes')
    .upsert({ customer_key: key, note, updated_at: new Date().toISOString() }, { onConflict: 'customer_key' })
    .select()
    .single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

module.exports = router;
