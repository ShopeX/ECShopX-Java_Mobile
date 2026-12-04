/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import { VERSION_PLATFORM } from '@/utils'

/** 商品开启店铺库存（店铺发货） */
export function isDianwuStoreInventoryEnabled(item) {
  const v = item?.isTotalStore
  return v === false || v === 0 || v === '0' || v === 'false'
}

/** 该商品库存规则是否勾选仓库库存 */
export function isDianwuOfflineWarehouseEnabled(item) {
  const v = item?.offlineWarehouseEnabled
  return v === true || v === 1 || v === '1' || v === 'true'
}

function toStockNum(val) {
  const n = Number(val)
  return Number.isFinite(n) ? n : 0
}

function resolvePlatformStockNum(item) {
  if (item?.platformStore == null || item.platformStore === '') {
    return null
  }
  return toStockNum(item.platformStore)
}

/** BBC（platform）只认门店库存，不展示/不依据仓库库存 */
function resolveBbcStoreOnlyDisplay(storeStock) {
  return {
    showStore: true,
    showCloud: false,
    storeValue: storeStock,
    cloudValue: 0
  }
}

/**
 * store=门店库存，platformStore=仓库库存。
 * offlineWarehouseEnabled 为 true 时两种库存都能卖，展示两个库存数。
 * @param {object} item pickBy(GOODS_ITEM)
 */
export function resolveDianwuGoodsDisplay(item) {
  const storeStock = toStockNum(item?.store)
  const platformStock = resolvePlatformStockNum(item)
  const storeInventoryEnabled = isDianwuStoreInventoryEnabled(item)
  const offlineWarehouseEnabled = isDianwuOfflineWarehouseEnabled(item)

  if (VERSION_PLATFORM) {
    return resolveBbcStoreOnlyDisplay(storeStock)
  }

  if (storeInventoryEnabled) {
    const showCloud = offlineWarehouseEnabled && platformStock != null
    return {
      showStore: true,
      showCloud,
      storeValue: storeStock,
      cloudValue: showCloud ? platformStock : 0
    }
  }

  return {
    showStore: false,
    showCloud: true,
    storeValue: 0,
    cloudValue: offlineWarehouseEnabled
      ? platformStock != null
        ? platformStock
        : storeStock
      : storeStock
  }
}

/**
 * 加入收银：门店库存 > 0。
 * 立即购买：门店库存卖完，且允许卖仓库库存、仓库库存 > 0。
 * @param {object} item
 */
export function resolveDianwuGoodsActions(item) {
  const storeStock = toStockNum(item?.store)
  const platformStock = resolvePlatformStockNum(item)
  const storeInventoryEnabled = isDianwuStoreInventoryEnabled(item)
  const offlineWarehouseEnabled = isDianwuOfflineWarehouseEnabled(item)
  const warehouseStock = platformStock != null ? platformStock : 0

  if (VERSION_PLATFORM) {
    return {
      addToCashier: storeStock > 0,
      buyNow: false
    }
  }

  if (storeInventoryEnabled) {
    return {
      addToCashier: storeStock > 0,
      buyNow: storeStock <= 0 && offlineWarehouseEnabled && warehouseStock > 0
    }
  }

  return {
    addToCashier: false,
    buyNow: offlineWarehouseEnabled
      ? (platformStock != null ? platformStock : storeStock) > 0
      : storeStock > 0
  }
}

/**
 * @param {object} item
 */
export function isDianwuGoodsDisabled(item) {
  const { addToCashier, buyNow } = resolveDianwuGoodsActions(item)
  return !addToCashier && !buyNow
}

/**
 * 立即购买弹窗可售上限，与列表「仓库库存」展示口径一致。
 * @param {object} item
 * @returns {number}
 */
export function resolveDianwuPlatformOrderMaxStock(item) {
  const { buyNow } = resolveDianwuGoodsActions(item)
  if (!buyNow) return 0
  const display = resolveDianwuGoodsDisplay(item)
  if (display.showCloud) {
    return display.cloudValue
  }
  return display.storeValue
}
