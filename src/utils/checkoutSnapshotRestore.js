/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */

function isCheckoutPreviewReady(ready) {
  return !!ready
}

function withCheckoutPreviewParam(params = {}, ready) {
  if (!isCheckoutPreviewReady(ready)) {
    return { ...params }
  }
  return { ...params, preview: 1 }
}

function asObject(value) {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch (e) {
      return null
    }
  }
  return typeof value === 'object' ? value : null
}

function invoiceTitleFromContent(invoiceContent) {
  const content = asObject(invoiceContent)
  if (!content) return ''
  return content.content || content.company_title || content.title || ''
}

function couponFromOrderRes(orderRes) {
  if (String(orderRes.not_use_coupon) === '1') {
    return {}
  }
  const info = asObject(orderRes.coupon_info)
  if (!info) {
    if (orderRes.coupon_discount && typeof orderRes.coupon_discount === 'string') {
      return {
        coupon_id: '',
        coupon_code: orderRes.coupon_discount,
        title: ''
      }
    }
    return {}
  }
  return {
    coupon_id: info.id || info.coupon_id || '',
    coupon_code: info.coupon_code || info.code || '',
    title: info.info || info.title || ''
  }
}

function addressFromOrderRes(orderRes) {
  if (!orderRes.receiver_name && !orderRes.receiver_address) {
    return null
  }
  return {
    username: orderRes.receiver_name || '',
    telephone: orderRes.receiver_mobile || '',
    province: orderRes.receiver_state || '',
    city: orderRes.receiver_city || '',
    county: orderRes.receiver_district || '',
    adrdetail: orderRes.receiver_address || '',
    postalCode: orderRes.receiver_zip || ''
  }
}

function recommendItemsFromOrderRes(orderRes) {
  const items = Array.isArray(orderRes.items) ? orderRes.items : []
  return items
    .filter((item) => item && item.is_recommend)
    .map((item) => ({
      item_id: item.item_id,
      num: item.num
    }))
}

function buildCheckoutSnapshotRestore(orderRes) {
  if (!orderRes || !orderRes.restore_snapshot) {
    return null
  }
  const pack = asObject(orderRes.pack)
  const invoiceContent = asObject(orderRes.invoice_content)
  const receiptType = orderRes.receipt_type || ''
  return {
    point_use: Number(orderRes.point_use || 0),
    remark: orderRes.remark || '',
    payType: orderRes.pay_type || '',
    payChannel: orderRes.pay_channel || orderRes.pay_type || '',
    receiptType,
    couponInfo: couponFromOrderRes(orderRes),
    address: receiptType === 'ziti' ? null : addressFromOrderRes(orderRes),
    zitiAddress:
      receiptType === 'ziti' && orderRes.pickup_location
        ? { id: orderRes.pickup_location }
        : null,
    invoiceTitle: invoiceTitleFromContent(invoiceContent),
    invoice_type: orderRes.invoice_type || '',
    invoice_content: invoiceContent,
    isNeedPackage: !!(pack && (pack.packName || pack.packDes)),
    pack,
    buildingNumber: orderRes.building_number || '',
    houseNumber: orderRes.house_number || '',
    street: orderRes.subdistrict_parent_id || null,
    community: orderRes.subdistrict_id || null,
    pickupDate: orderRes.pickup_date || '',
    pickupTime: orderRes.pickup_time || '',
    pickupName: orderRes.receiver_name || '',
    pickupMobile: orderRes.receiver_mobile || '',
    presaleAgreed: String(orderRes.presale_agreed) === '1' || orderRes.presale_agreed === true,
    recommendItems: recommendItemsFromOrderRes(orderRes),
    communityExtraData: asObject(orderRes.community_extra_data)
  }
}

module.exports = {
  isCheckoutPreviewReady,
  withCheckoutPreviewParam,
  buildCheckoutSnapshotRestore
}
