/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 *
 * 结算页内联支付方式列表（设计稿：图标 + 名称 + 可用余额 + 单选点），点选即切换。
 * 支付方式数据由 usePaymentList 提供。
 */
import React from 'react'
import { useSelector } from 'react-redux'
import { View, Text } from '@tarojs/components'
import { ti } from '@/i18n'
import { classNames, getCurrencySymbol } from '@/utils'

import './index.scss'

/** 支付图标：按渠道前缀匹配 iconfont，颜色取自设计稿 */
const PAY_ICONS = [
  { test: /^(deposit|prepaid_point)/, icon: 'icon-wallet', color: '#3796fa' },
  { test: /^(wxpay|wx_lite|wx_pub|hfpay|adapay)/, icon: 'icon-weixinzhifu', color: '#00c800' },
  { test: /^alipay/, icon: 'icon-zhifubao', color: '#02a9f1' },
  { test: /^point/, icon: 'icon-jifen', color: '#ff9500' }
]

function resolveIcon(channel) {
  const matched = PAY_ICONS.find((item) => item.test.test(String(channel || '')))
  return matched || { icon: 'icon-money1', color: '#ffc90d' }
}

function formatBalance(value) {
  const amount = Number(value)
  const safe = Number.isNaN(amount) ? 0 : amount
  return `${getCurrencySymbol()}${safe.toFixed(2)}`
}

function SpPayMethodList(props) {
  const { list = [], value, onChange = () => {}, className } = props
  const { userInfo } = useSelector((state) => state.user)

  if (list.length === 0) return null

  return (
    <View className={classNames('sp-pay-method-list', className)}>
      {list.map((item) => {
        const channel = item.paymentChannel || item.paymentCode
        const checked = channel === value
        const icon = resolveIcon(channel)
        return (
          <View
            className='sp-pay-method-list__item'
            key={`pay-method__${channel}`}
            onClick={() => onChange(item)}
          >
            <Text
              className={classNames('iconfont', 'sp-pay-method-list__icon', icon.icon)}
              style={{ color: icon.color }}
            ></Text>
            <Text className='sp-pay-method-list__name'>{item.paymentName}</Text>
            {channel === 'deposit' ? (
              <Text className='sp-pay-method-list__extra'>
                {ti('1dbb17ae.88728d', [formatBalance(userInfo?.deposit)])}
              </Text>
            ) : null}
            <Text
              className={classNames(
                'iconfont',
                'sp-pay-method-list__check',
                checked ? 'icon-roundcheckfill' : 'icon-round'
              )}
            ></Text>
          </View>
        )
      })}
    </View>
  )
}

SpPayMethodList.options = {
  addGlobalClass: true
}

export default SpPayMethodList
