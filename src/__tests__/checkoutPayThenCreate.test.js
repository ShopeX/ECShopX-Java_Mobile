/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import {
  buildCashierPaymentQuery,
  buildShopadminPaymentQuery,
  isPayThenCreateCreateResponse,
  normalizeH5CreateOrderInfo,
  shouldAttachCheckoutPayloads,
  pruneFreightPreviewResponse
} from '@/utils/checkoutPayThenCreate'

describe('checkoutPayThenCreate', () => {
  test('detects pay-then-create create response', () => {
    expect(isPayThenCreateCreateResponse({ order_created: false })).toBe(true)
    expect(isPayThenCreateCreateResponse({ order_created: true })).toBe(false)
  })

  test('normalizes h5 create payload for payment hook', () => {
    const info = normalizeH5CreateOrderInfo(
      {
        order_created: false,
        checkout_params: { a: 1 },
        checkout_order_data: { b: 2 },
        total_fee: 100,
        pay_type: 'wxpay'
      },
      { order_type: 'normal' }
    )
    expect(info.payThenCreate).toBe(true)
    expect(info.checkout_params).toEqual({ a: 1 })
    expect(shouldAttachCheckoutPayloads(info)).toBe(true)
  })

  test('does not attach checkout payloads for formal orders', () => {
    expect(
      shouldAttachCheckoutPayloads({
        checkout_params: {},
        checkout_order_data: {},
        order_id: '1'
      })
    ).toBe(false)
  })

  test('buildCashierPaymentQuery omits order_id for pending checkout', () => {
    const q = buildCashierPaymentQuery(
      { pay_type: 'wxpay', order_id: '999' },
      {
        payThenCreate: true,
        checkout_params: { x: 1 },
        checkout_order_data: { y: 2 },
        total_fee: 50
      },
      {}
    )
    expect(q.checkout_params).toEqual({ x: 1 })
    expect(q.order_id).toBeUndefined()
    expect(q.total_fee).toBe(50)
  })

  test('buildShopadminPaymentQuery merges dianwu session', () => {
    const q = buildShopadminPaymentQuery(
      { order_id: '42', pay_type: 'pos' },
      { checkout_params: { p: 1 }, checkout_order_data: { d: 2 } }
    )
    expect(q.order_id).toBe('42')
    expect(q.checkout_params).toEqual({ p: 1 })
  })

  test('pruneFreightPreviewResponse strips checkout blob when keeping cart', () => {
    const res = pruneFreightPreviewResponse({
      keep_old_snapshot: true,
      checkout: { items: [] },
      total_fee: 1
    })
    expect(res.checkout).toBeUndefined()
    expect(res.total_fee).toBe(1)
  })
})