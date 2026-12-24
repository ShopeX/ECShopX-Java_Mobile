/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
const {
  isCheckoutPreviewReady,
  withCheckoutPreviewParam,
  buildCheckoutSnapshotRestore
} = require('../utils/checkoutSnapshotRestore')

describe('checkoutSnapshotRestore', () => {
  test('page adjustments send preview=1 after enter restore finishes', () => {
    expect(isCheckoutPreviewReady(false)).toBe(false)
    expect(withCheckoutPreviewParam({ point_use: 0 }, false)).toEqual({ point_use: 0 })
    expect(withCheckoutPreviewParam({ point_use: 100 }, true)).toEqual({
      point_use: 100,
      preview: 1
    })
  })

  test('restore_snapshot writes checkout page fields from old snapshot response', () => {
    const restored = buildCheckoutSnapshotRestore({
      restore_snapshot: true,
      point_use: 100,
      remark: 'leave at door',
      pay_type: 'alipayh5',
      pay_channel: 'alipayh5',
      receipt_type: 'logistics',
      not_use_coupon: 0,
      coupon_info: {
        id: 425,
        coupon_code: 'TX82Q2Y2329J',
        info: '户外100元满减券'
      },
      receiver_name: '张三',
      receiver_mobile: '13800000000',
      receiver_state: '上海市',
      receiver_city: '上海市',
      receiver_district: '黄浦区',
      receiver_address: '示例路1号',
      receiver_zip: '200000',
      invoice_type: 'normal',
      invoice_content: {
        title: 'individual',
        content: '个人'
      },
      pack: { packName: '礼盒', packDes: '包装' },
      building_number: '3栋',
      house_number: '1201',
      subdistrict_parent_id: 11,
      subdistrict_id: 22,
      presale_agreed: 1,
      items: [
        { item_id: 6773, num: 1 },
        { item_id: 7001, num: 2, is_recommend: true }
      ]
    })

    expect(restored.point_use).toBe(100)
    expect(restored.remark).toBe('leave at door')
    expect(restored.payType).toBe('alipayh5')
    expect(restored.payChannel).toBe('alipayh5')
    expect(restored.receiptType).toBe('logistics')
    expect(restored.couponInfo).toEqual({
      coupon_id: 425,
      coupon_code: 'TX82Q2Y2329J',
      title: '户外100元满减券'
    })
    expect(restored.address).toEqual({
      username: '张三',
      telephone: '13800000000',
      province: '上海市',
      city: '上海市',
      county: '黄浦区',
      adrdetail: '示例路1号',
      postalCode: '200000'
    })
    expect(restored.invoiceTitle).toBe('个人')
    expect(restored.invoice_content).toEqual({
      title: 'individual',
      content: '个人'
    })
    expect(restored.isNeedPackage).toBe(true)
    expect(restored.buildingNumber).toBe('3栋')
    expect(restored.houseNumber).toBe('1201')
    expect(restored.street).toBe(11)
    expect(restored.community).toBe(22)
    expect(restored.presaleAgreed).toBe(true)
    expect(restored.recommendItems).toEqual([{ item_id: 7001, num: 2 }])
  })

  test('preview responses do not rebuild checkout state from snapshot', () => {
    expect(
      buildCheckoutSnapshotRestore({
        restore_snapshot: false,
        keep_old_snapshot: true,
        point_use: 100,
        total_fee: 339000
      })
    ).toBeNull()
  })

  test('checkout pages restore snapshot fields and send preview after enter', () => {
    const fs = require('fs')
    const path = require('path')
    const pages = [
      'src/pages/cart/espier-checkout.js',
      'src/subpages/purchase/espier-checkout.js',
      'src/subpages/pointshop/espier-checkout.js'
    ]
    for (const rel of pages) {
      const source = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      expect(source).toMatch(/withCheckoutPreviewParam/)
      expect(source).toMatch(/buildCheckoutSnapshotRestore/)
      expect(source).toMatch(/checkoutPreviewReadyRef/)
    }
    const community = fs.readFileSync(
      path.resolve(process.cwd(), 'src/subpages/community/espier-checkout.js'),
      'utf8'
    )
    expect(community).toMatch(/buildCheckoutSnapshotRestore/)
  })
})
