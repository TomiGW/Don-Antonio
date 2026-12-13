/** Título y subtítulo de cada pantalla. */
export default function PageHead({ titulo, subtitulo }: { titulo: string; subtitulo: string }) {
  return (
    <div className="page-head">
      <h1>{titulo}</h1>
      <p>{subtitulo}</p>
    </div>
  )
}
