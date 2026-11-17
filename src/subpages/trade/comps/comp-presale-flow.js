/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React from 'react'
import { View, Text } from '@tarojs/components'
import { classNames } from '@/utils'
import { useTranslation, $t } from '@/i18n'
import doc from '@/doc'
import './comp-presale-flow.scss'

const PRESALE_FLOW_NODE_ICON = {
  deposit: 'icon-money1',
  tail: 'icon-tree-round-bank-card',
  balance: 'icon-tree-round-bank-card',
  ship: 'icon-delivery',
  delivery: 'icon-delivery',
  full: 'icon-money1',
  prepare: 'icon-tree-round-bank-card'
}

function resolvePresaleFlowStepTitle(step) {
  const title = step?.title || step?.name || step?.label || ''
  if (title) return title
  const i18nKey = step?.titleI18nKey || doc.presale.PRESALE_FLOW_NODE_I18N[step?.key]
  return i18nKey ? $t(i18nKey) : ''
}

function resolvePresaleFlowStepIcon(step) {
  return PRESALE_FLOW_NODE_ICON[step?.key] || 'icon-money1'
}

function CompPresaleFlow(props) {
  useTranslation()
  const { steps = [] } = props
  const visibleSteps = (steps || [])
    .map((step) => ({
      ...step,
      displayTitle: resolvePresaleFlowStepTitle(step),
      icon: resolvePresaleFlowStepIcon(step)
    }))
    .filter((step) => step.displayTitle)
  if (!visibleSteps.length) return null

  return (
    <View className='comp-presale-flow'>
      <View className='comp-presale-flow__steps'>
        {visibleSteps.map((step, index) => {
          const status = step.status || step.state || 'pending'
          return (
            <React.Fragment key={`${step.key || step.displayTitle}-${index}`}>
              <View
                className={classNames('comp-presale-flow__step', `comp-presale-flow__step--${status}`)}
              >
                <View className='comp-presale-flow__step-icon'>
                  <Text className={classNames('iconfont', step.icon)} />
                </View>
                <Text className='comp-presale-flow__step-label'>{step.displayTitle}</Text>
                {step.desc ? (
                  <Text className='comp-presale-flow__step-desc'>{step.desc}</Text>
                ) : null}
              </View>
              {index < visibleSteps.length - 1 ? (
                <Text className='comp-presale-flow__step-arrow'>»»</Text>
              ) : null}
            </React.Fragment>
          )
        })}
      </View>
    </View>
  )
}

CompPresaleFlow.options = {
  addGlobalClass: true
}

export default CompPresaleFlow