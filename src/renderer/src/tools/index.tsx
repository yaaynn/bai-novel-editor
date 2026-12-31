import { JSX } from 'react'
import { CreateNameTools } from './CreateNameTools'
import { SayTool } from './SayTool'
import { RandomTool } from './RandomTool'
import { SystemPanelTool } from './SystemPanelTool'

const tools = new Map<string, JSX.Element>()

tools.set('create-name-tool', <CreateNameTools />)
tools.set('say-tool', <SayTool />)
tools.set('random-tool', <RandomTool />)
tools.set('system-panel-tool', <SystemPanelTool />)

export const Tools = tools
