import { JSX } from 'react'
import { Previews } from '@react-buddy/ide-toolbox'
import { PaletteTree } from './palette'

const ComponentPreviews = (): JSX.Element => {
  return <Previews palette={<PaletteTree />}></Previews>
}

export default ComponentPreviews
