/**
 * Copyright © ShopeX （http://www.shopex.cn）. All rights reserved.
 * See LICENSE file for license details.
 */
import React, { useEffect } from 'react'
import { useSelector } from 'react-redux'
import Taro from '@tarojs/taro'
import { View, Text, ScrollView } from '@tarojs/components'
import { AtFloatLayout } from 'taro-ui'
import { classNames, isIphoneX } from '@/utils'
import { DEFAULT_SAFE_AREA_HEIGHT } from '@/consts'
import './index.scss'

function SpFloatLayout(props) {
  const {
    title,
    children,
    className,
    hideClose = false,
    renderFooter,
    beforeScroll,
    open = false,
    // 底部按钮区设计高度（rpx，不含安全距离）。传值后与 sp-page 底栏一致：
    // 高度 = footerHeight + 安全距离，避免弹层底部与页面底部高度不一致
    footerHeight,
    onClose = () => {}
  } = props

  const isFixedFooter = footerHeight > 0
  const safeAreaHeight = isFixedFooter && isIphoneX() ? DEFAULT_SAFE_AREA_HEIGHT : 0
  const footerContent = typeof renderFooter === 'function' ? renderFooter() : renderFooter

  return (
    <View
      className={classNames('sp-float-layout', className, {
        active: open
      })}
      catchMove={open}
    >
      <View className='sp-float-layout__overlay' onClick={onClose}></View>
      <View className='sp-float-layout__body'>
        {!hideClose && <Text className='iconfont icon-guanbi' onClick={onClose}></Text>}
        {title && (
          <View className='sp-float-layout-hd'>
            <Text className='layout-title'>{title}</Text>
          </View>
        )}
        {beforeScroll}
        <ScrollView className='sp-float-layout-bd' scrollY>
          {children}
        </ScrollView>
        {renderFooter && (
          <View
            className={classNames('sp-float-layout-ft', {
              'sp-float-layout-ft--fixed': isFixedFooter
            })}
            style={
              isFixedFooter
                ? {
                    height: Taro.pxTransform(footerHeight + safeAreaHeight),
                    paddingBottom: Taro.pxTransform(safeAreaHeight)
                  }
                : undefined
            }
          >
            {isFixedFooter ? (
              <View className='sp-float-layout-ft__inner'>{footerContent}</View>
            ) : (
              footerContent
            )}
          </View>
        )}
      </View>
    </View>
  )
}

SpFloatLayout.options = {
  addGlobalClass: true
}

export default SpFloatLayout
