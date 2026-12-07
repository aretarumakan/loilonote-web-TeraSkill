/* loilo-helpers.js v2.0.0 — ロイロノート・スクール Web版 (loilonote.app) を正確に操作する補助関数（非公式）
 *
 * 使い方: ページ内で JavaScript を実行できる手段で、この全文を一度実行する → window.LN ができる。
 *         ページを再読み込みしたら入れ直す（ノート⇔カードの行き来では消えない）。ほぼすべて async なので await を付ける。
 *         入れ方と使い方の説明は SKILL.md。短縮版 loilo-helpers.min.js は tools/build.mjs が作る（直接は編集しない）。
 * しくみ: ロイロノートはカードを canvas に描くが、キーボード操作・読み上げ用に「カードの一覧」を DOM にも持っている
 *         （.a11yCard。カードの id・種類・書かれた文字・入れ子の関係が分かる）。その要素にフォーカスが当たると、
 *         画面上の正確な位置と大きさも分かる。LN はこれを読み、動かすときだけ canvas へポインター操作を送る。
 * 単位 : u = 親の幅の 1/1000。ページ直下のカードなら、開いているページの左上が (0, 0)、4:3 のページは 1000 × 750。
 *         カードの中のカード（入れ子）は、その親カードの左上が (0, 0)、親カードの幅が 1000。
 * t    : カードを指す引数。LN.cards() の要素、id（先頭 4 文字以上）、カードに書かれた文字（完全一致 → 部分一致）、
 *         画面上の点 [x, y]（px）のどれか。
 * 注意 : Escape キーは、メニューも文字入力も出ていないときに送ると「戻る」になる（カードやノートを閉じてしまう）。
 *         自分では送らず、LN.dismiss() / LN.blur() を使う。
 */
(() => {
  const LN = (window.LN = { version: '2.0.0' });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  // fn() が真になるまで待つ（最長 ms）。最後の値を返す。
  const until = async (fn, ms = 2000, step = 40) => { for (const t0 = performance.now(); ; await sleep(step)) { const v = fn(); if (v || performance.now() - t0 > ms) return v; } };
  const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent);
  const RING = 6; // フォーカスの枠は、カードの枠より 6px 外側に出る
  const OFF = 30; // 選択したカードの印（▶◀▲▼●）の中心は、カードの辺から 30px 外側
  const TOL = 0.06; // 位置・大きさの合わせ込みで許すずれ（px）
  const ADV = 0.933; // 全角 1 文字の幅 ÷ 文字の大きさ（実測）
  const COLORS = {
    しろいろ: [255, 255, 255], ピンクいろ: [255, 204, 220], あかいろ: [199, 53, 50], うすきいろ: [255, 247, 168],
    きいろ: [246, 198, 7], うすみどりいろ: [202, 239, 209], みどりいろ: [2, 133, 93], うすあおいろ: [179, 221, 252],
    あおいろ: [10, 59, 143], 濃いあおいろ: [25, 51, 94], くろいろ: [0, 0, 0],
  };
  const colorName = (c) => Object.keys(COLORS).find((k) => COLORS[k].every((v, i) => Math.abs(v - c[i]) <= 6)) || null;
  LN.sleep = sleep;
  LN.COLORS = COLORS;

  /* ================= 1. 画面の状態 ================= */

  // カードを開いた画面（編集画面）なら true、ノート（カードが並ぶ画面）なら false。
  LN.inEditor = () => !!document.querySelector('.editorCanvas canvas');
  LN.canvas = () =>
    document.querySelector('.editorCanvas canvas.canvas') || document.querySelector('.editorCanvas canvas') ||
    document.querySelector('.mainCanvas canvas') || document.querySelector('canvas');
  // 編集画面で、何もない所をクリックしたあとはツールバーが隠れる（全画面表示）。この間はクリックが「表示を戻す」だけに使われ、
  // カードの位置も読めない。LN.ready() で戻す。
  LN.uiHidden = () => { const h = document.querySelector('.editorHeader'); return LN.inEditor() && !!h && getComputedStyle(h).visibility === 'hidden'; };

  /* ================= 2. カードの一覧を読む（DOM） ================= */

  const tree = () => document.querySelector(LN.inEditor() ? '.a11yEditor' : '.a11yMainCanvas');
  // いま開いているもの: 編集画面では開いているカード（ページ）、ノートではノート全体。
  const rootOf = () => { const a = tree(); return a && (LN.inEditor() ? a.querySelector('.a11yCard[data-editor-root=true]') : a); };
  const body = (c) => c && c.querySelector(':scope > .a11y-card-content');
  const kidsOf = (c) => [...c.querySelectorAll('.a11yCard')].filter((k) => k.parentElement.closest('.a11yCard, .a11yNote') === c);
  const parentOf = (c) => c.parentElement.closest('.a11yCard');
  const idOf = (c) => (c && c.dataset && c.dataset.cardId) || '';
  const textOf = (c) => (body(c) && body(c).getAttribute('aria-description')) || '';
  const typeOf = (c) => (body(c) && body(c).getAttribute('aria-label')) || '';
  // 選択中のカードには「開く」「カードを変形」のボタンが足される。
  const isSel = (c) => [...c.children].some((x) => /^(開く|カードを変形)/.test(x.getAttribute('aria-label') || ''));
  const selOf = () => { const r = rootOf(); return (r && [...r.querySelectorAll('.a11yCard')].find(isSel)) || null; };
  const byId = (id) => { const r = rootOf(); return (r && [...r.querySelectorAll('.a11yCard')].find((c) => idOf(c) === id)) || null; };
  const live = (c) => byId(idOf(c)) || c; // 操作のあとで要素が作り直されていても追いかける

  // LN で作ったカードの id（LN.remove はこれだけを消す）。再読み込みしても残るよう sessionStorage に置く。
  const created = new Set(JSON.parse(sessionStorage.getItem('LN_CREATED') || '[]'));
  const remember = (id) => { created.add(id); sessionStorage.setItem('LN_CREATED', JSON.stringify([...created].slice(-500))); };

  // 窓の大きさが変わった直後は、画面の配置が古いまま読めてしまう（ブラウザ操作ツールがつながると「デバッグ中」の帯が出て、
  // 窓が少し縮む）。しばらく読んでいなかったとき（＝別の実行の最初）と、大きさが変わった直後は、落ち着くまで待つ。
  const win = window.__LN_win || (window.__LN_win = { t: -1e9 });
  if (!win.on) { win.on = true; addEventListener('resize', () => { win.t = performance.now(); }); }
  let seen = -1e9;
  async function calm() {
    if (performance.now() - seen > 1500) await sleep(300);
    while (performance.now() - win.t < 400) await sleep(100);
    seen = performance.now();
  }

  // カード（またはページ）の、画面上の枠 {x, y, w, h}（px）。フォーカスの合図を送ると、アプリが要素に位置を書き込む。
  // ツールバーが隠れている間は null（先に LN.ready() で戻す）。
  async function frameOf(c) {
    await calm();
    const el = body(c);
    if (!el || LN.uiHidden()) return null;
    const real = document.activeElement === el;
    if (!real || !el.style.width) { el.dispatchEvent(new FocusEvent('focus')); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); }
    await until(() => el.style.width, 600, 16);
    const r = el.style.width ? el.getBoundingClientRect() : null;
    if (!real) { el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); }
    return r && { x: r.x + RING, y: r.y + RING, w: r.width - 2 * RING, h: r.height - 2 * RING };
  }

  const frame = async (c) => {
    const f = await frameOf(c);
    if (!f) throw new Error('カードの位置を読めません（ツールバーが隠れているか、画面が切り替わる途中です）');
    return f;
  };

  // 開いているページの枠（px）と、1u あたりの px。ノートの画面では null。
  async function pageFrame() {
    if (!LN.inEditor()) return null;
    let f = await frameOf(rootOf());
    if (!f) { await LN.ready(); f = await frameOf(rootOf()); }
    if (!f) throw new Error('ページの位置を読めません（画面が切り替わる途中か、対応していない画面です）');
    f.u = f.w / 1000;
    return f;
  }

  // カードの見た目の色（背景色の目安）。枠の 3px 内側をひと回り読み、いちばん多い色を返す（文字や中のカードに当たった所は
  // 少数派になる）。画面の絵から読むので、透明のカードは下に見えている色になる。読めないときは undefined。
  function bgAt(f) {
    const cv = LN.canvas(), r = cv.getBoundingClientRect(), k = cv.width / r.width;
    if (f.w < 8 || f.h < 8) return undefined;
    const x0 = Math.round((f.x + 3 - r.left) * k), y0 = Math.round((f.y + 3 - r.top) * k);
    const x1 = Math.round((f.x + f.w - 3 - r.left) * k), y1 = Math.round((f.y + f.h - 3 - r.top) * k);
    const n = {}, rgb = {};
    let ctx;
    const read = (x, y, w, h) => {
      const X = Math.max(0, x), Y = Math.max(0, y), W = Math.min(cv.width, x + w) - X, H = Math.min(cv.height, y + h) - Y;
      if (W < 1 || H < 1) return;
      const d = ctx.getImageData(X, Y, W, H).data, step = Math.max(1, Math.floor((W * H) / 48)) * 4;
      for (let i = 0; i < d.length; i += step) {
        const key = d[i + 3] < 10 ? '透明' : (d[i] >> 2) + ',' + (d[i + 1] >> 2) + ',' + (d[i + 2] >> 2);
        n[key] = (n[key] || 0) + 1;
        rgb[key] = [d[i], d[i + 1], d[i + 2]];
      }
    };
    try {
      ctx = cv.getContext('2d');
      read(x0, y0, x1 - x0 + 1, 1); read(x0, y1, x1 - x0 + 1, 1); read(x0, y0, 1, y1 - y0 + 1); read(x1, y0, 1, y1 - y0 + 1);
    } catch (e) { return undefined; }
    const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
    return !top ? undefined : top === '透明' ? '透明' : colorName(rgb[top]) || 'rgb(' + rgb[top].join(',') + ')';
  }

  // カード情報を作る。par = 親の枠（px）。戻り値 [情報, 枠]。
  async function measure(c, par) {
    const f = await frameOf(c), o = { id: idOf(c).slice(0, 8), type: typeOf(c), text: textOf(c) };
    if (f) {
      if (par === undefined) { const p = parentOf(c); par = p ? await frameOf(p) : null; }
      if (par) { const u = par.w / 1000; Object.assign(o, { x: r1((f.x - par.x) / u), y: r1((f.y - par.y) / u), w: r1(f.w / u), h: r1(f.h / u) }); }
      if (o.type !== '画像カード') o.bg = bgAt(f);
      o.px = { x: r2(f.x), y: r2(f.y), w: r2(f.w), h: r2(f.h) };
    }
    const n = kidsOf(c).length;
    if (n) o.kids = n;
    if (isSel(c)) o.selected = true;
    return [o, f];
  }

  // t（カードの指定）を要素に直す。ページ直下のカードを優先し、なければ入れ子の中も探す。
  async function pick(t) {
    const root = rootOf();
    if (!root) throw new Error('ノートかカードを開いてから使ってください');
    if (t && t.nodeType === 1) return live(t);
    const all = [...root.querySelectorAll('.a11yCard')], top = kidsOf(root);
    if (Array.isArray(t)) {
      let best = null, area = Infinity;
      for (const c of all) {
        const f = await frameOf(c);
        if (f && t[0] >= f.x && t[0] <= f.x + f.w && t[1] >= f.y && t[1] <= f.y + f.h && f.w * f.h < area) { best = c; area = f.w * f.h; }
      }
      if (!best) throw new Error('その点にカードはありません');
      return best;
    }
    if (t && typeof t === 'object') t = t.id || t.text;
    if (typeof t !== 'string' || !t) throw new Error('カードの指定は、LN.cards() の要素・id・カードに書かれた文字・[x, y] のどれかで行います');
    const hex = /^[0-9a-f-]{4,}$/i.test(t);
    const tests = [(c) => idOf(c) === t, (c) => textOf(c) === t, (c) => hex && idOf(c).startsWith(t.toLowerCase()), (c) => textOf(c).includes(t)];
    for (const test of tests) for (const set of [top, all]) {
      const hit = set.filter(test);
      if (hit.length === 1) return hit[0];
      if (hit.length > 1) throw new Error('「' + t + '」に当てはまるカードが ' + hit.length + ' 枚あります。id で指定してください: ' + hit.map((c) => idOf(c).slice(0, 8)).join(', '));
    }
    throw new Error('「' + t + '」に当てはまるカードが、開いている画面にありません');
  }

  // 開いているページ（編集画面のみ）。h = 高さ（u。4:3 なら 750 前後）、u = 1u あたりの px。
  LN.page = async () => {
    const P = await pageFrame(), root = rootOf();
    return P && { id: idOf(root).slice(0, 8), type: typeOf(root), text: textOf(root), w: 1000, h: r1(P.h / P.u), u: r2(P.u), kids: kidsOf(root).length, px: { x: r2(P.x), y: r2(P.y), w: r2(P.w), h: r2(P.h) } };
  };

  // カードの一覧。編集画面ではページ直下のカード（{ deep: true } で入れ子の中も。depth と parent が付く）。
  // 要素 = { id, type, text, x, y, w, h（親基準の u）, bg（見た目の色。背景色の目安）, px（画面上の px）, kids（子カードの枚数）, selected }
  // ノートの画面では x, y, w, h は付かない（px だけ）。
  LN.cards = async (opts = {}) => {
    await LN.ready();
    const root = rootOf();
    if (!root) throw new Error('ノートかカードを開いてから使ってください');
    const out = [];
    const walk = async (c, f, depth, pid) => {
      for (const k of kidsOf(c)) {
        const [o, kf] = await measure(k, f);
        if (opts.deep) { o.depth = depth; if (pid) o.parent = pid; }
        out.push(o);
        if (opts.deep && o.kids) await walk(k, kf, depth + 1, o.id);
      }
    };
    await walk(root, await pageFrame(), 0, '');
    return out;
  };

  // 配置の一覧を、読みやすい文字列で返す（入れ子は字下げ）。揃っているかを数字で確かめる用。{ deep: false } で直下だけ。
  LN.layout = async (opts = {}) => {
    const P = await LN.page(), list = await LN.cards({ deep: opts.deep !== false });
    const cut = (s) => { s = s.replace(/\n/g, '⏎'); return s.length > 20 ? s.slice(0, 19) + '…' : s; };
    const lines = list.map((o) => '  '.repeat(o.depth || 0) + o.id + ' ' + (o.x == null ? 'px(' + o.px.x + ', ' + o.px.y + ') ' + o.px.w + '×' + o.px.h : '(' + o.x + ', ' + o.y + ') ' + o.w + '×' + o.h) + ' ' + o.type.replace('カード', '') + (o.bg ? ' ' + o.bg : '') + ' 「' + cut(o.text) + '」');
    if (P) lines.unshift('ページ ' + P.id + ' 1000×' + P.h + ' ' + P.type + ' 「' + cut(P.text) + '」');
    return lines.join('\n');
  };

  LN.card = async (t) => { await LN.ready(); return (await measure(await pick(t)))[0]; }; // カード 1 枚の情報
  LN.text = async (t) => textOf(await pick(t)); // カードに書かれた文字
  LN.selected = async () => { await LN.ready(); const c = selOf(); return c ? (await measure(c))[0] : null; }; // 選択中のカード（なければ null）
  // カードを直接開く URL（ページを移動すると LN は消えるので入れ直す）。
  LN.url = async (t) => location.origin + location.pathname.split('/').slice(0, 4).join('/') + '/' + idOf(await pick(t));

  // 配置の点検。直したほうがよさそうな所を文字列の配列で返す（空なら問題なし）。入れ子の中も見る。
  //   はみ出し: 親の外に出ている ／ 重なり: 同じ階層のカード同士が重なっている（わざと重ねたなら無視）
  //   ずれ: 同じ階層のカードの端・幅・高さが、少しだけ（4u 未満）違う（揃えそこねの疑い。値ごとにカードの id を並べる）
  LN.lint = async () => {
    const P = await LN.page(), list = await LN.cards({ deep: true }), out = [], groups = {};
    const name = (o) => o.id.slice(0, 4) + '「' + o.text.replace(/\n/g, ' ').slice(0, 8) + '」';
    for (const o of list) if (o.x != null) (groups[o.parent || ''] = groups[o.parent || ''] || []).push(o);
    for (const pid in groups) {
      const g = groups[pid], par = list.find((o) => o.id === pid), H = par ? (1000 * par.px.h) / par.px.w : P.h;
      const where = par ? name(par) + ' の中 ' : '';
      for (const a of g) if (a.x < -0.2 || a.y < -0.2 || a.x + a.w > 1000.2 || a.y + a.h > H + 0.2) out.push('はみ出し: ' + name(a));
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const a = g[i], b = g[j];
        if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5) out.push('重なり: ' + name(a) + ' と ' + name(b));
      }
      for (const [k, fn] of [['左端', (o) => o.x], ['上端', (o) => o.y], ['右端', (o) => o.x + o.w], ['下端', (o) => o.y + o.h], ['幅', (o) => o.w], ['高さ', (o) => o.h]]) {
        const v = g.map((o) => [r1(fn(o)), o.id.slice(0, 4)]).sort((a, b) => a[0] - b[0]);
        for (let i = 0, j; i < v.length; i = j) {
          for (j = i + 1; j < v.length && v[j][0] - v[j - 1][0] < 4; j++);
          if (v[j - 1][0] - v[i][0] <= 0.3) continue; // 離れているか、ぴったり同じ
          const m = new Map();
          for (const [val, id] of v.slice(i, j)) m.set(val, (m.get(val) || []).concat(id));
          out.push('ずれ: ' + where + k + ' ' + [...m].map(([val, ids]) => val + ' = ' + ids.join(' ')).join(' ／ '));
        }
      }
    }
    return out;
  };

  /* ================= 3. ポインター操作（canvas へ直接） ================= */

  LN.fire = (type, x, y, extra = {}) => {
    const up = type === 'pointerup';
    LN.canvas().dispatchEvent(new PointerEvent(type, Object.assign({
      bubbles: true, cancelable: true, composed: true, view: window, pointerId: 1, pointerType: 'mouse', isPrimary: true,
      clientX: x, clientY: y, screenX: x, screenY: y, button: type === 'pointermove' ? -1 : 0, buttons: up ? 0 : 1, pressure: up ? 0 : 0.5,
    }, extra)));
  };

  // クリック。ノートのカード → 開く。編集画面のテキストカード → 文字入力に入る。何もない所 → 選択を外す（何も選んでいなければツールバーを隠す）。
  LN.click = async (x, y) => {
    LN.fire('pointerdown', x, y);
    await sleep(40);
    LN.fire('pointerup', x, y);
    await sleep(250);
  };

  // 右クリック。カードの上なら、そのカードが選択されてメニュー（スター/ピン留め/…/複製/コピー/送る/削除）が出る。
  LN.rightClick = async (x, y) => {
    LN.fire('pointerdown', x, y, { button: 2, buttons: 2 });
    await sleep(40);
    LN.fire('pointerup', x, y, { button: 2, buttons: 0 });
    LN.canvas().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 2 }));
    await sleep(450);
  };

  // (x1, y1) から (x2, y2) へドラッグ。誤差は出ない（測って確認済み）。
  // ・押した点から約 5px 動くまでの動きは捨てられるので、最初の 1 歩で 14px 進める（近い目的地へは行き過ぎてから戻る）。
  // ・opts.holdMs: 離す前に目的地で止まる時間。カードを別のカードの「中に入れる」ときだけ 1500 以上にする。
  //   ただ動かす・重ねるだけなら付けない（0.6 秒以上止まると、下にあるカードの中に入ってしまう）。
  LN.drag = async (x1, y1, x2, y2, opts = {}) => {
    const steps = opts.steps || 10, stepMs = opts.stepMs || 12, holdMs = opts.holdMs || 0, D = Math.hypot(x2 - x1, y2 - y1);
    LN.fire('pointerdown', x1, y1);
    await sleep(50);
    if (D > 0.01) {
      const jx = x1 + ((x2 - x1) / D) * 14, jy = y1 + ((y2 - y1) / D) * 14;
      LN.fire('pointermove', jx, jy);
      await sleep(stepMs);
      for (let i = 1; i <= steps; i++) {
        LN.fire('pointermove', jx + ((x2 - jx) * i) / steps, jy + ((y2 - jy) * i) / steps);
        await sleep(stepMs);
      }
    }
    for (const t0 = performance.now(); performance.now() - t0 < holdMs; ) {
      LN.fire('pointermove', x2 + ((performance.now() - t0) % 200 < 100 ? 0.4 : 0), y2);
      await sleep(50);
    }
    LN.fire('pointermove', x2, y2);
    await sleep(30);
    LN.fire('pointerup', x2, y2);
    await sleep(opts.afterMs == null ? 250 : opts.afterMs);
  };

  /* ================= 4. ボタン・メニュー・キー（DOM） ================= */

  const open1 = (sel) => [...document.querySelectorAll(sel)].filter(vis).pop() || null;
  LN.dialogOpen = () => !!open1('.dialogLayer [role=dialog]'); // 確認ダイアログ
  LN.popupOpen = () => !!open1('.portalLayer .fadeModal'); // 色・サイズ・追加先などの吹き出し
  LN.menuOpen = () => !!open1('.uiPopover'); // カードのメニュー・文字選択メニュー

  // いちばん手前に出ているものから順に探す（確認ダイアログ → 吹き出し → メニュー → 画面のツールバー）。
  const scopes = () => {
    const top = open1('.dialogLayer [role=dialog]') || open1('.portalLayer .fadeModal');
    if (top) return [top];
    const out = [...document.querySelectorAll('.uiPopover')].filter(vis);
    out.push(document.querySelector(LN.inEditor() ? '.focusScope.editor' : '.focusScope.desktop') || document);
    return out;
  };
  const SEL = '[aria-label], [role=menuitem], [role=menuitemradio], [role=button], [role=tab], button';

  // ボタンやメニュー項目を名前で探す（aria-label か表示文字が完全一致）。last: true で同名のうち最後のもの。
  LN.find = (label, opts = {}) => {
    for (const s of scopes()) {
      const all = [...s.querySelectorAll(SEL)].filter(vis);
      const hit = all.filter((e) => e.getAttribute('aria-label') === label);
      const hit2 = hit.length ? hit : all.filter((e) => (e.textContent || '').trim() === label);
      if (hit2.length) return opts.last ? hit2[hit2.length - 1] : hit2[0];
    }
    return null;
  };

  // いま押せるボタン・メニュー項目の名前一覧。
  LN.labels = () => {
    const out = [];
    for (const s of scopes()) for (const e of s.querySelectorAll('[aria-label], [role=menuitem], [role=menuitemradio]')) {
      const n = vis(e) && (e.getAttribute('aria-label') || (e.textContent || '').trim());
      if (n && !out.includes(n)) out.push(n);
    }
    return out;
  };

  // 名前で探して押す。出てくるまで少し待ち（最長 1 秒）、見つからなければ false。
  LN.press = async (label, waitMs = 200, opts = {}) => {
    const e = await until(() => LN.find(label, opts), opts.wait == null ? 1000 : opts.wait);
    if (!e) return false;
    const r = e.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
    e.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ buttons: 1 }, o)));
    e.dispatchEvent(new MouseEvent('mousedown', Object.assign({ buttons: 1 }, o)));
    e.dispatchEvent(new PointerEvent('pointerup', Object.assign({ buttons: 0 }, o)));
    e.dispatchEvent(new MouseEvent('mouseup', Object.assign({ buttons: 0 }, o)));
    e.dispatchEvent(new MouseEvent('click', Object.assign({ buttons: 0 }, o)));
    await sleep(waitMs);
    return true;
  };

  const keyOn = (el, key, mods = {}) => {
    const code = key.length === 1 ? 'Key' + key.toUpperCase() : key;
    const kc = { Escape: 27, Enter: 13, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[key] || key.toUpperCase().charCodeAt(0);
    const init = { key, code, keyCode: kc, which: kc, shiftKey: !!mods.shift, metaKey: !!mods.meta, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, bubbles: true, cancelable: true, composed: true };
    for (const type of key === 'Enter' ? ['keydown', 'keypress', 'keyup'] : ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, init));
  };
  const ta = () => document.querySelector('.a11yEditor textarea.textInput') || document.querySelector('textarea.textInput');
  // テキストカードの文字入力中なら true。
  LN.textMode = () => { const t = ta(); return !!t && !t.disabled; };
  const fontPx = () => { const t = ta(); return (t && parseFloat(t.style.fontSize)) || 0; }; // 入力中の文字の、画面上の大きさ（px）

  // キーを送る。文字入力中は入力欄へ、それ以外はフォーカスのある要素へ。
  // 例: LN.key('ArrowLeft', { shift: true }) / LN.key('a', { meta: true })。文字は LN.type、削除は LN.del を使う（Backspace キーは効かない）。
  // フォーカスがカードにあるときの矢印キーは、そのカードを 10px ずつ動かす。Escape は自分で送らない（LN.dismiss / LN.blur を使う）。
  LN.key = async (key, mods = {}, waitMs = 80) => {
    const t = ta();
    if (LN.textMode() && document.activeElement !== t && !LN.popupOpen()) t.focus();
    keyOn(document.activeElement || document.body, key, mods);
    await sleep(waitMs);
  };

  // 吹き出しとメニューを閉じる（出ているときだけ Escape を送る）。カードの選択や文字の選択範囲は残る。
  LN.dismiss = async () => {
    for (let n = 0; n < 3; n++) {
      const p = open1('.portalLayer .fadeModal') || open1('.uiPopover');
      if (!p) return true;
      const a = document.activeElement;
      keyOn(a && p.contains(a) ? a : p, 'Escape');
      await until(() => !vis(p), 600);
      await sleep(80);
    }
    return !LN.popupOpen() && !LN.menuOpen();
  };

  /* ================= 5. 状態を整える ================= */

  // 表示の動き（画面の切り替え、文字入力に入ったときのずれ）が止まるまで待つ。
  LN.settle = async (maxMs = 2500) => {
    const cv = LN.canvas();
    if (!cv) return;
    const ctx = cv.getContext('2d');
    let prev = null;
    for (const t0 = performance.now(); performance.now() - t0 < maxMs; await sleep(150)) {
      let s = 0;
      for (let i = 1; i < 8; i++) {
        const d = ctx.getImageData(0, Math.floor((cv.height * i) / 8), cv.width, 1).data;
        for (let j = 0; j < d.length; j += 16) s = (s * 31 + d[j] + d[j + 1] * 3 + d[j + 2] * 7) | 0;
      }
      if (s === prev) return;
      prev = s;
    }
  };

  // ページの外の余白（色 18,38,77）の 1 点。そこをクリックしても、どのカードにも触らない。
  function marginPoint() {
    const cv = LN.canvas(), r = cv.getBoundingClientRect(), k = cv.width / r.width, ctx = cv.getContext('2d');
    const isM = (p) => { const d = ctx.getImageData(Math.round((p[0] - r.left) * k), Math.round((p[1] - r.top) * k), 1, 1).data; return Math.abs(d[0] - 18) < 3 && Math.abs(d[1] - 38) < 3 && Math.abs(d[2] - 77) < 3; };
    const c = [];
    for (const fy of [0.6, 0.45, 0.75, 0.3]) c.push([r.left + 12, r.top + r.height * fy], [r.right - 12, r.top + r.height * fy]);
    for (const fx of [0.25, 0.5, 0.75]) c.push([r.left + r.width * fx, r.bottom - 10], [r.left + r.width * fx, r.top + 10]);
    return c.find(isM) || null;
  }

  // ツールバーが隠れていたら戻す。カードを読む・動かす前に呼ぶ（LN の関数は自分で呼んでいる）。
  LN.ready = async () => {
    for (let i = 0; i < 3 && LN.uiHidden(); i++) {
      const m = marginPoint();
      if (!m) throw new Error('ツールバーが隠れていますが、余白が見つからず戻せません。ページの何もない所を 1 回クリックしてください');
      await LN.click(m[0], m[1]);
      await until(() => !LN.uiHidden(), 600);
    }
    return !LN.uiHidden();
  };

  // 文字入力を終える（カードは選択されたまま残る）。
  async function exitText() {
    if (!LN.textMode()) return;
    await LN.dismiss();
    const t = ta();
    t.focus();
    keyOn(t, 'Escape');
    await until(() => !LN.textMode(), 1500);
    await sleep(100);
    await LN.settle(1500); // 文字入力中にずれていた表示が戻るのを待つ
  }

  // 何も選んでいない状態に戻す（吹き出しを閉じ、文字入力を終え、選択を外す。ツールバーは出たまま）。
  LN.blur = async () => {
    await LN.dismiss();
    if (!LN.inEditor()) return true;
    await exitText();
    for (let i = 0; i < 6; i++) {
      if (LN.uiHidden()) { await LN.ready(); continue; }
      if (!selOf()) break;
      const m = marginPoint();
      if (!m) break;
      await LN.click(m[0], m[1]);
      await until(() => !selOf() || LN.uiHidden(), 600);
      await sleep(80);
    }
    const a = document.activeElement;
    if (a && a.closest && a.closest('.a11yNote') && !a.matches('textarea')) a.blur(); // カードに残ったフォーカスの枠を消す
    return !selOf() && !LN.uiHidden();
  };

  /* ================= 6. カードを選ぶ・開く ================= */

  // 要素に本当のフォーカスを当て直す（すでに当たっていても、アプリ側の状態と揃うよう一度外してから当てる）。
  const focusOn = async (el) => { if (document.activeElement === el) el.blur(); el.focus({ preventScroll: true }); await sleep(60); };

  // カードのメニューを開く（右クリックと同じ。キーボード操作を使うので、重なっていて押せないカードでも開ける）。
  async function menuOf(c) {
    await LN.dismiss();
    await exitText();
    for (const m of MAC ? ['meta', 'ctrl'] : ['ctrl', 'meta']) {
      const el = body(live(c));
      await focusOn(el);
      keyOn(el, 'Enter', { [m]: true });
      if (await until(LN.menuOpen, 700)) return live(c);
      await exitText(); // 修飾キーが合わないと文字入力に入るので、抜けてからもう一方で試す
    }
    throw new Error('カードのメニューを開けませんでした');
  }

  // カードを選択する（まわりに印が出る。文字入力には入らない）。
  async function sel(c) {
    await LN.dismiss();
    await exitText();
    c = live(c);
    if (!isSel(c)) { c = await menuOf(c); await LN.dismiss(); }
    if (!isSel(c)) throw new Error('カードを選択できませんでした');
    return c;
  }

  // カードのメニューを開く。出る項目: スター / ピン留め / 小さく（大きく） / 背景 / 複製 / コピー / 送る / 読み上げ / 削除。
  // 続けて LN.press('複製') のように押す。やめるときは LN.dismiss()。
  LN.menu = async (t) => (await measure(await menuOf(await pick(t))))[0];

  // カードを選択する。まわりに印が出る:
  //   ▶◀（左右）・▲▼（上下）= 枠だけ変える（文字の大きさはそのまま） / ●（下の両角）= 中身ごと拡大縮小（文字も画像も子カードも変わる）
  //   左上の四隅マーク = そのカードを開く / 右上の黄色い矢印 = カード同士をつなぐ線（触らない）
  LN.select = async (t) => (await measure(await sel(await pick(t))))[0];

  // カードの文字入力に入る。続けて LN.type / LN.setText / LN.style を使い、終えるときは LN.blur()。
  // 文字が小さく表示されているカードは、その場では入力に入れず「開く」動きになる。そのときは開いた画面で入力に入り、
  // 戻り値に opened: true を付ける（終わったら LN.blur() のあと LN.back() で戻る）。ふつうは、戻るところまでやる LN.write を使う。
  LN.edit = async (t) => {
    await LN.ready();
    const c = await pick(t), id = idOf(c);
    await LN.dismiss();
    if (LN.textMode() && selOf() !== c) await exitText();
    let opened = false;
    if (!LN.textMode()) {
      const el = body(c);
      await focusOn(el);
      keyOn(el, 'Enter');
      await until(() => LN.textMode() || idOf(rootOf()) === id, 2500);
      if (!LN.textMode() && idOf(rootOf()) === id) {
        opened = true;
        await sleep(300);
        await LN.settle();
        if (!(await LN.press('テキスト')) || !(await until(LN.textMode, 1500))) throw new Error('開いたカードで文字入力に入れませんでした');
      }
      if (!LN.textMode()) throw new Error('文字入力に入れませんでした');
      await sleep(200);
    }
    const o = (await measure(opened ? rootOf() : live(c)))[0];
    if (opened) o.opened = true;
    return o;
  };

  async function openCard(c) {
    const id = idOf(c);
    if (LN.inEditor()) {
      c = await sel(c);
      const b = [...c.children].find((x) => x.getAttribute('aria-label') === '開く');
      if (!b) throw new Error('このカードには「開く」がありません');
      await focusOn(b);
      keyOn(b, 'Enter');
    } else {
      const el = body(c);
      await focusOn(el);
      keyOn(el, 'Enter');
    }
    if (!(await until(() => LN.inEditor() && idOf(rootOf()) === id, 4000))) throw new Error('カードを開けませんでした');
    await sleep(300);
    await LN.settle();
  }

  // カードを開く（そのカードがページになる）。戻るときは LN.back()。
  LN.open = async (t) => { await LN.ready(); await openCard(await pick(t)); return LN.page(); };

  // ひとつ上の階層へ戻る（左上の「戻る」）。いちばん上のカードから戻ると、ノートの画面になる。
  LN.back = async () => {
    if (!LN.inEditor()) throw new Error('ノートの画面では使いません（ここで「戻る」を押すとノートを閉じてしまう）');
    await LN.blur();
    const before = idOf(rootOf());
    if (!(await LN.press('戻る'))) throw new Error('「戻る」が見つかりません');
    await until(() => !LN.inEditor() || idOf(rootOf()) !== before, 4000);
    await sleep(300);
    await LN.settle();
    return LN.page();
  };

  // カード t を開いて fn を実行し、終わったら元の階層に戻る。入れ子を作るときに使う:
  //   await LN.inside('説明', async () => { await LN.make({...}); })
  LN.inside = async (t, fn) => {
    await LN.ready();
    const start = LN.inEditor() ? idOf(rootOf()) : '';
    await openCard(await pick(t));
    try { return await fn(); } finally {
      for (let i = 0; i < 6 && LN.inEditor() && idOf(rootOf()) !== start; i++) await LN.back();
    }
  };

  /* ================= 7. カードを動かす・大きさを変える ================= */

  // カードの中で、子カードが載っていない点（つかめる点）の候補。ゆとりの大きい順。
  async function spots(c, f) {
    const blocks = [];
    for (const k of kidsOf(c)) { const r = await frameOf(k); if (r) blocks.push(r); }
    const cv = LN.canvas().getBoundingClientRect(), p = parentOf(c), pf = p ? await frameOf(p) : null;
    const L = Math.max(cv.left, pf ? pf.x : -1e9) + 2, T = Math.max(cv.top, pf ? pf.y : -1e9) + 2;
    const R = Math.min(cv.right, pf ? pf.x + pf.w : 1e9) - 2, B = Math.min(cv.bottom, pf ? pf.y + pf.h : 1e9) - 2;
    const m = Math.min(3, f.w / 4, f.h / 4), out = [];
    for (const corner of [true, false]) {
      for (let j = 0; j <= 8; j++) for (let i = 0; i <= 12; i++) {
        const x = f.x + m + ((f.w - 2 * m) * i) / 12, y = f.y + m + ((f.h - 2 * m) * j) / 8;
        if (x < L || x > R || y < T || y > B) continue;
        if (corner && x > f.x + f.w - 28 && y < f.y + 24) continue; // 右上の黄色い矢印（つなぐ線）を避ける
        let d = Math.min(x - f.x, f.x + f.w - x, y - f.y, f.y + f.h - y), ok = true;
        for (const r of blocks) {
          const o = Math.max(r.x - x, x - r.x - r.w, r.y - y, y - r.y - r.h); // 子カードの外側なら正
          if (o < 6) { ok = false; break; } // 子カードは、まわり数 px まで含めて「子カードを押した」ことになる
          d = Math.min(d, o);
        }
        if (ok) out.push([x, y, d]);
      }
      if (out.length) break;
    }
    return out.sort((a, b) => b[2] - a[2]);
  }

  // カードをつかむ点を決める。fresh（作ったばかりで、いちばん手前にある）でなければ、右クリックで「本当にそのカードに当たるか」を確かめる。
  async function grab(c, f, fresh) {
    const s = await spots(c, f);
    if (!s.length) throw new Error('このカードは子カードで覆われていて、つかめる場所がありません');
    if (fresh) return s[0];
    const tries = [s[0]];
    while (tries.length < 4 && tries.length < s.length) { // 離れた点を選んで試す
      let far = null, fd = -1;
      for (const p of s) { const d = Math.min(...tries.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))); if (d > fd) { fd = d; far = p; } }
      tries.push(far);
    }
    for (let round = 0; round < 2; round++) {
      let own = 0;
      for (const p of tries) {
        await LN.rightClick(p[0], p[1]);
        const hit = selOf(), ok = !!hit && idOf(hit) === idOf(c);
        if (hit && !ok && live(c).contains(hit)) own++;
        await LN.dismiss();
        if (ok) return p;
      }
      await LN.blur();
      if (round || own === tries.length) break; // 自分の子カードに当たるだけなら、手前に出しても変わらない
      await raise(c); // 他のカードの下に隠れているらしい → 手前に出してもう一度
    }
    throw new Error('このカードをつかめません（子カードで覆われているか、画面の外にあります）');
  }

  // カードをいちばん手前に出す（キーボードで 10px 動かして戻す。他のカードの下に隠れていても効く）。
  async function raise(c) {
    c = live(c);
    const el = body(c), f = await frame(c), p = parentOf(c), pf = p && (await frameOf(p));
    const keys = !pf || f.x + f.w + 12 < pf.x + pf.w ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight'];
    await focusOn(el);
    for (const k of keys) { keyOn(el, k); await sleep(70); }
    el.blur();
    await sleep(80);
  }

  // 左上が (X, Y) px に来るように動かす（null の方向は動かさない）。動かしたカードは、いちばん手前に来る。
  // touch: 動かす必要がなくても手前に出す（選択の印は、手前にあるカードの下に隠れると押せないため）。
  async function moveTo(c, X, Y, fresh, touch) {
    let f = await frame(c), moved = false;
    for (let i = 0; i < 3; i++) {
      const dx = X == null ? 0 : X - f.x, dy = Y == null ? 0 : Y - f.y;
      if (Math.abs(dx) < TOL && Math.abs(dy) < TOL) break;
      let g;
      try { g = await grab(c, f, fresh || moved); } catch (e) { return moveWide(c, X, Y); }
      await LN.drag(g[0], g[1], g[0] + dx, g[1] + dy);
      moved = true;
      c = live(c);
      f = await frame(c);
    }
    if (touch && !moved) {
      await raise(c);
      const f2 = await frame(live(c));
      if (Math.abs(f2.x - f.x) > TOL || Math.abs(f2.y - f.y) > TOL) return moveTo(live(c), f.x, f.y, true); // 端に当たって戻りきらなかったとき
      f = f2;
    }
    return f;
  }

  // 子カードで埋まっていてつかめないカードを動かす: 枠を下（だめなら右）へ一時的に広げ、空いた帯をつかんで動かし、枠を戻す。
  // （枠だけを広げても、中の子カードは動かない。）
  async function moveWide(c, X, Y) {
    const f0 = await frame(live(c)), G = 32;
    await raise(c);
    let p = null, o = null;
    for (const down of [true, false]) {
      c = await sel(live(c));
      const f = await frame(c);
      if (down) await LN.drag(f.x + f.w / 2, f.y + f.h + OFF, f.x + f.w / 2, f.y + f.h + OFF + G);
      else await LN.drag(f.x + f.w + OFF, f.y + f.h / 2, f.x + f.w + OFF + G, f.y + f.h / 2);
      const g = await frame(live(c)), d = down ? g.h - f0.h : g.w - f0.w;
      if (d > 14) { p = down ? [g.x + g.w / 2, g.y + g.h - d / 2] : [g.x + g.w - d / 2, g.y + g.h / 2]; o = g; break; }
    }
    if (p) for (let i = 0; i < 3; i++) {
      const f = await frame(live(c)), dx = X == null ? 0 : X - f.x, dy = Y == null ? 0 : Y - f.y;
      if (Math.abs(dx) < TOL && Math.abs(dy) < TOL) break;
      const qx = p[0] + f.x - o.x, qy = p[1] + f.y - o.y; // つかむ帯は、カードと一緒に動く
      await LN.drag(qx, qy, qx + dx, qy + dy);
    }
    c = await sel(live(c));
    await resize(c, f0.w, f0.h);
    if (!p) { await LN.blur(); throw new Error('このカードは子カードで埋まっていて、枠を広げる余地もないので動かせません。子カードを 1 枚どかしてから動かしてください'); }
    return frame(live(c));
  }

  // 選択中のカードの枠を (W, H) px にする（右と下の印を引く。左上は動かない）。
  async function resize(c, W, H) {
    for (let i = 0; i < 3 && W != null; i++) {
      const f = await frame(live(c)), d = W - f.w;
      if (Math.abs(d) < TOL) break;
      await LN.drag(f.x + f.w + OFF, f.y + f.h / 2, f.x + f.w + OFF + d, f.y + f.h / 2);
    }
    for (let i = 0; i < 3 && H != null; i++) {
      const f = await frame(live(c)), d = H - f.h;
      if (Math.abs(d) < TOL) break;
      await LN.drag(f.x + f.w / 2, f.y + f.h + OFF, f.x + f.w / 2, f.y + f.h + OFF + d);
    }
  }

  // 選択中のカードを、中身ごと拡大縮小して幅 W px にする（右下の ● を引く。縦横比はそのまま）。
  async function rescale(c, W) {
    for (let i = 0; i < 3; i++) {
      const f = await frame(live(c)), d = W - f.w;
      if (Math.abs(d) < TOL) break;
      await LN.drag(f.x + f.w + OFF, f.y + f.h + OFF, f.x + f.w + OFF + d, f.y + f.h + OFF + (d * f.h) / f.w);
    }
  }

  // カードを、親基準の u で指定した位置・大きさにする。to = { x, y, w, h }（省いたものは変えない）。
  //   テキストカード: 枠だけ変える（文字の大きさはそのまま）。それ以外（画像など）: 縦横比を保って幅 w に合わせる（h は無視）。
  //   opts.scale: true にするとテキストカードも中身ごと拡大縮小する（文字・子カードも一緒に変わる）。
  //   親からはみ出す大きさにはできない。終わったら選択を外す。戻り値はカード情報。
  LN.place = async (t, to = {}, opts = {}) => {
    await LN.ready();
    let c = await pick(t);
    const p = parentOf(c), pf = p && (await frameOf(p));
    if (!pf) throw new Error('LN.place は、カードを開いた画面で使います');
    await LN.dismiss();
    await exitText();
    const u = pf.w / 1000, X = to.x == null ? null : pf.x + to.x * u, Y = to.y == null ? null : pf.y + to.y * u;
    const sized = to.w != null || to.h != null;
    if (X != null || Y != null || sized) await moveTo(c, X, Y, opts.fresh, sized);
    if (sized) {
      c = await sel(c);
      if (opts.scale == null ? typeOf(c) !== 'テキストカード' : opts.scale) {
        const f = await frame(c);
        await rescale(c, to.w != null ? to.w * u : (to.h * u * f.w) / f.h);
      } else await resize(c, to.w == null ? null : to.w * u, to.h == null ? null : to.h * u);
      if (X != null || Y != null) await moveTo(live(c), X, Y, true);
    }
    await LN.blur();
    return (await measure(live(c), pf))[0];
  };

  // カード t を、カード into の中へ入れる（重ねて 1.6 秒止まってから離す）。入ったカードは into の幅の約 11% に縮むので、
  // あとで LN.place で置き直す。戻り値は入れたカードの情報（x, y, w, h は into 基準）。
  LN.dropInto = async (t, into) => {
    await LN.ready();
    const a = await pick(t), b = await pick(into);
    await LN.blur();
    const g = await grab(a, await frame(a)), d = (await spots(b, await frame(b)))[0];
    if (!d) throw new Error('入れる先のカードに空いている場所がありません');
    await LN.drag(g[0], g[1], d[0], d[1], { holdMs: 1600, steps: 16 });
    if (!(await until(() => parentOf(live(a)) === live(b), 2500))) throw new Error('カードの中に入りませんでした');
    await LN.blur();
    return (await measure(live(a)))[0];
  };

  /* ================= 8. 文字 ================= */

  // 文字を打つ。\n で改行。カーソル位置（選択中ならその範囲）に入る。
  LN.type = async (text) => {
    if (!LN.textMode()) throw new Error('文字入力の状態ではありません。LN.edit(カード) で入ってから使ってください');
    const el = ta();
    el.focus();
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (i) { keyOn(el, 'Enter'); await sleep(60); }
      if (lines[i]) { document.execCommand('insertText', false, lines[i]); await sleep(60); }
    }
    await sleep(150);
  };

  // 文字を消す。n 文字ぶん後ろへ（Backspace 相当）。forward: true で前へ（Delete 相当）。
  LN.del = async (n = 1, forward = false) => {
    const el = ta();
    el.focus();
    for (let i = 0; i < n; i++) {
      el.dispatchEvent(new InputEvent('beforeinput', { inputType: forward ? 'deleteContentForward' : 'deleteContentBackward', bubbles: true, cancelable: true, composed: true }));
      await sleep(25);
    }
  };

  // カード内の文字をすべて選択する（Mac は ⌘A、それ以外は Ctrl+A を送る）。
  LN.selectAll = async () => {
    const el = ta();
    el.focus();
    keyOn(el, 'a', MAC ? { meta: true } : { ctrl: true });
    await sleep(350);
  };

  // カードの文字をまるごと入れ替える。
  LN.setText = async (text) => {
    await LN.selectAll();
    if (text) await LN.type(text);
    else await LN.del(1);
  };

  // 文字入力中のカードの、いまの文字の大きさ。pt = 文字サイズの数値、em = 全角 1 文字の幅（開いているページの u）。
  // 同じ pt でも、見た目の大きさはページ（入れ子の深さ）ごとに違う。大きさを決める・揃えるときは em で考える:
  //   1 行に入る全角文字数 ≒ カードの幅(u) ÷ em − 1 ／ 行の間隔 ≒ em × 1.27
  // 入りきらない文字は自動で縮んで表示される（数値は変わらない）ので、揃えたいカードは入りきる大きさにする。
  LN.textInfo = async () => {
    if (!LN.textMode()) return null;
    let p = -1;
    await until(() => { const v = fontPx(), ok = v > 0 && v === p; p = v; return ok; }, 1500, 90); // 入力に入った直後の表示の動きを待つ
    const P = await pageFrame();
    return { pt: LN.textSize(), em: r1((fontPx() * ADV) / P.u) };
  };
  // 全角 1 文字の幅が em（u）になる文字サイズ。
  const ptFor = async (em) => {
    const i = await LN.textInfo();
    if (!i || !i.em || !i.pt) throw new Error('いまの文字の大きさを読めないので、em では指定できません。size（文字サイズの数値）で指定してください');
    const v = (i.pt * em) / i.em;
    return v >= 20 ? Math.round(v) : Math.max(1, r1(v));
  };

  // 文字の見た目を変える。文字を選択していなければカード全体、選択していればその範囲だけに効く。
  //   size: 文字サイズ（数値。一覧にない値も可） / em: 全角 1 文字の幅を u で指定（size の代わり。LN.textInfo 参照）
  //   bold: true・false / align: 左上 上 右上 左 中央 右 左下 下 右下
  //   color（textColor でも同じ）: 文字色（あかいろ むらさきいろ みどりいろ あおいろ くろいろ オレンジいろ ピンクいろ
  //          うすみどりいろ うすあおいろ ちゃいろ うすオレンジいろ うすピンクいろ きいろ しろいろ はいいろ）
  //   list: 1 = 「•」、2 = 「1.」（押すたびに なし → • → 1. → なし と切り替わるので、なしの状態から使う）
  //   line: 行間（'1.0' '1.15' '1.5' '2.0'）
  LN.style = async (s = {}) => {
    const choose = async (button, item) => {
      if (!(await LN.press(button))) throw new Error('「' + button + '」がありません（文字入力の状態ではない？）');
      const ok = await LN.press(String(item));
      await LN.dismiss();
      if (!ok) throw new Error('「' + button + '」に「' + item + '」がありません');
    };
    if (s.size == null && s.em != null) s = Object.assign({}, s, { size: await ptFor(s.em) });
    if (s.size != null) {
      if (!(await LN.press('テキストサイズ'))) throw new Error('「テキストサイズ」がありません（文字入力の状態ではない？）');
      const inp = document.querySelector('.portalLayer input.textSizeDialogSizeLabel');
      if (!inp) throw new Error('文字サイズの入力欄がありません');
      inp.focus(); inp.select();
      document.execCommand('insertText', false, String(s.size));
      keyOn(inp, 'Enter');
      await sleep(350);
      if (LN.popupOpen()) await LN.dismiss();
    }
    if (s.bold != null && !!LN.find('太字解除') !== !!s.bold) await LN.press(s.bold ? '太字' : '太字解除', 300, { wait: 0 });
    if (s.align) await choose('配置', s.align);
    if (s.color || s.textColor) await choose('テキストカラー', s.color || s.textColor);
    if (s.line) await choose('行間', s.line);
    for (let i = 0; i < (s.list || 0); i++) await LN.press('リストスタイル');
    if (LN.textMode()) ta().focus();
  };
  LN.textSize = () => { const e = LN.find('テキストサイズ'); return e ? parseFloat(e.textContent) : null; }; // いまの文字サイズ

  // 入力中のカードの文字のうち、part に一致する部分だけ見た目を変える（強調したい語を太字・色付きにする）。
  // style は LN.style と同じ（bold / color / size）。nth = 何番目の一致か（0 始まり）。
  LN.mark = async (part, style, nth = 0) => {
    if (!LN.textMode()) throw new Error('文字入力の状態ではありません。LN.edit(カード) で入ってから使ってください');
    const full = textOf(selOf() || rootOf());
    let at = -1;
    for (let k = 0; k <= nth; k++) { at = full.indexOf(part, at + 1); if (at < 0) throw new Error('カードの文字に「' + part + '」がありません'); }
    await LN.selectAll();
    await LN.key('ArrowRight', {}, 80); // 選択をやめて末尾へ（左矢印では先頭に行かないので、末尾から数えて戻る）
    for (let k = [...full.slice(at)].length; k > 0; k--) await LN.key('ArrowLeft', {}, 8);
    for (let k = [...part].length; k > 0; k--) await LN.key('ArrowRight', { shift: true }, 8);
    await sleep(300);
    await LN.style({ size: style.size, bold: style.bold, color: style.color });
    await LN.key('ArrowRight', {}, 150); // 選択を外す
    await LN.dismiss();
  };

  // カードの文字を書き換える（text を省くか null にすると、文字はそのまま）。style は LN.style と同じで、
  // marks: [{ text, bold, color }] も使える。em は、そのカードが置かれているページの u（ページ直下のカードで使う）。
  // 小さく表示されているカードは、開いて書き換えてから元の画面へ戻る。戻り値はカード情報。
  LN.write = async (t, text, style = {}) => {
    await LN.ready();
    const c0 = await pick(t), id = idOf(c0), start = idOf(rootOf());
    const w0 = style.em != null && style.size == null ? (await measure(c0))[0].w : null;
    const o = await LN.edit(c0);
    let size = style.size;
    if (text != null) await LN.setText(text);
    if (size == null && style.em != null) size = await ptFor(o.opened && w0 ? (style.em * 1000) / w0 : style.em);
    await LN.style(Object.assign({}, style, { size, em: null }));
    for (const m of style.marks || []) await LN.mark(m.text, m, m.nth);
    await exitText();
    for (let i = 0; i < 4 && idOf(rootOf()) !== start; i++) await LN.back();
    await LN.blur();
    return (await measure(byId(id)))[0];
  };

  /* ================= 9. カードを作る・複製する・消す ================= */

  async function setBg(color) {
    if (!(await LN.press('背景色'))) throw new Error('「背景色」がありません');
    const ok = await LN.press(color);
    await LN.dismiss();
    if (!ok) throw new Error('背景色に「' + color + '」がありません');
  }
  // カードの背景色を変える。color は LN.COLORS の名前か「透明」。t を省くと、選択中（文字入力中）のカード。
  LN.bg = async (color, t) => {
    if (t != null) await sel(await pick(t));
    else if (!selOf()) throw new Error('カードを選んでいません。開いているページ自体の色を変えるなら LN.pageBg(色)');
    await setBg(color);
  };
  // 開いているページ自体の背景色を変える。
  LN.pageBg = async (color) => { await LN.blur(); await setBg(color); };

  async function addCard(color) {
    if (!LN.inEditor()) throw new Error('カードを開いた画面で使います（ノートの画面では左のツールバーから作る）');
    await LN.blur();
    const before = new Set(kidsOf(rootOf()).map(idOf));
    if (!(await LN.press('カードを追加'))) throw new Error('「カードを追加」（＋）がありません');
    if (!(await LN.press(color))) { await LN.dismiss(); throw new Error('カードの色「' + color + '」がありません（ピンクいろ / うすみどりいろ / うすあおいろ / しろいろ / 透明）'); }
    if (!(await LN.press('カード内に'))) { await LN.dismiss(); throw new Error('追加先「カード内に」が出ませんでした'); }
    const c = await until(() => kidsOf(rootOf()).find((k) => !before.has(idOf(k))), 3000);
    if (!c) throw new Error('追加したカードが見つかりません');
    await until(LN.textMode, 1500);
    await sleep(200);
    remember(idOf(c));
    return c;
  }

  // 開いているページの中にテキストカードを足す（＋ → 色 → カード内に）。足したカードは文字入力の状態になる。
  // color: ピンクいろ / うすみどりいろ / うすあおいろ / しろいろ / 透明。戻り値は足したカードの情報。
  LN.add = async (color = 'しろいろ') => (await measure(await addCard(color)))[0];

  // テキストカードを 1 枚、文字・見た目・位置・大きさまで仕上げて置く。
  // s = { color, bg, text, size または em, bold, align, textColor, list, line, marks, x, y, w, h }
  //   color: 追加時の色（LN.add と同じ 5 種）。bg: それ以外の背景色にしたいとき（うすきいろ など）。
  //   marks: 一部の文字だけ強調する。[{ text: '強調する語', bold: true, color: 'あかいろ' }]
  //   x, y, w, h: ページ基準の u。戻り値はカード情報。
  LN.make = async (s = {}) => {
    const c = await addCard(s.color || 'しろいろ');
    const size = s.size != null ? s.size : s.em != null ? await ptFor(s.em) : undefined; // 文字を入れる前に決める
    if (s.bg) await setBg(s.bg);
    if (s.text) await LN.type(s.text);
    await LN.style({ size, bold: s.bold, align: s.align, color: s.textColor, list: s.list, line: s.line });
    for (const m of s.marks || []) await LN.mark(m.text, m, m.nth);
    await exitText();
    return LN.place(c, s, { fresh: true });
  };

  // カードを複製する（メニュー → 複製）。大きさ・文字・見た目・中の子カード（画像も）は元と同じ。to = { x, y } を付けると、そこへ置く。
  // 同じ大きさのカードを並べるときは、1 枚仕上げてからこれで増やすと確実に揃う。戻り値は複製のカード情報。
  LN.duplicate = async (t, to) => {
    await LN.ready();
    const c = await pick(t), p = parentOf(c), before = new Set([...rootOf().querySelectorAll('.a11yCard')].map(idOf));
    await menuOf(c);
    if (!(await LN.press('複製'))) { await LN.dismiss(); throw new Error('「複製」がありません'); }
    const n = await until(() => kidsOf(live(p)).find((k) => !before.has(idOf(k))), 3000);
    await LN.dismiss();
    if (!n) throw new Error('複製したカードが見つかりません');
    remember(idOf(n));
    // 中の子カード（とくに画像）は少し遅れて現れる。そろう前につかむと、子カードだけを外へ引きずり出してしまう。
    const inner = (x) => live(x).querySelectorAll('.a11yCard').length;
    await until(() => inner(n) >= inner(c), 4000, 100);
    for (const k of live(n).querySelectorAll('.a11yCard')) remember(idOf(k)); // 複製の中のカードも「LN で作ったカード」として扱う
    if (to) return LN.place(n, to, { fresh: !inner(n) });
    await LN.blur();
    return (await measure(live(n)))[0];
  };

  // カードを削除する（メニュー → 削除 → 確認の「削除」）。LN で作ったカードだけを消す。
  // それ以外のカードは、利用者の許可があるときだけ LN.remove(t, { force: true })。
  LN.remove = async (t, opts = {}) => {
    await LN.ready();
    const c = await pick(t), id = idOf(c);
    if (!created.has(id) && !opts.force) throw new Error('このカードは LN で作ったものではないので消しません。利用者の許可があるときだけ { force: true } を付けてください');
    await menuOf(c);
    if (!(await LN.press('削除'))) { await LN.dismiss(); throw new Error('「削除」がありません'); }
    if (await until(LN.dialogOpen, 1500)) await LN.press('削除');
    const gone = await until(() => !byId(id), 3000);
    await sleep(300);
    return !!gone;
  };

  // カードをまとめて作る。list の要素は LN.make と同じ指定に、次を足せる:
  //   image: 画像（LN.addImage の src）。このときは画像カードになる（x, y, w で配置）。
  //   kids : そのカードの中に作るカードの list（何階層でも入れ子にできる。座標はそのカードの左上が (0, 0)、幅が 1000）。
  // 1 枚あたり数秒かかるので、1 回の実行で作るのは数枚ずつにする。戻り値は作ったカードの情報（kids は中に作ったカード）。
  LN.build = async (list) => {
    const out = [];
    for (const s of list) {
      const o = s.image ? await LN.addImage(s.image, s) : await LN.make(s);
      if (s.kids && s.kids.length) o.kids = await LN.inside(o.id, () => LN.build(s.kids));
      out.push(o);
    }
    return out;
  };

  /* ================= 10. 画像 ================= */

  // SVG の文字列を画像（canvas）にする。図解・模式図をその場で作るのに使う。
  LN.svg = (svg, w, h) => new Promise((ok, ng) => {
    if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w || img.naturalWidth || 800; c.height = h || img.naturalHeight || 600;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      ok(c);
    };
    img.onerror = () => ng(new Error('SVG を画像にできませんでした'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });

  // いまの画面の一部（px の矩形 { x, y, w, h }。カード情報の px をそのまま渡してよい）を画像（canvas）として切り出す。
  LN.snap = (b) => {
    const src = LN.canvas(), r = src.getBoundingClientRect(), k = src.width / r.width, c = document.createElement('canvas');
    c.width = Math.round(b.w * k); c.height = Math.round(b.h * k);
    c.getContext('2d').drawImage(src, Math.round((b.x - r.left) * k), Math.round((b.y - r.top) * k), c.width, c.height, 0, 0, c.width, c.height);
    return c;
  };

  async function toFile(src, name) {
    if (typeof src === 'string' && /^\s*<svg/i.test(src)) src = await LN.svg(src);
    if (src instanceof HTMLCanvasElement) src = await new Promise((r) => src.toBlob(r, 'image/png'));
    if (typeof src === 'string') {
      if (!/^(data|blob):/i.test(src)) throw new Error('よそのサイトの URL は読み込めません（このサイトが通信を許していない）。画像は SVG か canvas で作るか、File / data: URL で渡してください');
      src = await (await fetch(src)).blob();
    }
    if (!(src instanceof Blob)) throw new Error('画像として使えるのは File / Blob / canvas / SVG 文字列 / data: URL です');
    return src instanceof File ? src : new File([src], name || 'image.' + ((src.type.split('/')[1] || 'png').replace('jpeg', 'jpg')), { type: src.type || 'image/png' });
  }

  // 開いているページの中に画像カードを足す（＋ → ファイル → カード内に、をファイル選択の窓を開かずに行う）。
  // src: File / Blob / canvas / SVG 文字列 / data: URL。opts = { name, x, y, w }（x, y, w を付けると、そこへ置く）。
  // （このサイトは外部サイトへの通信を許していないので、よその URL は渡せない。画像は手元で作るか、ファイルとして渡す。）
  LN.addImage = async (src, opts = {}) => {
    if (!LN.inEditor()) throw new Error('カードを開いた画面で使います');
    const file = await toFile(src, opts.name);
    await LN.blur();
    const before = new Set(kidsOf(rootOf()).map(idOf));
    if (!(await LN.press('カードを追加'))) throw new Error('「カードを追加」（＋）がありません');
    const btn = LN.find('ファイル'), inp = btn && btn.querySelector('input[type=file]');
    if (!inp) { await LN.dismiss(); throw new Error('「ファイル」がありません'); }
    const proto = HTMLInputElement.prototype, click = proto.click, picker = proto.showPicker;
    proto.click = function () { if (this.type !== 'file') return click.apply(this, arguments); }; // ファイル選択の窓を開かせない
    if (picker) proto.showPicker = function () { if (this.type !== 'file') return picker.apply(this, arguments); };
    try { await LN.press('ファイル'); } finally { proto.click = click; if (picker) proto.showPicker = picker; }
    const dt = new DataTransfer();
    dt.items.add(file);
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    if (!(await until(() => LN.find('カード内に'), 9000, 150)) || !(await LN.press('カード内に'))) { await LN.dismiss(); throw new Error('追加先の選択が出ませんでした（画像を読み込めなかった？）'); }
    const c = await until(() => kidsOf(rootOf()).find((k) => !before.has(idOf(k))), 8000, 150);
    if (!c) throw new Error('足した画像カードが見つかりません');
    remember(idOf(c));
    await sleep(400);
    if (opts.x != null || opts.y != null || opts.w != null) return LN.place(c, opts, { fresh: true });
    await LN.blur();
    return (await measure(live(c)))[0];
  };

  return 'LN ' + LN.version;
})();
