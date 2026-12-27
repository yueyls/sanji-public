import { useProjection } from './workspace.ts'
// tests/cssvalid.test.ts —— CSS 值必须在真引擎里有效
//
// box-shadow 里写 solid / dashed 这类 border 的 line-style 关键字时
// 真浏览器会把整条声明丢弃，el.style.boxShadow 回读 ""、computed 为 none
// 区间边框一条都画不出来
// jsdom 的 CSSOM 不校验 box-shadow 简写，会原样保留字符串
// 若断言读内联字符串，字符串对、渲染错、断言恒过，是假绿
// 判据分三层，从便宜到贵、从弱到强：
// ① 源码级：不许把 border 的 line-style 关键字写进 box-shadow 的值，不依赖引擎
// ② 静态配对：区间必须走 outline、今天必须走 box-shadow，两个通道不许合并
// ③ 真端到端：把真组件真渲染出来的 HTML 丢给 Edge headless，量每个格子的 getComputedStyle
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const clientSrc = fs.readFileSync(path.join(repoRoot, 'packages', 'ui', 'client.js'), 'utf-8')

/** 剥掉注释，注释里要引用错误写法当反例 */
function codeOnly(src: string): string {
  return src
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, ''))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

const LINE_STYLES = ['solid', 'dashed', 'dotted', 'double']

// ① 源码级：box-shadow 的值里不许出现 border 的 line-style 关键字

test('⭐⭐ 源码里凡是 `inset` 阴影值，都不许含 `solid`/`dashed`/`dotted`/`double`', () => {
  // 若只扫含 boxShadow 字样的那一行，坏值住在别处定义的常量里就漏掉
  // 例如 const TODAY_RING = 'inset 0 0 0 2px solid ' + ACCENT
  // 把坏写法放回去测试照样全绿，是假守卫
  // 要盯字符串字面量的内容，而不是盯哪一行提到 boxShadow
  // 判据：任何含 inset 的字符串字面量都是 box-shadow 值
  // inset 只属于 box-shadow，outline / border 没有它
  // 里面出现 line-style 关键字就是错的
  const code = codeOnly(clientSrc)

  // 收集所有单引号字符串字面量，跨行拼接的常量值会被拆开，取每段即可
  const literals = [...code.matchAll(/'([^'\\\n]*)'/g)].map((m) => m[1])
  const bad: string[] = []
  for (const lit of literals) {
    if (!/\binset\b/.test(lit)) continue
    for (const kw of LINE_STYLES) {
      if (new RegExp('\\b' + kw + '\\b').test(lit)) {
        bad.push("'" + lit + "'    ← 含 `" + kw + "`")
        break
      }
    }
  }
  assert.deepEqual(
    bad,
    [],
    '⚠️⚠️ 含 `inset` 的字符串是 **box-shadow** 的值，而它**不支持** line-style 关键字\n' +
      '   （`solid`/`dashed`/`dotted`/`double` 是 `border` 的）。\n' +
      '   真浏览器会把**整条声明丢弃**（`style.boxShadow` 回读 ""、computed = "none"）\n' +
      '   ⇒ 画面上什么都没有，而 jsdom 不校验 ⇒ 测试全绿。\n' +
      '   ⇒ 要"实线/虚线"就用 **`outline`**（支持这些关键字，负 `outline-offset` 可画在格内）。\n' +
      bad.join('\n'),
  )
})

// ② 真引擎：把真组件渲染出的 HTML 丢进 Edge，量 computed 值

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((p) => {
  try {
    if (!fs.existsSync(p)) return false
    // exe 存在不等于能跑：受限会话里 execFileSync 起不来子进程，--dump-dom 返回空 stdout，
    // 那不是 CSS 判据失效而是环境缺能力，按 config.yaml 纪律缺环境写 skip
    // 必须带 --user-data-dir 且给 timeout：不带独立 profile 时 Edge 会挂到用户已开的实例上
    // 不退出也不输出，而 execFileSync 无 timeout 会让整个 node --test 无限挂住
    const probeDir = path.join(process.env.TEMP || '.', 'sanji-cssvalid-probe-' + process.pid)
    fs.mkdirSync(probeDir, { recursive: true })
    try {
      const probe = execFileSync(
        p,
        ['--headless=new', '--disable-gpu', '--no-sandbox', '--user-data-dir=' + probeDir,
         '--virtual-time-budget=500', '--dump-dom', 'data:text/html,<pre id="out">ok</pre>'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 },
      )
      return /<pre id="out">ok<\/pre>/.test(probe)
    } finally {
      try {
        fs.rmSync(probeDir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    }
  } catch {
    return false
  }
})

/** 在 Edge headless 里打开一段 HTML，把 <pre id="out"> 的内容抠回来 */
function runInEdge(html: string): string | null {
  const dir = path.join(process.env.TEMP || '.', 'sanji-cssvalid-' + process.pid + '-' + Date.now())
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'page.html')
  fs.writeFileSync(file, html, 'utf8')
  try {
    const dom = execFileSync(
      EDGE!,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--user-data-dir=' + path.join(dir, 'ud'),
        '--virtual-time-budget=4000',
        '--dump-dom',
        'file:///' + file.replace(/\\/g, '/'),
      ],
      // timeout 是判据的一部分：Edge 挂住时没有它这里永不返回，会把整个 check-all 拖死
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 },
    )
    const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)
    if (!m) return null
    return m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  } catch {
    return null
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
}

// P-6 的几何判据：详情必须真的落在它那张卡的下方
//
// 几何判据必须在真浏览器里量
// jsdom 不做布局，getBoundingClientRect() 恒返回全 0
// 在 jsdom 里判详情在卡片下方永远成立，0 >= 0 是恒真的假断言
// grid-column: 1 / -1 在 jsdom 里读得回来，但读得回来不等于真的换行
// 网格怎么排是布局引擎的事，跨全列就会掉到下一行是从 CSS 规范推断的
// DOM 结构断言留给 defects.test.ts，几何断言放这里用真引擎量出来的数字说话
// 判据要点：点第一张卡不是最后一张
// 若点最后一张，详情碰巧就在它附近，判据会失效
// 点第一张时详情与卡片的位置差别最大，判据才有判别力

/** 把一段"量好尺寸"的 HTML 丢进真浏览器，量详情与它那张卡的几何关系。 */
function measureP6(panelHtml: string, tokens: string, width: number): string {
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${tokens}
    /* 模拟右侧栏的宽度。右栏可拖宽，所以两种宽度都要量
       窄约 420px 默认，宽约 700px 用户拖宽或双栏
       判据在两种宽度下不一样，见测试里的说明 */
    #panel { width: ${width}px; }
  </style></head>
  <body><div id="panel">${panelHtml}</div><pre id="out"></pre>
  <script>
  (function () {
    var det = document.querySelector('[data-sanji-detail]');
    if (!det) { document.getElementById('out').textContent = 'NO_DETAIL'; return; }
    var sel = det.getAttribute('data-sanji-detail');
    var card = document.querySelector('[data-sanji-card="' + sel + '"]');
    if (!card) { document.getElementById('out').textContent = 'NO_CARD'; return; }
    var cb = card.getBoundingClientRect(), db = det.getBoundingClientRect();
    var grid = det.parentElement;
    var cs = getComputedStyle(grid);
    var lines = [
      'cardTop=' + Math.round(cb.top),
      'cardBottom=' + Math.round(cb.bottom),
      'cardLeft=' + Math.round(cb.left),
      'cardWidth=' + Math.round(cb.width),
      'detailTop=' + Math.round(db.top),
      'detailLeft=' + Math.round(db.left),
      'detailWidth=' + Math.round(db.width),
      'sameParent=' + (card.parentElement === det.parentElement),
      'detailCols=' + cs.gridTemplateColumns.split(' ').length,
      'gridWidth=' + Math.round(grid.getBoundingClientRect().width),
      'gridDisplay=' + cs.display
    ];
    document.getElementById('out').textContent = lines.join('\\n');
  })();
  </script></body></html>`
  const out = runInEdge(page)
  assert.ok(out, '没拿到 Edge 的输出（P-6 几何判据）')
  // Windows 上 <pre> 里抠回来的文本带 \r，先统一换行再解析
  // 若不做这件事，sameParent 量到的是 'true\r' 与 'true' 不等
  // 会报详情与卡片不同一个父节点，看起来像实现错了，其实是探针读脏了
  return out.replace(/\r/g, '')
}

/** 把 k=v 行解析成对象，并把数值字段转成数字 */
function parseP6(out: string): Record<string, string> {
  const v: Record<string, string> = {}
  for (const line of out.trim().split('\n')) {
    const i = line.indexOf('=')
    if (i > 0) v[line.slice(0, i)] = line.slice(i + 1)
  }
  return v
}

test(
  '⭐⭐⭐ 真端到端：详情在真浏览器里确实落在**它那张卡的下方**（P-6 · 窄栏与宽栏各量一次）',
  { skip: EDGE ? false : 'Edge 的 --dump-dom 探活没有输出 ⇒ 拿不到真引擎判据，跳过' },
  async () => {
    const { expandHtml, tokens } = await mountRealPanelExpanded()

    /**
     * 必须量两种宽度
     * 若只在 420px 下量，并用详情比卡片宽来证明横跨整行，会误判
     * 420px 下面板内部的网格只有一列，repeat(auto-fill, minmax(200px,1fr))
     * 在 386px 的可用宽度里排不下两列，详情与卡片同宽 386 = 386
     * 那时断言会红，而实现是对的
     * 横跨整行在单列网格里看不出差别，跨不跨都是满宽，只在多列时才有判别力
     * 所以拆成两条：任何宽度都要求落在下方，这是 P-6 的本体
     * 单列时它靠网格项顺序成立，仍然是真判据
     * 多列时额外要求详情比卡片宽，这才是 grid-column: 1 / -1 的功劳
     */
    const at = (width: number) => {
      const out = measureP6(expandHtml, tokens, width)
      if (out === 'NO_DETAIL') assert.fail('面板 HTML 里没有 [data-sanji-detail] —— 详情压根没渲染')
      if (out === 'NO_CARD') assert.fail('找不到详情对应的卡片 —— 标记对不上')
      return parseP6(out)
    }

    for (const width of [420, 760]) {
      const v = at(width)
      const num = (k: string) => Number(v[k])
      const cols = Number(v.detailCols)

      // ① 本体：落在下方，详情顶边不高于卡片底边
      // jsdom 里 getBoundingClientRect() 恒返回 0，0 >= 0 恒真
      // 这条只有真引擎量得出来，是它必须在真浏览器里跑的理由
      assert.ok(
        num('detailTop') >= num('cardBottom') - 1,
        '⚠️ ' +
          width +
          'px：详情必须在**卡片下方**（实测 detailTop=' +
          v.detailTop +
          ' cardBottom=' +
          v.cardBottom +
          '）—— 挤在卡片右边就说明它没换行',
      )

      // ② 同一个父节点（同一个网格）
      assert.equal(v.sameParent, 'true', width + 'px：详情必须与卡片同一个父节点')

      // ③ 左边缘对齐
      assert.ok(
        Math.abs(num('detailLeft') - num('cardLeft')) <= 1,
        width + 'px：详情左边缘要与卡片对齐：detailLeft=' + v.detailLeft + ' cardLeft=' + v.cardLeft,
      )

      // ④ 多列时才判横跨整行，单列时跨不跨都是满宽，没有判别力
      if (cols >= 2) {
        assert.ok(
          num('detailWidth') > num('cardWidth'),
          '⚠️ ' +
            width +
            'px：网格有 ' +
            cols +
            ' 列 ⇒ 详情必须**比卡片宽**（横跨整行），实测 detailWidth=' +
            v.detailWidth +
            ' cardWidth=' +
            v.cardWidth +
            ' —— 相等说明 `grid-column: 1 / -1` 没生效，它会卡在卡片旁边',
        )
      } else {
        // 单列时给一条弱但非空的判据：详情至少不窄于卡片
        assert.ok(
          num('detailWidth') >= num('cardWidth') - 1,
          width + 'px：单列时详情也不该比卡片窄：' + v.detailWidth + ' vs ' + v.cardWidth,
        )
      }
    }

    // ⑤ 元断言：两种宽度必须给出不同的列数
    // 若列数相同说明宽度根本没生效，两次量的是同一个布局，两种宽度都量过就是假的
    const colsNarrow = Number(at(420).detailCols)
    const colsWide = Number(at(760).detailCols)
    assert.ok(
      colsWide > colsNarrow,
      '⚠️ 元断言：760px 的列数（' +
        colsWide +
        '）必须多于 420px 的（' +
        colsNarrow +
        '）—— 否则说明宽度没传进布局，"窄栏/宽栏各量一次"是假的',
    )
    assert.ok(
      colsWide >= 2,
      '⚠️ 元断言：760px 下必须是多列（实测 ' + colsWide + ' 列），否则 ④ 那条"横跨整行"从没被真正判过',
    )
  },
)

/**
 * P-6 用：挂真组件，全展开分组，点第一张卡，返回带详情的 HTML + token CSS
 * 三个刻意的设计，每一个都对应一次不这么做判据就是假的：
 * ① 点第一张卡不是最后一张：点最后一张时详情碰巧就落在它附近，判据失效
 *    第一张是差别最大的位置
 * ② 先全展开：默认只展开最新一组，第一张卡恰好是最后一张，又回到 ① 的问题
 * ③ 带上 token CSS：真页面里 var() 解析失败会让整条声明作废
 *    少一个 token 时区间高亮完全不可见
 *    那时量到详情没在下方可能是环境的锅而不是实现，必须排除
 */
async function mountRealPanelExpanded(): Promise<{ expandHtml: string; tokens: string }> {
  const dom = new JSDOM('<!doctype html><html><body><div id="r"></div></body></html>', { pretendToBeVisual: true })
  const g = globalThis as unknown as Record<string, unknown>
  g.window = dom.window as unknown as Window & typeof globalThis
  g.document = dom.window.document
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  g.HTMLElement = dom.window.HTMLElement
  g.requestAnimationFrame = dom.window.requestAnimationFrame?.bind(dom.window)
  g.IS_REACT_ACT_ENVIRONMENT = true

  const React = (await import('react')).default
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')

  let captured: any
  ;(dom.window as any).__ModuleLoader__ = { load: (d: any) => (captured = d) }
  // 查询串必须每次调用都不同，用来绕开 ESM 模块缓存
  // 若用固定串如 ?p6geom，同一个进程里挂第二次时 import 会直接命中缓存
  // 模块体不再执行，__ModuleLoader__.load 根本没被调用，captured 仍是 undefined
  // 会报 Cannot read properties of undefined (reading 'factory')
  // 而且它时好时坏：单独跑这个文件是通过的，与别的用例同进程跑才炸
  await import('../client.js?p6geom=' + Date.now() + '-' + Math.random().toString(36).slice(2))

  const mk = (id: string, name: string) => ({
    id,
    name,
    status: 'active',
    sessionId: null,
    createdAt: '2026-10-13T01:00:00.000Z',
    lastActiveAt: '2026-10-13T02:00:00.000Z',
    sources: [],
    delivers: [],
    events: [{ at: '2026-10-13T01:00:00.000Z', type: 'init' }],
  })
  // 同一天两张卡 + 另外两天各一张，网格里有多张卡，判据才谈得上贴着哪一张
  const view = JSON.stringify({
    generatedAt: '2026-10-13T12:00:00.000Z',
    entities: [mk('20261013-2', 'A-十三之二'), mk('20261013-1', 'B-十三之一'), mk('20261005-1', 'C-初五'), mk('20261004-1', 'D-初四')],
    edges: [],
    counts: { total: 4, active: 4, closed: 0, edges: 0 },
  })

  const regs: any[] = []
  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: view } }) } },
    sidebarRight: { openTab: () => undefined },
    sidebarRightTabs: { register: () => () => {} },
    slots: {
      inject(key: string, cb: any) {
        const b = regs.length
        cb()
        for (let i = b; i < regs.length; i++) regs[i].key = key
        return () => {}
      },
      register: (o: any, c: any) => {
        regs.push({ opts: o, comp: c })
        return () => {}
      },
    },
  }
  captured.factory(() => React).apply(ctx)
  const tab = regs.find((r) => r.key === 'sidebar.right.pane.tab')!

  const c = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(c)
  const root = createRoot(c)
  after(async () => { await act(async () => root.unmount()) })
  await act(async () => {
    root.render(React.createElement(tab.comp, { useProjection, ...tab.opts.inject('s1', { dataSource: 'snapshot' }) }))
  })
  const flush = async (ms = 40) => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, ms))
    })
  }
  await flush(80)

  const click = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })
    await flush()
  }

  // ② 全展开（两次点击：年月组 → 日组，逐层出现 ⇒ 循环点到没有收起的为止）
  for (let pass = 0; pass < 12; pass++) {
    const shut = Array.from(c.querySelectorAll('[aria-expanded="false"]')).filter((el) => !el.hasAttribute('data-sanji-card'))
    if (!shut.length) break
    for (const el of shut) await click(el)
  }
  const cardCount = c.querySelectorAll('[data-sanji-card]').length
  if (cardCount < 2) assert.fail('全展开后至少要有 2 张卡才判得出"详情贴着哪一张"，实测 ' + cardCount)

  // ① 点第一张
  await click(c.querySelector('[data-sanji-card]')!)

  return { expandHtml: c.innerHTML, tokens: P6_TOKENS }
}

/**
 * 真浏览器页面里要铺的主题 token 近似值
 * 必须铺：var() 解析失败会让整条声明作废，预览页少一个 token 时区间高亮完全不可见
 * 所以量到没画出来或没在下方时，必须能排除是环境没给变量
 * 值用任意可解析的颜色即可，这条判据不判色准
 */
const P6_TOKENS = `
  :root, body {
    --dsw-alias-state-business-primary: rgb(0,0,187);
    --dsw-alias-border-l3: rgba(0,0,0,0.12);
    --dsw-alias-border-l1: rgba(0,0,0,0.08);
    --dsw-alias-label-primary: rgb(20,20,20);
    --dsw-alias-label-secondary: rgb(90,90,90);
    --dsw-alias-label-tertiary: rgb(140,140,140);
    --dsw-alias-bg-layer-1: #fff; --dsw-alias-bg-layer-2: #fff; --dsw-alias-bg-layer-3: #fff;
    --dsw-alias-interactive-bg-hover: rgba(0,0,0,0.06);
    --dsw-alias-interactive-bg-active: rgba(0,0,0,0.10);
    --dsw-alias-interactive-bg-hover-accent: rgba(0,0,0,0.16);
  }`


// 屏切换条在真浏览器的右栏宽度下不折行
//
// 这条只能真引擎判，spec: entity-panel-screens「The screen switch occupies its own row」
// jsdom 不做布局，getBoundingClientRect() 恒返回 0
// 在那儿判四个标签在同一行是 0 === 0，恒真的假断言
// 若把四个屏按钮挤进排序 / 日历那一行，时间线会被单独挤到第二行
// 在 386px 下它与排序/日历同一视觉层，看不出那是换屏
// 这类窄栏下悄悄折行的问题在 jsdom 里一个字都看不出来

/** 在真 Edge 里量切换条的四个按钮各自够不够宽、以及整条会不会溢出 */
function measureSwitchRow(panelHtml: string, tokens: string, width: number): string {
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${tokens}
    #panel { width: ${width}px; }
  </style></head>
  <body><div id="panel">${panelHtml}</div><pre id="out"></pre>
  <script>
  (function () {
    var group = document.querySelector('[data-sanji-screens]');
    if (!group) { document.getElementById('out').textContent = 'NO_GROUP'; return; }
    var btns = group.querySelectorAll('[data-sanji-screen]');
    if (btns.length !== 2) { document.getElementById('out').textContent = 'BTN_COUNT=' + btns.length; return; }
    var tops = [], widths = [], clipped = [];
    var minLeft = Infinity, maxRight = -Infinity, sumContent = 0;
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var r = b.getBoundingClientRect();
      tops.push(Math.round(r.top));
      widths.push(Math.round(r.width));
      // 内容被裁的判据：scrollWidth > clientWidth 说明这个标签显示不全
      // 这是本行唯一会真正出错的地方，不会折行只会压扁或裁掉
      if (b.scrollWidth > b.clientWidth + 1) clipped.push(b.getAttribute('data-sanji-screen'));
      sumContent += b.scrollWidth;
      if (r.left < minLeft) minLeft = r.left;
      if (r.right > maxRight) maxRight = r.right;
    }
    var lines = [
      'spread=' + (Math.max.apply(null, tops) - Math.min.apply(null, tops)),
      'tops=' + tops.join(','),
      'widths=' + widths.join(','),
      'minWidth=' + Math.min.apply(null, widths),
      'clipped=' + (clipped.length ? clipped.join('|') : 'none'),
      'sumContent=' + Math.round(sumContent),
      'usedWidth=' + Math.round(maxRight - minLeft),
      'groupWidth=' + Math.round(group.getBoundingClientRect().width),
      'panelWidth=' + Math.round(document.getElementById('panel').getBoundingClientRect().width)
    ];
    document.getElementById('out').textContent = lines.join('\\n');
  })();
  </script></body></html>`
  const out = runInEdge(page)
  assert.ok(out, '没拿到 Edge 的输出（屏切换条几何判据）')
  return out.replace(/\r/g, '')
}

test(
  '⭐⭐⭐ 真端到端：两个屏标签在 386px 的右栏里**各自看得全**、且不溢出',
  { skip: EDGE ? false : 'Edge 的 --dump-dom 探活没有输出 ⇒ 拿不到真引擎判据，跳过' },
  async () => {
    const { expandHtml, tokens } = await mountRealPanelExpanded()
    // 量的是面板，任一屏都行，切换条在两屏都在，用看板那一份 HTML 即可
    for (const width of [386, 420]) {
      const out = measureSwitchRow(expandHtml, tokens, width)
      if (out === 'NO_GROUP') assert.fail('面板里没有屏切换条（[data-sanji-screens]）')
      if (out.startsWith('BTN_COUNT=')) assert.fail('屏按钮数不对（应为 2）：' + out)
      const v = parseP6(out)

      // 若断言四个标签的顶边一致就等于没折行，那条是恒真的
      // 切换条是 display: flex 没有 flexWrap，弹性项在这种容器里永远不会折行
      // 挤不下时它们只会被压扁或溢出，把按钮改宽到必然挤不下也照样通过
      // 折行只发生在把屏按钮放进 flexWrap: 'wrap' 的排序 / 日历那一行时
      // 换成独占一行之后不再折，但别的错法出现了：被压扁或内容裁掉
      // 判据要落在会真的出错的地方

      // 本体①：每个标签的内容都显示得全，scrollWidth 没被 clientWidth 裁掉
      assert.equal(
        v.clipped,
        'none',
        '⚠️ ' + width + 'px：这些屏标签的文字被裁了（挤不下）⇒ 用户看到的不是完整的屏名：' + v.clipped,
      )
      // 本体②：每个标签都要有可读的最小宽度，被压成十几像素就等于看不见
      // 阈值取 44px：中文两字 + 左右各 6px 内边距约 36px，留一点余量
      assert.ok(
        Number(v.minWidth) >= 44,
        '⚠️ ' + width + 'px：最窄的屏标签只有 ' + v.minWidth + 'px（被压扁了）⇒ 屏名读不出来。实测各宽 ' + v.widths,
      )
      // 本体③：整条不许溢出这一栏，否则右边的屏被裁到看不见
      assert.ok(
        Number(v.usedWidth) <= Number(v.panelWidth) + 2,
        '⚠️ ' + width + 'px：切换条用掉 ' + v.usedWidth + 'px，超过面板 ' + v.panelWidth + 'px ⇒ 右边被裁',
      )
      // 附属：四个标签仍在同一行，对 flex 行是恒真的
      // 留着当容器形状变了的哨兵
      // 若哪天有人给这一行加上 flexWrap: 'wrap'，这条会立刻变得有判别力并可能红
      assert.ok(Number(v.spread) <= 2, '⚠️ ' + width + 'px：屏标签不在同一行（tops=' + v.tops + '）')
      // 元断言：这一栏真的是我们说的那个宽度，否则上面几条量的是别的宽度下的现象
      assert.equal(Number(v.panelWidth), width, '元断言：量到的是 ' + width + 'px 那一栏')
    }
  },
)
