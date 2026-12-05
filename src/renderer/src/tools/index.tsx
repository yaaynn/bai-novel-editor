import { JSX } from 'react'
import { CreateNameTools } from './CreateNameTools'
import { SayTool } from './SayTool'
import { RandomTool } from './RandomTool'

const tools = new Map<string, JSX.Element>()

tools.set('create-name-tool', <CreateNameTools />)
tools.set('say-tool', <SayTool />)
tools.set('random-tool', <RandomTool />)

export const Tools = tools
