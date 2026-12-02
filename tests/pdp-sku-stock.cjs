const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const root = path.resolve(__dirname, '..')
const { selectProductSku } = new Function(
  fs
    .readFileSync(path.join(root, 'src/utils/sku-selection.js'), 'utf8')
    .replace('export function selectProductSku', 'function selectProductSku') +
    '\nreturn { selectProductSku }'
)()
const sku = (itemId, store, approveStatus = 'onsale') => ({
  itemId,
  store,
  approveStatus,
  specItem: []
})

test('6763 in shop 269 defaults to in-stock SKU 6765 instead of the sold-out root SKU', () => {
  const info = {
    itemId: 6763,
    store: 0,
    nospec: false,
    specItems: [sku(6763, 0), sku(6764, 0), sku(6765, 98), sku(6766, 99)]
  }
  assert.equal(selectProductSku(info).itemId, 6765)
})
test('keeps a user-selected SKU including an out-of-stock one and uses refreshed data', () => {
  const chosen = sku(6766, 99)
  const refreshed = sku(6766, 0)
  assert.equal(
    selectProductSku({ nospec: false, specItems: [sku(6765, 98), refreshed] }, chosen),
    refreshed
  )
})
test('ignores another product selection, skips off-sale SKUs and handles no-stock/no-spec cases', () => {
  const available = sku(2, 5)
  assert.equal(
    selectProductSku({ specItems: [sku(1, 10, 'instock'), available] }, sku(99, 20)),
    available
  )
  assert.equal(selectProductSku({ specItems: [sku(1, 0), sku(2, 0)] }).itemId, 1)
  assert.equal(selectProductSku({ specItems: [] }), null)
  assert.equal(selectProductSku({ nospec: true, specItems: [available] }), null)
})

const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const babel = require('@babel/core')
function loadToolbar(isWeb = true, routerParams = {}, api = {}) {
  const { code } = babel.transformFileSync(
    path.join(root, 'src/subpages/item/comps/comp-buytoolbar.js'),
    {
      babelrc: false,
      configFile: false,
      presets: [[require.resolve('@babel/preset-react'), { runtime: 'automatic' }]],
      plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')]
    }
  )
  const button = (key) => ({ key: key.toLowerCase(), title: key, btnStatus: 'normal' })
  const components = {
    SpLogin: ({ children, onChange, ...props }) =>
      React.createElement('button', { ...props, onClick: () => onChange?.() }, children),
    SpPrice: () => null,
    SpButton: ({ children }) => React.createElement('button', null, children)
  }
  const taro = {
    requestSubscribeMessage: ({ success }) => success?.(),
    showModal: async () => ({ confirm: true })
  }
  const dependencies = {
    'react-redux': { useSelector: (fn) => fn({ cart: {}, user: {} }), useDispatch: () => () => {} },
    '@tarojs/taro': {
      __esModule: true,
      default: taro,
      getCurrentInstance: () => ({ router: { params: routerParams } })
    },
    '@tarojs/components': { View: 'div', Text: 'span' },
    '@/components': components,
    '@/utils': {
      classNames: (...args) => args.filter((x) => typeof x === 'string').join(' '),
      isWeb,
      getDistributorId: () => 269,
      navigateTo() {},
      showToast() {}
    },
    '@/utils/sku-selection': { selectProductSku },
    '@/consts': {
      ACTIVITY_LIST: () => ({ seckill: true, limited_time_sale: true, group: true }),
      BUY_TOOL_BTNS: () => new Proxy({}, { get: (_, key) => button(key) })
    },
    '@/i18n': { useTranslation() {}, $t: (key) => key },
    '@/api': { __esModule: true, default: { user: api } },
    '@/store/slices/cart': {},
    '@/store/slices/user': {}
  }
  const module = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    (name) => {
      if (name.endsWith('.scss')) return {}
      if (name in dependencies) return dependencies[name]
      return require(name)
    },
    module,
    module.exports
  )
  return module.exports.default
}
function buttons(info, selectedSku, isWeb = true, extra = {}, routerParams = {}) {
  const Toolbar = loadToolbar(isWeb, routerParams)
  return renderToStaticMarkup(React.createElement(Toolbar, { info, selectedSku, ...extra }))
}

test('H5 and weapp show purchase actions for the selected in-stock SKU when root stock is zero', () => {
  for (const web of [true, false]) {
    const html = buttons({ itemId: 6763, store: 0, nospec: false }, sku(6765, 98), web)
    assert.match(html, /ADD_CART/)
    assert.match(html, /FAST_BUY/)
    assert.doesNotMatch(html, /NO_STORE|NOTICE/)
  }
})
test('selecting sold-out SKU updates footer; no-spec and legacy toolbar uses keep their stock', () => {
  const info = { itemId: 6763, store: 42, nospec: false }
  assert.match(buttons(info, sku(6764, 0)), /NO_STORE/)
  assert.match(buttons(info, sku(6764, 0), false), /NOTICE/)
  assert.match(buttons({ ...info, nospec: true }, sku(6764, 0)), /ADD_CART/)
  assert.match(buttons(info, null), /ADD_CART/)
})
test('presale phases, marketing, gift and display-only rules remain in control', () => {
  const info = { itemId: 1, store: 0, nospec: false }
  const current = sku(2, 5)
  assert.match(
    buttons(info, current, true, { presaleView: { isPresale: true, payPhase: 'not_started' } }),
    /PRESALE_SUBSCRIBE/
  )
  assert.match(
    buttons(info, current, true, { presaleView: { isPresale: true, payPhase: 'ended' } }),
    /PRESALE_ENDED/
  )
  assert.match(
    buttons(info, current, true, {
      presaleView: { isPresale: true, payPhase: 'active', mode: 'deposit' }
    }),
    /PRESALE_DEPOSIT/
  )
  assert.match(
    buttons(
      { ...info, activityType: 'seckill', activityInfo: { status: 'in_the_notice' } },
      current
    ),
    /ACTIVITY_WILL_START/
  )
  assert.match(
    buttons({ ...info, activityType: 'group', activityInfo: { show_status: 'online' } }, current),
    /ACTIVITY_GROUP_BUY/
  )
  assert.match(buttons({ ...info, approveStatus: 'only_show' }, current), /ONLY_SHOW/)
  assert.match(buttons({ ...info, isGift: true }, current), /GIFT/)
  assert.match(buttons(info, current, true, {}, { card_id: 1 }), /EX_CHANGE/)
})

test('arrival notice checks/subscribes the selected SKU at the route shop while favorite identity stays the product', async () => {
  const calls = []
  const Toolbar = loadToolbar(
    false,
    { dtid: 269 },
    {
      isSubscribeGoods: async (id, params) => {
        calls.push(['check', id, params.distributor_id])
        return {}
      },
      subscribeGoods: async (id, params) => {
        calls.push(['subscribe', id, params.distributor_id])
      },
      newWxaMsgTmpl: async () => ({ template_id: [] })
    }
  )
  const tree = Toolbar({
    info: { itemId: 6763, store: 42, subscribe: true },
    selectedSku: sku(6764, 0)
  })
  const find = (node) => {
    if (!node || typeof node !== 'object') return null
    if (node.props?.className?.includes('btn-item btn-normal')) return node
    for (const child of React.Children.toArray(node.props?.children)) {
      const found = find(child)
      if (found) return found
    }
    return null
  }
  const notice = find(tree)
  assert.ok(notice)
  await notice.props.onChange()
  assert.deepEqual(calls, [
    ['check', 6764, 269],
    ['subscribe', 6764, 269]
  ])
})
