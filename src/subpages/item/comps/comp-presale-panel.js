/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React from 'react'
import { View, Text } from '@tarojs/components'
import { useTranslation, $t, ti } from '@/i18n'
import { classNames, formatPresaleRange } from '@/utils'
import './comp-presale-panel.scss'

function CompPresalePanel(props) {
  const { i18n } = useTranslation()
  const { view } = props
  if (!view?.isPresale) {
    return null
  }

  const balanceRange = formatPresaleRange(
    view.balanceStartAt,
    view.balanceEndAt,
    i18n?.language || 'zh-CN'
  )
  const deliveryDisplay = (() => {
    const text = String(view.deliveryText || '').trim()
    if (!text) return ''
    if (text.includes('发货')) return text
    return ti('c10653e1.a0010f', [text])
  })()

  // 全款预售没有「全款支付 → 备货」步骤条，只保留发货信息
  const steps = [
    { key: 'deposit', label: $t('c10653e1.a00103'), icon: 'icon-money1' },
    { key: 'balance', label: $t('c10653e1.a00104'), icon: 'icon-tree-round-bank-card' },
    { key: 'ship', label: $t('c10653e1.a00105'), icon: 'icon-delivery' }
  ]

  const showSteps = view.mode === 'deposit'

  const depositNoteText = (() => {
    const custom = String(view.ruleContent || '').trim()
    return custom || $t('c10653e1.a00127')
  })()

  const showDepositMeta =
    view.mode === 'deposit' &&
    (balanceRange || deliveryDisplay || view.showDepositNonRefundableNote)
  const showFullMeta = view.mode === 'full' && deliveryDisplay

  return (
    <View className='comp-presale-panel'>
      <Text className='comp-presale-panel__title'>{$t('c10653e1.a00112')}</Text>

      {showSteps ? (
        <View className='comp-presale-panel__steps'>
          {steps.map((step, index) => (
            <React.Fragment key={step.key}>
              <View className='comp-presale-panel__step'>
                <View className='comp-presale-panel__step-icon'>
                  <Text className={classNames('iconfont', step.icon)} />
                </View>
                <Text className='comp-presale-panel__step-label'>{step.label}</Text>
              </View>
              {index < steps.length - 1 ? (
                <Text className='comp-presale-panel__step-arrow'>»»</Text>
              ) : null}
            </React.Fragment>
          ))}
        </View>
      ) : null}

      {showDepositMeta ? (
        <View className='comp-presale-panel__meta'>
          {balanceRange ? (
            <View className='comp-presale-panel__row'>
              <Text className='comp-presale-panel__row-label'>{$t('c10653e1.a00108')}</Text>
              <Text className='comp-presale-panel__row-value'>{balanceRange}</Text>
            </View>
          ) : null}
          {deliveryDisplay ? (
            <View className='comp-presale-panel__row'>
              <Text className='comp-presale-panel__row-label'>{$t('c10653e1.a00109')}</Text>
              <Text className='comp-presale-panel__row-value'>{deliveryDisplay}</Text>
            </View>
          ) : null}
          {view.showDepositNonRefundableNote ? (
            <View className='comp-presale-panel__row'>
              <Text className='comp-presale-panel__row-label'>{$t('c10653e1.a00126')}</Text>
              <Text
                className={classNames(
                  'comp-presale-panel__row-value',
                  'comp-presale-panel__row-value--multiline'
                )}
              >
                {depositNoteText}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {showFullMeta ? (
        <View className='comp-presale-panel__meta'>
          {deliveryDisplay ? (
            <View className='comp-presale-panel__row'>
              <Text className='comp-presale-panel__row-label'>{$t('c10653e1.a00109')}</Text>
              <Text className='comp-presale-panel__row-value'>{deliveryDisplay}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

CompPresalePanel.options = {
  addGlobalClass: true
}

export default CompPresalePanel