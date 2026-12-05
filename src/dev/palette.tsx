import { Fragment, JSX } from 'react'
import { Category, Component, Variant, Palette } from '@react-buddy/ide-toolbox'

export const PaletteTree = (): JSX.Element => (
  <Palette>
    <Category name="App">
      <Component name="Loader">
        <Variant>
          <ExampleLoaderComponent />
        </Variant>
      </Component>
    </Category>
  </Palette>
)

export function ExampleLoaderComponent(): JSX.Element {
  return <Fragment>Loading...</Fragment>
}
