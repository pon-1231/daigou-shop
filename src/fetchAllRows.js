// Supabase/PostgREST 單次查詢預設上限 1000 筆，資料表長大後沒分頁的查詢會被悄悄截斷
// （不報錯、沒警告），導致聚合/清單漏掉後面的資料。orders、priced_items 都在持續成長，
// 任何「整張表撈出來」的查詢都要走這裡分頁撈完整份，不能直接 await 查詢本身。
// buildQuery 是「回傳一個全新 query builder」的函式（不能傳已經 await 過的 query），
// 因為每一頁都要在同一個查詢上重新呼叫 .range()。
const PAGE_SIZE = 1000;

async function fetchAllRows(buildQuery) {
  let all = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

module.exports = { fetchAllRows, PAGE_SIZE };
