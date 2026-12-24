/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 原子接口：createOrder —— 直接生成订单（对应运行机制流程图中的「创建订单」）。
 *
 * 真实链路（复用主包结算页 src/pages/cart/espier-checkout.js 的下单契约）：
 *   1) POST /cart 建立 fastbuy 购物车（src/api/cart.js#fastBuy）；
 *   2) POST /order_new 创建订单（src/api/trade.js#h5create），带 receiver_* 收货字段
 *      （字段映射见 src/doc/checkout.js#RECEIVER_ADDRESS）与 pay_type=wxpay / pay_channel=wx_lite。
 * 先付后建时返回预留 order_id（order_created=false）供 payOrder 支付；先建后付返回正式 orderId。
 *
 * 运行时自适应：
 *   - 支付方式：实时拉 /trade/payment/list（platform=wxMiniProgram）解析 payType/payChannel，
 *     兼容原生 wxpay 与 adapay/bspay 聚合（wx_lite），并透传给 payOrder；
 *   - isNostores：平台版（APP_PLATFORM=platform）不传，其余版本传 0。
 */
var http = require('../lib/request')
var config = require('../lib/config')
var checkoutPtC = require('../lib/checkoutPayThenCreate')

function fen2yuan(v) {
  var n = Number(v)
  if (!isFinite(n)) return undefined
  return Math.round(n) / 100
}

function pickAddress(list, addressId) {
  list = list || []
  var hit = null
  if (addressId != null && String(addressId) !== '') {
    hit = list.filter(function (a) {
      return String(a.address_id) === String(addressId)
    })[0]
  }
  if (!hit) {
    hit = list.filter(function (a) {
      return a.is_def == 1 || a.is_def === '1'
    })[0]
  }
  if (!hit) hit = list[0]
  return hit || null
}

function buildStructuredFromContext(ctx, orderRes, payThenCreate, orderId) {
  var amount =
    fen2yuan(orderRes.total_fee) != null
      ? fen2yuan(orderRes.total_fee)
      : ctx.price != null
      ? Math.round(ctx.price * ctx.num * 100) / 100
      : undefined
  var addressText =
    (ctx.addr.username || '') +
    ' ' +
    (ctx.addr.telephone || '') +
    ' ' +
    (ctx.addr.province || '') +
    (ctx.addr.city || '') +
    (ctx.addr.county || '') +
    (ctx.addr.adrdetail || '')

  var leadText
  var structuredContent
  if (payThenCreate) {
    leadText =
      '结算信息已就绪：' +
      ctx.title +
      ' ×' +
      ctx.num +
      (amount != null ? '，应付 ' + amount + ' 元' : '') +
      '，寄送至 ' +
      addressText +
      '。尚未生成正式订单号，请展示订单确认卡片并引导用户点击「确认支付」；支付成功后方会创建订单。禁止宣称已有正式未支付订单或已支付成功。'
    structuredContent = {
      payThenCreate: true,
      order_created: false,
      orderId: orderId,
      totalFee: orderRes.total_fee,
      title: ctx.title,
      num: ctx.num,
      amount: amount,
      addressText: addressText,
      status: 'checkout_ready'
    }
  } else {
    leadText =
      '订单已生成：' +
      ctx.title +
      ' ×' +
      ctx.num +
      (amount != null ? '，应付 ' + amount + ' 元' : '') +
      '，寄送至 ' +
      addressText +
      '。接下来为用户展示订单确认卡片，引导用户点击「确认支付」完成支付。订单尚未支付，禁止宣称已支付成功。'
    structuredContent = {
      orderId: orderId,
      title: ctx.title,
      num: ctx.num,
      amount: amount,
      addressText: addressText,
      status: 'created'
    }
  }

  return {
    isError: false,
    content: [{ type: 'text', text: leadText }],
    structuredContent: structuredContent,
    _meta: { image: ctx.image, payType: ctx.pay.payType, payChannel: ctx.pay.payChannel }
  }
}

async function createOrder(args) {
  args = args || {}
  var itemId = args.itemId
  var num = Math.max(parseInt(args.num, 10) || 1, 1)
  if (!itemId) {
    return {
      isError: true,
      content: [{ type: 'text', text: '缺少 itemId，无法下单。请先用 searchGoods/getGoodsDetail 确认商品。' }]
    }
  }

  // 1. 商品详情：库存校验 + 展示信息 + distributorId
  var detail = await http.request({ url: '/goods/items/' + itemId, method: 'GET' })
  detail = detail || {}
  var distributorId = args.distributorId != null ? args.distributorId : detail.distributor_id
  var title = detail.item_name || detail.title || ''
  var price = fen2yuan(detail.price)
  var book = Number(detail.store)
  var frozen = Number(detail.store_frozen)
  var store = Math.max(0, (isFinite(book) ? book : 0) - (isFinite(frozen) ? frozen : 0))
  var image = (detail.pics && detail.pics[0]) || detail.item_main_image || ''
  if (detail.store != null && store < num) {
    return {
      isError: true,
      content: [{ type: 'text', text: '商品「' + title + '」库存不足（剩余 ' + store + '），请让用户减少数量。' }]
    }
  }

  // 2. 收货地址：必须先有地址（receiver_* 必填）
  var addrList = await http.request({ url: '/member/addresslist', method: 'GET' })
  var rawList = Array.isArray(addrList) ? addrList : (addrList && (addrList.list || addrList.data)) || []
  var addr = pickAddress(rawList, args.addressId)
  if (!addr) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: '用户还没有收货地址，无法生成订单。请先用 chooseAddress 让用户选择/填写收货地址，再调用 createOrder。'
        }
      ]
    }
  }

  // 3. 解析微信支付方式（运行时自适应，兼容 wxpay / adapay / bspay 聚合）
  var pay = await http.resolveWeappPayment(distributorId)

  // 4. 建立 fastbuy 购物车（与 src/api/cart.js#fastBuy 入参一致）
  await http.request({
    url: '/cart',
    method: 'POST',
    data: {
      cart_type: 'fastbuy',
      item_id: itemId,
      num: num,
      distributor_id: distributorId,
      isAccumulate: false,
      shop_type: 'distributor'
    }
  })

  var ctx = { title: title, num: num, price: price, addr: addr, image: image, pay: pay }

  async function submitOrderNew(payload) {
    return http.request({ url: '/order_new', method: 'POST', data: payload })
  }

  function normalizeOrderRes(res, submitParams) {
    res = res || {}
    if (checkoutPtC.isPayThenCreateCreateResponse(res)) {
      return checkoutPtC.normalizeH5CreateOrderInfo(res, submitParams)
    }
    return res
  }

  // 5. 创建订单（receiver_* 映射见 src/doc/checkout.js#RECEIVER_ADDRESS）
  var orderPayload = {
    cart_type: 'fastbuy',
    receipt_type: 'logistics',
    order_type: 'normal',
    promotion: 'normal',
    point_use: 0,
    pay_type: pay.payType,
    pay_channel: pay.payChannel,
    distributor_id: distributorId,
    receiver_name: addr.username,
    receiver_mobile: addr.telephone,
    receiver_state: addr.province,
    receiver_city: addr.city,
    receiver_district: addr.county,
    receiver_address: addr.adrdetail,
    receiver_zip: addr.postalCode
  }
  if (config.getPlatform() !== 'platform') {
    orderPayload.isNostores = 0
  }
  if (args.checkout_action) {
    orderPayload.checkout_action = args.checkout_action
  }
  if (args.old_order_id) {
    orderPayload.old_order_id = args.old_order_id
  }

  var orderRes = await submitOrderNew(orderPayload)
  var normalized = await checkoutPtC.resolveCheckoutSubmitResponse(orderRes, {
    submitParams: orderPayload,
    submitAgain: submitOrderNew,
    normalize: normalizeOrderRes
  })

  if (!normalized) {
    return {
      isError: true,
      content: [{ type: 'text', text: '当前无法继续结算，请引导用户稍后重试或重新发起下单。' }]
    }
  }

  if (normalized.need_popup_handled) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text:
            normalized.popup_action === 'view_old_order'
              ? '用户已选择查看上一笔正式订单，当前这笔结算未继续。如需购买请重新发起 createOrder。'
              : '未在弹窗中确认继续支付，当前结算未完成。如需购买请重新发起 createOrder。'
        }
      ],
      structuredContent: {
        need_popup: true,
        popup_action: normalized.popup_action,
        old_order_id: normalized.old_order_id
      }
    }
  }

  var payThenCreate = checkoutPtC.isPayThenCreateCreateResponse(normalized) || !!normalized.payThenCreate
  var orderId = normalized.order_id || normalized.orderId

  if (payThenCreate) {
    if (!orderId) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: '结算准备失败（缺少预留订单号），请引导用户稍后重试或检查商品与地址。'
          }
        ]
      }
    }
  } else if (!orderId) {
    return {
      isError: true,
      content: [{ type: 'text', text: '创建订单失败，请引导用户稍后重试或检查商品与地址。' }]
    }
  }

  return buildStructuredFromContext(ctx, normalized, payThenCreate, orderId)
}

module.exports = createOrder