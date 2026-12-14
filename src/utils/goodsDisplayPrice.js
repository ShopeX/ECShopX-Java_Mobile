/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import { isPresaleGoodsForPriceDisplay } from './productPresale'

/**
 * 单处展示用成交价：活动价 > 会员体系最低价 > 销售价
 * @param {object} source doc 映射后的 SKU/SPU（含 price、memberPrice 等，单位：元）
 * @param {object} opts.parentInfo 多规格时 SPU，用于预售判断
 */
export function resolveGoodsDisplayPrice(source, opts = {}) {
  if (!source) return undefined

  const activityPrice = Number(source.activityPrice)
  if (!Number.isNaN(activityPrice) && activityPrice > 0) {
    return activityPrice
  }

  const price = Number(source.price)
  const salePrice = Number.isNaN(price) ? source.price : price

  const { parentInfo, enMemberPrice, enSvipPrice, isLogin, suppressMemberTierPrice } = opts
  const hideMemberTier =
    suppressMemberTierPrice ||
    isPresaleGoodsForPriceDisplay(source) ||
    (parentInfo && isPresaleGoodsForPriceDisplay(parentInfo))

  if (hideMemberTier || !isLogin) return salePrice

  const memberPrice = Number(source.memberPrice)
  const vipPrice = Number(source.vipPrice)
  const svipPrice = Number(source.svipPrice)
  const tiers = []

  if (enMemberPrice && !Number.isNaN(memberPrice) && memberPrice < price) {
    tiers.push(memberPrice)
  }
  if (
    enSvipPrice &&
    vipPrice > 0 &&
    vipPrice < memberPrice &&
    (!svipPrice || vipPrice > svipPrice) &&
    vipPrice < price
  ) {
    tiers.push(vipPrice)
  }
  if (
    enSvipPrice &&
    svipPrice > 0 &&
    svipPrice < vipPrice &&
    svipPrice < memberPrice &&
    svipPrice < price
  ) {
    tiers.push(svipPrice)
  }

  return tiers.length ? Math.min(...tiers) : salePrice
}