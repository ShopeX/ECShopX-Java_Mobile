/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */

export function toStockNum(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** 可用库存 = max(0, 账面 - 冻结) */
export function availableStock(book, frozen) {
  return Math.max(0, toStockNum(book) - toStockNum(frozen))
}

export function availableFromRow(row, bookKey = 'store', frozenKey = 'store_frozen') {
  if (!row || typeof row !== 'object') return 0
  return availableStock(row[bookKey], row[frozenKey])
}

/** 把购物车行的 store 改成可用库存，供数量上限和展示使用 */
export function applyAvailableStore(row) {
  if (!row || typeof row !== 'object') return row
  if (row.store != null || row.store_frozen != null) {
    row.store = availableFromRow(row)
    row.store_frozen = 0
  }
  return row
}

export function applyCartListAvailable(carts) {
  if (!Array.isArray(carts)) return carts
  carts.forEach((shop) => {
    const list = shop && shop.list
    if (Array.isArray(list)) {
      list.forEach(applyAvailableStore)
    }
  })
  return carts
}
