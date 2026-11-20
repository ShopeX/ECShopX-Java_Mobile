/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 结算页支付方式列表（与收银台弹层同一接口），供内联选择使用。
 */
import { useEffect, useRef, useState } from 'react'
import { getCurrentInstance } from '@tarojs/taro'
import api from '@/api'
import doc from '@/doc'
import { $t } from '@/i18n'
import { getDistributorId, isAPP, isAlipay, isWeb, isWeixin, isWxWeb, pickBy } from '@/utils'

function resolvePlatform() {
  if (isWxWeb) return 'wxPlatform'
  if (isWeixin) return 'wxMiniProgram'
  if (isAPP()) return 'app'
  if (isAlipay) return 'alipaymini'
  if (isWeb) return 'h5'
  return ''
}

/**
 * @param {Object} options
 * @param {string|number} options.shopId  店铺 id（缺省取路由 shop_id）
 * @param {string} options.value          当前选中的支付渠道
 * @param {Function} options.onChange     选中回调，参数为支付方式对象 { paymentCode, paymentChannel, paymentName }
 * @param {string} options.defaultChannel 默认支付渠道
 */
export default function usePaymentList({ shopId, value, onChange, defaultChannel = 'wxpay' } = {}) {
  const $instance = getCurrentInstance() || {}
  const [payList, setPayList] = useState([])
  /** 只在首次拿到列表时回填默认支付方式，之后交给用户点选 */
  const defaultAppliedRef = useRef(Boolean(value))
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    let alive = true
    const fetchPaymentList = async () => {
      const { shop_id } = $instance?.router?.params || {}
      const params = {
        distributor_id: getDistributorId(shopId || shop_id),
        platform: resolvePlatform()
      }
      let list = []
      try {
        const res = await api.member.getTradePaymentList(params)
        list = pickBy(res || [], doc.payment.PAYMENT_ITEM)
      } catch (e) {
        console.error('getTradePaymentList:', e)
      }
      // 开发环境补一个余额支付，方便联调余额扣款流程
      if (
        process.env.NODE_ENV === 'development' &&
        !list.some((item) => item.paymentChannel === 'deposit')
      ) {
        list = list.concat([
          {
            paymentChannel: 'deposit',
            paymentCode: 'deposit',
            paymentName: $t('349e8d9f.89ac23')
          }
        ])
      }
      if (!alive) return
      setPayList(list)
      if (!defaultAppliedRef.current && list.length > 0) {
        defaultAppliedRef.current = true
        const defaultItem = list.find((item) => item.paymentChannel === defaultChannel) || list[0]
        onChangeRef.current?.(defaultItem)
      }
    }
    fetchPaymentList()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId])

  return { payList }
}
