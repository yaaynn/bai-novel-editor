import { useState } from 'react'
import { InitialHookStatus } from '@react-buddy/ide-toolbox'

export const useInitial: () => InitialHookStatus = () => {
  // 当前仅需读取初始状态，暂不提供更新入口
  const [status] = useState<InitialHookStatus>({
    loading: false,
    error: false
  })
  /*
    Implement hook functionality here.
    If you need to execute async operation, set loading to true and when it's over, set loading to false.
    If you caught some errors, set error status to true.
    Initial hook is considered to be successfully completed if it will return {loading: false, error: false}.
  */
  return status
}
