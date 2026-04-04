import { JSX } from 'react'
import { CreateNameTools } from './CreateNameTools'
import { SayTool } from './SayTool'

const tools = new Map<string, JSX.Element>()

tools.set('create-name-tool', <CreateNameTools />)
tools.set('say-tool', <SayTool />)

export const Tools = tools
