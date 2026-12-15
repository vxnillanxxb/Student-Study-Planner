/* =====================================================================
   Student Study Planner  -  app.js
   Ye EK file saare pages ke liye hai. Har page ke <body> mein
   data-page="..." likha hai, usi se pata chalta hai kaunsa page khula hai.

   FILE KA NAQSHA (kahan kya hai):
     1. DATA      - localStorage mein save/load (browser ki memory)
     2. HELPERS   - chhote kaam ke functions (date, escape, toast)
     3. MODAL     - popup form (Add task, Add subject, Confirm...)
     4. ITEMS     - task/subject ki list ka HTML banana + click handling
     5. PAGES     - har page ka apna function (calendar, study, ...)
     6. START     - sab se neeche: page khulte hi kya chalna hai
   ===================================================================== */
(function () {
  'use strict';

  /* ===================== 1. DATA + AUTH ===================== */
  // Multi-user system (demo, client-side only). Each account's data lives in localStorage.
  // Real production apps would use a server + proper password hashing (bcrypt/argon2).
  const USERS_KEY   = 'ssp_users_v1';   // array of user accounts
  const SESSION_KEY = 'ssp_session_v1'; // { userId }
  const TKEY        = 'ssp_timer_v1';   // timer (per-browser, shared for simplicity)

  const THEMES = {
    classic: { label: 'Classic Grey', color: '#e8e8e8', primary: '#000000' },
    sky:     { label: 'Sky',          color: '#dbe8f2', primary: '#0b3d5c' },
    mint:    { label: 'Mint',         color: '#dcebe0', primary: '#1a4d3a' },
    sand:    { label: 'Sand',         color: '#efe6d6', primary: '#5c3d1a' },
    custom:  { label: 'Custom',       color: '#e8e8e8', primary: '#000000' }
  };
  const TYPE_LABEL = { assignment: 'Assignment', exam: 'Exam', personal: 'Personal' };

  function freshData() {
    return {
      name: '', theme: 'classic',
      primary: '#000000', secondary: '#e8e8e8',
      subjects: [], tasks: [], sessions: []
    };
  }

  // Simple non-cryptographic hash for demo passwords only (NOT secure for real apps)
  function hashPass(p) {
    let h = 5381;
    const s = String(p || '');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h) + s.charCodeAt(i);
    return (h >>> 0).toString(16);
  }

  function getUsers() {
    try {
      const raw = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveUsers(users) {
    try { localStorage.setItem(USERS_KEY, JSON.stringify(users)); } catch (e) {}
  }
  function getSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
  }
  function setSession(userId) {
    try {
      if (userId) localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: String(userId) }));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function loadUserData(user) {
    const d = freshData();
    if (user && user.data && typeof user.data === 'object') {
      for (const k in d) {
        if (user.data[k] !== undefined && typeof user.data[k] === typeof d[k]) d[k] = user.data[k];
      }
    }
    d.name = (user && (user.displayName || user.username)) || '';
    if (!THEMES[d.theme]) d.theme = 'classic';
    if (!/^#[0-9a-fA-F]{6}$/.test(d.primary || '')) d.primary = '#000000';
    if (!/^#[0-9a-fA-F]{6}$/.test(d.secondary || '')) d.secondary = '#e8e8e8';
    return d;
  }

  // Resolve current user (or null)
  function currentUser() {
    const sess = getSession();
    if (!sess || !sess.userId) return null;
    return getUsers().find(u => String(u.id) === String(sess.userId)) || null;
  }

  let state = freshData();  // filled after auth check in START section

  function save() {
    // Persist current user's planner data back into the users list
    try {
      const u = currentUser();
      if (!u) return;
      const users = getUsers();
      const idx = users.findIndex(x => String(x.id) === String(u.id));
      if (idx < 0) return;
      users[idx].data = {
        theme: state.theme,
        primary: state.primary,
        secondary: state.secondary,
        subjects: state.subjects,
        tasks: state.tasks,
        sessions: state.sessions
      };
      if (state.name) users[idx].displayName = state.name;
      saveUsers(users);
    } catch (e) {}
  }

  /* ===================== 2. HELPERS ===================== */
  const $  = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = n => String(n).padStart(2, '0');

  // User ka likha text HTML mein daalne se pehle esc() zaroor lagao (security)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Dates "2026-12-07" (YYYY-MM-DD) ki shakal mein store hoti hain
  const ymd      = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse    = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayStr = () => ymd(new Date());
  const addDays  = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
  const fmtDate  = s => parse(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  function dueText(t) {
    if (!t.due) return 'No date';
    if (t.done) return fmtDate(t.due);
    const n = diffDays(t.due, todayStr());
    const when = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 ? `In ${n} days`
               : `${-n} day${n === -1 ? '' : 's'} overdue`;
    return `${fmtDate(t.due)} (${when})`;
  }
  const isLate = t => !t.done && t.due && t.due < todayStr();

  function cmpTasks(a, b) {                 // pehle adhoore, phir due date ke hisaab se
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
    if (a.due && !b.due) return -1;
    if (!a.due && b.due) return 1;
    return a.title.localeCompare(b.title);
  }
  const subjectName = id => (state.subjects.find(s => s.id === id) || {}).name || '';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function fmtDur(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h) return `${h}h ${pad(m)}m`;
    if (m) return `${m}m`;
    return `${Math.floor(sec)}s`;
  }

  let toastTimer;
  function toast(msg) {                     // neeche chhota sa message
    let t = $('#toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }

  function mixHex(hex, toward, amount) {
    // amount 0..1 toward white (1) or black (0) via toward='#ffffff' or '#000000'
    const n = h => parseInt(h, 16);
    const a = hex.replace('#', '');
    const b = toward.replace('#', '');
    const m = (i) => Math.round(n(a.slice(i, i + 2)) * (1 - amount) + n(b.slice(i, i + 2)) * amount);
    const h = x => x.toString(16).padStart(2, '0');
    return '#' + h(m(0)) + h(m(2)) + h(m(4));
  }

  function prepareTintableIcons() {
  const ICON_DATA = {
    "book.png": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAlgAAAIXCAYAAABAaCBlAABu5ElEQVR42u29Z5Ak13Wt+1Xbmenp8d5hZoCBd4QHQYIOtBKtaERSEinK8Mpc9/f+f/FexIt7474rQ1GiEeUoek8QBD0BEJ6EdzOYAcZ779rV+7H2UeUUenxlVWbl+iIyqru6u7oq8+Q566y9zz41TLvoAxYBlwGXAiuA2UA/MA4cBQ4BB4D9mSN9fxA4HL83AozG30341BpjTNdRA3pi7OgHBoEpwHRgOHPMAmbGMTuemxKvcQzYC2wEngOeBbYCYz697bmAJn/mALcAbwduBJbFTdIH9AL1EEtjcRyL43CIrv3AnrhR9gK7gR3Aznj+QPzuEeB4iC8LL2OMKQc9IaKmANNCJM0G5gMLgQXx/ax4TEJqWhyDwEAcaVwhxpXRGEc2Ag8BPwQeAHb5tFtglZ0LgPcBHwYuB4bO8u/rIZYmMjfLSNww+5oE11ZgG7A9ntsTv3MoI7zqviTGGNMxkpCaTsN1SkJqKbAERTvmx89mhIjqz4in5G6dLYeA54GvAV8FXvCYYIFVVpYBHwd+D7gwbo5WUc+IryS8jiIX6yByvXaF2NoSx84QYrsywmsk/t43mTHGtG5s7UXO0lAIqbnAPORGLY1jYTw3K4TUUIivJKR6cxinx2I8+Drw6RBcjnhYYJWKWcBHgf8MXNyhc50VXodRKHFP3FybkGX8chw74ucpx8uCyxhjzpx+5DTNRA7UChTBWBZiahENR2o6MDX+Jg8RdSZsBT4L/G18bVpMn09BLvQC16Ow4IUdFLJpBjQlbmxCOI2hkOFRFGLcNong2oScrv3IFRv3ZTXGGEDhuWkhluaGgFoBrAJWxtcLY6I9hUZuVJFMjUUofeUJ4JsxsTYWWIVnAfBW4MoCnuNazJr6kR09D1iNnK5jKGy4F4UWNwMvxrEpnttFI7RoW9kYUwUx1Y9cpzkhTJbG5PlC5FAtip81h/iKHiW6ELgDJb2/5EttgVUG1gCvjtlNvcA3WS3TDvqQZT0bWB7iaRSFFveh/K2NwFqUGLkubshdyAmzw2WM6SZRNYQSzVcCF0W/vjrE1XzkTqXV4D0l/Iw1lCN2PUpjscCywCo8vcAVcVPWKGcuUz06jME45iDr+7oQU/tRWHFdCK61KFFyY4ixI9jdMsaUS1BNy0ww16B6hZdG37cgJsyDTO5MFXkifTqWxpj1C5Q6YiywCssUlNg4nJkllHFmM9lzKbQ4I27Kq0NM7UXhxPWomN0zwAYUUtyLQo9OmjfGFKmPm4JcqEUhoq7MCKrF8bOUiF47g9crK0PImZtqgWWBVXSS4zNQgRlfcrhmI8fuJpSftQPlbD0PPIWqB2+I549YbBljOiSqpoWgugi4BO2ssQblUS2gEfKr0gr7AZSLOxVFIIwFVmHpj4baU7HPnRVcc6Pzui1u2K0htp4MwfVcPHcI524ZY/KjF0UTloSYuhK4CuUcLUQlFQaodsmiHhpOnbHAKvwsqQ/XGEs5DWnGeAXwZhQ2TM7WEyhhfgsKJXqZsDHmfBlArvrSEFXXoV00VqPk9CG6P8JwLmNWr0+FBVYZGmsZlue2W2xNiWMusuRfh0KGG4CngV+j3K2NIbZGfdqMMWcxlqWSM1cA19DIp5obosrj3an76B6fBgusMggsN9RTn58BlKc2B4USX4PKQKwHHovjSVR/6wAOIxpjXkkvcqouQmG/VwHXhqiajUN/Zztm+VxZYJWisZqzO1/T41gO3IA2ql4L/CbE1tNoleI+HEY0psqk8N/yEFPXhbhaGc9XMf/VWGBVbjZgzq09zohjGXAjCiO+QCOM+GSIrf3Y2TKmCvQit/sCFP57VYiq1TRWvzl/yFhgVUhk2ck6P/pRHZpZaDuH16Hips8BDwMPofIPm1GdLWNMdzElJlpXoxIwN6Nw4Nz4mftYY4FVUYFlWkOqKj89hNaK6Gg3I1frERRKfJ7Gtj3GmPKKqoVo9d/1NFYALoo+IC0gci09Y4FlcWVaeD5Tgvw8GrW2Xge8DDyOXK1H0J5a+/B2PcaU5R6fFROo64Fb0SrAZahO1WRlb9zP5jOZNRZYFlnmP7a6WIK2tbgWeBsKG/4KuA+VfdgKjPl0GVPI8WcJyqt6DfBaVMKlCjthGAsscx6Dv0VW+8XW8uiwrwfeiUKH96Lk+A0oMd6uljGdo4dGaYXrgVejHKsVqOK6FwgZCyxz2gE/D+pt+B9lP+99KHw4BxUafCOqGv8gcraeQjW3XMjUmPbRj3KrrkZO1S0oxJ/cKvdnncchQgusUgzyeXQWE6jC+Q6U6DkLVSfuj++9TPmV12Eaqo+zLDr0dwL3A78AHsUrEI3Jm+Qs34C2yro57sfp2K06XX8/hur+HQMOhwCaG+eu1WOMBa4FVmkG9jwYCWHwxfh6MVpZMz9uunlxzIobcEqIrz53ZK9wtd6ECpj+HLlaL6KNpz2DM6Y1DMe9ditaiHItCt9P8al5hZAaAY6HiEqT6B2oLM1OtDp6d0yoPwq8Iaex2yLLAquyjKME7jtDDAwAg9FhDYWwmgssCOG1NI7FIcLmIEcnFeWrouhKVeMvQdtp3IpWH/4SJcU/Gx2c87SMOXt6Y5KXTVq/IvolJ62rXxkFjqB80F0hojaglc9bQljtin7oAHKvRqL/n4WKrL7GY7cFlmk9WYdlJI6DMctJ9CDnalrMImeHyFqFlkGvCuE1Hy2Bnhad32R7UdW7dFaTNp++IM7FzSGufg78DHgiZowWWsacmbBagGpWvRm4DSWxD1Pt1IVx5EwdoOFIbUI7UzwbX+8OsXU4+vNTueijIbjstFtgVZpaTq95JtvwTMRNfTxmQS+jcFhviKlZyKpfjVbuLI9jKUpCnYFcrj6qYRn3xeAwDyXgvg24B7gb5WnttNAy5qT3zlJUZf0taEXgBchRryLJndqF3KiN0f++iHageBnV5zvMuS2yqeU4vuT5uhZYpusb6jhyuw7Gjf8oCjEOIQt/MUoIX41crgtCcM2M3xnIiLtal16zWTELXwPcjvKzfobKPGzCG00bA3J/VyHn941oz9DlVGej5XpmInswJrIb0W4Sa1G4byNyrLJhvlb0UXXycbAsriywKi2uWn1jjcZxCNiOtp3pQzlKc1Ee1wrgYpSsujqem0V3Olzps/RmhFZKiL8POVr3x8zUJR5MFekPYfUGFAq8MfqEquRXpf5yVwioZ1E6wTq0Inl7CKo8+4c83XSLLAusygqsdjCGLOx90Wk8gMKKc9DS6otCdFwU4msxyvEa7MK2VEPO3WXI2UuO1p2oeOkW5AoaUwVhtRKtBvztEFbz4/luZgyF83aGoFqfEVVrUf7UQdq7U4RFkAWWyenGaneF+LGYkR1A+QOP0AgpLg2hdQlyuVaiXKbhEFzdVM1+anzWpaiez73I0Xo4hNZxN0/ThaSFILeh3MQbY1LVjYVB69HfHQP2hKB6DoX9XkB5VFtDcB2l+/IyLdwssCrfWDt5E0xEx3IUWeTPofIGM1DS/KoQW9cAl0dHPDM66VqXXNNp8dlWoSXo9wA/QKHDbdjRMt1BL3KoXw+8A+VaLe7S8WI8RNMO5Er9BpVuWRsiaw/Fyr3Mc2xx4VcLrFIMxFVZ5TGKbPLdwJPAj1HoYCWqf3MVCikuR6v0pnVBm6sjR+uS+Fy3IkfrLhRC3I5XHZpy0oNc2tuBd4WwWkIjFNgNZVvqyHHej/Km1oWoehSFALeiPCvfw8YCq6CdVB4zgaKH3OoxEzyMVtE8SKMG18XI2boChdoWolBjGRPls0ulh5CjtRJtxfNT4PvRYe9yJ21K1KYXonIL70bu7HIaof6iTvDOlHEU+tuNQn3PIJfqKZT6sJvGVjRVNgUcJrTAKlWDrSp1VA/mSMwSH0MOzzKUNH4Vqjl1KcrbGqK8BQmT0LoK5avcGp/1e8jVO+zbwRSYIZRX+C5Uy2oV3VHHqo7SGXajPKpfo+T0p2MCuB+XXfGYZYFVOnpwIbhmmkOJP4gZ8qXA9Wj7h4tQeHFaScVWDeWc3YhKWtwcIuvHKJ/DifCmSAygMPdvA78VE4QZXSCqUpL6uhBVD9BwqvbjKujGAst08QxjnEYpiGdRIc9l0dlfj0KJFyNnq4wJ8jWUb/YG5NbdBnwXJcRvwjW0TOf7/BXRPt8dE4G5lHtLm5GYvKUk9YdjIrcpxNaYL/tphakdLAssi6wu+zyjNHaLfwr4SXT+1yAn6FUoZDGD8i0N76eR3H9VCKzvxIx6p2fSpgMsRBsFvzuE/1KUZ1VGxlANqpeRU/UQKiOzPiZvDv9Vd1yxwOry2UCd/Fbc1Lr0nI2gpdI7Yhb6PRohxFtCpCxBlebLdA6m0ihWeh1Kgv8WygfxIGDawWBMVn4HhQMvpLzV14+hlbpPotW7D6Kk9e24TIrHFQssN1TfBGc0O90WnebDKMR2CXK1bkIhxIWUK4Q4FbgWuVrXA99Eqw434BCGyYdelNv4VuRaXYtW9patHxlFLvc65FTdhxzvjaikgjEWWBWhh/w246zaLKMeHehz0bneg5ygG5GrdS0KKc6IwaTo56cX5Za9KUTiDcjNegDlijhsaFrFXBQG/B1UMHQx5draJq0C3IRCgMmtWodCgJ6UtH7ccqFRC6zCU6VCo+1kLETIHhRe+y4q9fAaVBrhshhUyjCIDIazsISGm/UdtITcSfDmfEX8lcB747gYOb1l4lAIqV+gRTAPoQKgFlXGAquDwqaXhpNxMqFTy+H/ZmcAi1CpAZMfo6i+1rbofL+N3KDbUK7JUlTLp+gzsmnIhVsW7/vrMaBsxUVKzdk7EEuQO/q+mHTMoTyrA1MO5lNoC657UW7VTt8LbWEo2s/Lcb5THvG5jof1zPf1k/w8+3z6fiKEdFe4+d0gsIZD1CxBdZSGw8VoFlpZwTWZ+DqdGKs1dWbZr/vDleiLwXIlTnBvB+MoN2MXcrXuRonkr0O5WqtR+LDIQqsX5ZO9HeWZXQt8AxVndZFSc6ZC/Trggyjf6gLKszrwCAoDPopyEh9A1dYP+rK2leXAx0OYHw/BO54Rt5MJrtokj5M91yykmOQ1x2PifCAmzhtDcJc6x67MAmsKWmV2ezgXq1CIaJAT48lnKqbORFxN9jppk8z0dS/5lhSwyDp5R/08Ci38DJV6eCPa9uMSYFbBhdZUtJXQ8njvXwLuBLb40ppTsBCtDPxITCqGS/K+D6G6VfehYrwPxsDqMGD7SbX73h0iJzlJZ+pknU20qNnNqmeeH0N5dzujH38AhYmfi+ctsNrUGJYCd0SDuC46mT7yraJ+NtRz/Ozm1IxHR72DxgrE2+O4KkR4kZeoz0BJyatQLs1XUdkKu1kmy3TkdqbSCyspfv7hKEpQfyoGzl+gcgsOAxZjXC1Caks92vK1MTl+E3L0f4TSQkoVOixj9d6VwEeBP0VViOcUTFzlJYTGUSG9n6FaMOb0N+pRZDU/FsemeH4ackB7C3xfzkaJ+6viuR1Ue0Nac+IE83eAPwfegdIjityXp7IrvwL+GfhsTHyecZs+KwZDdNycg5gu0thZizF9RvR/F0f73oS2O7LAyon5wIeBP0ThwbJV97bA6gzHUajtMbTk++U4n1Pj6MuIsiJ1NFNiQnFltP19aEsQh1GqO8DeAPxZ9IHXxGShqH3gWLgOvwQ+D/w9ypN8Ce/NWTSBVdTJRF/0fauiPb1AifKyyiSwpgBvAz4ZM/uqlZiwwGpNh78DJcQ/jLbVOBpta2p0WrUC3qNzUH7W6mgHWyhpToI5r8nlu4D/gjZoXkRxcwqPxyTmR8DngM+gBHbnWJ2/wLq9QgIrK7RmolpuW1DuXinK2fSV6ASvAt4Z4qrf95o5D46hxMmXUB7IjcCbgVejwqVTC9j+Z6Ck/SVoq5NvoBCL62Z1N33IwfxQ9H8XUdwVgsdRSP5e4IeohMrL2K0yrZloXojyrh+PSXK9DDdvWZR72ibFNaZMK4XWWrRdzX1oNeo7UJX4ZQUcyAZp7Mm4BviXGMy8pL07GQrH4hMo2XcWxQwHjqLabfejgrm/QKFB7w2Y34SrikxBIfLr0YrxwkdyyiKwZsVJXUxjaWetgjeVVxHmwxhys7aE0HotWpl1S4iZIjmmPShc9F7k6v5bDGobcbJwN7EceA9a0HM1xXNVCQG1AyWvfxeFATfhMKDJj7kxyfyeBVbrSEluUyqu4E3+M/ENKFfkYeRovRW5p2kvt6K0vWkxm1uIrPMvoSR+5+eVm0FUeubDKNdqWQH76XEaG7HfiZLY17ntmTYwJbTAghD3FlgtYA4qhNbr9mXawDGU35Q2mH5TDHbXxQyqKO1wIMTVx9Bqwy+Ei3DAl7CUzAxB/zGUDzirYO+vjlayPo62p/oBCrGP+NKZNtEbk92FqIaaBVYLSMvp7VyZdjICPIsSde+Jwe8daHn8zAK1xzlohe0S5Hh8G4UMTXlYgba6+X0aJWiKxOEY0L6HwoHP4+K3pv30oCK708vwZssisPrjvVZZYJ3r5pvm/DmCwm8voXyTtwNvQQXwirKp9FSUpzgb5e98CVXMtrtQ/L7tGuD30Aqp5RTLqT+GwuZ3A99CpWL2+bKZDjJAI13IAqtFqtXhQdNp9qF8k6fR6r13ofDhBQW5l/pC9H0i3tPnUdL+IV+6QjINrRL8E+ANIY6LxHa0IvAr0e63+ZKZAtBLSUo1lUlgOTxoisJulH/yBHK03ouK/xUlTzAVpVyCtiX5XrxnUxzmxDX6Y5TbV5RVgnW0HckTwNeA7wMv4pILplh6oKcMb7RMhUYtsBwiLBLjKDfrS2j7nXeg0g5Xo/yATrfXacCtwDBacfM1GlsEmc7OvlcCv4uKh15aoNn4URRW/gEq/fE0dj9NMfVAKSJafb5Wxpz3oJTysx4C3o/ys5YVYODsD8E3C626+WeUqDzhy9axmff1KIT7rrgmRZiJT6AacD9E4cAHgL2+XKbAAqsU9PmklgonuheXfcBP0BY8j4TQugltcdPJQbQX1Y35GApLfRbVL3Lye3sZBF6DNmp+c7SLInA42sOX0OpArz411gIVE1gOEZoyMBED1L8hV+tdaP+4i+nsqpc6yg97bzz+A/BzvMVOu5iBymj8J1S0tghLzMfQZuc/AL6Mwtwuu2DKQGkWvZVFYPVSkqQ2Y2KgeigGsMdRfaPbUZHSTrTjNDmZBdwRj3ORY+Hk93yZB7wPrRS8ms7Xt0rFQn8VwuputDrQYWNTFpyDlYNitcAyZaIO7AS+jpKF34ccpEvo3IqxGkp+vw0VSp0Zg6yX3+fDQlTf6o/iune6DxtFlde/AXwV5eON+jKVsm+pMl3lYNVQsmxvHNlwXfNj89ec4vnaGSjUdCKXkl+IpX6eDflsPpepHmMxkG1BuVkfRC7S4g62lV7gCuAvUV7Wv8XAaxejdUL2IuAPgI+gmmSdFle7UFj434GfxffGTDbW1U4y9tXP4T7Io48bQDsfrERFoMcz7612lu+3fornm382Ec9NxMTktJOTUwmsKTEIrEDVhefGc3006lLVmr6uZRTmyU5y7SQ/qzUNAINx1NBS5lk5NKgxFCLZhpJ+xzInsT7JSa6fRFAlITiAahAtiq9rOd4EplzsAe4KIfNsCK3kZtU7ILb60D6Gf4RyhP4RrzBs1ez6KrRS8HdQLbJOCOnUpo5Fm/s6KtXxLF7gYF7ZVkZQYdldIRwmJhkLJzJjUP0kY1IyRvrCGFkcBk0r74HpaDeNhaiMyEiTyGoWiScTXfWMcGr+2cQkn3MiNMLROE8bUOmbbZxko/O+k3QQK1DOyBtiprsIhRay4qpZMJ2Ji3UmDk9WpE32dStnmXuj0/kuSvgdm6QRnU5gpdfqCwF6G8q3uMD3rWliDK0y/JsY6D4e99msDr2fGion8QeoXtanUHK+a2Wdu7i6DjmD70TuIB28tgdRJfYvoBIM+32JzEnYDPw9cH9GsDSPgROnEFbZe6AnJo7vRHtrLmrxe+0HrgQuaxKBZ6MzTmdcnOzzJffqELAV1Y37CdrpYOPpJqhTQ1R9KgaCw6dwdbrhWIss/Fba968BHszhnB0D/mcHB2PT+k7ieuD/Qjlaxzp4H0zEjOyfY4Iw6Mtz1gwCr0e5TXs73K+lXKv/hVYtDvjydAXDwP8T43Kr7/9fATe0WOB/GHihS7VDPUToIbTx+adDO007mYM1Be2r9skQCTPp/nyiiRjYWhkWOYoTR83pGQUeRRbz8+Ei3dJ8g7bR7ZiLykr0R2dxj9vxGTMAvA74i+hDhzr4Xo6iulb/jLa52YJTC8yZjYVjLXy9JPS7OeWgJ+71NShcuRz4O+QWH8sKrL7o3P8ShSymVqRRJRXaSsajoXYir8aUr/3tBL6IKsF/AtVLmt+h9zMDbfczJdrufZwkt8D8B4PAG4H/Fn1nJ+ud7UJ5fp9Dm5Ef9+Xpyj4jL4E1nsN7rcoYOCP6gX4Uir8PGE0CaxVaTnxbhcRVagCtVtjj5JPD4iru3csIcoy2As8AHwAupzOhuunIhekPsfBzXIDyZAyhquz/FW323SlxNRrt5stoq5sXW+xGmO5nIofxZZxqLZoZRPu//kH05c/3xZO3h/oacjtrSUPNs1FZZHUnKQH+74B1aGub22Jm1O5Z4BDKJ+gJofVDFHoyJ56jd6Lq7LfSuTynIyh/5rPIvdrjS2MKMoGvoikwFFrqXuClPpTh/zq0pNIhrdY0Ki91N+fKXuCbaAnwJ4B3o/h+O+/NGnKyXxcTsJ4QWXayxDAqGvsXwLUdEld1VGLmTrT10YM4JGjOb8zy5L01LEWm1Y9TLZzLopNw3lCxVbtvgGowEgPmLmQ1fxglUra7WOVU4NU0atvchVbNVJkZwHtQWPAq5PC1mwkUBvwy8E9okYT7BnM+Eyq3n9aN0f2hqVb10ciAp6LiKq9ioG6w5nx5EYUMt6CaWdfS/lWGAyi/6M/j+ztRWKqKDIe4+gu0r2C7t+tI5Vp+g2pbfQtvc+QJfOte02NW6/TEQuDCVG11asUbbNFvAFNdtgP/iso5/AmK789uc4cxiJwsUEL1XVQvHDUFrbD8C+BVtHcf1xRZ2A/8GBWEvBeHbE21xtYyMQQs6UOrhvrcFowpLEdQDtR2VHH5AzFDamfIcEqIrPEQVz+rkMiaArwFlbF5FQoBtDudYgdaIfgZVG3fkzhjiksfMNyHQgA9FT0JeXSQeSYLulOt9mzwceD/Q2Ghj6C9DNuZA5RE1vG4d35G99fJmopKMfwXVHm/L8e+YzLG0arSLyIn80X3AyancavVi7Oq3E5rQH8frd+I0bS3AzbV6gRfRFtZ7QT+uGnQbwdpGXLaIPaXdG/F9360/c1fot0tBjtwvZ9CrtUX0aIHY/KcxJnWjf+9k23ebM6/kbqhmjzZB/w7qnn0l2gXhqltbN/TUJ2stGtB2iC2mxhAS63/W0ZctTMsOIK2UvprtBm9N2o2FkElE1kWWMaUk0PAD4ADaIXfG2lPUdL0+snJGo1O/366x8nqR6HQ/8yJu1vU2nhtf46cyp/j0himxCKjyh++z+Iql8+f1zn17MVkOQL8JAbgI8Bvo03a23XfzEB7Jx6L9/CbLmmjVwJ/CtxB+8tiHESbNP81qtA+7mZu2nQ/22ixwLK6NibDBCpK+v+iZfvvA+a2qW3XUW2ot6OtdP438GyJRVYNuBg5gm8NcdXOsOBu4OvA3wJPWFwZU36BVWWhYdVuukVkPQ78rxBZ70f17XracP8Qgu49yEX7FKosXkZWo1pj76JRa6xdQnULqsz+aVyZ3XTXGFtZnH9lTHdQR5tF/zWq8r2pzZ3oAuCDwEeBxSU8fwuB3wM+FJ+lXcIKVNvsH4G/imtocWW6QQxVfgseC6xy5WAZczpeRC7IZ9GG0e0KM9WBJag+14eAOSU6Z7OA3w1xuKyN/3cC2IjKMHwaWO/ma85QlLd6vKqV5L1aYE3SidTP4wLlWfbAQsh0I5ti0P4UckTamcuzEvgE2lZmuATnahh4L6optqrN4uoFlG/1mRBaxnSb2VBl4ZpbDlYd5WNsRMXxRjlxE+T6aS5sDW2k2hvvcTmwiHw2V7XIMt3IFhQqPAZ8ElV9z3Nz4nQf9QKXAn+EkrZ/RHFrZA2gKu2fBC6jfTtaTITw/TQqILrDzdV0eLwq0zg4EbpiS/Rvo02TyPppvu6Jow+YF/oilzqCeVWArgNPAn+DVsOMxkmpTSKwTnZhk8AaRGGHj9O+JegWbaYbSBtFT6BNitfkLLJS2+8HbkZO1nZUMLOI4YKbQlxd14bzkhhHztVfAV9CxWKNOZuxtepj1mHgG8A/o9XLSV9kz1H9NOcuCaxrgf8ej6USWFuB+9A+WufLVcgRm+n7y5izYjdySSZQbacraU9qwBS0zcxWVAx1bYFEVg24PMTVrbRvP8e09c3fohWDe908jTlrRpCBc2+LXmtnXm80r462RsOGawXNCtUYc3Yi60vA3wPPtPFemgO8G/gwSoAvCsuRu/Y22pcnNoFqhH3K4sqc59haFuolOZ95LRzILeeg1uIT7GXLxpy/yPp34O+Qq9yOe6oWYub3QmjNLsB5mIXqhH0Q5V+0a6B5EaVMfMniypiWTFha9Tq59YU9Ob54K9/4BHawjDlf9tBwsl5o4z21CuVQvo32bUo9GYPAO0LwtctRm0Dh0U9ZXBnTsglLq5y8sThyE1h5zl5bfVLzuljGVIVdKPH9C6hOVjvafx9wTYism8kv9/NU9Mb//jhwBe1ZMVgHXo5z/W/IRTTGFE+w5dIPtmsrjaKJNWOqzDZUOfwLqIp4OxgAbgP+ELioA595Dap1dWu8l3ad5y8An4+vjamacCm6tsiVnhxPbBn2+bN7ZarKFuBzIbQ2tulemIY2Uf4QqmvXLhahRPu3AdPb1K9sCWH12fjamCJTtn15ay2+X3MTWPWKnUyLLGPEphBZXyPHpcpN9/EClGT+FlTKIW9S3tUHgPltOq+7ga/iCu3GlEEP5KYv8lxF2Oq4poWQMa1nPfAPwPdRrbl2dI6XAL+PCn3mmY/Vi0KCv49ChO3gKPA9tJDAewsaU2HK4mDlSZk+v3PRTB48g8o3/BBVSc6bbKX3S3Js1xejvKsbaE9i/RHgLlRI9Bk3K2MssPISLXavjCnPJONR4H8Dv0QuTN5MRxtC55WPtQCFBd8CDLXh8xwH7olz+CguK2OMBVYbOm6LLGOKzyjaeuJvgIfQnnl5rwKaB/wOcAetXdmXNnF+P8q7ytv5rQO/jnN3LznW1TGVx1GMcuiBOuRnm9fcEIwpHWPAT1C189nAZeQfWlsDfBR4HniwBR1nDXgVKiZ6cZs60ueATwM/srgyFlkm9Q0pBysPNVgG96qOnTFjshwB7kSJ72vJP9TVD9wI/C6wogWvtyIE201oBWHe4iotEvge7VkkYIwpiQbIK8m9XqaTYIw5gbRv4VdplG/I8/6bjfYqfDvnt/nytHiNd5Hvvof1zHn6MvAvtKfMhTFlFDB5UOlCo6bCjcp0BTvR9i4/REnvebe9C4CPoNWFPed4b9yEnLDlbbgPj6MVg/8M7HBzMcYisKwCyw6WMe3nBeCfUG7USM6CpQflTn0YbQ59LgLtQ8C18Vp5CsJR4AG0Dc4LbibGmJMJLAsXY8xkjKFVcZ8D1rWhr5iOttJ5J2e3pc004LdReHBGG87LOlSl/Z4QW8a0izJFMeoleY+ldLDqJTgJdsaMOTVHgW+hPKN27Km3GIX5Xs2ZrWDsQdXaPwwsa8MAtDXOxXdoT70wY0xJRWaeqwirqIaN6Ub2A19ESe9729AnXY3ysS48g99fFYLsGrQ1Tp4cDLH578A+NwtjzOk6szJgcVUy5W66jg0oH+vnwLGc/9dUVIH9tzh1Ffa0arAd1dpTIdYv4D0GjekmKp/kbozpfCf0OPBZ4AlU6T1PFqEq7zec4nduiN9ZlvN7mQCeRfWuvA2OMZ2nVWZDruZNWbbKsYNlTOcZA36GwoV552PVUKjwQ8CSSX6+FOVdXdeGfmwr8K/Aj8l3NaUxpovIaxVhzcLImK7kEErwvhs4nPP/mo5CgG9FYcPEtMzzwzm/hyOoFtg3UC6aMcacscAqC1UXa86/MkVhHSqw+Sj5hwovQEnsl2Seuxz4INoWJ6/7oo5CgY/ielfGmC4XWMaY4kx2HgQ+T/77FdbQXoXvQm7VdOAdKP+qN+fPuD4+40Oe4BljzpY+n4JSUcNOlikGR9AGxxcBfwwsCBGSR/ucFQLreZQH9s54Lo//l15zN/A14Pt4E2djun3CaIFljCkUO4AvAVcgV6k/x4nFFcD/QG7ZJTlONGo0SjL8C7DNl9kUbJJtSkJeAqvVxUttzxtTTJ4JkbUGuCzHAWAQ5V61w8VdG5/pGV9eY7qaXLVFn0+EMeY8GAV+AlwFLATm5CSAauRfqR1Uof3bqBzFmC+vMeZccZK7MeZ82YHqRN0DHC/x5xgB7kd1vrb7shpjiiyw7DoZ0/3UgefQHn1rS3jfp/f7YgjFZ9x3GWOKLrAs1IypBmPAT1EB0oMle++1eM934WrtxpgSCKy8lmwbY4rJduBbwGOUa7++CbTP4jfQtjjGFHkyUCvRe7XAMsaYFvEo8BVgU4ne8w7gq/HejamqcKsquUXILLCMMa3kEPBdFGo7VIL3exStGPxuSd6vMaYkWGB5lmFMq2eDG5CL9QLFzZ9MtfrWo5pX63CupzFl6mcssIwxlez8HkBJ4/sLPFk5DPwQlZewuDLGWGAZYwrPXhR2exQYL6gIfAIVFd3ty2WMqarA8uzSmHJRR6sJ7wT2FFgAPuL+xRhTZYFljCkfh0Jg3Y+21CkK48CDyL064MtkjCmbwKrhDZ/zOKfGlIkXUH2pjQW5h+uohMRXged9eYwxZRRYxhgzgko23ItKInSa4yip/S5csd0YU2KBZcfFGLMZuVgvFuC9vAR8Hdjiy2KMKbPAKjoWgMbkzzjKw/opnXWxRuI93E+5tvIxph1jYZnGwzKkDNWqLrCc12VMe9gOfB/lPXVK3KxDKwe3+XIYY/LGOVjGmHYwATyECnt2Ykuaw8CPUAFUu1emrOTlMqWdDYwFVksbq8OExrSH3cAPaL+LVQfWAt/BRUWN8VjYJiHsQqNW7ca0k0fQqsJ9bfyfB+N/PuT73RjTLhwiNMa0k/3A94Cn2zjBeRb4VptFnTHGAisXymQ32hY1pr08gfKhDrTh/ksbOj/u026M6QaBZYwxJ2M/8DPgOfLdCHoCuVc/iv9pjDEWWGZS7LaZbqCOXKyfk29drFS1/Qmce2WMscAyFlmmAuxDeVgHc/wfh4FncO6VMcYCyyLImIowEQIoz/0AR0LAue6VMR4L2/7ZLbCMMd2MQ4PGmI5ggWWM6eTs1m6vMaZrBVZeHZw7z9afT2MssIwxpiQCyxa6McYTE2OM+4gWCyx3QMaYTk3w8u5/PIE0xnRkAuYcLGNM13ZwxhjTqQmYBZYxplPCqh3ulR0sY0xHsMAyxhhjjLHAMsZ0Ec7BMsZ0Zf9jgWWM6WZxZYFljOkIZRFYtZK9rjHGGGMssCyyjDFtxc6SMd1N5cfWnpKcXFv9xlhkWcQZYyywrISNMRUQccYY33ulFlgWWca4AzbGGAssY4wxxhgLLGOM6S6cu2mMscAyxlRWBBljjAWWMcZYXBljjAWWMcYizhhjLLCMMcYYYyywjDHm3LDDZIyxwDpLXLfKGGNxZYyxwDLGGGOMMRZYVcOuoDFnjutgGWMssM5AWFhceLAwFkDGGFOKMdUOVrmwyDTGGGNKgAWWMcYzVGNMFcnVtLDAMsYYY4zJSWA59OTZuDHGGGNaLLA8cJcDC2FjPCkxxpRIYBkPFsZ0W3v2/WKMscAyxhhjjLHAMp3AIUJjjDGmNbgOFi5I2JbGYIzva2OMqZbAsnNjjDHGkxJjgVUikWXxZowxxpjKCixjjDHGlIdKO2492HI0xhhjjGm5wCqLCrYQ9IzAGPcbxpSHWpXfX54Cyx2bMcYYYyqJVxEaY4wxJg/qVX5/Pb5IxhhjjMdCU02BVfMNYIwxxngstMDyhTLGGGOMBZYxxhhjjLHAMsYYY0zVKEVUywLLGGOMMcYCyxhjumuma4yxwHIHbIwxxhhjgWUxaIzvF2Pcpo0FlvGNZYwxxlhgGWOMMcYYCyxjjDGmjDiaYYFljDEeiIwxFljGGGOM8YTBFFxguTG0ngmfV2OMscgy1RZYxhhjjDEWWMYYY4wxxgKriNTjqPlUGGOMqfBYaIFljDHGGAsiY4FljDHGGAvBwr5PCyxjjDHGmBZjgWWMMcYYk4PAKoPdVi/paxtjjDGmogLLGGO6FU+gjDEWWMYYY4wxFlieiRpjjDEeB02pBZYxxhhjLNwssFqMK6P7JjDGGGNKMRaWRWBZXBljjDGmNJRFYNm5McYYY4wFloWRMcYYYyywio/FmjHGmKpS9zhogWWMMcYYY4FlSjWDMcYYY4wFljHGGGOMBZYxxhhjjLHAMsYYY4yxwDLGGGOMscAyxhhjjDEWWMYYY4wxFljGmEpRI999Rl3WxBhjgWWMMcYYY4FljDHGmG7Abq8FljHGGGOMBZYxxhhjjAWWMcYYY4yxwKoKjpEbY4wxrRsP63mOrT2+SKURLjXfU8YYY0xLx8PcxlY7WNVT7MYYY4zJGQssY0y3zESNMdWgFIZD1QVW3pWkjTHGGFPBCZ4dLGOMMcYYCyxjjDGmstRL9roWWMYYY4wxxgLLGGOMqRrOG7bAMsYYY4yxwDLGmG6aiXumb4zpqMByJ2SMMcaYKuKtcowxxhhjWoy3yjHGGGOMKQsWWMYYY4ypKg4RGmOMMca0mFKGCL3PnzHGGGMqSZ4Cq45L7xtjjDGtwIaFBdYJjcENwhhjjDl/bFhYYBljjDGmxeRpWlRZvJUyyd0hQmOMMaYc4s2fvUQCq5Vq20LNGGOMMaWhLCFC53IZY9x3GGMssHCI0BhjjDEWWLnMHD17NMYYY4wFVguxg2WMMcYUH4/VrafmMg0lulg+BcYYY0w5xKUFlhuBMcYYYyywKosdLNONbbrme8YYY4FVrM7TGGOMMZ6MVE5gOcndGGOMKT4eq0smsIwxxhhjLLBywLajMcYYYyywWoxtR2OMMcZYYLUYO1jGGGOMscAyxhhjjDHFFlgOERpjjDHGAssYY4wxhcRpNxZYpWoMtZxez+6dMcYYY4GVC/WCvY5nL8YYY4wpvcAyxhhjjKmkwCrDnoF2bowxxhhTKoFVhj0DHSI0pvvwhvDGnN394nuxZALLJ9YY40HJmOpSBqOllALLGGOMMcZYYBljjDHGVFdg2Z43xhhjjAWWMcYYY0yBKYV5Y4FljDHGVFtYeLGbBZYxxoOFMabFeBVhhQWW1bUxxhhjKIsYtINljDHGVBubGBZYxhhjjCmJaLPAKgGODRtjjDHlIc9x26sIrYSNMcaYSpLnuF0G06VWJgfLLpYxxhhTnnG70tjBMsZ4Bm2MMRUVWMYYY4zxBMcCq8U4PGhMd3bAdpmMMV0pBB0idAdvjDHGVFUU5WbgOERod8wYY4zxuF1RgVX5ehrGGGOMKc+4bQfLGGOMMcYCqxTK2q6YMZ7pGmMssIwxxhhjPAmzwCo2Tpw3pos7TmOMscAyxhhjjLHAajt2m4wxxhhjgWWMMcYYY4FVbJynYYwxxhgLLGOM8QTKGFNVgeWOzRjjPsIYY4FljDHGGGNaI7A8izTGGGOqS60kr1k6gWWMMcYYYyywjDHGGGMssIwxxhhjLLAKhvPEhKvOG2OMMRZYxuLKGGOMscAyxph2YnfaGGOBZYwxxhjjCZQFljHGGGOMBZYxxhhjJqVW0tduJaXJR7bAMsYYY4zJQWA5ydQYY4wxZaEULpYdLGNMt+LJozG+tzsqsFxfyRjjTtIYY1ossIwxxhhjykJpQoSeRRpjjDHGtFhgGWOMMcYYC6zK4nw5Y9zHGWPc+RhjjDGm4DhVyALLGONO3RjfM8YCyxhjjDEWbxZYxhhjjDHGAssYY4wxxgLLGGOMMcYCy5wNjmMbY4wxFljGIssYY4zxGGuBVU1cZNS4ozTGmJJggWWMMcZ4UmIssCp9U9nFMsaYagsrjwMWWKbF1D1zMcYYiyxjgWWMMcYYY4FljDHGGGMssFqBLVdjjDEeB40FljHGGGNMgalbYBljjDHGtJi8BZZtR2OMMcZYYLUY1+swxhhjjAVWi7GDZYwxxrQGmxYWWMYYY4wx1RWtPVbExhhjTHWFgMlPYBljjDGm2NSaHsvyfi2wjDHGGFN47GRZYBljzGlnuF4IY8zZ3zemBOfTAssYY4wpD3awSnI+LbCMMZ3s2DxYGGO6EgssY4wxxhgLLGNMl+AcLGPOjnrO96OxwDLGdMlg4RChMRZBFlimELNy32DGGFPdSYmxwHJDMMYYY4wFljHGGGOMscAyxpQYJ7kbU5x7sYrkGmmzwDLGGGPKIwicflMSkdXjk+AZvzEeLIwxproCy4ORMcYYY0oxeezx4G2MMcaUAkcxSoQdrPLdBL65jDHGFH3MqvxYZYFljDHGGGOBZYwxxlSSmt+vBZYxxhhjLFYqLbCc4F6em8A3mDHGVHvMziNXymNLThcrT8og3tywjDHGVH0Cb0oisFIBwZoba8vPqTHGGGMqKrBMfiLLGGNM9bB7ZYF1QkOwIGi9wPI5NcYYT7BbPWZbwJVEYNWtuEt3gxljjPEY0ErRZoGV44m1IDDGGGOMBZYp9MylDkz4VBhjTOWoAX3YGcpjbLXAyrHRluV91rAraIwxVR6vPAaURAP0+dyWhj5gJXApsBY4DowC48jV8k1njDHdQQ/QG/3+QDxeAMwlH2OkVpLXLN2gbeVajkbVD9wOzAReArYBW4HtwB5gH3AQOAwcywgwhxSNMaaY9IaAmgJMi/59TgipOcACYGF8PR+4OsaCMlCv+vssi8DyBpeatSyOm200BNQR4FAIq/3ArhBeu4Ad8bg3xNeBOA5nxJddL2OMyX886A8RNRQiakZGQC0O8bQAWBJfzwjBNSUEWD+NNBHnYJVEXzhEWD4x2AMMxjEcgqtOI1Q4Escx4GhGfO1FbldyvXYBu+NxX/zeMWAsXssYY8yZ0xtCaGqIqNk0nKj5wCJgafTZs+JIQiqFAfvidbpBRJXlM5TOwbIz0t4GXKMRlx88yfWYQK7VMeRiHUSO1nbkem0GNgEbQ4TtRu7YMex2GWNMM1kxtQBYDqyIY2kIqjnAdORcJUfKKwGrId7qdrCq0xh745gSM6es8BpBYcNDKJ9rO7AlRFcSXpuR27UfhSZHfFqNJ2OmQmJqCEUN5gLLUNL5iszjQl7pSFm0VJi+il/8qnfutYzoSjOxJWilYjbPax/K6dqGEuw3IKdrG7Azfp7Ci8a4UzdlHxenRH84DzlRK4ALQ0ylXNhZIaYG42963J5LeX/n9R5rdrBMtoGlBMqBOIaQxb0MOV1jIaQOIKdrK7AeWAe8GMJrC3K5juMVjMaYcvR/U6KvWwqsCjF1IQr7LUSu1cz4vW7JkWo+BxaHOSj1sihDhxI6Rz1mZ0l4zYiO6IoQUodREv2mEFovolpdL4TgSgn0vobG97UpgpgYjH5sCXBxHJeEqFocYmoaCg26ILc5p77NDlY+A0Y6umVGUDvJc73RCU1DVvpq4GYUVtyFwojrgWdCcG1E+V37QpgZY0w7GAzRtBCF+y4BLg9BtQw5VFPj9+zk5Dt2VAYLLM/KW3kjpWXGQ2hZ8hqUy7Uf5XBtRK7Wk8DzKKS4C5WTMMaYVjIVre67EOWVXgZchMJ+C1DCen9MFD1mGQusEuCta05sX33R0S2MGePrUP7WZuBZ4Ok4nkUJ84dx7pYx5uzpjcndohBTV8ZxKY2w3wAO+U3GBK5/aIFVAlIiuAXWiSSHK9WEWQZcixLmNyNn6yngcRRO3I6cr1GfOmPMSehHq/mWorDf9Sg3dFVM6qbTqIJuJqce/axL71hgFZ7DKMdozOf3lGKrhpytqSh/63LgjSgpfn2IrcdQKHFTiC2XgTDG9KIVf6uj33gVcqxWotSEIbpzpV9eTKBFSod8Kiywis4hlGt0BC3pNWfWYaZ6XPNjBvo6lLe1Dvg18JsQXencOoxoTLUmZcPImboGuAG5VStDbLmvPXeOoXzYAzlcMwss37gt5SgKc22LG9+cW7ucjaz/VWhl4naUp/VYHM/GOT6EcwfKisPo5nQTr2EU/rsKuCnE1SqUpD6VE/OpumnldjvZEZNYO1gVFlh53Tj1HF7vCeS4XMjkewOaM7/mA2gJ9WwUEngNChk+H0L20fh6e4hbD9rGlJshGnX2rke5mmtQ8noK/7VzjOjmCU4arx7FUYFKC6wysQH4IbKxL8KrVlpBDwoDTInZ61XAHWjrnieBB0LUvoBKP5jqTppMOZmDcqluiYnUlWj13zS3ldzuvy3Anag4tLHAKgVHgZ8gB+tjqO6KO4jWzrz6aThbl6EE+XUxE3swZmWbUBV5u1rFvY6m2pOmYVT481qUCnAdcqpn01j953aSDzuBrwB3obxWY4FVGjYB/4qWCb8flSWwyGrdzCs9ZqvJL46O+u3I1XoYOVvJ1fIyZGM6zwAqoXAp8GrgxpgkLeSVeVW438xlYrMT+CbwWRQFyLOftsAyuTTi54C/QyUG3o8crak+Nbm251lxXAS8HrlaDwP3IHdrI1o1Y4xpv7BagZyqN6Gk9eUxCXUaRXsYCUH1deCfUJFnY4GVG3mr7BeAf0D78d2BarYsjk5lIK5BT6aD8WytNfSjkg9zUbLsHWj14S9RCHEtWpbsFYjG5EcPqqB+Mcqtuh2tBFwck033d/lM7us0qrOPoPqMW1Ge6t3AL1D+lSmpwKoV9LU60di3IDv2YRo7t69ElvgsFN6aSiOJe7DpSHWiemgU6XTHdOYd/DCq8rwSuBXV07ofuC++3omLmBrT6gnOAuBqlLB+KwoJzotxx/3X2Y8jzeJpLMTT8cxxLB6Phqjag1ZYr49J/gsxHrUrXcKbPZu2MIJWamwAfo6WGydhNRiPQyEGZoTwmhuzv+HM8zPiufT3U6Iz628SYOaVN/oUFKJYjMITbw+h9XNUB2azhZYx58UACvvdhFzjG2Jic6ryCuZEITURx0gIpqOoRtWBOA7FcRDtGrI7hNQBlI5yKMRV+tsjcTg1wgKr65mIRn/0FL+T3Kq+EE5JgA2H8JpDI9do9kmOJMIG4zVSKNI0ViDOQlttvAmFDX8MPIQWKLgzMubMmYpyTG+L++k6VMtq0BO+SUXUGI39/45kxNO+EEtJNKXv96KFOklAHY0+ajReazzGFq+4tMAyp2E8jtGTCLG0cXJvkwAbCmE1MwTEoujklqJ8pCTMptNwztKeXVXsBHuRI5g2h70VeAT4GXK21p9GCBtTdaaj8PvtqFTK1Sj1wQWWJXZSDlQK2R0IwbQNLbjZglIUkpg6gJypw5MIKIsnC6xc8AzolTfuaBzH4oZspifE1zQaIcbZKDy2PI6l0RnOywivKTRyJKpy3nvis19Go1r8Q6iW2T0orHvYzc6Y/yDlNd6BHKurYlJX1Ul7Vkyl3KddIZ62Rx+yASWa784IqSPRj3djFfXKp6vYwepeJmgkPu5tavR9IaSGkbO1FOUmLQeWxLEohNdwzEarEGJMeVqr4pzciko73I3ytNZhR8tUm+RYvRl4G6q2PpvqpR80i6ltKLVgC3Km1gMvh8hKIb1R7EJZYLV4wCrDoFq1mVZyvw5Gh/AESk5NoiuFF5PTtRIVSl2AwozJ6Uq5Yt24yepAfOb5KOzxRuBHwL0htOxomSoxjFYBvgm5VlfQcKy6uQ9NSedJTB1ArtRLGRGVhNVOlCOVxJT39rPAMoYJFGo8hvIANmbax7SYoc4P0bUKbby6JiNAhkNwddssNutoLUMroh4EfoDqyLyEq8Ob7mYQlZV5C3Ksro1JVrc7VklQ7Q7xtA54FtXP2wTsQJGBw3jlcbvNi9IIegsscyrGaKxueSka9iCN0OJKFC5YQyOsNh8l2Q92WSfcj8KoC4HrUYjkzhBaG93Jmi6cfK9GbtW7UIHkeV0qrJKrnwTVJpQv9QKqk7eOhjt1HIf5TIcFVquT21zbqTgdUXK6dgLPo8roSXAtR0u116CtalbE80Mo5NYNdXAGaRSJvQZ4LfBD5Gxtjo7amDJPJJajhR7vQNXXF9PYeLkbSCG/oyGoNoeYegE5VBtQTtXB+B1Pnoo3btcK9jptFVimGoxFJ5RyuR5DIbWZKFF+NcrbuBKFGZaisghTSt5Z11Do9NIYjG4Ffgp8P4TWbs9yTQmZExOGd6N9PJfQPeUWkkt1AK3kex54HIX9XkSu1T5c/64sAqsUWGCZVpMcru3RgU1DLtZqVNTzKuRwLUchh2klb4dD8bmWoerVPw6h9Vh05sYUnekot+rdKNfqorgvy8549EV7UBj/hbgvH0cu1Q4UFnQyuimVwCrLqrK6nYbcO7jkcL2EinfODjGyBjlbV4T4WhRipayrkoZRnsoqlAz/A1TeYS2qdWNM0ZiCQvpvQXlW10Y7LnMofwyF9bYjZ+qpOJ4OkbU3fm5RlT89VDzR3WUaTDvFVtpDayOqmD4D5WldikohXI2S5hegSvNl6uhTfbF5wOvic9wKfBtVht9oMW8K1FaXAW9ArtXNKKewrE5yqvm3C7lUDwO/QZsbb4wJnlf7mq4TWEWn7plMxxiJDnEXsux/AFyAQog3xGx6Jaq1M7VkYj0lCi9E1eFvAL4ZHb/DhqaTzECh7PejmlYXRHstY989gsJ/61Ho7wEa4b/97ttNtwqsWolu0nE3g44zFh3lHmTl3x3i6gpUEuGa+H4OWo1YlvY1gNy5xfEZvg3cFbPs477spo0Mhth/B/BOlDc4TPmiDGMhnjaEmHoQuVUbUPjP91VxqPzm03k6WGXJwfIsp1gcR6t8tkXHeSfK17ouxNZVyB0qS65ID8o7uzVE4vXAt1B5i21uf6YN7W8h2ongd1A4cAHlil5MoLypbRlR9QhaAbgLJbI7/F7M61bp/s2rCE2Rxe9RVKNmM0qQX4QS418dxyU0XK2ikwqVLgiR+APgG2ivwyouDXd+Zv4MhKB/P/BbaAHGQIne/wQKqb8I3IeK+v4G5VW5nIINDAssY1rEMRQGeDnE1rdi8HgNytdajlYhFnngrqOVW5ejsOEVwNdRSHQzLmhoIdcaeuN+eBvwXpQDOIvy7Bua3KongXvifn8BlVVwSkd56MF1sCrdufVYZJaOCRQW2B0d8I9QeYTXADeiGj4zKGa5h1qm3c1Fq7guDIH4TeAhlF9izLkyjKqvfwAlsS/lxGKhRe2Tx1FNqhfjPrgHLQp5OZ53CLB89JNfGkcrK7nndk9UXVwMoSTkZaiK70i4CM6LKT716Hifj9ntT1D48PYQW1eikglFbuNTaFS4vxr4CkqEf8mX15wDy1DZhQ8hd7cMxUInYrL0DMpL/CUKm++yqCodtRBVAyH0l0UfV1RxlTt9FW/Ec4CPxuC2G61C2RcD95F4PBhfH0HW9VGUiD2Ctl4Yi9nXOF410UmxtRP4OfBrVEn9phBa14eAKWqph3oI/ZujQ7oU+BJK4j3sS2vOgOk0Si+8NdrRAMUOBx5Di1keQdtMPRQTpQOe4HaUFNbrDX3QG21pIPrQadHehjOPU5FLOgUt6JkbP7schaYrS1lWEebVSQxGI7gkBNJI3PijGRF1NJ5LYms/jerkB0J4pecPoEKahzNi7GhGjCUhZvKbDe+LzvpptG3NTWgF1Y2o5s/U6ESKNOsjOrCVwIdRMvJX0CbSWyzazSnazjKUwP5BtNJ2RqZNFUVcJaGXaldtRDWr7o7Hl6KfNPnTi1ymvhBE6ZgWE71htJfszGhLQ/E4HGJpdvxsWvzdII1QYHKv+qOP7SlYX9tVAqssHVQtGkF/NJgZJ+kg0oqIiRBJYzQcrCTEDjcde1Fi5i5U42lfHHszYuxIiLkxD6Qt5TBaxr0WrT66CbgDOUWrY4ZVxPY4G+XOXIiS4L+Elqa7vo/J0o9yDz+CwoLLCtyf12KSmhao3IVyrDZ7wpkbPRnhlETTHOQuzYvH+fH1zOgPh+KYFhPRARouVm+8Zi/dl7ieaw5Wnvvx1brsAvSdZpZWbxJj4yHCjsUAeSRE1T4UktyTOXaF8NqbEWCHaThqzg07N8bQ6sPNwK9ilv9a4DZUX2sWxaunNRDv7eMoR+uLKJnfeSmGGBjfgtzOW0OUF7GvnUDu/gZUZuGnyLHaGn2aOXfxlEJ4AyGIZkQ7mBWP8zMCKomq2TRcqcGMgEpOU9Gcz9Jri7I4WMlp6mROQe0M32MzU2m4YlkBlsKFIyG+Dof4OhCCawfKK9oZA2t63EcjL2wkDguv0zOKQhNbo5O/EzlFr0d5TzMpXuhwLvBmlEO2GtXNeh6Xc6jaBC/bX1+CwoHvCxE+WMD3WY8+6gXkHt+NXNjtbrtnRQq7DcY4Mj36qblxzAnhNB+VfZlPI5w3hBysrAtVw/Xn2n7D+oS3XyiScU2mTjLrm6ARekz5XweQs7UnxNaWEAtbQ4w1u17uyCZnDNXY2Y72L/sx8HZUMmFNdE5QnAThKWibncUhsv4FhVmcs1ItpqBFG3+I3Ks5FDO/5QiwLu6r76PCoHZez0xMTaGR8zQXFVZeEvf+Ihou1BwayeVJRKU8qKrkPJWhPdXyXEXYSrVcq5D6TnZtSkJsdr/G4jieEV67QjBsp7HNzHZOzP3K5noZnctdqLzDk2gF4ttRmYeVFGuJe290sh9Aifr/hvJYnABfDZagPQR/HxUNLWL5haNo0+Wfo10K7o+JoNvnieNYcqWGODEvamFGTCVBNZ9GQnmzE+VzWQLsYJWrQdVoLJmdFrOZbOL9ZI7XdpR/tI2G47Ud5YAdzIiuqoYZ63E+foDCGD9DS91vCzEzpUDvdRjljy1DBVW/HOLQorl7XY0rUa7Ve0P4F22rm+NoFeC9yLF6MIR/1dtkduHUcAip+SGkkohaFkIq5UZNR65Uf0ZI9fg2KK9Q6ytRY3VDO/W56UOx+uG4keGVocaDGdG1BdiEVva8HAJsT/zO0Qp2kKMxUGxBZR5eG67BrdEZ9hfkfQ6gPJw/QtuhfA7llB3xrVDeme4kDEUb/EMUvp5fwPtlO1o48h3kXFVZWPWFOEr979KYoK2Irxdz4oq9VOKgz2PbWVOaepNVr4NVBfGVHK/pcYOvolFm4hhKrN8VAmtziK31ITZ2hOg6EDPVKrhco/H506rDNwO/jepoFSnvZQFanr8I+DwKGe62+OkKFgDvCXF1Da/M0+z04LYXOVXfRQnsL8Ukrkr9akrfSEnmK6NvXRETnyUo9JcN77m9V6wfKouD5Th+a0l1TQajk1gMXBai6wiNlYzb0RLrl5DblfK7docwG6F769iMoFVQW9GeaG9FOVqXc2Ixx04yPVyO2TFL/gbay82rSss7cF+Malu9H4WBi+Kc1uOefxKtwL0LeIru320g9ZPDIZgWhHhaEaJqZTw3N/qF5EpZUOXbFkvRx5Vls+cJDxq5XqPm3K55aMVayutKomsXcnbWx/FiCLAd0fke60IxfChm688hR+t9aBXXigIMfrXo0K+NWfQK4J/Q6sgRN+1S0Y+2dfpj5JguKNAAPR4TrB+ivL9u3pS8RsOdWhD94EXInVqJHOMkppI75RBf+9tjKULRZXGwjnnA6NjsbWocc6OTuS6uxxG0SmgjCiuuQ5XTX0LO1wGUy9Utwng/Wnr+PNo/7X0obDi3wx1sPa7TcrTKbDkKGf4E5dOZ4jMN1WT7E1SXbbgg72sCOdmPAF9DrtXGLptE1eL8z0QJ6KtQjuOFIahWcGKoz2Kq8xyPia8FVotI5QYm3MALIbrSlgpzUe2oERQq2I1CahtQeO1FGgn0u0OUlTmkWI/P8+/IJXp7HFdFB9yJtpmtvjwD5YylUMZ3kLto97e4g/tc5Fh9PAR7EUowTMS9+iRaGXgn8AzdEQ7sjXM8JwTVBdGHrUFu1WIUck+CymURikcaZyywWsSWGNhupJiVi6tKWsGY6rosiNnfaJPgWo9CbC/EsRk5XGV1JQ+jvKy1KHz4wXAglnb4nkqz8VtiAJmD9jLcUHDR2g4BWkSWA78L/AHKvSpCvtV49Ld3R9t5gPKHA/uRQ7UszvPF0U+tDJE1L/qvfoupwjNOY+V74fuIsgisncCvkX2+xG2s8KJrMI45yGq/GVm6e2KwX4vCic8gl2tXiJayLfHeFwPRsyG43o8KQU6ns05rH9r+5z+hvcm+gEKbdrKKQS2uzydCnC+jGM78oWjHX0ErBDeVtM30hWCaFyLq8jguoRHyG8KJ6GXkQGiBHWVpiGWYOR5ChezuiJvDLlZ5BdcqVFvqAI1w4vPA0/H1lozgKkM4cQLlnf0L8ATwOyhsuLrDjkQNhT9+L0TWP6JtS45XTMgUjcEQ4Z9E4dyFBXhPqQbcXSGuHqEkOS5BCvul1bSrQ1BdGv3NQuRgTaF4G7ubM2ccRUJ+SevyS0tdaLSVqwifBr4VN8+FOBerrANeH3J4pqN8h6tQvseeEFzr4lo/G19vjs5+tOCf7WBMAl6M9/8RGm5WJ8XF0nBJ5gCfQZvvHndT7AgDKJT8Z8DrKEYy+yG0KvCLKN9qK+Vwrfri/C2N8eASGsnpyzgxMd2Un7TjxjdioliaMg1l2eNvP7KtVwAfjZvI9m75BVcqDzEL2fk3hFjZEWLl2TieRrlc+0Ig1AvaCWwB/hW5ch+iGCUd5qBE6uEQfD/CKwzbzRDaGeDPkYPbaRd+DOWxfB/lWj1CsTcQr2X6iRWobt9VyKVajcqUDOOVft3KbuDryGHdW5Y33Veyk7wJ1fmZQPkuqyhOIT5z/mTDiWmF4u1xc72MEuSfRAUON6BQ4kGKF0o8AtwTgvDRaKs3ozBFuycF6f9NC9dkRryP78b56/SgmffrF2ESNgdVZv+zEAWdFlcH0OKMr6AVgpsL6gj0xoQgVUq/DLgCJak7l6oaTET7/AZy4DeUqR8qm8CqoxjsZ8IpeFd0WHNCaHnm0j3U4pr2x8x0OXK39oXQXh9C6ynkFm0JsVWURPm02uWLKJn/Q8hFWtbBScE04CYadX++TEmWO5eY+Wiz5j9GeUGdzAEajfvkTlRq5FGK52T2xSRgKQr5XYZcqgvjuVk0qqVbVHUn9eg/96PIxbeBb6KIRllqsNWAWl8JT/5EDK5fiA7i9eEOrEZJjoM0ygf0xmOayfZkvs9+bYrfWNP2E0PR0V6Htq/ZjpytJ+J4BiXsHijIrPwwys16CeWUfQS4GiXcdoJ+tL/dX4Q78IUQrN3cdjrFAuBjIa7WdPi9HEO5K1+MwerlAl2j3swk6jK0M8HVcc7mRzu1oCo3aYPmtM1N9hjPPB6Pvns9cB/wM1Rz8FAZP3RfiS/YIVSj5TkU7lgaHVqKw6dtX9Jsp5/GDuZTMj8bzDw3mPnbgYyD0tck1noK0oFXmf4Q1LNidvvaEFsvojDi4yG2NtHI2+okm0LMvBiOxhti8OiEo9ETE5I/CcH6j6h0hss4tI4LQlz9AQpvdaqfqKMQ+4/QStd7KEZdq8G4d5eFqLoahf9Wo1V/0zN9ruk89czjeByjmWMk83g8Hkdo7MJyNJ4/Hs8dR9GGYzGWp7/Zh8oybY4+s9Q12PpKftHTVg57UKgou8lm1sWqxWN/RmwlAZXE1dQYbKZPcgyFIJtGo4r5tPjZtPjb9No9nOiOZY9sY7Uwa51D0R+d9QyUl3dL3KQpSf43yGp+ucNiax9aCp/crPfQKDDZ7vbQi/JYPhbt97NxD3lj9fPnYlSZ/SPhynRCJKSB8EWUv5JC1Z0s7jsYk6KVKFyaTVJfEH2pi322t43UM+7SRJN4Oooc+ObjSIiig/F4IB4PZX5+fBKxNdZ0ZMXaROb7sTZO9nLN0+zrosYykbmQ5zu7T8Ksr0mQDWaE1YwY1NMxMx5nZ5yVJMamhohLoq63y859Ueih4T7ORpu03o5WJK5HVvMjISTWRcfQbkaQu7Y1hNbHUW5ZpxKfl6BaWYPAX4cQbWfH1m2D6YWowOuH0cbAnWIs2vvn0T6C2zv4XmaEqLo62vqrYiI0N/pFu1T5M54RNslZOhqiaF/GqNgfx8F4fm887p9EPI00CaKyTs5KKbDK2nGmuPDYaZyObLiwLwb1qRkBNhxfD2fE2NymY3bm91KocoCGE+aZ3Pm3wWkoXJPytn4rxNVv4ngK2dHtTpDfiVZxbQ4X6fUxi691oGOZi1Y69gGfQrlsY24+Zy3uL0MFRN9P5wqI1tHq0F+i0O8vY4BsJ6lG1TLgSpTzdxXKqVoY/WSKNNgxPf/rTcZ1yobhjsQkci8KE++JfmdPtIkDGffpYAioY3GMZdwlX6Nz7F/dyM9PiGUb9lFeGS9OAiw5VoM0QpFZ0bUA5ePMRds7ZF2wJMAGODH8afF15gIihRFnxnEBWhixFeXwPYGcrWfQxtTtWlm1H+XGbEXhy/fGTL+vA+dpfgiDXuDTcT7Gu+D619r0f64B/hRV8p/XofszrVz9OvBv0a7bWaB3GBUPvhS4Ps7JxfHcycopuB87cyFVb5r8H8q4THtCWO9CbuXO+Dq5T4dijEo5UWV3ncpgBNXydrBqvin+YxYwEjOKvZPMfJMDlkKQM0JsLYpjcebrJMCahZdt9jMnW9z0YpRwvgmFxx4KcfFciK28cwFGkZO2E9V4+UMatZLanas3OwTCAPB/0Crd8Zz7iLLTE0LivwPvjDbV7j6mFu3oaRohwU1t/PwLUUmFm+K4HIWeh2jkwJqzn8BPhJBKTtSumIxtCxG1FTngW0NgHcgIqHG8aKXjOERYjBspxbMPISs323ml1Y/DMQDOD5E1Lzq2JMAWhijLhhy9Cuf0bbSPRg5dKmy6McTF/Shf6qWYBeYZNtuMVnltQ5sA3xbvqd3MRPW6+lBO1kN0NjG66P3n9cB/QftPzupQGz4YbfVzqMZV3iuvemMSuDw+/80or2pltJ8B9/9nJZDHMkIqjQHbQjhtia93hqjagVypwxkh5QhUQbWKE62LL75STH1/ZlaaQo5TUL7XzBBei1D4a0WIrgUhxGbF71l0nfomG4xzuADl07wVrUJ8NITG49HZHcnpPRxAJUd2hsj6LToTbpoVImsC+JsYvCdyPO9l7DxrISr+EjlXndhXsI4c8btCXN1LvtvdTIv74zLgRpSwfnncL1Pdr5xRf57E1GEauVHbkXu9ISZaO2jkSR2ikRNlIVXCGZhDeeUjhR2T8Nocz/fQqPE1HTlai0NwJeGV6oXNbhJdpkEPjRIdy9HecZtCYN0fx9roIFvd6Y3EQJlW9bwfJQu3e/CaHgJvIgbtx3DIIcvlqFjrb3dQXG1B+VafQeHBPBzWGo0VubfEvXBF9CMzcAjwVGIq9dEHQ0htQa7UJpQrtz6+3xu/k8J7pksm7Xawuu+mPhLHLhr7NvXFDHMWCiUuj0E7HUtiZjoH5U2k4qxGA0hKjl+DVvu9gIrc3kNjFeKxFl/Hp1Ae1G60ufklHRDCM0NkjcZ7eYLyJ763QnBchsKCnci5ShOsF1BI+V9QCLvVTAkRdUUIq1uiDc6l83spFo163CPHQiilXKlULHNLCKqN8bMDNMJ7povxIFoNxuLGPxg3+a9RbtfUmIXOQ07XBaiOz8oQXSmhPhUArPrqxQEaIcSrgbchZ+d+lBj/PLL1W+X0vIQKgO6mkfw+tc3XYBYqiDoG/C1y8Vr1+dqxgrnW4te6DG3a/L64N9o9kB+La/B5tOVNK+tb9cZnuphGbtXVMQnzdjWNa5CcqbSKb1cIqOdjUrsprstuGs6UQ3wWWKYipBDjMWRPpxnwIHKwZoeIWI5CA2tCdCWXq8qhxbQrwCwartYbUa7W/aju0FMoV6sVS+S3oyX3O1CNpdvi/Lfz884OQTGOnKxnWvjaZRqwV6Lthd4fk492Duo1lLdzDyqj8WNaV04kTRyuBl6H8qsujnu96gnrqTTCMZSOsTME1EvIRVyLnKpUEuEIdqZM9G95zkgcly8fKaF+DyrGeT8KFcyIDnglDYcr5XQtjJ9PqaDgqsXnTiHW61BOzkPAT+JxM+efFH8Q+B6NbSneGue8ncxFJRyOodWFZdjZvpUCbinwR8AHaX8R0SSu7kQu4r0tEu/T4h6+GZUquZGGW1XlhPUxlHd4ICZKL0V7XxeC6qUQVGklnzGTkqeDZTu0O2ZvR+PYjpyZ5HLNjc54dcx218T38zOCq79CYrsHOVpXoG1AbqORFP8Icrh2n8fsdgT4RYis/cA7UFi3ned2LvCBaA//gJJ0iyKA8mQpCtF+NIR0rc334C7g+zQKwJ6PuOpDjuSlIaxeg6qtL6roJCmt7DuCHKjt0a5TuG99TJJ2x++M4MUe3TbG5aZV+nJuuG6I3TezG4uZ2w4UKuoPQbUgI7jWRAe+vElwdXvnncKHwzQ2sX0tCiXcFwLpsejEz0VoHUfJ9amo4AfiHLdTRKa9Cw+h1Ws7zvN8FZ3ZyLX6GHJu203aUulvQ6Sfa5/aSyMM+Abg1XGfzqF6qSIp5HeARomEZ2IC+WIIqj043FcVgZWbTnEOljlfRmN2tzs6qeRwLUBhxIvjWB1iYFEIkAG6PwwxQKMe2dUotPcACh8+iMIPx89hcHgO1ac6HGJnRZvF61LgD1Do8p85v73uilwHaxiFRT8R7bedlfXrMfj/K/D34aicCymEfQPwJuRaraJaYcA6jULOKeS3LgTrM/H97vi5BVX1BFYe17xGG8o0OExYPbJ5XGtRUu6MjOC6BLk7F8VAPYcTVyl2Iykp/uoYqG9DxUt/gUI+60Isnc39sh6tMDwUIuuSOIftECy1+ByfiP//TV65BVQRxNX5tKeZqAzDJ2OC0M62OR7X99+Af+LsQ7GpjtsatHXNa1BR1GVxr3X7auBUNuFotMuNIVCfC1G1HjmvB6OvcqTFIisX8hRYrhhusiHFrSgn6cchqlaEyLoC5YBciFZmDdPI3epGoTUzPu8aFD58Ajlav0LFIg+fRafwEgrTHUKr266kfa50f/y/P0UO1vc5ezeuHSIrCcL6WX6216NyDNe0uT1OhBj4DHKvzrYMw4y4Lq+L4zKUlF+F2lWjNLaaeRGF459AIfqXQ2wdxZjJ+4dW90U11zUx7Z4pHI5jIwqTzURhtNXI4UniYzFyfQa7sI2m1Yerw1W4MQaCX4QAfQ4lsp+JKNgDfDEGjj9vsyDoQysn/yQGr19ydnZ7Ea9rL3IYP4nCau1MoxgLkf13KO9q11mcx9mouvwdIayuiOf6MvderQv7k+xuFuviPvpNCKytKM9qDGMmp4cc6/H15fTCaRPdqSgPpfnDpMfezNfp+WyYI/2sn8aWDNmVR9m/S/vz9TT9vH6KmzM9ppUkaePMetPvTNCwnbO/k/3biczvj5/k9yYyXzf/jyoyGoPILpQL8XPkYl1Aw9m6LL6fQ3cmyqc8rXnAtaim1j1xLp6M2fjpQhh70ZYpo2j7lmvjXLXr/b8a+E8o5PLYWQxoeYeqzvbe6kWhtD+LzzTQxnYwEsLgr9F+lHvP8PzNj4nJm1Ao8OKYmPSXQMyeC6nIZ6rf93TcJ0+gZPVU3NNhv1e6ND2Z73uavu9tei6Np7Wm8biHRm202iRjck9mHO+ZZLw+WVusZcbaFPmYbIXfRKYdjDSNsfXM32bby1hm/J3I9A1j8R5Ll4NVRytuPkKjiOV45sT3Ngmw7EUZaBJivfFcX5M4a24o/ZMIrDNhYpKL2nwx0++MNImpbMHOsYx4Sjujj2YawvH4fiR+P/3NSBxpq4XjNDYEHY/nRydpKN0mzMZQqGlfzETvixn4qpiZX00jh2kO7a9onncHOIBCOXPjc745RNaPQrTsPs1r7Ee5UPUQWTe00cmaAbwlBr2zLURapGt4MfDH8VlmtLntPwr8FfBtFOY6HfORe/hmFGpeQ2NvwG4jlYvZFyLq13FPPI3yqfZG39nNk9WeJiOhL/qM/szXfcjxnxpf92ee7888n35vIF6vN342JSO00u/0No2z6fmeTFtrFlp9GYHVPB5P9nWtacxN4159knYwkbln0riYNS7SeDqRmbgczoyjo5nfPxqTkQvy6of6yC9Panl0VmNNYiV7wntPcpEmuwC1U3TMtRZ11vXTCLHJ3K/mZZ4TTa7WREaIjTeJprHM1yM09hFMK16ORSM4HI/H47lDmeNoRrAlgTaSEYzjmUZYFmGWrb+1BYUSZ6G8ratjYLkqRPxcGom73UBfDJ5zQ1i+AfgZ8MMYVE61wfQh4FtxH/zncGPalQYwG3gvCll+ClW7LhOLYkL4nmhr9Ta184kQDP8nrt2R0wyyc8OhfCsKBV6CEtq7LfyXNhnfE6LqceBhVEphQ9wHZQz9NYuVrGgaCPEyJfq09Jg2np+ReW4oc6Tn0t9OzQivvszrZyNBfZn30ZMZi5vdqJO5T6eqYVdrwQSqfpLXPVXkp9nNqmXG3zqvLB2V2k9u909fjo2oj/ZXm86TVs8M6ydpGBNNguhk4iwrqkYyAuxodNJp78FU/ftgRpQdbhJtxzMuWlaUFYVRVA9oJwoFfA/lLl0Sg83VKGF+YXQ03TCL74mB/sb4nK8PR+tuFErac5JO5lC4IAB/Gecn7wTn1PEtAD4UTsMXOH2NrKKIgllo+5v3h7ht13tLYcH/jcKCR07RFuaj/QHfgkKBF0b/2k0LiZKo2olc7CczompziKrRgr73JFD64xhsEkvT0AKeoRjQh+P6JbE0HF8nJyl7TM04Tv2Z/9WbcZx6TyOIyihEi9xnnNFncB2sYjSgc2k0WVHGJAJtPONiJds0CbIktg6G0Eoi7EAMjllxdjjzmNyyJPJyrYJ7ikFpRxyPh+BYGm7PtSjJ+9IYkKZ0wQCUNuBN+8O9NiO0Hguh1cyBEFk1lE90PfmXcEivfQGqer4X+HK8l05xJm1zGqqK/4co/NzTpvc1FuLhr0JcnWz16HwU7n1LXPsLYzDullBgyqnahVb7PRbHk8gF3Udnt6OpZYRTs3s0ren7GWjRTjqmZ8RUElZTzkAsTZbb5MVoJRzjvYqw3ALtfK5dNm6dQpqjnBiKTCHL/TGQ7206dsfjvhhIj9DINUsh0jwZo5Ek/zgqFbAiRNbNKJS4OgRK2Zep96Lcs1tR8v/rQ2T9ID774UlE1teijfzXOCftqH/UFwL3j9EqrruYPJTTzoKdnMIZuhnV87qK9uSspXvuMVQs9ltxrzUzjEK8v4XyrC6Owbwb+uu0+m8PyqH6Ndq383EU/tvX5vfT0ySihkMgzY57bl7mmBvPz4zfy7pLybVqzgeu4XG2ktjBqi7Z1SJkBMispoEp64olEZZCkYeR05VCkPtCcO2Jr/dkRFhyy5KAS3lirXLA6iEEn0DFBO8OcXVVCK2UID+LxiqYsgrrGaiA5BqUh/OjOJ6K85w4AnwnOvy/QCszB9r0Hq9FmyPvDKdmooPn62RcCXw8zmW7FgSMhTvzf1Cou1lczYq2egdaGXhpDOZlLw6aFVXroq0+HOdiQzw/mtP1T4JnMOM4zYhzPTeOOfH9nDhmxu9kQ3eDNHKaeiycjAWWOd+BKSVl9k3iAk2WO5ZdEXk0Bvys6Nobg+6OcJ6S+DpIwzE7RiMx8VwYRQUad8Ts+HshRq5HobbLUA7XdBqhs7LVCeqNGfVrYhC+HblZd8cAlvJ5UgmHQVTb6XIayax5Mohctm00qvoXiZUhrt4ag2i7RMbzaOubb3Ni+HRauFRvi/d0ZTglZQwFZu+ltIrrZeTaPUSjTtVuzq047WT3QrOAmp5xouah/MC0eGRmiKjZGQHVHLazgDIWWKbjIiy7IjRZ7JORdcGO08jtOhTCK4mubSi0tJ1GWHI/jVWVZ5N8X4+/2RzHfTTytW5EuS2Xo+T4qSW9Br3x/t8UzsftISh/GkKrHufwS/EZP4kWBLSDtLJwE/BpTl9qol3MBT6MNnFe0Mb/uxltffOlaNPpHloV1+/dyE2bS/lzBw/HPfxMiKoHkbu8lfNbQJNKCgxnhNI8VEtucdwLCzKOVFqFN9TkQFk4mdzHR+dgmXaRrVc2lUYocqJJfB2Lzjkl3e9FTldKbN9Jw53aw4lhx9OFHEdQzsfLwL2olMhVIbRehUKI8yhncnwtBpfkfrwe5aTdGwJndwzs04GP0b4NohcCH0XlNr5GI4TZDndgsv8xjPYY/GgMyO3q/7ajjbH/Pdp0f7S/2+Ka3Rrif5By1nNKIcCdKFn90RBVT6NdGw5xZmHiWmaiNjVE1FxOdKDmx/fzoh+ZhcJ5WRE1WQ2m7Hs1JnfsYJmiCK9k8Q9FJ5qtop9Cj0l87YuOPAmvreEOvBzfJ8frKJPndYzTKGr6LNqeZk2IrBtCdC2Pzr0sk5D0HtMWPEtQ7tkv0Sq1B5E7+I8xq/9IDOjtEDkXo1V6W1GuWPMuB3m2reyA2odW4v0h7dnAOYXKdoSw+kxcgyXIqfptFOJdEdetjCvGxuNe24gcqvujra0NITl+BmJqWsaRWojCt8tQbbKFNJLLU1mDAU4sPl07x3vFmFz7PgssU3TBkJYvD4T7krbSSZX0U77XQeRobY+BfEMcm2kk2u+NwSDb6ad8re0o6fZ7KEfrVuCW+Hou5VqFWIvZ/6Vxrm5FuVnfAh4B/iE+z0fjfLZjInczSnrfjBKb620Y7JodjMtR3tWNtCepvRZt7t9RUvvWaFPvQSsDL6S8oenxmMiso7G102/iM56srEJvCKm0Om9+TGRWRTtdSiO8N5QRUT3uDk0ZscAyZRZgqVLx1Oi0l9EoOZEq3u+JYxtyuDbFILApnttHo7bXMZR8uz5m4d+JwfjWEFpLaezzVpZZ8FS0enB5fJbvIRfpa/FZ3hPOQDuS3t+MQoX/MxyPWs6DZ3ZvtaXA76PQaTv2aazTKJXxhRALfxTn+3rKWSQ0uVVbUW7Vr2JS8jRy6eoZIZUSzuciFyrlRy0LMbWIxoq9YU4M7RnTFWNUH+e3WsuYIpENN04JAbGURpgx7RG5Nwb6TfG4OXPsjIHxEErOfQK4E1VTvyWcmMtipl2Wcg81FH65BYVCX4scrXtQwvvNbZpszQI+gPYn/cc2CKwUPpqKCnW+Bzl27bhmaX/Bu0PgvjXO+2LaVxKiVUzQ2CP0AbR105Mhko+HOJobQmk+CvFdEGJqSRwLODHEZzFlup2JvrhBvPO46dpZBCeGGYejs7+YRk2vlFSfVjFuRjkk6+L7vShZ/FcxeNyKcmduiEGkLGGePhqJ8FeH8zDU5vt/CQpNbg7BlafYSaUs3ohyzla2URCPRbv4XbToYDntcc5aQcodG4174hngF2hl6gsot3FGTDpWxL20Kq7tohBZSUylGlTOezJVYhw4XgP+b+BPYgZiTJWpc2JO1z4UXnwpBpmXUF7X9hhArg9X4tYYQMtWwDQ5e6mSdbs4hnLB6ihsmVd+2yhKugYl/A+1sR2lUHWq0VSme2A8JhUPowUgD6F8q3kholag/L4LY7IyO8TkAN2zhY8x58Nu4FN9KOfkkAWWMdRorFCagcI5EyGkkuh6mUby/GZUyJT4m2UlE1gppNruFIEpKCw5kbP46I3/k1artbMd9VDO7Znq0c6fQQ7nFOB9IaouCEGV9tTrp/wV5o3Jg4PA2r64kTbHDeQbxZhXCpA+FO6YE/fJLSG49seNVItBJ5UdKNt91In329em6zdQoXPaqvc9iHL1VoWQmh7POWfKmDObpGwGXuhDMfUH0WawQz43xpx2AOqPY7jppirzwGpMar9TY0JhjDl7jqKw+toeVKzxx8gOHve5MeacByaLK9MtbdkYc/aMo43M7wZ29dLYq2wmKsQ33efIGGOMMeaMqaOyP/+IaigeSSs+jsYPZqEcE4ssY4wxxpgzE1fbgK8An4uvT7CCe1BBvN9Dm6GuorEKpnYGL84pfrd+ku/TcuZ603OT7VNWn+T3WkXtFM9nj5M9f6rfO5P/Y4wxxrRqsK+d4XjNKcbd+mnG3TR+t3o8PtUYfSbjcU/T72QfW70IqY4WPK0Dvg38K1o4WD/ZgL8MuCNE1rWo9sk0tOQ5+/sTmcd0jGces8dYHOnr0cxzR1Gxx+xz2e/rmdcfjWOcyYsj1s/jotEkNtPqsVTbJT2XLVqZ3XQ0VQ/vz/xOb+Zn2e97J/m+xok7wHvFjjHGmDMZ5OuZsXK8aUxuHpfTODvR9P0o2kfy+CTPjWb+JlvnLY3Vk4mwMx2Pa6cxIbKiaaBpjO3JjKFTwhRKxW0HaWzB1HuSMbi/6XV6msb7yXJrU624I6gQ76Mhrn6KIoGndVQGgdXAq9DqwtVoiXqqRDyWuRBH4+tjqCL20TgOx3PH4o2k/d6OZy5Y9uKNZy5atoGcrPHUcxRY6aT2NgmeWkaA9WYuSLo4/U0Xvz9zwQfR6pwpcUyLIy2DToX6UiOZkhFw6TUGMv+jPyPueptEmhOujTGmPAIp6whlBUwaD0eajuOTPB7PjL/ZcfdY0zh9NPN36WgWVBOTjMn1k4zH47Q2slQ7hfDKip+eSQyR3qbH/qaxeTAzrk7LjMlDmTF5emacHsz8TUqpOoIWB65FG5z/hsa2UZyJwMoKrWGUAD89I7BGM2Ip6zyNNTlXE01HnmG+IlKbpBH0TKKSmxV1f9OFTRd7Ko0l1ENxTabH10Pxs2xDmZppQIOTCLKejDCzIDPGmNaJpokmIZIVMFnzIYmiI00mRfo+PR7OfJ9E1PHMODyaEUsnG4MnJnlvVRiLm8fjZgPlZOKs2cyo0aiBmPasHT0Ta86Uo3Fk3bVsQ8iKsazQGsqIseGMKJuBFjXMiq+nZ8TYAJO7Y24vxhiLJzGeETNZgXMUFSA+gLbb2hcDchqUD8ZxOAboIxm3KTlNo5yYVjPO5PnKpuCDtqmOOMuq8uSKNQuwWWjbpHlxzAwBlkRY1lZNocskwowxphsEVAqNZR2nrKt0KMTSXrRf6e54zIqo9HvJbTrGiflPFkgWWKZCpJBhNvcr5YMlATYD5ePNAeaHCJsbwmw4jqGMCMsmEbq9GWM6LZ5SkvI4J+YPNwunJJ72ZERUVjwl0XQ8I8TS6xrjAc+cdXvJJvinkOQ0Tgw5JgE2OyPA0uOM+P3sao9swqIxxpwv2bynrIjaH0JpN0pU3t0kovbFkZynbJ7xqRZYGWOBZdrWrpITNhW5WrNDdM1DztcSYDGwICPGpmfE1yAOOxpjTk2dRv5TSho/iNynXcB2tHR+W3yfFVJJRKXEcGMssEyp6UHOVUrAT2HHWSG+FoTwWgwsRK7XzIz4Ssn3DjkaUx0Rla27dJhGAnkSUdtQTaLt8dw+Gqu8UjhvlMnrJxpjgWW6vi1mw45DIbqS27UoI8AWxfNzQ6BNpbHi0cLLmPIKqTqN5PJjIZD2hIBKx1YartRu5FgdoVHbKVuXyRgLLGPOQHwNhvCai9ytpWjngXQspLHyMYUa+3z6jCksyZU6ivKjdoWAehkVb8wKql0huJKIMsYCy5ic2m5viKjpNBLr54XQWoI2Ll+GXK/ZyO1Kdb7sdBnTHrIhvqM0VuntADaHmNpMI08qJZ4fDvFlMWUssIwpACnHa2oIr9kopLgCuCAE19IQYXOQ2zWFRpVe3xPGnB/ZfKmDIZhSsvlGYD3wUgiqfTSSzZ0jZSywjCkhWbdrboislcCqOJZnRNcQDZfLGHNq0kq+IyGYUohvQwipDfH9rhBcdqWMBZYxXU4qIzEbrVpcghyuC0J8LUfhxRnxe/0WXcZi6oRQ324U3lufEVKbkVu1N0TXKE46NxZYxlSaHk50uRYjd2sNcCENl2s2crn6fA+ZigiqIygJfQcK860Fng1RlUojHEQr/xzmM8aDgzGnpZ9GyYhFwGrgUuBi5HItDsGVSkUYU3bGQyjtoeFOrQNeiGMrcqcO4wKdxlhgGdMiekNMzUGJ86szxyoUYsw6XMYUnbEQS/tQaO9F5FClx5dCUDl3yhgLLGPadv/0heCaRSOkeBlwRXy9MH42FedvmWIwQaPu1DbkTj2FQn4vh8jaE79jh8oYCyxjCkEPcq9SBfqLgSuBy5HjtRDV4+r3qTJtZBTlSO1AjtTzwG+AZzKC6jDOnzLGAsuYktCLkuYXoGT5q1AO14UhuOaiqvN2t0wrSS7VHpSU/jxyqJ6Ir3ei+lMO+RljgWVMV4itqai46dIQXCmceBFKoh9G5SN8f5qzIdWiOojCfmtDTD2LQoAvo5DgMYsqYyywjOl2epC7lVYnXglcjxyuJSh3a8CnyZyCkRBOW4DngIeBx1GC+jYc9jPGAssYwxS0l+Iq4BrgWuASVA5ibvzc92y1qaPVfLtQDarngEeBx1A5hT3IpTLGWGAZY5pIBU9noeKml6PcratQWHEejf0TTfczFqJpFwr9PY7Cf09zYujP1dKNscAyxpwFvSg3ayXK17oeuA4lyiexZbqPY2grmnXAI8BDIapeQrlWzqUyxgLLGNNCsTUD7Zd4BXATCieuzogt39flpE7DqVqPnKoHkFuVnCrnUxljgWWMyZl+FEZchhLkbwixtQblbA36FJWC4yh3ai3KpUqJ6htDVI36FBljgWWM6Qx9IbZWo/DhzfG4AoUXe32KCsU4CvNtROG/B1Dhz7VoyxpXUDfGAssYUzD6UWHTy0Jo3RJfL0JFTX3fd4Y6cASVT3gGuC+E1XOowrqdKmMssIwxJbm/h9EeiZcDr0ZhxEtRCNHb9bSHEZRX9Txyq+5De/9tQS6WMcYCyxhTUnqB2Wgl4q1xXIvyt4bwVj2tZgIV+dyYEVUPo9pVe/EKQGMssIwxXUcfqhR/FXAbcrYuRasQnat1foyh0grPAfcC96CE9a0WVcZYYBljqnP/z0SV428AbgdehRLjp7t/OGMmUKjvZZSo/ktUXf1FlLDuAqDGWGAZYyrKIEqCvxZ4LUqOXwPMwblaJ2MUuVXPAL9CYcAnUMK6t6sxxgLLGGNOYBZwMfAa4PXI1VpoofUfjAHbUW7Vj5Fj9QJwyKfGGGOBZYw5HUMoKf5VyNW6CYUTZ1Sw76ijpPWXgAeBn4bA2oBKLxhjjAWWMeas6Efhw6uBNyJnaw3K3+r21YcTyJl6ASWs/wTlWW3FdauMMRZYxpgWMTuE1puBN6D9ELvV0ToAPAv8DLgL+DVOWjfGWGAZY3LsN2ah4qWvQ3laV9MdZR7G0b6ATyC36p74eq+FlTHGAssY0y6GUQ2tNwBvQbW15pZQaE2gautPAHeHuHoWV1o3xlhgGWM6yBDKy3pLHNegEg9Fz9GaQKUWHkdhwB+ifCsnrhtjLLCMMYUSWhcDb0J5Wq9CjlbRhFYSVo+EqPop2ivQwsoYY4FljCks04FLgDuAt6PQ4Uw6HzocR4nqTwB3Aj9C29oc9iUzxlhgGWPKJLQuA94Wx1U0tuGpt6EPqmf+15EQVt+P4zlcHNQYY4FljCm50Loa+C3kal2GEuTbweEQUz8CvoPqWFlYGWMssIwxXUEPKu9wDXKz7gAuCqHV6r6oDhwF1oewuhPlW+1B+VfGGGOMMV3HPOCtwKdQcvloiKJWHGMhrD4HvAvto+jJpDHGGGMqw1Lg94EfoMrp5yuu9qNyCx8DlltYGWOMMaaqTAVuBj4NbEIO1NkKq1G0EfNfo02pp/q0GmM6Sa9PgTGmw4wBm1Go8BiwAJV06DvDvz8KPAN8Hvgs8GS8pjHGWGAZYyrPbuAp4EXkSPXGkcos1FGC+hhwHO0P+BwqufAp4FvAVp9GY0wRcH6CMaZoDABLgCtR3awLkKM1ED8/jnKtNgCPhSjbil0rY0yB+P8BgEcTos0ojzAAAAAASUVORK5CYII=",
    "calendar.png": "data:image/png;base64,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",
    "globe.png": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAYAAACLz2ctAAAUk0lEQVR42u1dfZBVxZX/3TczCAMDo8AA4qKBVTdoUKIF+AGmYtYkxGSN8RMSjWZ3a2s3uqY2cROTTTYupipxt7LZJFvJGsskZCu1YRF2w0eIuoYIIubLbwSjqAgEQWZgPhhmePftH923pudM33v73u77Xr8351f1ineH2/26T//6dPfp06cBBoPBYDAYDAaDwWAwGAwGg8FgMBgMBoPBYDAYDAaDwWAwGAwGg8FgMBg5ELAIYjEBwB8DuBjAIgDzAMwA0AbgJAAl5d0KgBMABgB0ATgIYAeAXwL4NYAXAPSxSBlxaANwHYCfA+iWhCricwzAw/K3WlnsoxvvArCtQLKZfrYAuJybY3RMNa4AsMeSMKH8txdAv2MyvgRgKTdXY2EKgIcckKMMoAfAeZrfuEZ5xxUZfwagg+fp9antAgDvBHAoY6P3A/gSgO0a8n01gQzR3x/VkPBuAD+x0LaHASxhItYP8S6XRAoNGzgE8Ixc4QYA/kZDvuVk1RuHEoBvExKGAN4m/38RgNcMy6b7LGUi+ku+c+S8LAvxHgIwRmnUZpI+BHC7IflUEq7TaEK1rFOkmSYvERcwEf1ASZoz9mSYf4UAXpbpApJXD9F8GzKSTyXZEYVgZQAbSV4BgDkQ9sMwZs65L6EOuxWtz6jRcHuvos1MV68LNaQK5DBbidFaedCk0abTYuryyRgCviQ1+9GYOoYA/pXpUH2tNwXAYEat9yuyYKCgjX+OpXYJANxBiPNWTJ5RhzimmT9WJJkXkb9VyMp7MmvD6mi+FZpGiJ4fiCHfrQlDaSBXuGqeTzhqzIDYCkNpxklaTd8f07EmyTnqzQlEvDvnlIFh0JAAsF/TOGWI7a33xmiPDoNGoYR1iXcQshwxqOu1mnqGsi7N8r31MSTcn6LpGTnmUh2aXh99PxPAB2PIl9YQAYBPkXw3FtB5OknZ5hjU+W0x2rxdmQOfmyCXqTIfhmXjfTimp2+R/3+BpgEGM2iBIrVfnBbcY1C2EoCxMXPaZrIC/r+YaclHWBPaLTa+HDMULZO9e3wC+UywhOT96wI70nFSzlZDGTTFkJDmf1MMCXlemJN8K2OG1ZMVgVZihl1TvErymF0gAf+SEOQ+Q+1UAjAO+i06asecEDMkP8DDcTbyrSXkK0P46ak2wE5Nj88K2qhFD1d57YwlALNIfcsAHiRljr73auS3hjWhmaDXEOGdgNi2ChQhf1ejHdsyEugukv6OggkYYLj/YQjhcZ1FNrrF1pXQG9aflbJTSbiWSZgs4B9qeu4jitACAPM171yVQ7ADcLfrYYrTiRbbmpH0AYBvakjYFCPP9RpZ/ZBJqBfsCs0Qs04jrIpGoFk11xiSzxtVrKvtdl8A4ADMd1jWaEj4ZSbhcJvXtZph92HSswMI7xVK0jzD5mcICa6rYkdbC72rlg2RywA+nUBCnSa8mkkoBDZVQ6oXMNJz5DzN0NOc83cP1WD4VYdh9bcfzDlduUQjj1LC+89p3mePa81KtC9GKLTHf96iB6t5dde4zicsOu920nlfRvI+81EHloOGWnTsMxBICcAXNENI3p67mPzeV2ug9V8kZWh12IHTvHjo+wdGoxYMICz0lFQTDbXfaRa/vYnkd2oN6n89KcNNFp34o0SO/SlasF0z5Vkx2kh4imY+ckvMkPoTRWAhxMEfG2H5MATRnY0dFnUKMNyTO5SLqiCBtMs18p86WkgYaEwRGxPmc64Jo+b1Yg3lUHZYrzkaOQUpmnMDeX9wNBCwBOCfNcI/GLMiW0O03w8shXQp+d1P1VAWT5CyjLfs1HuJRvtYjKyiQ1HUlhhCHHFoaBIGiD+/EcpV3Ukx2sqF9vsRyW9mDWVBz6DYRkSYQWR7AiP3idsAPJ3SBq2NTL5dGOm9ohPCbyE8OFTtt9JB76yl/Y+inZTlpw7ku4/I8RL591PldMPkANfrjaoF52sqfynMQ1q4tr/1eiATtTxdDvKjc8FuCNtf2ilB+ve5jUbCQEOyj2Noq+2fUrRiGcJZdJFFGcaTPDd5IJe3CuhkvTA7nvqPsl1KEIe2QtI5G4qAV2gEQZ0pIYVSMRgmfgfgA5ZluNYDuawhZZqYI49mCG+gXSmjSSTTLylKQVUQ9PTeZY1CQp3Z5eKEd4FsYSoGAKyWw3mSwFaSdNM9kM0yUqYrDAm3GGIPuQ9mUb26IPwGkSAjutd+rFEIeBERSB+S93C/TnriE8geO+V3AO6E2JaKfutV+LcHOp2U6bsasp0J4LMQxuq84d/mGZBJd3rv/EbQfgcNtV+EOMPzbACrYBffjx5v9AF0IfILiPMeeeu4So4GqhxNd1ro6b2D1SBIkTgZI50lSwkaqE2u2iLsgTgLoVtQ3ALg7wCckbPRA0L6IxCHuvdBhFDbKU0SB+X/HZXau182ND17HJ1gO0na0ibK+k+F2Ls+S5b1dIgYMW0yTQg7v7x9EA4V3yeyq+Ro60DWcazytymyDesS64jWuTFFEF8hPfojhr8zU5LxWdQ+5nORn1AuNu6EPtCRSqTVJN08Q1kux8iD+nU7F8xqyzvqcJ42D8JncDvEPme9ka0XwiD/OQB/guzOt39E8nsoA5GKsMFWHe9Ddku/a8NshL8ged8BcbhnmxzCTtSAYINyeKcxAM8qSAGYRn3QHRu4oiiSFKladxJhzpTCjsOlAB5Tnr8G4O8dleVBiBAf6hyyL8HM0QoR7qwdwkliMsR21lSZdhyAFgwZ0kNpDuqXmusQgD/If/fLRcUR+X80csMSAJuV5+shXNBctO0uDD/62QbhupWGDghnhQhvyLl4XWnDrGp8LXn/NIdled7jIYWaYv7FYd43k7xvyEDeAdTxMHwZKfz9Bmn6C6xwj8fCbCFl2+ww7zaS9/YMab9FhuFL64mAm3NoM/X9/QVqYx/vbKPeKEXlfTxDug6S9vF6Wg1nHX5pLLzvFVieVzyXV4/jvF+30P6Fr4aLOJg8ljybhDx7H3m+32F5aK/d4yEBe8gCySVWkedZGeT2W82Q7j2uJr3mxhxDdkuB86D7PJSZjZZKwwUk79szpL0+5yKmpqD3spn0mu4CG2AOyfvTHsrsVzA/UJQVrRhpkDbFRJL2kXogYF8OMhU5B1pE8r/SQ5mthruD6mnyPWSR1nkUiSLmgOOU71050j/vuDynk+f9HhLwNY3Wcol+5fvkjGlVR4QJvhOQLkCeNEgzWTMcuQR1PO3ykIC7yXO74/z3WqTdSp4n+EzAt5PnNQZpaJTQLY7LRFd9hz0k4N6UTmmL5yw07DryPNtnAl5Anh83SHM2eXYdrYBqwOMeEpB2immO8/+NBcEfI88X+0zAJSlDiw7zybPraKVTyPOAhwTsSimzLXaQ5yz77HvriYBzybPJqumsHGmygJ40K3tqOUgqsy1eSVmYJYG2x7k+E3CagzSuh8ixGrOCb+gnz5Mc509d6udUuY2rRsA8q7dTCm7c8fAfxwsegrtT5sU2I4pXBByjfDf1wB1bcOOOqQMCDhTcLrYaVg0j7HKb1Ll7jXrbkMmprMjCXlLmZ6WENJWMdaL5J92GFNRgeKayogfzg5g6ufo9E1Q0nSLwlYCjOuj1KIIz3vBlJYyaotlxfqHhcEe1ZtY0WbVykfkXOST7kn+lXpSVeq7D9P6LAyjW63YP/D9cczIp43cKWIip+f9nxvRqWBOnZjLXrFZXc6b30/ZVoVP4jrGaBncJajrpsuDJgM8EzOPL11Xwwqi3DghITUWuY7FM0ow6edHlMwH35yDTGymNYYu+ggnuAuPIc6fj/KnzwS6LvN70mYDU7cfEHZ8Kw7XT45GCF14u0FqklsHIvd8sRz9pe+z0mYDUl8/E6+JZ8uw6cil1QT/JQwJOKlgDUieRP2RIS/01t/pMwCfI82KDNNQF/x2Oy0SHjBYPCTjZgiAmuNAi/wXkebvPBKRuPx/KkeYix2V6LUXb+IAZBWvAsy0sD1eR5xd8JiBdcS40SHO4YAIeqAMCnpkiE1ucYZF2oQV5q05AYLjrj4nrNzUOn+W4PNQre5aHBJyVIEMXaLHQrqq7nHObahEE3JZjJXy0QA1F54CzPSQgvbPOZUNTI/dTGdKOT5nje0lAetXAnxmkeSpFaDY4nDIf8gHTCsz7fPL8YIa0HyTP30EdYAKG7zs+hXTj71+TNBc67mRq3o96KDN6vZZLfAP5QwA/iWIjNhSGrGG9ZpL3v11geXZ7Li/XW4evwOPwbEUggDBWqgXvyFjZNx2Xid4g6TMBdxeYd5gh3akk7RbUES4hjf7vBmmKDKN71OOe3ETK9guHeY8jeW/LkPZ7JO17UGegFwqm4b9zaE1T7PCYgFTTfN1h3vRW9uUZRrGqDL9FbcwHEBvekX2rBeKKg6S7x+7F8JuR/hbiohkXeBrishd1odSTIJPoqq1TIHYppkM4jU6SaVvle00Yugt5UJpPeiBsbYchtrwOyu+dcn5Hff3oGd3HHLbDZ8nzasN0dD/+ZdQhLifD8FqD1bDa41z6xH2C5H2rXB1ulSQ5jtpcVHMAwh2tqOsp8mqx/yXplqJOkVUAnXATKbRJmhs+BxHurRf1d1VXH0Rwp7sgHDSyyuJskt/Djb761Q3D68kKbHmKIO8m75veat4Bcf3Wi0i/bb3eP88AuA0jHRgo/oekW2AoyxuIDDcVTZIiMRnD/fH6MRSzWId2DN+r3IuhS/dUtEFc13onRm5jmfZwte5laZ55U85ddwP4PcTVYm9AOLX2SK10HMPvlovk2CQ/4yC2sMbLeeRp8jMHYhtwhlx4tCkmIpsdqd0A/g3Af2C4o0De61pDksf0AsxiVcVBZLs2tJ+8HyirxR8h/82X9Lbxk+HHUUPdhdWdFhpyNYQHi/q33xiWhcbT7kQdX9UaYT5R6WmVupe8vxXZ79TdCeALcuUbnTHZ5+G85nQkXyHRLDvsF2F3F7LJ1mZJY4tdggZAoNFq58eQMIixQSV9jkGEAr4kxaz0A5JuqgeyoXa6PzUkymUQ198OGnbIHgw5BweG2q/SCNovqvC7iVbrJ5WLvn8xZrikn13SZpjFvZ7eX+zDpSvrSZkm5ZTvh+XipGKwCLtLIXKS4fnKRiFgVME+0is/IYUQAPiHFOGFELsZ77QoA710ZZ0HcjlSwLRgwEAjVqTMI5PVzRrZNwz5IszVaLYLDXttBW52bdT8jni2AHHh6n6eZnrSm7IoW6wh6IVoQAQQcVpCgx76EoCVyruhnMPZ9sq3PFqItJOybHIgX7rQeq/8+xkQ25FhilaMvHEaNmpaa4oQnpVDZSCFECKfK1EcHkBxDg9ZsYyU5SrL/GZpZEsJOhbCyTSpDZrQwAg0ZpbI/69DMzHeQLTgfZZakK70bquhLLaRsoyzlOvrhEi3JFgapmBkVLIyhEG74WNGBhrzwSMxFW/WaEEbAjaT3/29J/M/2+nAuSnaT2fK2dioZhcTTCUCKwP4mIaEAYSfoKoFH7fspcc9mAfSeH3PWORV0izuPppAppLUjqr8T9R4OlITLbiCCC6E8L8LUrRFCLv4MdT2NqUG9b+OlOEmC/J9PIMJJYDYg6ad/x6MwnDNgZyHpA0dkZ1Qfa/XYri4mOS1ogZ1f4rU2SZgEu2cCzO+/yZGeaxwKpCjGnIFmvc+b0HCohxfqzn/CwBsJp1pZwKZAgi7YIgG8PVzqQU7yFBchgiAQ7fq3q5ZkOS9BelgDSffc8lvb8wpt3dnMFOVIKKQUTnPGE0LjyThfEgjnIc0ZpmtROjHcgrwTuRzfHWBdYSA8x1o0bKsk077NUEcxj9B3r8BfE3HMBLerSHhTzVCooL/cQ5B0ugNe6tYV9vhtyTnbWpH7ImRQQnClkoXeyuYfHphrdSQ8OeKsAJp86ICXZpDoNT3rRoNcg7sDnsHEFEjygZDbyA1H5Xn95l8ySRcT4R2AsMvXC5BBECijdCecTi+i5Dh9irMhx4jv3lBhrRNAK7W1Ps6jNw+CyBc1uiwu47Jl4+EZQx5i0ROq4diVnSmJGpBsTFZXA6/JYi9XiqTVdBfItijeXcdGnyf1yWaILxf6CovctpsimnQrHMqeiZ3RkH1CSD8H9X6/BjmB4VaNWaobpK+CcKQT71bynJqw5rPwcIkEu6tUuATNSTNcpPPApL++YKGYZ0dc4xhuhaDjhZAuPeHmkXaPUw+u4a7JoaEm+U752mGm0HD4VhHjCKucbiI/M6rBmUrQdg5deQrKVMRQHjW6GR0DZPPzXA8LWZoqUCcGvsAmXCHhnPCAMBnSL4bHWvBQA6XWWx/TRDnnUMNqaLFVgni1F9FszCpSJkx+RwOx4DYOy5rhpkNAN5PSBh9phs0RJFa8CJNeYOUul4VQ77pGDqasDlGFgcyLsYYGYl4j4ZoUWN9C3ov3z9H8h7pCtLgTztqQN1ps8tS3r8f+lOBp8g6/BX052hCAF9h4lVnXtgBs+ObauNsSdEM9P3Zlo1ZgvC4VsvYjfgdi2aIyAi64bQFwstlIGahUcZIj3JGFYj4jQwkjN57F/TeNss0edmCzllPi6nHbfJd+v5uOc/rhv4cRwgR0DJgzVc7EpZkQ4UZtOEO6L2vOwkBNuVs2ADDj0OGEPva9J2ZEO5nYUyH2Z9AvL1ylcxazxMiLkT2GDIbSD6tGi30yYyNXALwX5p5qlrWKRDR67OGkitDRJWYxxrPXyK+PwcRt8s5XwnizhJqV7zRkIQlAN/EyPMWZ8uynQ9xdjfMUcZBWTcebuuEiIshvJ2zNvYKjLygpQyxK5O0kg4gfBhDTX6rYB4Bgn46pXZn4tUpEacC+BnsI5OW5Sp0keZ3rs64Kjf5PCpXtky8BsJSiLAfLghyTH5cht/dAxGVCky6xsd7pG2w1jGfn4S4UYAxijEewrHzUQwPpun60wsRgncZhCcPz5FYBLFohTACL4CIvjoXwl+wHSLIjyq76N6PQQwFO38O4n7dX0qTSzeLlMFgMBgMBoPBYDAYDAaDwWAwGAwGg8FgMBgMBoPBYDAYDAaDwWAwGAyGI/w/cXkP/mCGaKgAAAAASUVORK5CYII=",
    "settings.png": "data:image/png;base64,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",
    "student.png": "data:image/png;base64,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"
  };

    const TRANSPARENT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

    $$('img').forEach(img => {
      // Remember original filename
      let orig = img.dataset.iconSrc || img.getAttribute('src') || '';
      // strip any query/hash and take basename
      const base = (orig.split('/').pop() || '').split('?')[0];
      if (!ICON_DATA[base]) return;          // only our known icons
      if (img.dataset.tintReady) return;

      img.dataset.iconSrc = base;

      const apply = () => {
        if (img.dataset.tintReady) return;

        // Use the embedded data-URI so mask never depends on file:// loading
        const dataUrl = ICON_DATA[base];

        const cs = getComputedStyle(img);
        let w = parseFloat(cs.width);
        if (!w || cs.width === 'auto' || w < 2) {
          // try natural size from a temporary image if needed
          w = img.offsetWidth || 80;
        }
        // We don't have natural ratio easily; keep the CSS width and let height auto or compute roughly
        // Better: create a temp image to get dimensions
        const probe = new Image();
        probe.onload = () => {
          const nw = probe.naturalWidth, nh = probe.naturalHeight;
          const h = w * (nh / nw);
          img.dataset.tintReady = '1';
          img.style.setProperty('--icon-url', 'url("' + dataUrl + '")');
          img.style.width = Math.round(w) + 'px';
          img.style.height = Math.round(h) + 'px';
          img.classList.add('tintable');
          img.setAttribute('src', TRANSPARENT);
        };
        probe.src = dataUrl;
      };

      // If the img already has a size from CSS, apply immediately
      apply();
    });
  }

  function applyTheme() {
    const root = document.documentElement;
    const key = THEMES[state.theme] ? state.theme : 'classic';
    root.dataset.theme = key;

    let primary, secondary;
    if (key === 'custom') {
      primary = state.primary || '#000000';
      secondary = state.secondary || '#e8e8e8';
    } else {
      primary = THEMES[key].primary || '#000000';
      secondary = THEMES[key].color || '#e8e8e8';
    }

    const card = mixHex(secondary, '#ffffff', 0.55);
    const line = mixHex(secondary, '#000000', 0.18);

    root.style.setProperty('--ink', primary);
    root.style.setProperty('--bg', secondary);
    root.style.setProperty('--card', card);
    root.style.setProperty('--line', line);

    // also set on body for pages that only read :root once
    document.body.style.setProperty('--ink', primary);
    document.body.style.setProperty('--bg', secondary);
    document.body.style.setProperty('--card', card);
    document.body.style.setProperty('--line', line);

    prepareTintableIcons();
  }

  /* ===================== 3. MODAL (popup) ===================== */
  let lastFocus = null;

  function closeModal() {
    const o = $('.overlay');
    if (o) o.remove();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* openModal({
       title, fields:[{name,label,type,value,required,options}],
       html (extra HTML), submit ("Save" ya null), onSubmit(data) -> error text ya kuch nahi,
       setup(modalElement)
     }) */
  function openModal(o) {
    closeModal();
    lastFocus = document.activeElement;
    const fields = (o.fields || []).map(f => {
      const v = f.value == null ? '' : f.value;
      let input;
      if (f.type === 'select') {
        input = `<select name="${f.name}">${f.options.map(op =>
          `<option value="${esc(op.value)}"${op.value === v ? ' selected' : ''}>${esc(op.label)}</option>`).join('')}</select>`;
      } else if (f.type === 'textarea') {
        input = `<textarea name="${f.name}" rows="3" maxlength="300">${esc(v)}</textarea>`;
      } else {
        input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}"${f.required ? ' required' : ''}${f.maxlength ? ` maxlength="${f.maxlength}"` : ''}>`;
      }
      return `<label><span>${esc(f.label)}</span>${input}</label>`;
    }).join('');

    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = `
      <form class="modal card" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
        <h2>${esc(o.title)}</h2>
        ${o.html || ''}${fields}
        <p class="err" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close>${o.submit ? 'Cancel' : 'Close'}</button>
          ${o.submit ? `<button type="submit" class="btn">${esc(o.submit)}</button>` : ''}
        </div>
      </form>`;
    document.body.appendChild(ov);

    const form = $('form', ov);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!o.onSubmit) return closeModal();
      const err = o.onSubmit(Object.fromEntries(new FormData(form)));
      if (err) { const p = $('.err', form); p.textContent = err; p.hidden = false; }
      else closeModal();
    });
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeModal(); });
    if (o.setup) o.setup(form);
    const first = $('input,select,textarea', form) || $('button', form);
    if (first) first.focus();
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function confirmBox(msg, yesLabel, onYes) {
    openModal({ title: 'Are you sure?', html: `<p class="msg">${esc(msg)}</p>`, submit: yesLabel,
                onSubmit() { onYes(); } });
  }

  /* ----- Task add/edit form ----- */
  // taskModal({type:'exam'})  -> type fix hai | taskModal({due:'2026-12-10'}) -> date pehle se bhari
  // taskModal({task})         -> edit
  function taskModal(opt) {
    opt = opt || {};
    const task = opt.task, fixed = opt.type;
    const fields = [];
    if (!fixed) fields.push({ name: 'type', label: 'Type', type: 'select', value: task ? task.type : 'assignment',
      options: Object.keys(TYPE_LABEL).map(k => ({ value: k, label: TYPE_LABEL[k] })) });
    fields.push({ name: 'title', label: 'Title', required: true, maxlength: 80, value: task && task.title });
    fields.push({ name: 'subjectId', label: 'Subject', type: 'select', value: task ? task.subjectId : '',
      options: [{ value: '', label: state.subjects.length ? '— None —' : '— No subjects yet (add in Subjects) —' }]
        .concat(state.subjects.map(s => ({ value: s.id, label: s.name }))) });
    fields.push({ name: 'due', label: 'Due date', type: 'date', value: task ? task.due : (opt.due || '') });
    fields.push({ name: 'notes', label: 'Notes (optional)', type: 'textarea', value: task && task.notes });

    openModal({
      title: (task ? 'Edit ' : 'Add ') + (fixed ? TYPE_LABEL[fixed].toLowerCase() : 'task'),
      fields, submit: task ? 'Save' : 'Add',
      onSubmit(d) {
        const type = fixed || d.type;
        const title = (d.title || '').trim();
        if (!title) return 'Please enter a title.';
        if (type !== 'personal' && !d.due) return 'Please choose a due date.';
        const data = { type, title, subjectId: d.subjectId || '', due: d.due || '', notes: (d.notes || '').trim() };
        if (task) Object.assign(task, data);
        else state.tasks.push(Object.assign({ id: uid(), done: false, doneAt: null, created: Date.now() }, data));
        save(); rerender(); toast(task ? 'Task updated' : 'Task added');
      }
    });
  }

  function subjectModal(sub) {
    openModal({
      title: sub ? 'Edit subject' : 'Add subject',
      fields: [{ name: 'name', label: 'Subject / tag name', required: true, maxlength: 40, value: sub && sub.name }],
      submit: sub ? 'Save' : 'Add',
      onSubmit(d) {
        const name = (d.name || '').trim();
        if (!name) return 'Please enter a name.';
        if (state.subjects.some(s => s !== sub && s.name.toLowerCase() === name.toLowerCase()))
          return 'That subject already exists.';
        if (sub) sub.name = name; else state.subjects.push({ id: uid(), name });
        save(); rerender(); toast(sub ? 'Subject updated' : 'Subject added');
      }
    });
  }

  /* ===================== 4. ITEMS (list rows) ===================== */
  function taskItem(t) {
    const meta = [TYPE_LABEL[t.type], subjectName(t.subjectId), dueText(t)].filter(Boolean).join(' · ');
    return `<div class="item${t.done ? ' done' : ''}${isLate(t) ? ' late' : ''}" data-kind="task" data-id="${t.id}">
      <input type="checkbox" class="chk" ${t.done ? 'checked' : ''} aria-label="Mark as done">
      <div class="info"><b>${esc(t.title)}</b><small>${esc(meta)}</small>${t.notes ? `<em>${esc(t.notes)}</em>` : ''}</div>
      <div class="acts"><button type="button" class="mini" data-act="edit">Edit</button><button type="button" class="mini" data-act="del" aria-label="Delete">✕</button></div>
    </div>`;
  }
  function subjectItem(s) {
    const n = state.tasks.filter(t => t.subjectId === s.id).length;
    return `<div class="item" data-kind="subject" data-id="${s.id}">
      <div class="info"><b>${esc(s.name)}</b><small>${plural(n, 'task')}</small></div>
      <div class="acts"><button type="button" class="mini" data-act="edit">Edit</button><button type="button" class="mini" data-act="del" aria-label="Delete">✕</button></div>
    </div>`;
  }
  const miniRow = t => `<div class="mini-row"><span>${esc(t.title)}</span><small>${esc(dueText(t))}</small></div>`;

  // Page ke saare clicks yahan se guzarte hain (event delegation)
  document.addEventListener('click', e => {
    const add = e.target.closest('[data-add]');
    if (add) {
      e.preventDefault();
      if (add.dataset.add === 'subject') subjectModal(); else taskModal({ type: add.dataset.add });
      return;
    }
    const nd = e.target.closest('[data-newday]');
    if (nd) { e.preventDefault(); taskModal({ due: nd.dataset.newday }); return; }

    const act = e.target.closest('[data-act]');
    if (!act) return;
    const row = act.closest('[data-id]');
    if (!row) return;
    const id = row.dataset.id;
    if (row.dataset.kind === 'task') {
      const t = state.tasks.find(x => x.id === id); if (!t) return;
      if (act.dataset.act === 'edit') taskModal({ task: t });
      else confirmBox(`Delete "${t.title}"?`, 'Delete', () => {
        state.tasks = state.tasks.filter(x => x.id !== id); save(); rerender(); toast('Deleted');
      });
    } else {
      const s = state.subjects.find(x => x.id === id); if (!s) return;
      if (act.dataset.act === 'edit') subjectModal(s);
      else confirmBox(`Delete subject "${s.name}"? Its tasks will stay, just without a subject.`, 'Delete', () => {
        state.subjects = state.subjects.filter(x => x.id !== id);
        state.tasks.forEach(t => { if (t.subjectId === id) t.subjectId = ''; });
        save(); rerender(); toast('Deleted');
      });
    }
  });

  // Checkbox tick = task done
  document.addEventListener('change', e => {
    if (!e.target.classList.contains('chk')) return;
    const row = e.target.closest('[data-id]');
    const t = row && state.tasks.find(x => x.id === row.dataset.id);
    if (!t) return;
    t.done = e.target.checked;
    t.doneAt = t.done ? todayStr() : null;
    save(); rerender();
  });

  /* ===================== 5. PAGES ===================== */
  const page = document.body.dataset.page;
  const renderers = {};                    // har page apna render function yahan rakhta hai
  function rerender() { if (renderers[page]) renderers[page](); }

  /* ---------- HOME ---------- */
  function initHome() {
    // FAQ: smooth open/close; ek khulta hai to baaqi band ho jaate hain
    const all = $$('.faq details');
    const reduce = false;   // animation hamesha chale
    const DUR = 300, EASE = 'ease';

    function animate(d, from, to, done) {
      if (d._anim) d._anim.cancel();
      d.style.overflow = 'hidden';
      if (reduce) { done(); d.style.overflow = ''; return; }
      const a = d._anim = d.animate({ height: [from + 'px', to + 'px'] }, { duration: DUR, easing: EASE });
      a.onfinish = () => { d._anim = null; d.style.overflow = ''; done(); };
      a.oncancel = () => { d._anim = null; };
    }
    function closeIt(d) {
      if (!d.open) return;
      d.classList.remove('opening');
      const from = d.offsetHeight, to = d.querySelector('summary').offsetHeight;
      animate(d, from, to, () => { d.open = false; });
    }
    function openIt(d) {
      const from = d.offsetHeight;
      d.open = true;
      const to = d.scrollHeight;
      animate(d, from, to, () => {});
    }
    all.forEach(d => {
      d.querySelector('summary').addEventListener('click', e => {
        e.preventDefault();
        if (d.open && !(d._anim && d._closing)) { d._closing = true; closeIt(d); setTimeout(() => d._closing = false, DUR + 20); }
        else { d._closing = false; all.forEach(o => { if (o !== d) closeIt(o); }); openIt(d); }
      });
    });
  }

  /* ---------- TASKS ---------- */
  function initTasks() {
    $$('[data-list]').forEach(l => { l.dataset.empty = l.innerHTML; });   // HTML wala "No ... yet" yaad rakho
    renderers.tasks = () => {
      Object.keys(TYPE_LABEL).forEach(type => {
        const items = state.tasks.filter(t => t.type === type).sort(cmpTasks);
        const c = $(`[data-count="${type}"]`), l = $(`[data-list="${type}"]`);
        if (c) c.textContent = plural(items.length, 'item');
        if (l) l.innerHTML = items.length ? items.map(taskItem).join('') : l.dataset.empty;
      });
    };
  }

  /* ---------- SUBJECTS ---------- */
  function initSubjects() {
    const l = $('[data-list="subject"]'), c = $('[data-count="subject"]');
    l.dataset.empty = l.innerHTML;
    renderers.subjects = () => {
      const items = state.subjects.slice().sort((a, b) => a.name.localeCompare(b.name));
      c.textContent = plural(items.length, 'item');
      l.innerHTML = items.length ? items.map(subjectItem).join('') : l.dataset.empty;
    };
  }

  /* ---------- CALENDAR ---------- */
  function initCalendar() {
    const grid = $('#calGrid'), label = $('#calLabel');
    const t0 = new Date();
    let cur = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate());
    let view = 'month';

    const tasksOn = ds => state.tasks.filter(t => t.due === ds).sort(cmpTasks);
    const chip = t => `<span class="chip ${t.type}${t.done ? ' done' : ''}" title="${esc(t.title)}">${esc(t.title)}</span>`;
    const dow = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(d => `<div class="dow">${d}</div>`).join('');

    function cell(d, cls, max) {
      const ds = ymd(d), ts = tasksOn(ds), more = ts.length - max;
      return `<div class="day ${cls}${ds === todayStr() ? ' today' : ''}" data-date="${ds}">
        <span class="num">${d.getDate()}</span>${ts.slice(0, max).map(chip).join('')}${more > 0 ? `<span class="more-chip">+${more} more</span>` : ''}</div>`;
    }

    function render() {
      const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      if (view === 'month') {
        label.textContent = cur.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const first = new Date(cur.getFullYear(), cur.getMonth(), 1);
        const start = addDays(first, -first.getDay());
        let h = dow;
        for (let i = 0; i < 42; i++) {
          const d = addDays(start, i);
          h += cell(d, d.getMonth() === cur.getMonth() ? '' : 'other', 3);
        }
        grid.innerHTML = h;
      } else if (view === 'week') {
        const start = addDays(cur, -cur.getDay()), end = addDays(start, 6);
        label.textContent = `${short(start)} – ${end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
        let h = dow;
        for (let i = 0; i < 7; i++) h += cell(addDays(start, i), 'week', 10);
        grid.innerHTML = h;
      } else {
        const ds = ymd(cur), ts = tasksOn(ds);
        label.textContent = cur.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        grid.innerHTML = `<div class="day-view">
          <button type="button" class="btn" data-newday="${ds}">+ Add task for this day</button>
          <div class="list">${ts.length ? ts.map(taskItem).join('') : '<div class="empty-row">Nothing planned for this day.</div>'}</div></div>`;
      }
      $$('[data-view]').forEach(a => a.classList.toggle('on', a.dataset.view === view));
    }

    function move(dir) {
      if (view === 'month') cur = new Date(cur.getFullYear(), cur.getMonth() + dir, 1);
      else cur = addDays(cur, dir * (view === 'week' ? 7 : 1));
      render();
    }
    $('#calPrev').addEventListener('click', () => move(-1));
    $('#calNext').addEventListener('click', () => move(1));
    $('#calToday').addEventListener('click', e => { e.preventDefault(); const n = new Date(); cur = new Date(n.getFullYear(), n.getMonth(), n.getDate()); render(); });
    $$('[data-view]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); view = a.dataset.view; render(); }));
    grid.addEventListener('click', e => {                 // kisi din par click = us din ka Day view
      const c = e.target.closest('.day[data-date]');
      if (c) { cur = parse(c.dataset.date); view = 'day'; render(); }
    });
    renderers.calendar = render;
  }

  /* ---------- STUDY (timer) ---------- */
  const nextAssessment = () => state.tasks.filter(t => !t.done && t.type !== 'personal' && t.due)
    .sort(cmpTasks)[0];

  function initStudy() {
    const sel = $('#studySelect'), tagSel = $('#studyTag'), btn = $('#timerBtn'), fin = $('#finishBtn'), disp = $('#timeDisplay'), card = $('#studyCard');
    const emptyHTML = card.innerHTML;
    const placeholder = sel.options[0].textContent;

    // timer = { taskId, elapsed (ms), startedAt (chal raha ho to time, warna null) }
    let timer = { taskId: '', tagId: '', elapsed: 0, startedAt: null };
    try { Object.assign(timer, JSON.parse(localStorage.getItem(TKEY) || '{}')); } catch (e) {}
    const saveTimer = () => { try { localStorage.setItem(TKEY, JSON.stringify(timer)); } catch (e) {} };
    const ms = () => timer.elapsed + (timer.startedAt ? Date.now() - timer.startedAt : 0);
    const clock = s => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(Math.floor(s % 60))}`;

    function fillSelect() {
      const open = state.tasks.filter(t => !t.done || t.id === timer.taskId).sort(cmpTasks);
      sel.innerHTML = `<option value="">${esc(placeholder)}</option><option value="general">Study</option>` +
        open.map(t => `<option value="${t.id}">${esc(TYPE_LABEL[t.type] + ': ' + t.title)}</option>`).join('');
      const ok = timer.taskId === 'general' || state.tasks.some(t => t.id === timer.taskId);
      if (!ok) timer.taskId = '';
      sel.value = timer.taskId;
      tagSel.innerHTML = '<option value="">↳ Tag (optional)</option>' +
        state.subjects.slice().sort((a, b) => a.name.localeCompare(b.name))
          .map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
      if (!state.subjects.some(s => s.id === timer.tagId)) timer.tagId = '';
      tagSel.value = timer.tagId;
    }

    function updateUI() {
      disp.textContent = clock(ms() / 1000);
      const running = !!timer.startedAt, started = ms() > 0;
      btn.textContent = running ? 'Pause' : started ? 'Resume' : 'Start Timer';
      fin.hidden = !started;
      sel.disabled = started;
      tagSel.disabled = started;
    }

    function renderCard() {
      const next = nextAssessment();
      const recent = state.sessions.slice(-5).reverse();
      if (!next && !recent.length) { card.innerHTML = emptyHTML; return; }
      let h = '';
      if (next) {
        const sub = subjectName(next.subjectId);
        h += `<h2>Up next: ${esc(next.title)}</h2>
          <p>${esc([TYPE_LABEL[next.type], sub, dueText(next)].filter(Boolean).join(' · '))}</p>
          <button type="button" class="btn" style="margin-top:14px" data-pick="${next.id}">Study this now</button>`;
      } else {
        h += `<h2>No active/ current assignments</h2><p>Plan, study or review another assessment.</p>`;
      }
      if (recent.length) {
        const today = state.sessions.filter(s => s.date === todayStr()).reduce((a, s) => a + s.seconds, 0);
        h += `<h2 style="margin-top:30px">Recent sessions</h2><p>Studied today: ${fmtDur(today)}</p><div class="list">` +
          recent.map(s => `<div class="mini-row"><span>${esc(s.label)}${subjectName(s.tagId) ? ` <span class="tag">${esc(subjectName(s.tagId))}</span>` : ''}</span><small>${fmtDur(s.seconds)} · ${esc(fmtDate(s.date))}</small></div>`).join('') + '</div>';
      }
      card.innerHTML = h;
    }

    function syncTag() {                       // task chuno to uska subject tag khud lag jaye
      const t = state.tasks.find(x => x.id === sel.value);
      if (t && t.subjectId) tagSel.value = t.subjectId;
    }
    sel.addEventListener('change', syncTag);

    btn.addEventListener('click', () => {
      if (timer.startedAt) {                         // chal raha hai -> pause
        timer.elapsed = ms(); timer.startedAt = null;
      } else {                                       // start / resume
        if (!sel.value) { toast('Choose what you’re studying first.'); sel.focus(); return; }
        timer.taskId = sel.value; timer.tagId = tagSel.value; timer.startedAt = Date.now();
      }
      saveTimer(); updateUI();
    });

    fin.addEventListener('click', () => {
      const seconds = Math.floor(ms() / 1000);
      if (seconds >= 5) {
        const t = state.tasks.find(x => x.id === timer.taskId);
        const tagId = timer.tagId || (t ? t.subjectId : '') || '';
        state.sessions.push({ id: uid(), taskId: timer.taskId, tagId, label: t ? t.title : 'Study', seconds, date: todayStr() });
        save(); toast(`Saved ${fmtDur(seconds)} session`);
      } else toast('Too short to save — timer reset.');
      timer = { taskId: '', tagId: '', elapsed: 0, startedAt: null };
      saveTimer(); fillSelect(); updateUI(); renderCard();
    });

    card.addEventListener('click', e => {
      const p = e.target.closest('[data-pick]');
      if (!p) return;
      if (ms() > 0) { toast('Finish the current session first.'); return; }
      sel.value = p.dataset.pick; syncTag(); window.scrollTo({ top: 0, behavior: 'smooth' });
      toast('Selected — press Start Timer');
    });

    renderers.study = () => { fillSelect(); renderCard(); updateUI(); };
    renderers.study();
    setInterval(updateUI, 250);
  }

  /* ---------- ASSESSMENTS ---------- */
  function initAssessments() {
    // values ki list ko SVG polyline ke "points" mein badalta hai
    function plot(vals) {
      const max = Math.max.apply(null, vals) || 1;
      return vals.map((v, i) => `${(8 + i * 84 / (vals.length - 1)).toFixed(1)},${(90 - v / max * 80).toFixed(1)}`).join(' ');
    }
    const duePerWeek = type => [0, 1, 2, 3, 4].map(i => {
      const a = ymd(addDays(new Date(), i * 7)), b = ymd(addDays(new Date(), i * 7 + 7));
      return state.tasks.filter(t => t.type === type && !t.done && t.due >= a && t.due < b).length;
    });
    $$('[data-list]').forEach(l => { l.dataset.empty = l.innerHTML; });

    renderers.assessments = () => {
      ['exam', 'assignment'].forEach(type => {
        const all = state.tasks.filter(t => t.type === type);
        const pending = all.filter(t => !t.done).sort(cmpTasks);
        $(`[data-count="${type}"]`).textContent = `${plural(all.length, 'item')} · ${pending.length} pending`;
        $(`[data-list="${type}"]`).innerHTML = pending.length ? pending.slice(0, 3).map(miniRow).join('') : $(`[data-list="${type}"]`).dataset.empty;
        $(`#line-${type}`).setAttribute('points', plot(duePerWeek(type)));
      });
      const days = [6, 5, 4, 3, 2, 1, 0].map(n => ymd(addDays(new Date(), -n)));
      $('#line-study').setAttribute('points', plot(days.map(d => state.sessions.filter(s => s.date === d).reduce((a, s) => a + s.seconds, 0))));
      $('#line-done').setAttribute('points', plot(days.map(d => state.tasks.filter(t => t.doneAt === d).length)));

      const ass = state.tasks.filter(t => t.type !== 'personal');
      const done = ass.filter(t => t.done).length;
      const total = state.sessions.reduce((a, s) => a + s.seconds, 0);
      $('#progressText').textContent = `${done} of ${ass.length} assessments completed · ${fmtDur(total)} studied in total.`;
    };
  }

  /* ---------- SETTINGS ---------- */
  function initSettings() {
    $('#themeBtn').addEventListener('click', () => {
      const prim = state.primary || '#000000';
      const sec  = state.secondary || '#e8e8e8';
      openModal({
        title: 'Choose a theme',
        html: `
          <div class="swatches">${Object.keys(THEMES).map(k =>
            `<button type="button" class="swatch${state.theme === k ? ' on' : ''}" data-theme-pick="${k}">
              <i style="background:${k === 'custom' ? prim : THEMES[k].color};box-shadow:inset 0 0 0 1.5px ${k === 'custom' ? prim : (THEMES[k].primary || '#000')}"></i>
              ${THEMES[k].label}
            </button>`).join('')}
          </div>
          <div class="custom-colors" ${state.theme === 'custom' ? '' : 'hidden'}>
            <label class="color-row"><span>Primary (buttons, accents, icons)</span>
              <input type="color" name="primary" value="${esc(prim)}" id="primaryColor">
            </label>
            <label class="color-row"><span>Secondary (background)</span>
              <input type="color" name="secondary" value="${esc(sec)}" id="secondaryColor">
            </label>
            <p class="hint">Primary tints buttons, header, footer and icons. Secondary is the page background.</p>
          </div>`,
        submit: 'Apply',
        setup(form) {
          const customBox = $('.custom-colors', form);
          form.addEventListener('click', e => {
            const b = e.target.closest('[data-theme-pick]');
            if (!b) return;
            const key = b.dataset.themePick;
            state.theme = key;
            $$('.swatch', form).forEach(s => s.classList.toggle('on', s === b));
            if (customBox) customBox.hidden = key !== 'custom';
            // live preview for presets
            if (key !== 'custom') {
              applyTheme();
            }
          });
          // live preview while dragging color wheels
          form.addEventListener('input', e => {
            if (e.target.name === 'primary' || e.target.name === 'secondary') {
              state.theme = 'custom';
              state.primary = form.primary.value;
              state.secondary = form.secondary.value;
              $$('.swatch', form).forEach(s => s.classList.toggle('on', s.dataset.themePick === 'custom'));
              if (customBox) customBox.hidden = false;
              applyTheme();
            }
          });
        },
        onSubmit(d) {
          if (state.theme === 'custom') {
            state.primary = d.primary || '#000000';
            state.secondary = d.secondary || '#e8e8e8';
          }
          save();
          applyTheme();
          toast(state.theme === 'custom' ? 'Custom theme applied' : `Theme: ${THEMES[state.theme].label}`);
        }
      });
    });
  }

  /* ---------- DATA ---------- */
  function initData() {
    const clearBtn = $('#clearBtn');
    const resetBtn = $('#resetBtn');
    if (clearBtn) clearBtn.addEventListener('click', () => confirmBox(
      'This deletes ALL tasks, subjects and study sessions for the current account. Your login stays. This cannot be undone.', 'Clear everything', () => {
        state.subjects = [];
        state.tasks = [];
        state.sessions = [];
        try { localStorage.removeItem(TKEY); } catch (e) {}
        save(); applyTheme(); initAccount(); toast('All data cleared');
        rerender();
      }));
    if (resetBtn) resetBtn.addEventListener('click', () => confirmBox(
      'Reset theme and display name back to default? Your tasks stay safe.', 'Reset', () => {
        state.theme = 'classic';
        state.primary = '#000000';
        state.secondary = '#e8e8e8';
        // keep username as display name
        const u = currentUser();
        state.name = (u && (u.displayName || u.username)) || '';
        save(); applyTheme(); initAccount(); toast('Settings reset');
      }));
  }

  /* ---------- ACCOUNT (header link) ---------- */
  function initAccount() {
    const a = $('#accountLink');
    if (!a) return;
    const u = currentUser();
    if (!a.dataset.wired) {
      a.dataset.wired = '1';
      a.addEventListener('click', e => {
        e.preventDefault();
        if (!currentUser()) {
          location.href = 'login.html';
          return;
        }
        openModal({
          title: 'Account',
          fields: [
            { name: 'name', label: 'Display name', maxlength: 40, value: state.name }
          ],
          submit: 'Save name',
          html: `<p style="font-size:.7rem;opacity:.75;margin:0 0 12px">Signed in as <b>${esc((currentUser() || {}).username || '')}</b></p>
            <button type="button" class="btn ghost" id="logoutBtn" style="width:100%;margin-top:4px;margin-bottom:10px">Log out</button>`,
          setup(form) {
            const btn = form.querySelector('#logoutBtn');
            if (btn) btn.addEventListener('click', () => {
              setSession(null);
              try { localStorage.removeItem(TKEY); } catch (e) {}
              location.href = 'login.html';
            });
          },
          onSubmit(d) {
            state.name = (d.name || '').trim();
            save();
            initAccount();
            toast(state.name ? `Hi, ${state.name}!` : 'Name updated');
          }
        });
      });
    }
    if (u) {
      a.textContent = state.name ? `Hi, ${state.name}` : `Hi, ${u.username}`;
    } else {
      a.textContent = 'Sign in';
      a.href = 'login.html';
    }
  }

  /* ---------- LOGIN / SIGNUP PAGE ---------- */
  function initLogin() {
    const tabs = $$('.tabs button');
    const loginForm = $('#loginForm');
    const signupForm = $('#signupForm');
    const errEl = $('#formError');
    const okEl = $('#formSuccess');

    function showErr(msg) {
      if (okEl) { okEl.classList.remove('show'); okEl.textContent = ''; }
      if (errEl) { errEl.textContent = msg || ''; errEl.classList.toggle('show', !!msg); }
    }
    function showOk(msg) {
      if (errEl) { errEl.classList.remove('show'); errEl.textContent = ''; }
      if (okEl) { okEl.textContent = msg || ''; okEl.classList.toggle('show', !!msg); }
    }

    tabs.forEach(btn => {
      btn.addEventListener('click', () => {
        tabs.forEach(b => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
        });
        const isLogin = btn.dataset.tab === 'login';
        if (loginForm) loginForm.hidden = !isLogin;
        if (signupForm) signupForm.hidden = isLogin;
        showErr('');
        showOk('');
      });
    });

    if (loginForm) {
      loginForm.addEventListener('submit', e => {
        e.preventDefault();
        showErr('');
        const username = (loginForm.username.value || '').trim().toLowerCase();
        const password = loginForm.password.value || '';
        if (!username || !password) { showErr('Please enter username and password.'); return; }
        const users = getUsers();
        const u = users.find(x => x.username.toLowerCase() === username);
        if (!u || u.passHash !== hashPass(password)) {
          showErr('Wrong username or password.');
          return;
        }
        setSession(u.id);
        state = loadUserData(u);
        showOk('Signed in! Redirecting…');
        setTimeout(() => { location.href = 'tasks.html'; }, 600);
      });
    }

    if (signupForm) {
      signupForm.addEventListener('submit', e => {
        e.preventDefault();
        showErr('');
        const username = (signupForm.username.value || '').trim().toLowerCase();
        const displayName = (signupForm.displayName.value || '').trim();
        const password = signupForm.password.value || '';
        const password2 = signupForm.password2.value || '';

        if (!/^[a-z0-9_]{3,30}$/i.test(username)) {
          showErr('Username must be 3–30 characters (letters, numbers, underscore only).');
          return;
        }
        if (password.length < 4) {
          showErr('Password must be at least 4 characters.');
          return;
        }
        if (password !== password2) {
          showErr('Passwords do not match.');
          return;
        }
        const users = getUsers();
        if (users.some(x => x.username.toLowerCase() === username)) {
          showErr('That username is already taken on this device. Choose another.');
          return;
        }
        const newUser = {
          id: uid(),
          username,
          passHash: hashPass(password),
          displayName: displayName || username,
          data: freshData()
        };
        newUser.data.name = newUser.displayName;
        users.push(newUser);
        saveUsers(users);
        setSession(newUser.id);
        state = loadUserData(newUser);
        showOk('Account created! Redirecting…');
        setTimeout(() => { location.href = 'tasks.html'; }, 700);
      });
    }
  }

  /* ---------- Collapsible section headers (Subjects / Tasks / Assessments) ---------- */
  function initCollapsibles() {
    const PROPS = ['height', 'marginTop', 'marginBottom', 'paddingTop', 'paddingBottom'];
    const DUR = 300, EASE = 'ease';
    const snap = el => { const cs = getComputedStyle(el), o = { opacity: cs.opacity }; PROPS.forEach(p => o[p] = cs[p]); return o; };
    const zero = () => { const o = { opacity: 0 }; PROPS.forEach(p => o[p] = '0px'); return o; };

    function run(els, open) {
      els.forEach(el => {
        const hidden = el.style.display === 'none';
        const cur = hidden ? zero() : snap(el);
        if (el._anim) { el._anim.cancel(); el._anim = null; }
        el.style.overflow = 'hidden';
        let from = cur, to;
        if (open) { el.style.display = ''; to = snap(el); }
        else { to = zero(); }
        const a = el._anim = el.animate([from, to], { duration: DUR, easing: EASE, fill: 'forwards' });
        a.onfinish = () => {
          if (!open) el.style.display = 'none';
          el.style.overflow = '';
          a.cancel(); el._anim = null;
        };
      });
    }

    function wire(group, targets) {
      const head = group.querySelector('div');
      if (!head || !targets.length) return;
      head.classList.add('collapse-head');
      head.setAttribute('role', 'button'); head.tabIndex = 0; head.setAttribute('aria-expanded', 'true');
      const toggle = () => {
        const open = group.classList.contains('collapsed');
        group.classList.toggle('collapsed', !open);
        head.setAttribute('aria-expanded', String(open));
        run(targets, open);
      };
      head.addEventListener('click', toggle);
      head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    }

    if (page === 'tasks' || page === 'subjects') {
      $$('section.card.group').forEach(g => {
        const list = g.nextElementSibling;
        if (list && list.matches('.list')) wire(g, [list]);
      });
    } else if (page === 'assessments') {
      $$('.chart-grid > .card').forEach(card => {
        const g = card.querySelector('.group');
        const rest = []; let n = g && g.nextElementSibling;
        while (n) { rest.push(n); n = n.nextElementSibling; }
        if (g) wire(g, rest);
      });
    }
  }

  /* ===================== 6. START ===================== */
  // Auth gate + load user data
  (function boot() {
    const publicPages = ['home', 'about', 'services', 'login'];
    const u = currentUser();

    if (page === 'login') {
      // Already signed in? go to app
      if (u) {
        location.replace('tasks.html');
        return;
      }
    } else if (!publicPages.includes(page)) {
      // Protected pages require a session
      if (!u) {
        location.replace('login.html');
        return;
      }
    }

    // Load this user's data (or empty for public pages)
    if (u) state = loadUserData(u);
    else state = freshData();

    applyTheme();
    initAccount();
    const inits = {
      home: initHome, tasks: initTasks, subjects: initSubjects, calendar: initCalendar,
      study: initStudy, assessments: initAssessments, settings: initSettings, data: initData,
      login: initLogin
    };
    if (inits[page]) inits[page]();
    initCollapsibles();
    rerender();
  })();
})();
