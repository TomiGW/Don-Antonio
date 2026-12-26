import { render, screen } from '@testing-library/react'

describe('entorno de tests', () => {
  it('renderiza un componente trivial', () => {
    render(<p>hola</p>)
    expect(screen.getByText('hola')).toBeInTheDocument()
  })
})
