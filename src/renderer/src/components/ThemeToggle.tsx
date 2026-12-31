import { useSyncExternalStore, type JSX } from 'react'
import Icon from '@mdi/react'
import { mdiWeatherNight, mdiWhiteBalanceSunny } from '@mdi/js'
import { getTheme, subscribeTheme, toggleTheme } from '../theme'

interface ThemeToggleProps {
  className?: string
}

/** 明暗主题切换按钮 */
export const ThemeToggle = ({ className = '' }: ThemeToggleProps): JSX.Element => {
  const theme = useSyncExternalStore(subscribeTheme, getTheme, getTheme)
  const isDark = theme === 'dark'

  return (
    <button
      type='button'
      className={`btn btn-ghost btn-sm btn-circle ${className}`}
      title={isDark ? '切换到浅色主题' : '切换到深色主题'}
      aria-label={isDark ? '切换到浅色主题' : '切换到深色主题'}
      onClick={toggleTheme}
    >
      <Icon path={isDark ? mdiWhiteBalanceSunny : mdiWeatherNight} size={0.7} aria-hidden />
    </button>
  )
}
