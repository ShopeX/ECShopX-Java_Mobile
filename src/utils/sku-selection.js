/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
export function selectProductSku(info, selectedSku) {
  if (!info || info.nospec) return null
  const items = info.specItems || []
  const isOnsale = (item) => item.approveStatus === 'onsale'
  const selected =
    selectedSku?.itemId == null
      ? null
      : items.find((item) => String(item.itemId) === String(selectedSku.itemId) && isOnsale(item))
  return (
    selected ||
    items.find((item) => isOnsale(item) && item.store > 0) ||
    items.find(isOnsale) ||
    null
  )
}
